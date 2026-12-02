import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, relative, resolve, win32 } from 'node:path';
import { downloadArchive, readRuntimeArchive, ROOT_FILES, SIDECAR_PATH, UpdateError } from './update_archive.mjs';
import { compareVersions, parseVersion, REPO } from './version_check.mjs';

const PLUGIN_NAME = 'agy-git-monitor';
const MARKER_NAME = '.update-in-progress';
const SIDECAR_MANIFEST = SIDECAR_PATH + '/sidecar.json';
const REQUIRED_FILES = [
  'plugin.json',
  'logo.svg',
  SIDECAR_MANIFEST,
  ...[
    'server.mjs',
    'reload.mjs',
    'ls_watchdog.mjs',
    'loopback_fetch.mjs',
    'git_service.mjs',
    'workspace_resolver.mjs',
    'cdp_injector.mjs',
    'composer_ui.mjs',
    'version_check.mjs',
    'version_update.mjs',
    'update_archive.mjs',
  ].map(name => SIDECAR_PATH + '/' + name),
];
const MANAGED_PATHS = [...ROOT_FILES.filter(path => path !== 'plugin.json'), SIDECAR_PATH, 'plugin.json'];
const FILE_ERROR_REASONS = { EACCES: 'permission', EBUSY: 'locked', ETXTBSY: 'locked' };

class InstallError extends UpdateError {
  constructor(error, path, { restored = false, recovery = false } = {}) {
    const code = typeof error?.code === 'string' && /^E[A-Z0-9_]{1,31}$/.test(error.code) ? error.code : undefined;
    const reason = error instanceof UpdateError ? error.reason : FILE_ERROR_REASONS[code] || 'install';
    super(recovery ? 'recovery' : reason);
    this.diagnostics = { ...(code && { code }), ...(path && { path }), ...(restored && { restored }) };
  }
}

