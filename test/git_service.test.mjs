import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  cleanGitError,
  createGitController,
  createRepoWatcher,
  formatRelativeCompact,
  readGitState,
  resolveGitRepo,
} from '../sidecars/agy_git_monitor/git_service.mjs';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

function makeTempDir(prefix = 'agm-test-') {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

describe('git_service', () => {
  it('returns null for non-git directories', async () => {
    const dir = makeTempDir('agm-nongit-');
    try {
      const repo = await resolveGitRepo(dir);
      assert.equal(repo, null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles unborn branch on a fresh git init repository', async () => {
    const dir = makeTempDir('agm-unborn-');
    try {
      git(dir, ['init', '-b', 'main']);
      const repo = await resolveGitRepo(dir);
      assert.equal(repo.repoRoot, dir);
      const state = await readGitState(repo.repoRoot);
      assert.equal(state.isGit, true);
      assert.equal(state.branch, 'main');
      assert.equal(state.unborn, true);
      assert.equal(state.detached, false);
      assert.equal(state.dirty, false);
      assert.equal(state.branches.length, 1);
      assert.equal(state.branches[0].name, 'main');
      assert.equal(state.branches[0].current, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads branches, dirty state, detached HEAD, and switches safely', async () => {
    const dir = makeTempDir('agm-repo-');
    try {
      git(dir, ['init', '-b', 'main']);
      writeFileSync(join(dir, 'file.txt'), 'hello\n');
      git(dir, ['add', 'file.txt']);
      git(dir, ['commit', '-m', 'init']);

      git(dir, ['switch', '-c', 'feat/ui']);
      writeFileSync(join(dir, 'file.txt'), 'feature\n');
      git(dir, ['add', 'file.txt']);
      git(dir, ['commit', '-m', 'feat']);

      git(dir, ['switch', 'main']);

      // Subdirectory resolution
      const sub = join(dir, 'nested', 'sub');
      mkdirSync(sub, { recursive: true });
      const repo = await resolveGitRepo(sub);
      assert.equal(repo.repoRoot, dir);

      // Clean state
      const cleanState = await readGitState(dir);
      assert.equal(cleanState.branch, 'main');
      assert.equal(cleanState.dirty, false);
      assert.equal(cleanState.changedCount, 0);
      assert.equal(cleanState.branches[0].name, 'main');
      assert.equal(cleanState.branches[0].current, true);
      assert.ok(cleanState.branches.some(b => b.name === 'feat/ui'));

      // Dirty detection (untracked file)
      writeFileSync(join(dir, 'scratch.tmp'), 'temp');
      const dirtyState = await readGitState(dir);
      assert.equal(dirtyState.dirty, true);
      assert.equal(dirtyState.changedCount, 1);
      rmSync(join(dir, 'scratch.tmp'));

      // Controller branch switching
      const ctrl = createGitController();
      const sameRes = await ctrl.switchBranch(dir, 'main');
      assert.equal(sameRes.ok, true);
      assert.equal(sameRes.unchanged, true);

      const switchRes = await ctrl.switchBranch(dir, 'feat/ui');
      assert.equal(switchRes.ok, true);
      assert.equal(switchRes.state.branch, 'feat/ui');
      assert.equal(switchRes.state.branches[0].name, 'feat/ui');

      // Invalid / flag-like branch names are rejected
      const badFlag = await ctrl.switchBranch(dir, '-f');
      assert.equal(badFlag.ok, false);
      const missing = await ctrl.switchBranch(dir, 'does-not-exist');
      assert.equal(missing.ok, false);

      // Conflict on dirty tracked file prevents switch and reports clean error
      writeFileSync(join(dir, 'file.txt'), 'uncommitted conflicting change\n');
      const conflictRes = await ctrl.switchBranch(dir, 'main');
      assert.equal(conflictRes.ok, false);
      assert.match(conflictRes.error, /overwritten by checkout|local changes/i);
      assert.equal(conflictRes.state.branch, 'feat/ui');

      // Restore clean state and test detached HEAD
      git(dir, ['checkout', '--', 'file.txt']);
      git(dir, ['checkout', '--detach', 'HEAD']);
      const detachedState = await readGitState(dir);
      assert.equal(detachedState.detached, true);
      assert.ok(detachedState.shortSha.length >= 7);
      assert.equal(detachedState.branch, detachedState.shortSha);
      assert.equal(detachedState.branches.every(b => !b.current), true);

      // Re-attach from detached HEAD
      const reattachRes = await ctrl.switchBranch(dir, 'main');
      assert.equal(reattachRes.ok, true);
      assert.equal(reattachRes.state.detached, false);
      assert.equal(reattachRes.state.branch, 'main');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves git worktrees and watches external branch switches', async () => {
    const dir = makeTempDir('agm-wt-main-');
    const wtDir = makeTempDir('agm-wt-linked-');
    rmSync(wtDir, { recursive: true, force: true });
    try {
      git(dir, ['init', '-b', 'main']);
      writeFileSync(join(dir, 'a.txt'), 'a\n');
      git(dir, ['add', 'a.txt']);
      git(dir, ['commit', '-m', 'init']);
      git(dir, ['branch', 'dev']);
      git(dir, ['worktree', 'add', '-b', 'wt-branch', wtDir]);

      const wtRepo = await resolveGitRepo(wtDir);
      assert.equal(wtRepo.repoRoot, wtDir);
      assert.notEqual(wtRepo.gitDir, wtRepo.gitCommonDir);

      // Watch external switch on primary repo
      const mainRepo = await resolveGitRepo(dir);
      const changed = await new Promise((resolvePromise, rejectPromise) => {
        const timeout = setTimeout(() => {
          watcher.stop();
          rejectPromise(new Error('watcher did not fire'));
        }, 3000);
        const watcher = createRepoWatcher(
          changedRoot => {
            clearTimeout(timeout);
            watcher.stop();
            resolvePromise(changedRoot);
          },
          { debounceMs: 50 },
        );
        watcher.sync([mainRepo]);
        setTimeout(() => {
          git(dir, ['switch', 'dev']);
        }, 120);
      });
      assert.equal(changed, mainRepo.repoRoot);
    } finally {
      rmSync(wtDir, { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('formats compact relative dates and cleans git stderr messages', () => {
    assert.equal(formatRelativeCompact('3 hours ago'), '3h');
    assert.equal(formatRelativeCompact('12 minutes ago'), '12m');
    assert.equal(formatRelativeCompact('2 days ago'), '2d');
    assert.equal(formatRelativeCompact('just now'), 'now');

    const cleaned = cleanGitError(
      'error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/app.js\nPlease commit your changes or stash them before you switch branches.\nAborting\n',
    );
    assert.match(cleaned, /Your local changes/);
    assert.doesNotMatch(cleaned, /Aborting/);
  });
});
