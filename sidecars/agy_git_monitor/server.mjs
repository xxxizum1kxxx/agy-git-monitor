import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCdpInjector } from './cdp_injector.mjs';
import { createGitController, createRepoWatcher } from './git_service.mjs';
import { startLsWatchdog } from './ls_watchdog.mjs';
import { startSelfReloadWatcher } from './reload.mjs';
import { CURRENT_VERSION, createVersionChecker } from './version_check.mjs';
import { createPluginUpdater } from './version_update.mjs';
import { createWorkspaceResolver } from './workspace_resolver.mjs';

export function resolveProductRoots(dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) {
  if (dataDir) {
    const root = resolve(dataDir);
    for (let dir = root; dir !== dirname(dir); dir = dirname(dir)) {
      if (basename(dir) === 'sidecar_data') return [dirname(dir)];
    }
    return [root];
  }
  return ['antigravity', 'antigravity-ide', 'antigravity-cli'].map(product => join(homedir(), '.gemini', product));
}

export function installEpipeGuard(proc = process) {
  const isEpipe = err => err?.code === 'EPIPE';
  for (const stream of [proc.stdout, proc.stderr]) {
    stream?.on?.('error', err => {
      if (!isEpipe(err)) throw err;
    });
  }
  const fatal = err => {
    if (isEpipe(err)) return;
    try {
      console.error('[agy-git-monitor] fatal:', err);
    } catch {}
    proc.exit(1);
  };
  proc.on('uncaughtException', fatal);
  proc.on('unhandledRejection', fatal);
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  installEpipeGuard();

  const sidecarDirectory = dirname(fileURLToPath(import.meta.url));
  const checkVersion = createVersionChecker({ currentVersion: CURRENT_VERSION });
  const updatePlugin = createPluginUpdater({ sidecarDirectory, checkVersion });

  const gitController = createGitController();
  const workspaceResolver = createWorkspaceResolver({
    resolveRepo: gitController.resolveGitRepo,
  });

  let injector = null;
  const repoWatcher = createRepoWatcher(repoRoot => {
    injector?.notifyRepoChanged(repoRoot);
  });

  injector = startCdpInjector({
    productRoots: resolveProductRoots(),
    resolvePane: workspaceResolver.resolvePane,
    gitController,
    repoWatcher,
    currentVersion: CURRENT_VERSION,
    checkVersion,
    updatePlugin,
  });

  let stopping = false;
  const shutdown = async reason => {
    if (stopping) return;
    stopping = true;
    stopLsWatchdog();
    stopReloadWatcher();
    console.log('[agy-git-monitor] stopping:', reason);
    try {
      await injector.stop();
    } finally {
      process.exit(0);
    }
  };

  const stopReloadWatcher = startSelfReloadWatcher(dirname(fileURLToPath(import.meta.url)), () => {
    void shutdown('plugin files changed');
  });
  const stopLsWatchdog = startLsWatchdog(process.env.ANTIGRAVITY_LS_ADDRESS, shutdown);

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => void shutdown(signal));
  }
}
