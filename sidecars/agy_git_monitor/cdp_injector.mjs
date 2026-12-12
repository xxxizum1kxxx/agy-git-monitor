import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BINDING_NAME, buildRuntimeBundle } from './composer_ui.mjs';
import { loopbackFetch } from './loopback_fetch.mjs';

const TICK_INTERVAL_MS = 1000;
const GIT_POLL_TTL_MS = 4000;

export function defaultPortFile() {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  }
  if (process.platform === 'win32') {
    return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort');
  }
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Antigravity', 'DevToolsActivePort');
}

const isValidPort = port => Number.isInteger(port) && port >= 1 && port <= 65535;

// The host publishes its HTTP (language server, and composer on Desktop 2.40+)
// and HTTPS (composer on earlier Desktop builds) ports together. Match the
// current session, not the newest record on disk. Local desktop hosts write
// daemon/hub_<httpPort>.json; SSH remote hubs write daemon/ls_<hash>.json with
// the same httpPort/httpsPort fields.
function readDaemonHub(root, httpPort) {
  const daemonDir = join(root, 'daemon');
  const parseValid = file => {
    try {
      const hub = JSON.parse(readFileSync(join(daemonDir, file), 'utf8'));
      if (hub?.httpPort === httpPort && isValidPort(hub.httpPort)) {
        return hub;
      }
    } catch {}
    return null;
  };
  const direct = parseValid('hub_' + httpPort + '.json');
  if (direct) return direct;
  let files;
  try {
    files = readdirSync(daemonDir).filter(name => /^ls_[0-9a-f]+\.json$/i.test(name)).sort();
  } catch {
    return null;
  }
  for (const name of files) {
    const hub = parseValid(name);
    if (hub) return hub;
  }
  return null;
}

function toOriginSet(value) {
  if (typeof value === 'string') return value ? new Set([value]) : null;
  if (!value || typeof value[Symbol.iterator] !== 'function') return null;
  const set = new Set([...value].filter(item => typeof item === 'string' && item));
  return set.size ? set : null;
}

export function createComposerOriginResolver(productRoots = [], env = process.env, now = Date.now) {
  let session = null;
  return async function composerOrigin() {
    const address = env.ANTIGRAVITY_LS_ADDRESS;
    const token = env.ANTIGRAVITY_CSRF_TOKEN;
    const match = /^(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(address || '');
    if (!match || +match[2] > 65535 || !token) {
      session = null;
      return null;
    }
    const httpPort = +match[2];
    for (const root of productRoots) {
      const hub = readDaemonHub(root, httpPort);
      if (!hub) continue;
      const origins = Object.freeze([
        new URL('http://127.0.0.1:' + hub.httpPort).origin,
        ...(isValidPort(hub.httpsPort) ? [new URL('https://127.0.0.1:' + hub.httpsPort).origin] : []),
      ]);
      const originKey = origins.join('|');
      if (
        !session ||
        session.address !== address ||
        session.token !== token ||
        session.originKey !== originKey ||
        session.pid !== hub.pid
      ) {
        session = { address, token, originKey, origins, pid: hub.pid, verified: false, retryAt: 0, delay: 4000 };
      }
      if (session.verified) return session.origins;
      if (now() < session.retryAt) return null;
      try {
        const res = await loopbackFetch(
          'http://' + match[1] + ':' + match[2] + '/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': token },
            body: '{}',
            redirect: 'error',
            signal: AbortSignal.timeout(3000),
          },
        );
        await res.body?.cancel();
        if (res.ok) {
          session.verified = true;
          return session.origins;
        }
      } catch {}
      session.retryAt = now() + session.delay;
      session.delay = Math.min(60_000, session.delay * 2);
      return null;
    }
    session = null;
    return null;
  };
}

