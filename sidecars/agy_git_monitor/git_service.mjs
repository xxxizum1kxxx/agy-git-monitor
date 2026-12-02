import { execFile } from 'node:child_process';
import { existsSync, statSync, watch } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  LC_ALL: 'C',
};

function runGit(args, { cwd, timeout = 8000, optionalLocks = true, execFileImpl = execFile } = {}) {
  const fullArgs = optionalLocks ? ['--no-optional-locks', ...args] : args;
  return new Promise((resolvePromise, rejectPromise) => {
    execFileImpl(
      'git',
      fullArgs,
      {
        cwd,
        env: GIT_ENV,
        encoding: 'utf8',
        windowsHide: true,
        timeout,
        maxBuffer: 8 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          const wrapped = new Error(String(stderr || err.message || 'git command failed').trim());
          wrapped.code = err.code;
          wrapped.stderr = String(stderr || '');
          wrapped.stdout = String(stdout || '');
          rejectPromise(wrapped);
          return;
        }
        resolvePromise({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

export async function resolveGitRepo(dirPath, options = {}) {
  if (typeof dirPath !== 'string' || !dirPath.trim()) return null;
  const normalized = resolve(dirPath);
  const stat = statSync(normalized, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) return null;
  try {
    const { stdout } = await runGit(
      ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir'],
      { cwd: normalized, timeout: 4000, ...options },
    );
    const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 3) return null;
    const repoRoot = resolve(lines[0]);
    const gitDir = resolve(normalized, lines[1]);
    const gitCommonDir = resolve(normalized, lines[2]);
    return {
      repoRoot,
      repoName: basename(repoRoot) || repoRoot,
      gitDir,
      gitCommonDir,
    };
  } catch {
    return null;
  }
}

export function formatRelativeCompact(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('just now') || raw.includes('0 second')) return 'now';
  const match = /^(\d+)\s+(second|minute|hour|day|week|month|year)s?/.exec(raw);
  if (!match) return raw;
  const [, count, unit] = match;
  const suffix = {
    second: 's',
    minute: 'm',
    hour: 'h',
    day: 'd',
    week: 'w',
    month: 'mo',
    year: 'y',
  }[unit];
  return suffix ? `${count}${suffix}` : raw;
}

export function cleanGitError(stderr) {
  const lines = String(stderr || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  if (!lines.length) return 'Failed to switch branch.';
  const filtered = lines.filter(
    line =>
      !/^Aborting$/i.test(line) &&
      !/^Please commit your changes or stash them/i.test(line),
  );
  const picked = (filtered.length ? filtered : lines).slice(0, 3);
  const cleaned = picked
    .map(line => line.replace(/^error:\s*/i, '').replace(/^fatal:\s*/i, ''))
    .join(' — ');
  return cleaned.length > 220 ? cleaned.slice(0, 217) + '...' : cleaned;
}

export async function readGitState(repoRoot, options = {}) {
  const [headInfo, branchList, statusInfo] = await Promise.all([
    readHeadInfo(repoRoot, options),
    readLocalBranches(repoRoot, options),
    readDirtyStatus(repoRoot, options),
  ]);

  let branches = branchList;
  if (headInfo.unborn && headInfo.branch && !branches.some(item => item.name === headInfo.branch)) {
    branches = [{ name: headInfo.branch, current: true, shortSha: '', relativeDate: '' }, ...branches];
  } else {
    branches = branches
      .map(item => ({
        ...item,
        current: !headInfo.detached && (item.current || item.name === headInfo.branch),
      }))
      .sort((a, b) => (a.current === b.current ? 0 : a.current ? -1 : 1));
  }

  return {
    isGit: true,
    repoRoot,
    repoName: basename(repoRoot) || repoRoot,
    branch: headInfo.branch,
    detached: headInfo.detached,
    unborn: headInfo.unborn,
    shortSha: headInfo.shortSha,
    dirty: statusInfo.dirty,
    changedCount: statusInfo.changedCount,
    branches,
  };
}

async function readHeadInfo(repoRoot, options) {
  try {
    const [refRes, shaRes] = await Promise.all([
      runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoRoot, timeout: 4000, ...options }),
      runGit(['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, timeout: 4000, ...options }),
    ]);
    const refName = refRes.stdout.trim();
    const shortSha = shaRes.stdout.trim();
    if (refName === 'HEAD') {
      return { branch: shortSha || 'HEAD', detached: true, unborn: false, shortSha };
    }
    return { branch: refName || shortSha || 'HEAD', detached: false, unborn: false, shortSha };
  } catch {
    // Fresh repository with no commits yet (unborn HEAD).
    try {
      const { stdout } = await runGit(['symbolic-ref', '--short', 'HEAD'], {
        cwd: repoRoot,
        timeout: 4000,
        ...options,
      });
      return { branch: stdout.trim() || 'HEAD', detached: false, unborn: true, shortSha: '' };
    } catch {
      return { branch: 'HEAD', detached: true, unborn: false, shortSha: '' };
    }
  }
}

async function readLocalBranches(repoRoot, options) {
  try {
    const { stdout } = await runGit(
      ['for-each-ref', '--sort=-committerdate', '--format=%(HEAD)%09%(refname:short)%09%(objectname:short)%09%(committerdate:relative)', 'refs/heads'],
      { cwd: repoRoot, timeout: 5000, ...options },
    );
    const items = [];
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue;
      const [headMark, name, shortSha = '', relDate = ''] = line.split('\t');
      if (!name) continue;
      items.push({
        name,
        current: headMark === '*',
        shortSha,
        relativeDate: formatRelativeCompact(relDate),
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function readDirtyStatus(repoRoot, options) {
  try {
    const { stdout } = await runGit(['status', '--porcelain', '--untracked-files=normal'], {
      cwd: repoRoot,
      timeout: 6000,
      ...options,
    });
    const changedCount = stdout
      .split(/\r?\n/)
      .filter(line => line.length > 0).length;
    return { dirty: changedCount > 0, changedCount };
  } catch {
    return { dirty: false, changedCount: 0 };
  }
}

export function createGitController(options = {}) {
  const switchLocks = new Map();

  async function switchBranch(repoRoot, targetBranch) {
    if (typeof repoRoot !== 'string' || !repoRoot.trim()) {
      return { ok: false, error: 'Missing repository path.' };
    }
    if (typeof targetBranch !== 'string' || !targetBranch.trim() || targetBranch.startsWith('-')) {
      return { ok: false, error: 'Invalid branch name.' };
    }
    if (switchLocks.has(repoRoot)) {
      return { ok: false, error: 'Branch switch already in progress.' };
    }

    const work = (async () => {
      const localBranches = await readLocalBranches(repoRoot, options);
      const target = localBranches.find(item => item.name === targetBranch);
      if (!target) {
        return { ok: false, error: `Local branch "${targetBranch}" does not exist.` };
      }
      if (target.current) {
        const state = await readGitState(repoRoot, options);
        return { ok: true, unchanged: true, state };
      }
      try {
        await runGit(['switch', '--', targetBranch], {
          cwd: repoRoot,
          timeout: 15_000,
          optionalLocks: false,
          ...options,
        });
        const state = await readGitState(repoRoot, options);
        return { ok: true, state };
      } catch (err) {
        const state = await readGitState(repoRoot, options).catch(() => null);
        return {
          ok: false,
          error: cleanGitError(err?.stderr || err?.message),
          ...(state && { state }),
        };
      }
    })();

    switchLocks.set(repoRoot, work);
    try {
      return await work;
    } finally {
      if (switchLocks.get(repoRoot) === work) switchLocks.delete(repoRoot);
    }
  }

  return {
    resolveGitRepo: dir => resolveGitRepo(dir, options),
    readGitState: root => readGitState(root, options),
    switchBranch,
  };
}

export function createRepoWatcher(onChange, { debounceMs = 150, watchImpl = watch } = {}) {
  const watched = new Map(); // repoRoot -> { watchers: FSWatcher[], timer: Timeout | null }

  const trigger = repoRoot => {
    const entry = watched.get(repoRoot);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      onChange(repoRoot);
    }, debounceMs);
    entry.timer.unref?.();
  };

  const attachDir = (dirPath, repoRoot, recursive = false) => {
    if (!dirPath || !existsSync(dirPath)) return null;
    try {
      const w = watchImpl(dirPath, { persistent: false, ...(recursive && { recursive: true }) }, (_eventType, filename) => {
        const name = filename ? String(filename) : '';
        if (name && name.endsWith('.lock')) return;
        trigger(repoRoot);
      });
      w.on?.('error', () => {});
      return w;
    } catch {
      if (recursive) return attachDir(dirPath, repoRoot, false);
      return null;
    }
  };

  const closeEntry = entry => {
    if (entry.timer) clearTimeout(entry.timer);
    for (const w of entry.watchers) {
      try { w.close(); } catch {}
    }
  };

  return {
    sync(repos) {
      const nextMap = new Map();
      for (const repo of repos) {
        if (repo?.repoRoot && !nextMap.has(repo.repoRoot)) {
          nextMap.set(repo.repoRoot, repo);
        }
      }
      for (const [repoRoot, entry] of [...watched]) {
        if (!nextMap.has(repoRoot)) {
          closeEntry(entry);
          watched.delete(repoRoot);
        }
      }
      for (const [repoRoot, repo] of nextMap) {
        if (watched.has(repoRoot)) continue;
        const watchers = [];
        const gitDirWatcher = attachDir(repo.gitDir, repoRoot, false);
        if (gitDirWatcher) watchers.push(gitDirWatcher);
        const refsHeadsDir = join(repo.gitCommonDir || repo.gitDir, 'refs', 'heads');
        const refsWatcher = attachDir(refsHeadsDir, repoRoot, true);
        if (refsWatcher) watchers.push(refsWatcher);
        watched.set(repoRoot, { watchers, timer: null });
      }
    },
    stop() {
      for (const entry of watched.values()) closeEntry(entry);
      watched.clear();
    },
  };
}
