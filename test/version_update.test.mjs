import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createPluginUpdater } from '../sidecars/agy_git_monitor/version_update.mjs';
import { buildUstarArchive } from './update_archive.test.mjs';

const RUNTIME_FILES = [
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
];

function seedInstalledPlugin(pluginsDir, version = '0.1.0') {
  const root = join(pluginsDir, 'agy-git-monitor');
  const sidecarDir = join(root, 'sidecars', 'agy_git_monitor');
  mkdirSync(sidecarDir, { recursive: true });
  writeFileSync(join(root, 'plugin.json'), JSON.stringify({ name: 'agy-git-monitor', version }));
  writeFileSync(join(root, 'logo.svg'), '<svg/>');
  writeFileSync(
    join(sidecarDir, 'sidecar.json'),
    JSON.stringify({ command: 'node', args: ['server.mjs'], restart_policy: 'always' }),
  );
  for (const file of RUNTIME_FILES) {
    writeFileSync(join(sidecarDir, file), `// v${version}\nexport const v = ${JSON.stringify(version)};\n`);
  }
  return { root, sidecarDir };
}

function makeReleaseArchive(version = '0.2.0') {
  const prefix = `xxxizum1kxxx-agy-git-monitor-deadbeef/`;
  const entries = [
    { name: prefix + 'plugin.json', content: JSON.stringify({ name: 'agy-git-monitor', version }) },
    { name: prefix + 'logo.svg', content: '<svg data-v="2"/>' },
    { name: prefix + 'README.md', content: `# v${version}\n` },
    { name: prefix + 'LICENSE', content: 'MIT\n' },
    {
      name: prefix + 'sidecars/agy_git_monitor/sidecar.json',
      content: JSON.stringify({ command: 'node', args: ['server.mjs'], restart_policy: 'always' }),
    },
    ...RUNTIME_FILES.map(file => ({
      name: prefix + 'sidecars/agy_git_monitor/' + file,
      content: `// v${version}\nexport const v = ${JSON.stringify(version)};\n`,
    })),
  ];
  return buildUstarArchive(entries);
}

describe('version_update', () => {
  it('atomically updates an installed plugin and clears the update marker', async () => {
    const pluginsDir = realpathSync(mkdtempSync(join(tmpdir(), 'agm-upd-')));
    try {
      const { root, sidecarDir } = seedInstalledPlugin(pluginsDir, '0.1.0');
      const archive = makeReleaseArchive('0.2.0');
      const update = createPluginUpdater({
        sidecarDirectory: sidecarDir,
        pluginsDirectory: pluginsDir,
        checkVersion: async () => ({
          status: 'update',
          currentVersion: '0.1.0',
          latestVersion: '0.2.0',
          releaseTag: 'v0.2.0',
        }),
        downloadOptions: {
          fetchImpl: async () => new Response(archive, { status: 200 }),
        },
      });

      const res = await update('0.2.0');
      assert.deepEqual(res, { status: 'updated', version: '0.2.0' });
      assert.equal(JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8')).version, '0.2.0');
      assert.match(readFileSync(join(sidecarDir, 'server.mjs'), 'utf8'), /0\.2\.0/);
      assert.equal(existsSync(join(root, '.update-in-progress')), false);
    } finally {
      rmSync(pluginsDir, { recursive: true, force: true });
    }
  });

  it('refuses to self-update inside a git development checkout', async () => {
    const pluginsDir = realpathSync(mkdtempSync(join(tmpdir(), 'agm-git-dev-')));
    try {
      const { root, sidecarDir } = seedInstalledPlugin(pluginsDir, '0.1.0');
      mkdirSync(join(root, '.git'));
      const update = createPluginUpdater({
        sidecarDirectory: sidecarDir,
        pluginsDirectory: pluginsDir,
        checkVersion: async () => ({
          status: 'update',
          currentVersion: '0.1.0',
          latestVersion: '0.2.0',
          releaseTag: 'v0.2.0',
        }),
      });
      const res = await update('0.2.0');
      assert.equal(res.status, 'error');
      assert.equal(res.reason, 'notInstalled');
    } finally {
      rmSync(pluginsDir, { recursive: true, force: true });
    }
  });

  it('rolls back cleanly if file replacement fails midway', async () => {
    const pluginsDir = realpathSync(mkdtempSync(join(tmpdir(), 'agm-rollback-')));
    try {
      const { root, sidecarDir } = seedInstalledPlugin(pluginsDir, '0.1.0');
      const archive = makeReleaseArchive('0.2.0');
      let moves = 0;
      const { rename } = await import('node:fs/promises');
      const flakyMove = async (from, to) => {
        moves++;
        if (moves === 3) {
          const err = new Error('simulated lock');
          err.code = 'EBUSY';
          throw err;
        }
        return rename(from, to);
      };

      const update = createPluginUpdater({
        sidecarDirectory: sidecarDir,
        pluginsDirectory: pluginsDir,
        move: flakyMove,
        checkVersion: async () => ({
          status: 'update',
          currentVersion: '0.1.0',
          latestVersion: '0.2.0',
          releaseTag: 'v0.2.0',
        }),
        downloadOptions: {
          fetchImpl: async () => new Response(archive, { status: 200 }),
        },
      });

      const res = await update('0.2.0');
      assert.equal(res.status, 'error');
      assert.equal(res.reason, 'locked');
      assert.equal(res.diagnostics.restored, true);
      assert.equal(JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8')).version, '0.1.0');
      assert.equal(existsSync(join(root, '.update-in-progress')), false);
    } finally {
      rmSync(pluginsDir, { recursive: true, force: true });
    }
  });
});
