import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveGitRepo } from './git_service.mjs';
import { loopbackFetch } from './loopback_fetch.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIT_TTL_MS = 60_000;
const NON_GIT_TTL_MS = 10_000;
const ERR_TTL_MS = 5_000;
const PROJECT_LOOKUP_COOLDOWN_MS = 30_000;

export function uriToLocalPath(uri) {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function extractMetadataWorkspacePaths(payload) {
  const meta =
    payload?.response?.conversationMetadata?.metadata ||
    payload?.conversationMetadata?.metadata ||
    payload?.metadata ||
    null;
  if (!meta || typeof meta !== 'object') {
    return { projectId: '', paths: [] };
  }
  const projectId = typeof meta.projectId === 'string' && UUID_RE.test(meta.projectId) ? meta.projectId : '';
  const rawUris = [];
  if (Array.isArray(meta.workspaces)) {
    for (const ws of meta.workspaces) {
      if (ws?.gitRootAbsoluteUri) rawUris.push(ws.gitRootAbsoluteUri);
      if (ws?.workspaceFolderAbsoluteUri) rawUris.push(ws.workspaceFolderAbsoluteUri);
    }
  }
  if (Array.isArray(meta.workspaceUris)) {
    for (const uri of meta.workspaceUris) {
      if (uri) rawUris.push(uri);
    }
  }
  const seen = new Set();
  const paths = [];
  for (const uri of rawUris) {
    const local = uriToLocalPath(uri);
    if (local && !seen.has(local)) {
      seen.add(local);
      paths.push(local);
    }
  }
  return { projectId, paths };
}

export function runAgentApi(args, { timeout = 4000, env = process.env, execFileImpl = execFile } = {}) {
  const exe = env.ANTIGRAVITY_AGENTAPI_EXE;
  const file = exe || 'agentapi';
  const execArgs = exe ? ['agentapi', ...args] : args;
  return new Promise((resolve, reject) => {
    execFileImpl(
      file,
      execArgs,
      { encoding: 'utf8', env, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        try {
          const text = String(stdout ?? '').trim();
          resolve(text ? JSON.parse(text) : {});
        } catch (parseErr) {
          reject(parseErr);
        }
      },
    );
  });
}

export function createWorkspaceResolver({
  resolveRepo = resolveGitRepo,
  fetchMetadata = conversationId => runAgentApi(['get-conversation-metadata', conversationId]),
  listProjectConversations = defaultListProjectConversations,
  now = Date.now,
} = {}) {
  const convCache = new Map(); // conversationId -> { repo, expiresAt }
  const dirCache = new Map(); // localPath -> { repo, expiresAt }
  const projectPaths = new Map(); // projectId -> string[]
  const projectLookups = new Map(); // projectId -> lastAttemptMs
  const inflight = new Map(); // key -> Promise

  const dedupe = (key, fn) => {
    if (inflight.has(key)) return inflight.get(key);
    const promise = Promise.resolve()
      .then(fn)
      .finally(() => {
        if (inflight.get(key) === promise) inflight.delete(key);
      });
    inflight.set(key, promise);
    return promise;
  };

  async function resolvePathsToRepo(paths) {
    for (const dir of paths) {
      const cached = dirCache.get(dir);
      if (cached && cached.expiresAt > now()) {
        if (cached.repo) return cached.repo;
        continue;
      }
      const repo = await resolveRepo(dir);
      dirCache.set(dir, {
        repo,
        expiresAt: now() + (repo ? GIT_TTL_MS : NON_GIT_TTL_MS),
      });
      if (dirCache.size > 128) {
        const firstKey = dirCache.keys().next().value;
        dirCache.delete(firstKey);
      }
      if (repo) return repo;
    }
    return null;
  }

  async function resolveByConversationId(conversationId) {
    const cached = convCache.get(conversationId);
    if (cached && cached.expiresAt > now()) return cached.repo;
    return dedupe('conv:' + conversationId, async () => {
      try {
        const meta = await fetchMetadata(conversationId);
        const { projectId, paths } = extractMetadataWorkspacePaths(meta);
        if (projectId && paths.length) {
          projectPaths.set(projectId, paths);
        }
        const repo = await resolvePathsToRepo(paths);
        convCache.set(conversationId, {
          repo,
          expiresAt: now() + (repo ? GIT_TTL_MS : NON_GIT_TTL_MS),
        });
        if (convCache.size > 128) {
          const firstKey = convCache.keys().next().value;
          convCache.delete(firstKey);
        }
        return repo;
      } catch {
        convCache.set(conversationId, {
          repo: cached?.repo || null,
          expiresAt: now() + ERR_TTL_MS,
        });
        return cached?.repo || null;
      }
    });
  }

  async function resolveByProjectId(projectId) {
    const known = projectPaths.get(projectId);
    if (known?.length) return resolvePathsToRepo(known);
    const lastAttempt = projectLookups.get(projectId) || 0;
    if (now() - lastAttempt < PROJECT_LOOKUP_COOLDOWN_MS) return null;
    return dedupe('proj:' + projectId, async () => {
      projectLookups.set(projectId, now());
      try {
        const convIds = await listProjectConversations(projectId);
        for (const id of convIds) {
          const repo = await resolveByConversationId(id);
          if (repo) return repo;
        }
      } catch {}
      return null;
    });
  }

  async function resolvePane({ conversationId = '', workspaceUri = '', projectId = '' } = {}) {
    if (typeof conversationId === 'string' && UUID_RE.test(conversationId)) {
      return resolveByConversationId(conversationId);
    }
    const directPath = uriToLocalPath(workspaceUri);
    if (directPath) {
      return resolvePathsToRepo([directPath]);
    }
    if (typeof projectId === 'string' && UUID_RE.test(projectId)) {
      return resolveByProjectId(projectId);
    }
    return null;
  }

  function invalidateConversation(conversationId) {
    if (conversationId) convCache.delete(conversationId);
  }

  return {
    resolvePane,
    invalidateConversation,
  };
}

async function defaultListProjectConversations(projectId) {
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS?.trim();
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN?.trim();
  if (!addr || !csrf) return [];
  const res = await loopbackFetch(`http://${addr}/product.v1.ConversationService/ListConversations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': csrf,
    },
    body: JSON.stringify({ projectId, pageSize: 5, includeArchived: false }),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];
  const data = await res.json();
  const list = Array.isArray(data?.conversations) ? data.conversations : [];
  return list.map(c => c?.id).filter(id => typeof id === 'string' && UUID_RE.test(id));
}
