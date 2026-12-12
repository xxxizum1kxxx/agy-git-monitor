import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createComposerOriginResolver, startCdpInjector } from '../sidecars/agy_git_monitor/cdp_injector.mjs';
import { buildRuntimeBundle } from '../sidecars/agy_git_monitor/composer_ui.mjs';

function makeTempProductRoot(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-git-monitor-cdp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'daemon'), { recursive: true });
  return dir;
}

describe('cdp_injector', () => {
  it('verifies local LS credential, caches verified HTTP+HTTPS origins, backs off on failure, and rejects non-loopback addresses', async t => {
    const dir = makeTempProductRoot(t);
    writeFileSync(
      join(dir, 'daemon', 'hub_5352.json'),
      JSON.stringify({ pid: 1001, httpPort: 5352, httpsPort: 5351, csrfToken: 'hub-only' }),
    );

    const env = { ANTIGRAVITY_LS_ADDRESS: 'localhost:5352', ANTIGRAVITY_CSRF_TOKEN: 'sidecar-token' };
    let now = 10_000;
    let calls = 0;
    let accepted = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      calls++;
      assert.equal(url, 'http://localhost:5352/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary');
      assert.equal(opts.headers['x-codeium-csrf-token'], 'sidecar-token');
      return new Response(null, { status: accepted ? 200 : 403 });
    };

    try {
      const resolveOrigin = createComposerOriginResolver([dir], env, () => now);
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 1);

      // Exponential backoff (4000ms initial)
      now += 3999;
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 1);

      now += 1;
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 2);

      // Second backoff (8000ms)
      accepted = true;
      now += 7999;
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 2);

      now += 1;
      assert.deepEqual(await resolveOrigin(), ['http://127.0.0.1:5352', 'https://127.0.0.1:5351']);
      assert.equal(calls, 3);

      // Cached after verification
      now += 60_000;
      assert.deepEqual(await resolveOrigin(), ['http://127.0.0.1:5352', 'https://127.0.0.1:5351']);
      assert.equal(calls, 3);

      // Address change invalidates verified cache
      env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:5352';
      accepted = false;
      globalThis.fetch = async () => {
        calls++;
        return new Response(null, { status: 403 });
      };
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 4);

      // Rejects non-loopback host
      env.ANTIGRAVITY_LS_ADDRESS = 'example.invalid:5352';
      assert.equal(await resolveOrigin(), null);
      assert.equal(calls, 4);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('supports HTTP-only daemon/hub_<port>.json without httpsPort and SSH daemon/ls_<hash>.json fallback', async t => {
    const dir = makeTempProductRoot(t);
    writeFileSync(
      join(dir, 'daemon', 'hub_5433.json'),
      JSON.stringify({ pid: 2002, httpPort: 5433, csrfToken: 'http-only' }),
    );
    writeFileSync(
      join(dir, 'daemon', 'ls_deadbeef01.json'),
      JSON.stringify({ pid: 3003, httpPort: 39077, httpsPort: 37887, csrfToken: 'ssh-only' }),
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) =>
      new Response(null, { status: opts.headers['x-codeium-csrf-token'] === 'sidecar-token' ? 200 : 403 });

    try {
      const resolveHttpOnly = createComposerOriginResolver(
        [dir],
        { ANTIGRAVITY_LS_ADDRESS: 'localhost:5433', ANTIGRAVITY_CSRF_TOKEN: 'sidecar-token' },
      );
      assert.deepEqual(await resolveHttpOnly(), ['http://127.0.0.1:5433']);

      const resolveSsh = createComposerOriginResolver(
        [dir],
        { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:39077', ANTIGRAVITY_CSRF_TOKEN: 'sidecar-token' },
      );
      assert.deepEqual(await resolveSsh(), ['http://127.0.0.1:39077', 'https://127.0.0.1:37887']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('matches Desktop 2.40+ HTTP hub windows, isolates other loopback ports, injects UI, and retires stale sockets on origin change', async t => {
    const dir = makeTempProductRoot(t);
    writeFileSync(
      join(dir, 'daemon', 'hub_5432.json'),
      JSON.stringify({ pid: 2001, httpPort: 5432, httpsPort: 5431, csrfToken: 'hub-only' }),
    );
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, '12347\n');

    const env = { ANTIGRAVITY_LS_ADDRESS: 'localhost:5432', ANTIGRAVITY_CSRF_TOKEN: 'sidecar-token' };
    const owner = 1_700_000_000_000;
    const { hash } = buildRuntimeBundle(owner, 'ignored-for-hash', '0.1.1');
    const convId = '54d7d591-15a7-4d8c-93e4-ba1f669bb65d';
    const fakeRepo = {
      repoRoot: '/tmp/repo-240',
      repoName: 'repo-240',
      gitDir: '/tmp/repo-240/.git',
      gitCommonDir: '/tmp/repo-240/.git',
    };
    const fakeState = {
      isGit: true,
      repoRoot: '/tmp/repo-240',
      repoName: 'repo-240',
      branch: 'main',
      detached: false,
      unborn: false,
      shortSha: 'abc1234',
      dirty: false,
      changedCount: 0,
      branches: [{ name: 'main', current: true, shortSha: 'abc1234', relativeDate: '1m' }],
    };

    let clock = 50_000;
    const connectedIds = [];
    const closedIds = [];
    const pushedPayloads = [];
    let injections = 0;
    let installed = false;
    let paneLoaded = false;

    let currentTargets = [
      {
        id: 'http-hub',
        type: 'page',
        url: 'http://127.0.0.1:5432/c/' + convId,
        webSocketDebuggerUrl: 'ws://127.0.0.1:12347/devtools/page/http-hub',
      },
      {
        id: 'other-http',
        type: 'page',
        url: 'http://127.0.0.1:7777/',
        webSocketDebuggerUrl: 'ws://127.0.0.1:12347/devtools/page/other-http',
      },
      {
        id: 'other-https',
        type: 'page',
        url: 'https://127.0.0.1:7777/',
        webSocketDebuggerUrl: 'ws://127.0.0.1:12347/devtools/page/other-https',
      },
    ];

    const originals = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket };
    class FakeSocket {
      constructor(url) {
        this.id = new URL(url).pathname.split('/').at(-1);
        connectedIds.push(this.id);
        this.readyState = 0;
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
      send(raw) {
        const { id, method, params: { expression } = {} } = JSON.parse(raw);
        if (method === 'Page.getFrameTree') {
          this.onmessage({ data: JSON.stringify({ id, result: { frameTree: { frame: { id: 'f1' } } } }) });
        } else if (method === 'Runtime.enable') {
          const target = currentTargets.find(item => item.id === this.id);
          const origin = target ? new URL(target.url).origin : 'http://127.0.0.1:5432';
          this.onmessage({
            data: JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: {
                context: {
                  id: 1,
                  origin,
                  uniqueId: 'ctx-' + this.id,
                  auxData: { isDefault: true, frameId: 'f1' },
                },
              },
            }),
          });
          this.onmessage({ data: JSON.stringify({ id, result: {} }) });
        } else if (method === 'Runtime.evaluate') {
          let value = null;
          if (expression.includes('installGitMonitorRuntime(')) {
            injections++;
            installed = true;
            value = true;
          } else if (expression.includes('.readState(')) {
            value = installed
              ? {
                  owner,
                  hash,
                  path: '/c/' + convId,
                  panes: [{ key: 'pane-1', conversationId: convId, workspaceUri: '', projectId: '', loaded: paneLoaded }],
                }
              : null;
          } else if (expression.includes('.applyVersion(')) {
            value = true;
          } else if (expression.includes('.apply(')) {
            paneLoaded = true;
            pushedPayloads.push(expression);
            value = true;
          } else if (expression.includes('.dispose()')) {
            value = true;
          }
          queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, result: { result: { value } } }) }));
        } else {
          this.onmessage({ data: JSON.stringify({ id, result: {} }) });
        }
      }
      close() {
        if (this.readyState !== 3) {
          this.readyState = 3;
          closedIds.push(this.id);
          queueMicrotask(() => this.onclose?.());
        }
      }
    }

    globalThis.WebSocket = FakeSocket;
    globalThis.fetch = async (url, opts) => {
      if (url.endsWith('/RetrieveUserQuotaSummary')) {
        return new Response(null, { status: opts.headers['x-codeium-csrf-token'] === 'sidecar-token' ? 200 : 403 });
      }
      return {
        ok: true,
        json: async () => currentTargets,
      };
    };

    let injector;
    try {
      injector = startCdpInjector({
        productRoots: [dir],
        resolvePane: async () => fakeRepo,
        gitController: { readGitState: async () => fakeState },
        repoWatcher: { sync() {}, stop() {} },
        currentVersion: '0.1.1',
        portFile,
        owner,
        env,
        now: () => clock,
      });

      await injector.tick();
      assert.deepEqual(connectedIds, ['http-hub']);
      assert.equal(injections, 1);
      assert.equal(pushedPayloads.length, 1);
      assert.match(pushedPayloads[0], /"branch":"main"/);

      // If the same target ID switches origin from HTTP to HTTPS (same session), retire old socket and reconnect cleanly.
      clock += 5000;
      currentTargets = [
        {
          id: 'http-hub',
          type: 'page',
          url: 'https://127.0.0.1:5431/c/' + convId,
          webSocketDebuggerUrl: 'ws://127.0.0.1:12347/devtools/page/http-hub',
        },
      ];
      await injector.tick();
      assert.deepEqual(closedIds, ['http-hub']);
      assert.deepEqual(connectedIds, ['http-hub', 'http-hub']);
    } finally {
      await injector?.stop();
      globalThis.fetch = originals.fetch;
      globalThis.WebSocket = originals.WebSocket;
    }
  });

  it('remains compatible with legacy HTTPS hub windows and single-string custom composerOrigin resolvers', async t => {
    const dir = makeTempProductRoot(t);
    const portFile = join(dir, 'DevToolsActivePort');
    writeFileSync(portFile, '12348\n');

    const owner = 1_700_000_000_001;
    const { hash } = buildRuntimeBundle(owner, 'ignored', '0.1.1');
    const connectedIds = [];
    let installed = false;

    const originals = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket };
    class FakeSocket {
      constructor(url) {
        this.id = new URL(url).pathname.split('/').at(-1);
        connectedIds.push(this.id);
        this.readyState = 0;
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
      send(raw) {
        const { id, method, params: { expression } = {} } = JSON.parse(raw);
        if (method === 'Page.getFrameTree') {
          this.onmessage({ data: JSON.stringify({ id, result: { frameTree: { frame: { id: 'f1' } } } }) });
        } else if (method === 'Runtime.enable') {
          this.onmessage({
            data: JSON.stringify({
              method: 'Runtime.executionContextCreated',
              params: {
                context: {
                  id: 1,
                  origin: 'https://127.0.0.1:5431',
                  uniqueId: 'ctx-https',
                  auxData: { isDefault: true, frameId: 'f1' },
                },
              },
            }),
          });
          this.onmessage({ data: JSON.stringify({ id, result: {} }) });
        } else if (method === 'Runtime.evaluate') {
          let value = null;
          if (expression.includes('installGitMonitorRuntime(')) {
            installed = true;
            value = true;
          } else if (expression.includes('.readState(')) {
            value = installed ? { owner, hash, path: '/', panes: [] } : null;
          } else if (expression.includes('.applyVersion(') || expression.includes('.dispose()')) {
            value = true;
          }
          queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, result: { result: { value } } }) }));
        } else {
          this.onmessage({ data: JSON.stringify({ id, result: {} }) });
        }
      }
      close() {
        if (this.readyState !== 3) {
          this.readyState = 3;
          queueMicrotask(() => this.onclose?.());
        }
      }
    }

    globalThis.WebSocket = FakeSocket;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => [
        {
          id: 'https-hub',
          type: 'page',
          url: 'https://127.0.0.1:5431/',
          webSocketDebuggerUrl: 'ws://127.0.0.1:12348/devtools/page/https-hub',
        },
      ],
    });

    let injector;
    try {
      injector = startCdpInjector({
        composerOrigin: async () => 'https://127.0.0.1:5431',
        resolvePane: async () => null,
        gitController: { readGitState: async () => ({ isGit: false }) },
        repoWatcher: { sync() {}, stop() {} },
        currentVersion: '0.1.1',
        portFile,
        owner,
      });

      await injector.tick();
      assert.deepEqual(connectedIds, ['https-hub']);
    } finally {
      await injector?.stop();
      globalThis.fetch = originals.fetch;
      globalThis.WebSocket = originals.WebSocket;
    }
  });
});