async function info(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function installedRoot(sidecarDirectory, pluginsDirectory) {
  const root = resolve(sidecarDirectory, '../..');
  if (relative(root, join(pluginsDirectory, PLUGIN_NAME)) || relative(sidecarDirectory, join(root, SIDECAR_PATH))) {
    throw new UpdateError('notInstalled');
  }
  for (const path of [root, join(root, 'sidecars'), sidecarDirectory]) {
    if (!(await info(path))?.isDirectory()) throw new UpdateError('notInstalled');
  }
  // Never overwrite a Git development checkout.
  const canonical = await realpath(root);
  for (let path = canonical; ; path = dirname(path)) {
    if (await info(join(path, '.git'))) throw new UpdateError('notInstalled');
    if (path === dirname(path)) break;
  }
  return canonical;
}

async function diskManifest(root, path) {
  const fullPath = join(root, path);
  if (!(await info(fullPath))?.isFile()) throw new UpdateError('notInstalled');
  try {
    return JSON.parse(await readFile(fullPath, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 'ENOENT') throw new UpdateError('notInstalled');
    throw new InstallError(error, path);
  }
}

function prepareRelease(files, version, installedSidecar) {
  if (REQUIRED_FILES.some(path => !files.get(path)?.length)) throw new UpdateError('incomplete');
  let manifest;
  let sidecar;
  try {
    manifest = JSON.parse(files.get('plugin.json'));
    sidecar = JSON.parse(files.get(SIDECAR_MANIFEST));
  } catch {
    throw new UpdateError('incomplete');
  }
  if (manifest?.name !== PLUGIN_NAME || parseVersion(manifest.version)?.version !== version) {
    throw new UpdateError('version');
  }
  if (
    sidecar?.command !== 'node' ||
    sidecar.args?.[0] !== 'server.mjs' ||
    !Array.isArray(sidecar.args) ||
    !sidecar.args.every(arg => typeof arg === 'string') ||
    sidecar.restart_policy !== 'always'
  ) {
    throw new UpdateError('incomplete');
  }
  // Verify every static relative import resolves inside the extracted archive.
  for (const [path, bytes] of files) {
    if (!/\.[cm]?js$/.test(path)) continue;
    const imports = /^[ \t]*(?:(?:import|export)[^\r\n]*?\bfrom[ \t]*|import[ \t]*)['"](\.{1,2}\/[^'"\r\n]+)['"]/gm;
    for (const [, target] of bytes.toString('utf8').matchAll(imports)) {
      if (!files.get(posix.normalize(posix.join(posix.dirname(path), target)))?.length) {
        throw new UpdateError('incomplete');
      }
    }
  }
  // Preserve explicit Windows node.exe launcher overrides if present.
  const { command } = installedSidecar || {};
  if (typeof command === 'string' && win32.isAbsolute(command)) {
    const executable = win32.basename(command).toLowerCase();
    if (executable === 'node.exe' && win32.parse(command).root.length > 1) {
      sidecar.command = command;
      files.set(SIDECAR_MANIFEST, Buffer.from(JSON.stringify(sidecar, null, 2) + '\n'));
    }
  }
}

async function replaceRuntime(root, stage, backup, currentVersion, move) {
  await mkdir(backup);
  const marker = join(root, MARKER_NAME);
  try {
    await writeFile(marker, `Updating ${PLUGIN_NAME}\n`, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new UpdateError('busy');
    throw new InstallError(error, MARKER_NAME);
  }
  const changes = [];
  let activePath = 'plugin.json';
  async function moveTracked(from, to) {
    await move(from, to);
    changes.push({ path: activePath, from, to });
  }
  try {
    const local = await diskManifest(root, 'plugin.json');
    if (parseVersion(local?.version)?.version !== currentVersion) throw new UpdateError('releaseChanged');
    activePath = SIDECAR_PATH;
    if (!(await info(join(root, 'sidecars')))?.isDirectory() || !(await info(join(root, SIDECAR_PATH)))?.isDirectory()) {
      throw new UpdateError('notInstalled');
    }
    for (const path of MANAGED_PATHS) {
      activePath = path;
      const incoming = join(stage, path);
      if (!(await info(incoming))) continue;
      const live = join(root, path);
      const saved = join(backup, basename(path));
      const existing = await info(live);
      if (existing) {
        if (path === SIDECAR_PATH ? !existing.isDirectory() : !existing.isFile()) {
          throw new UpdateError('pathConflict');
        }
        try {
          await moveTracked(live, saved);
        } catch (error) {
          if (path !== SIDECAR_PATH || process.platform !== 'win32' || FILE_ERROR_REASONS[error.code] !== 'locked') {
            throw error;
          }
          await mkdir(saved);
          for (const name of await readdir(live)) await moveTracked(join(live, name), join(saved, name));
          for (const name of await readdir(incoming)) await moveTracked(join(incoming, name), join(live, name));
          continue;
        }
      }
      await moveTracked(incoming, live);
    }
    activePath = MARKER_NAME;
    await unlink(marker);
  } catch (error) {
    const failedPath = activePath;
    const restored = changes.length > 0;
    try {
      for (const { path, from, to } of changes.reverse()) {
        activePath = path;
        await move(to, from);
      }
      activePath = MARKER_NAME;
      await unlink(marker);
    } catch (rollbackError) {
      throw new InstallError(rollbackError, activePath, { recovery: true });
    }
    throw new InstallError(error, failedPath, { restored });
  }
}

export function createPluginUpdater({
  sidecarDirectory,
  checkVersion,
  repo = REPO,
  pluginsDirectory = process.env.AGY_GIT_MONITOR_PLUGINS_DIR || join(homedir(), '.gemini', 'config', 'plugins'),
  downloadOptions,
  move = rename,
}) {
  let busy = false;
  const failure = (reason, step, details) => ({ status: 'error', reason, diagnostics: { step, ...details } });

  return async function update(expectedVersion) {
    if (busy) return failure('busy', 'start');
    busy = true;
    let work;
    let stagedFile;
    let keepBackup = false;
    let step = 'start';
    try {
      if (!parseVersion(expectedVersion)) throw new UpdateError('releaseChanged');
      step = 'inspect';
      const root = await installedRoot(sidecarDirectory, pluginsDirectory);
      if (await info(join(root, MARKER_NAME))) throw new UpdateError('busy');
      const local = await diskManifest(root, 'plugin.json');
      const current = parseVersion(local?.version)?.version;
      if (!current || local.name !== PLUGIN_NAME) throw new UpdateError('notInstalled');
      const installedSidecar = await diskManifest(root, SIDECAR_MANIFEST);

      step = 'verify-release';
      const release = await checkVersion('manual', { fresh: true });
      if (release?.reason === 'rateLimit') return { ...failure('rateLimit', step), retryAt: release.retryAt };
      if (release?.status === 'error') throw new UpdateError(release.reason === 'timeout' ? 'timeout' : 'releaseCheck');
      const target = parseVersion(release?.releaseTag);
      if (
        !target ||
        target.pre.length ||
        target.version !== release.latestVersion ||
        target.version !== expectedVersion ||
        compareVersions(target.version, current) !== 1 ||
        release.status !== 'update'
      ) {
        throw new UpdateError('releaseChanged');
      }

      step = 'download';
      const url = `https://api.github.com/repos/${repo}/tarball/${encodeURIComponent(release.releaseTag)}`;
      const archive = await downloadArchive(url, downloadOptions);

      step = 'validate-archive';
      const files = await readRuntimeArchive(archive);
      prepareRelease(files, target.version, installedSidecar);

      step = 'stage';
      work = await mkdtemp(join(dirname(root), '.agy-git-monitor-update-'));
      const stage = join(work, 'next');
      for (const [path, bytes] of files) {
        stagedFile = path;
        const destination = join(stage, path);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, bytes, { flag: 'wx' });
      }

      step = 'replace';
      await replaceRuntime(root, stage, join(work, 'previous'), current, move);
      return { status: 'updated', version: target.version };
    } catch (error) {
      const failureError =
        error instanceof UpdateError ? error : new InstallError(error, step === 'stage' ? stagedFile : undefined);
      keepBackup = failureError.reason === 'recovery';
      return failure(failureError.reason, keepBackup ? 'rollback' : step, failureError.diagnostics);
    } finally {
      if (work && !keepBackup) await rm(work, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
      busy = false;
    }
  };
}