export function startCdpInjector({
  productRoots = [],
  resolvePane,
  gitController,
  repoWatcher,
  currentVersion = '',
  checkVersion,
  updatePlugin,
  portFile = defaultPortFile(),
  composerOrigin: customComposerOrigin,
  owner = Date.now(),
  env = process.env,
  now = Date.now,
  onSuperseded = () => process.exit(0),
} = {}) {
  const sessionToken = randomBytes(16).toString('hex');
  const bundle = buildRuntimeBundle(owner, sessionToken, currentVersion);
  const composerOrigin = customComposerOrigin || createComposerOriginResolver(productRoots, env, now);

  const sockets = new Map(); // targetId -> entry
  const repoStateCache = new Map(); // repoRoot -> { state, json, at }
  let latestVersionInfo = { status: 'idle', currentVersion };
  let latestVersionJson = JSON.stringify(latestVersionInfo);
  let cachedPages = [];
  let lastListAt = 0;
  let lastErr = '';
  let stopped = false;
  let inflightTick = null;

  const logOnce = msg => {
    if (lastErr !== msg) {
      lastErr = msg;
      console.error('[agy-git-monitor]', msg);
    }
  };

  const retire = (entry, id) => {
    if (entry.closed) return;
    entry.closed = true;
    for (const cb of entry.pending.values()) cb(undefined);
    entry.pending.clear();
    try { entry.ws.close(); } catch {}
    if (sockets.get(id) === entry) sockets.delete(id);
  };

  const command = (entry, method, params) =>
    new Promise(resolve => {
      if (entry.ws.readyState !== 1) return resolve(undefined);
      const id = entry.nextId++;
      const timer = setTimeout(() => {
        entry.pending.delete(id);
        resolve(undefined);
      }, 3000);
      entry.pending.set(id, message => {
        clearTimeout(timer);
        resolve(message?.result);
      });
      try {
        entry.ws.send(JSON.stringify({ id, method, params }));
      } catch {
        clearTimeout(timer);
        entry.pending.delete(id);
        resolve(undefined);
      }
    });

  const evaluate = async (entry, contextUniqueId, expression) => {
    if (!contextUniqueId || contextUniqueId !== entry.contextUniqueId) return undefined;
    return (
      await command(entry, 'Runtime.evaluate', {
        uniqueContextId: contextUniqueId,
        expression,
        returnByValue: true,
      })
    )?.result?.value;
  };

  const getRepoState = async (repoRoot, force = false) => {
    const cached = repoStateCache.get(repoRoot);
    if (!force && cached && now() - cached.at < GIT_POLL_TTL_MS) {
      return cached;
    }
    const state = await gitController.readGitState(repoRoot);
    const json = JSON.stringify(state);
    const next = { state, json, at: now() };
    repoStateCache.set(repoRoot, next);
    return next;
  };

  const pushStateToPane = async (entry, paneKey, stateObj, jsonStr) => {
    const context = entry.contextUniqueId;
    if (!context || entry.closed || stopped) return false;
    const applied = await evaluate(
      entry,
      context,
      `globalThis.__agyGitMonitor?.apply(${JSON.stringify(paneKey)},${jsonStr},${owner})??false`,
    );
    if (applied === 'superseded') {
      await supersede();
      return false;
    }
    if (applied) {
      entry.lastPanePayloads.set(paneKey, jsonStr);
      return true;
    }
    entry.lastPanePayloads.delete(paneKey);
    return false;
  };

  const pushVersionToEntry = async entry => {
    const context = entry.contextUniqueId;
    if (!context || entry.closed || stopped) return false;
    if (entry.lastVersionJson === latestVersionJson) return true;
    const applied = await evaluate(
      entry,
      context,
      `globalThis.__agyGitMonitor?.applyVersion(${latestVersionJson},${owner})??false`,
    );
    if (applied === 'superseded') {
      await supersede();
      return false;
    }
    if (applied) {
      entry.lastVersionJson = latestVersionJson;
      return true;
    }
    return false;
  };

  const broadcastVersion = info => {
    if (!info || typeof info !== 'object') return;
    latestVersionInfo = info;
    latestVersionJson = JSON.stringify(info);
    for (const entry of sockets.values()) {
      void pushVersionToEntry(entry);
    }
  };

  const handlePageAction = async (entry, payload) => {
    const { reqId, action, paneKey, branch, mode, version } = payload || {};
    if (!reqId) return;
    const context = entry.contextUniqueId;
    const reply = async result => {
      if (stopped || entry.closed || context !== entry.contextUniqueId) return;
      await evaluate(
        entry,
        context,
        `globalThis.__agyGitMonitor?.resolveAction(${JSON.stringify(reqId)},${JSON.stringify(result)},${owner})??false`,
      );
    };

    try {
      if (action === 'checkUpdate') {
        if (typeof checkVersion !== 'function') {
          await reply({ status: 'error', currentVersion, reason: 'unavailable' });
          return;
        }
        const info = await checkVersion(mode === 'auto' ? 'auto' : 'manual');
        if (info?.status === 'update' || info?.status === 'current') broadcastVersion(info);
        await reply(info);
        return;
      }
      if (action === 'applyUpdate') {
        if (typeof updatePlugin !== 'function') {
          await reply({ status: 'error', reason: 'unavailable' });
          return;
        }
        const res = await updatePlugin(version);
        if (res?.status === 'updated') {
          broadcastVersion({
            status: 'updated',
            currentVersion,
            latestVersion: res.version || version || '',
          });
        }
        await reply(res);
        return;
      }

      if (!paneKey) return;
      const paneInfo = entry.paneRepos.get(paneKey);
      if (!paneInfo?.repo?.repoRoot) {
        await reply({ ok: false, error: 'No Git repository associated with this pane.' });
        return;
      }
      const repoRoot = paneInfo.repo.repoRoot;
      if (action === 'refresh') {
        const fresh = await getRepoState(repoRoot, true);
        await reply({ ok: true, state: fresh.state });
        void pushRepoStateEverywhere(repoRoot, fresh);
        return;
      }
      if (action === 'switch') {
        const result = await gitController.switchBranch(repoRoot, branch);
        if (result.state) {
          const fresh = { state: result.state, json: JSON.stringify(result.state), at: now() };
          repoStateCache.set(repoRoot, fresh);
          await reply(result);
          void pushRepoStateEverywhere(repoRoot, fresh);
          return;
        }
        await reply(result);
        return;
      }
      await reply({ ok: false, error: 'Unsupported action.' });
    } catch (err) {
      await reply({ ok: false, error: err?.message || 'Unexpected Git error.' });
    }
  };

  const pushRepoStateEverywhere = async (repoRoot, cachedEntry) => {
    if (stopped) return;
    let fresh = cachedEntry;
    if (!fresh) {
      try {
        fresh = await getRepoState(repoRoot, true);
      } catch {
        return;
      }
    }
    for (const entry of sockets.values()) {
      if (entry.closed || !entry.contextUniqueId) continue;
      for (const [paneKey, paneInfo] of entry.paneRepos) {
        if (paneInfo?.repo?.repoRoot === repoRoot) {
          if (entry.lastPanePayloads.get(paneKey) !== fresh.json) {
            await pushStateToPane(entry, paneKey, fresh.state, fresh.json);
          }
        }
      }
    }
  };

  const connect = async target => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const entry = {
      ws,
      pending: new Map(),
      nextId: 1,
      origin: new URL(target.url).origin,
      debuggerUrl: target.webSocketDebuggerUrl,
      frameId: null,
      contextId: null,
      contextUniqueId: null,
      lastPanePayloads: new Map(),
      paneRepos: new Map(),
      lastVersionJson: '',
      closed: false,
    };

    await new Promise((resolve, reject) => {
      const fail = msg => {
        clearTimeout(timer);
        retire(entry, target.id);
        reject(new Error(msg));
      };
      const timer = setTimeout(() => fail('ws timeout'), 3000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => fail('ws error');
    });

    if (stopped) {
      retire(entry, target.id);
      throw new Error('injector stopped');
    }

    ws.onmessage = event => {
      try {
        const message = JSON.parse(event.data);
        if (message.method === 'Runtime.executionContextCreated') {
          const ctx = message.params.context;
          if (ctx.auxData?.isDefault && ctx.auxData.frameId === entry.frameId) {
            if (ctx.origin === entry.origin) {
              entry.contextUniqueId = ctx.uniqueId;
              entry.contextId = ctx.id;
            } else {
              entry.contextUniqueId = null;
              entry.contextId = null;
            }
            entry.lastPanePayloads.clear();
            entry.paneRepos.clear();
            entry.lastVersionJson = '';
          }
        } else if (
          message.method === 'Runtime.executionContextsCleared' ||
          (message.method === 'Runtime.executionContextDestroyed' &&
            message.params.executionContextUniqueId === entry.contextUniqueId)
        ) {
          entry.contextUniqueId = null;
          entry.contextId = null;
        } else if (
          message.method === 'Runtime.bindingCalled' &&
          message.params?.name === BINDING_NAME &&
          message.params.executionContextId === entry.contextId
        ) {
          let payload = null;
          try {
            payload = JSON.parse(message.params.payload);
          } catch {}
          if (payload && payload.token === sessionToken) {
            void handlePageAction(entry, payload);
          }
        }

        const cb = entry.pending.get(message.id);
        if (cb) {
          entry.pending.delete(message.id);
          cb(message);
        }
      } catch {}
    };
    ws.onerror = ws.onclose = () => retire(entry, target.id);
    sockets.set(target.id, entry);

    const tree = await command(entry, 'Page.getFrameTree', {});
    entry.frameId = tree?.frameTree?.frame?.id;
    if (!entry.frameId || !(await command(entry, 'Runtime.enable', {}))) {
      retire(entry, target.id);
      throw new Error('could not identify composer document');
    }
    await command(entry, 'Runtime.addBinding', { name: BINDING_NAME });
    return entry;
  };

  const listPages = async () => {
    if (lastListAt && now() - lastListAt < 4000) return cachedPages;
    let port;
    try {
      port = readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
    } catch {
      logOnce('DevToolsActivePort not found');
      return [];
    }
    try {
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        throw new Error('invalid CDP port');
      }
      const response = await loopbackFetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(3000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const targets = await response.json();
      if (!Array.isArray(targets)) throw new Error('invalid CDP target list');
      const allowed = toOriginSet(await composerOrigin());
      const wsOrigin = new URL('ws://127.0.0.1:' + Number(port)).origin;
      cachedPages = targets.filter(t => {
        if (
          !allowed ||
          t?.type !== 'page' ||
          typeof t.id !== 'string' ||
          !t.id ||
          !URL.canParse(t.url) ||
          !allowed.has(new URL(t.url).origin) ||
          !URL.canParse(t.webSocketDebuggerUrl)
        ) {
          return false;
        }
        const ws = new URL(t.webSocketDebuggerUrl);
        return (
          ws.origin === wsOrigin &&
          ws.pathname === '/devtools/page/' + t.id &&
          !ws.username &&
          !ws.password &&
          !ws.search &&
          !ws.hash
        );
      });
      if (allowed && cachedPages.length > 0) lastListAt = now();
      if (!allowed) logOnce('composer origin not verified for this host session');
      const targetsById = new Map(cachedPages.map(t => [t.id, t]));
      for (const [id, entry] of sockets) {
        const target = targetsById.get(id);
        if (
          target?.webSocketDebuggerUrl !== entry.debuggerUrl ||
          !allowed?.has(entry.origin) ||
          (target && new URL(target.url).origin !== entry.origin)
        ) {
          retire(entry, id);
        }
      }
      return cachedPages;
    } catch (err) {
      logOnce('CDP list failed: ' + err.message);
      return [];
    }
  };

  const autoCheckTimer =
    typeof checkVersion === 'function'
      ? setTimeout(() => {
          if (stopped) return;
          void checkVersion('auto').then(info => {
            if (!stopped && (info?.status === 'update' || info?.status === 'current')) {
              broadcastVersion(info);
            }
          });
        }, 5000)
      : null;
  autoCheckTimer?.unref?.();

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (autoCheckTimer) clearTimeout(autoCheckTimer);
    clearInterval(timer);
    repoWatcher?.stop?.();
    await Promise.all(
      [...sockets].map(async ([id, entry]) => {
        try {
          await evaluate(
            entry,
            entry.contextUniqueId,
            `globalThis.__agyGitMonitor?.owner===${owner}&&globalThis.__agyGitMonitor.dispose()`,
          );
        } finally {
          retire(entry, id);
        }
      }),
    );
  };

  const supersede = async () => {
    await stop();
    onSuperseded();
  };

  const runTick = async () => {
    const activeRepos = [];
    const pages = await listPages();
    for (const target of pages) {
      if (stopped) break;
      try {
        const entry = sockets.get(target.id) || (await connect(target));
        const context = entry.contextUniqueId;
        if (!context) continue;
        const run = expr => evaluate(entry, context, expr);
        let state = await run(`globalThis.__agyGitMonitor?.readState(${owner})??null`);
        if (state === undefined || stopped) continue;
        if (state === 'superseded') return await supersede();
        if (state?.owner !== owner || state.hash !== bundle.hash) {
          const installed = await run(bundle.code);
          if (installed === 'superseded') return await supersede();
          if (!installed || stopped) continue;
          entry.lastPanePayloads.clear();
          entry.paneRepos.clear();
          entry.lastVersionJson = '';
          state = await run(`globalThis.__agyGitMonitor?.readState(${owner})??null`);
        }
        if (state === 'superseded') return await supersede();
        if (state?.owner !== owner || !Array.isArray(state.panes)) continue;
        await pushVersionToEntry(entry);

        const activePaneKeys = new Set(state.panes.map(p => p.key));
        for (const key of entry.lastPanePayloads.keys()) {
          if (!activePaneKeys.has(key)) entry.lastPanePayloads.delete(key);
        }
        for (const key of entry.paneRepos.keys()) {
          if (!activePaneKeys.has(key)) entry.paneRepos.delete(key);
        }

        for (const pane of state.panes) {
          if (stopped || entry.closed || context !== entry.contextUniqueId) break;
          const repo = await resolvePane({
            conversationId: pane.conversationId,
            workspaceUri: pane.workspaceUri,
            projectId: pane.projectId,
          });
          entry.paneRepos.set(pane.key, { repo, conversationId: pane.conversationId });
          if (!repo?.repoRoot) {
            const hiddenJson = '{"isGit":false}';
            if (entry.lastPanePayloads.get(pane.key) !== hiddenJson || !pane.loaded) {
              await pushStateToPane(entry, pane.key, { isGit: false }, hiddenJson);
            }
            continue;
          }
          activeRepos.push(repo);
          const gitSnapshot = await getRepoState(repo.repoRoot, false);
          if (entry.lastPanePayloads.get(pane.key) !== gitSnapshot.json || !pane.loaded) {
            await pushStateToPane(entry, pane.key, gitSnapshot.state, gitSnapshot.json);
          }
        }
        lastErr = '';
      } catch (err) {
        if (stopped) return;
        const entry = sockets.get(target.id);
        if (entry) retire(entry, target.id);
        logOnce('page ' + target.id + ': ' + err.message);
      }
    }
    if (!stopped) {
      repoWatcher?.sync?.(activeRepos);
    }
  };

  const tick = () => {
    if (stopped) return Promise.resolve();
    if (inflightTick) return inflightTick;
    inflightTick = runTick().finally(() => {
      inflightTick = null;
    });
    return inflightTick;
  };

  const notifyRepoChanged = repoRoot => {
    if (stopped || !repoRoot) return;
    repoStateCache.delete(repoRoot);
    void pushRepoStateEverywhere(repoRoot);
  };

  const timer = setInterval(() => void tick(), TICK_INTERVAL_MS);
  void tick();
  console.log('[agy-git-monitor] injector started, port file:', portFile);

  return {
    tick,
    stop,
    notifyRepoChanged,
  };
}
