import { createHash } from 'node:crypto';

export const BINDING_NAME = '__agyGitMonitorCall';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function filterBranches(branches, query, { excludeCurrent = false } = {}) {
  const list = (Array.isArray(branches) ? branches : []).filter(item => !(excludeCurrent && item?.current));
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list;
  const starts = [];
  const contains = [];
  for (const item of list) {
    const name = String(item?.name || '');
    const lower = name.toLowerCase();
    if (!lower.includes(q)) continue;
    if (lower.startsWith(q)) starts.push(item);
    else contains.push(item);
  }
  return [...starts, ...contains];
}

export const COMPOSER_UI_CSS = `
  :host {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    position: relative;
    vertical-align: middle;
    margin-right: 2px;
    --agm-pop-shadow:
      0 1px 0 color-mix(in srgb, var(--foreground, #fff) 8%, transparent) inset,
      0 16px 36px -10px rgba(0, 0, 0, 0.28),
      0 3px 10px -2px rgba(0, 0, 0, 0.16);
    --agm-pop-anim: agm-pop-in 0.16s cubic-bezier(0.16, 1, 0.3, 1);
  }
  :host([hidden]) {
    display: none !important;
  }
  *, *::before, *::after {
    box-sizing: border-box;
  }
  .agm-root,
  .agm-pill,
  .agm-pop {
    font-family: "Google Sans Flex", "Google Sans", "Noto Sans SC", "Source Han Sans CN", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    font-weight: 350;
    line-height: 16px;
    font-variation-settings: "ROND" 0, "slnt" 0, "wdth" 92;
    -webkit-font-smoothing: auto;
  }
  .agm-root {
    display: inline-flex;
    align-items: center;
    position: relative;
    user-select: none;
  }
  .agm-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 5px 0 8px;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--secondary-foreground, var(--foreground, inherit));
    cursor: pointer;
    white-space: nowrap;
    position: relative;
    outline: none;
    transition: background 0.12s ease, color 0.12s ease;
  }
  .agm-pill:hover,
  .agm-pill:focus-visible,
  .agm-pill[aria-expanded="true"] {
    background: var(--secondary, rgba(128, 128, 128, 0.12));
    color: var(--secondary-foreground, var(--foreground, #0a0a0c));
  }
  .agm-icon {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    display: block;
    opacity: 0.78;
    transition: opacity 0.12s ease;
  }
  .agm-pill:hover .agm-icon,
  .agm-pill[aria-expanded="true"] .agm-icon {
    opacity: 1;
  }
  .agm-label {
    min-width: 0;
    max-width: var(--agm-label-max, 132px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: inherit;
  }
  .agm-label[data-detached="true"] {
    font-variant-numeric: tabular-nums;
  }
  .agm-detached-at {
    opacity: 0.65;
    margin-right: 1px;
  }
  .agm-dirty {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    flex-shrink: 0;
    background: light-dark(#d97706, #d4940a);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--card, #131317) 55%, transparent);
  }
  .agm-dirty[hidden] {
    display: none;
  }
  .agm-chev {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    display: block;
    opacity: 0.7;
    transition: opacity 0.12s ease;
  }
  .agm-pill:hover .agm-chev,
  .agm-pill[aria-expanded="true"] .agm-chev {
    opacity: 0.95;
  }
  .agm-root[data-compact="medium"] {
    --agm-label-max: 84px;
  }
  .agm-root[data-compact="icon"] .agm-pill {
    padding: 0 7px;
    gap: 0;
  }
  .agm-root[data-compact="icon"] .agm-label,
  .agm-root[data-compact="icon"] .agm-chev {
    display: none;
  }
  .agm-root[data-compact="icon"] .agm-dirty {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 5px;
    height: 5px;
  }
  @keyframes agm-pop-in {
    from { opacity: 0; transform: translate3d(0, 6px, 0); }
    to { opacity: 1; transform: translate3d(0, 0, 0); }
  }
  @keyframes agm-spin {
    to { transform: rotate(360deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    :host { --agm-pop-anim: none; }
    .agm-spinner { animation: none !important; }
  }
  .agm-pop {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 4px;
    min-width: 244px;
    width: 272px;
    max-width: min(328px, calc(100vw - 16px));
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--foreground, #fff) 11%, transparent);
    background: var(--card, rgb(19, 19, 23));
    box-shadow: var(--agm-pop-shadow);
    color: var(--foreground, CanvasText);
    overflow: hidden;
  }
  .agm-pop:not(:popover-open) {
    display: none;
  }
  .agm-pop:popover-open {
    display: flex;
    flex-direction: column;
    will-change: transform, opacity;
    animation: var(--agm-pop-anim);
  }
  .agm-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 1px 2px 5px;
    margin-bottom: 3px;
    border-bottom: 1px solid color-mix(in srgb, var(--foreground, #fff) 8%, transparent);
  }
  .agm-current {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 52%;
    flex: 0 1 auto;
    height: 26px;
    padding: 0 6px 0 5px;
    border-radius: 7px;
    color: var(--foreground, CanvasText);
    font-weight: 450;
    transition: max-width 0.14s ease, opacity 0.14s ease;
  }
  .agm-header[data-searching="true"] .agm-current {
    max-width: 40%;
    opacity: 0.78;
  }
  .agm-current-check {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    display: block;
    opacity: 0.88;
  }
  .agm-current-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .agm-current-name[data-detached="true"] {
    font-variant-numeric: tabular-nums;
    color: var(--muted-foreground, #8e8e93);
  }
  .agm-search-wrap {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: 1 1 92px;
    min-width: 76px;
    height: 26px;
    padding: 0 7px;
    border-radius: 7px;
    background: transparent;
    border: 1px solid color-mix(in srgb, var(--foreground, #fff) 9%, transparent);
    cursor: text;
    transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
  }
  .agm-search-wrap:hover {
    background: color-mix(in srgb, var(--foreground, #fff) 5%, transparent);
    border-color: color-mix(in srgb, var(--foreground, #fff) 16%, transparent);
  }
  .agm-search-wrap:focus-within {
    background: color-mix(in srgb, var(--foreground, #fff) 8%, transparent);
    border-color: color-mix(in srgb, var(--foreground, #fff) 30%, transparent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--foreground, #fff) 7%, transparent);
  }
  .agm-search-ico {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    color: var(--muted-foreground, #8e8e93);
    display: block;
    transition: color 0.14s ease;
  }
  .agm-search-wrap:focus-within .agm-search-ico {
    color: var(--foreground, CanvasText);
  }
  .agm-search {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--foreground, CanvasText);
    font: inherit;
    outline: none;
  }
  .agm-search::placeholder {
    color: var(--muted-foreground, #8e8e93);
    opacity: 0.8;
  }
  .agm-clear {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 15px;
    height: 15px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted-foreground, #8e8e93);
    cursor: pointer;
    flex-shrink: 0;
    font-size: 13px;
    line-height: 1;
  }
  .agm-clear:hover {
    background: var(--secondary, rgba(128, 128, 128, 0.16));
    color: var(--foreground, CanvasText);
  }
  .agm-clear[hidden] {
    display: none;
  }
  .agm-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-height: min(252px, calc(100vh - 140px));
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
  }
  .agm-list::-webkit-scrollbar {
    width: 5px;
  }
  .agm-list::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--foreground, #fff) 16%, transparent);
    border-radius: 999px;
  }
  .agm-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 8px;
    min-height: 26px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--secondary-foreground, var(--foreground, CanvasText));
    font: inherit;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition: background 0.1s ease, color 0.1s ease;
  }
  .agm-row:hover:not(:disabled),
  .agm-row[data-active="true"]:not(:disabled),
  .agm-row:focus-visible:not(:disabled) {
    background: var(--secondary, rgba(128, 128, 128, 0.14));
    color: var(--foreground, CanvasText);
  }
  .agm-row[aria-current="true"] {
    color: var(--foreground, CanvasText);
    font-weight: 450;
  }
  .agm-row:disabled {
    opacity: 0.55;
    cursor: progress;
  }
  .agm-row-main {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .agm-row-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .agm-row-end {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    flex-shrink: 0;
    color: var(--muted-foreground, #8e8e93);
  }
  .agm-row[aria-current="true"] .agm-row-end {
    color: var(--foreground, CanvasText);
  }
  .agm-row-age {
    font-size: 11px;
    line-height: 14px;
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
  }
  .agm-check {
    width: 14px;
    height: 14px;
    display: block;
    flex-shrink: 0;
  }
  .agm-spinner {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--foreground, #fff) 22%, transparent);
    border-top-color: var(--foreground, CanvasText);
    animation: agm-spin 0.65s linear infinite;
    flex-shrink: 0;
  }
  .agm-empty {
    padding: 12px 8px;
    text-align: center;
    color: var(--muted-foreground, #8e8e93);
    font-size: 11.5px;
  }
  .agm-status {
    margin-top: 4px;
    padding: 6px 8px 4px;
    border-top: 1px solid color-mix(in srgb, var(--foreground, #fff) 9%, transparent);
    color: light-dark(#dc2626, #e06c75);
    font-size: 11.5px;
    line-height: 1.4;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .agm-status:empty {
    display: none;
  }
  .agm-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 4px;
    padding: 5px 6px 2px;
    min-height: 28px;
    border-top: 1px solid color-mix(in srgb, var(--foreground, #fff) 8%, transparent);
    font-size: 11px;
    line-height: 20px;
    color: var(--muted-foreground, #8e8e93);
    font-variant-numeric: tabular-nums;
  }
  .agm-ver-left {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 20px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .agm-ver-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    flex-shrink: 0;
    background: light-dark(#2563eb, #60a5fa);
  }
  .agm-ver-dot[hidden] {
    display: none;
  }
  .agm-ver-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .agm-ver-text[data-has-update="true"] {
    color: var(--foreground, CanvasText);
  }
  .agm-ver-right {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 20px;
    flex-shrink: 0;
  }
  .agm-ver-note {
    display: inline-flex;
    align-items: center;
    height: 20px;
    font-size: 11px;
    line-height: 20px;
    color: var(--muted-foreground, #8e8e93);
    white-space: nowrap;
  }
  .agm-ver-note[data-tone="error"] {
    color: light-dark(#dc2626, #e06c75);
  }
  .agm-ver-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 20px;
    padding: 0 7px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted-foreground, #8e8e93);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    outline: none;
    transition: background 0.12s ease, color 0.12s ease;
  }
  .agm-ver-btn:hover:not(:disabled),
  .agm-ver-btn:focus-visible:not(:disabled) {
    background: var(--secondary, rgba(128, 128, 128, 0.14));
    color: var(--foreground, CanvasText);
  }
  .agm-ver-btn[data-primary="true"] {
    background: color-mix(in srgb, var(--foreground, #fff) 10%, transparent);
    color: var(--foreground, CanvasText);
    font-weight: 450;
  }
  .agm-ver-btn[data-primary="true"]:hover:not(:disabled),
  .agm-ver-btn[data-primary="true"]:focus-visible:not(:disabled) {
    background: color-mix(in srgb, var(--foreground, #fff) 16%, transparent);
  }
  .agm-ver-btn:disabled {
    opacity: 0.6;
    cursor: progress;
  }
  .agm-spinner-sm {
    width: 10px;
    height: 10px;
    border-width: 1.4px;
  }
`;

// Browser-side runtime functions serialized into the composer renderer.
function findMainComposers() {
  const items = [];
  const nonMain =
    '[data-side-panel-composer], [data-testid="side-question-tab-content"], [data-testid="subagent-tab-composer"], [data-testid="voice-dock-composer"]';
  for (const footer of document.querySelectorAll('.agy-composer-footer')) {
    if (footer.closest(nonMain)) continue;
    const footerLeft = footer.querySelector(':scope > div:first-child');
    if (!footerLeft) continue;
    const view = footer.closest('[data-testid="conversation-view"]');
    if (!view && !footer.closest('[data-testid="agent-input-box"]')?.closest('[data-media-drop-scope]')) continue;
    if (!footer.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const rect = footer.getBoundingClientRect();
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      Math.min(rect.bottom, innerHeight) <= Math.max(rect.top, 0) ||
      Math.min(rect.right, innerWidth) <= Math.max(rect.left, 0)
    ) {
      continue;
    }
    const pane = view?.closest('[data-pane-id]') || footer.closest('[data-pane-id]') || null;
    items.push({
      footer,
      footerLeft,
      view: view || null,
      pane,
      hasView: Boolean(view),
      focused: !(pane && pane.hasAttribute('data-pane-unfocused')),
    });
  }
  if (!items.length) return [];
  const hasExplicitFocus = items.some(item => item.pane && !item.pane.hasAttribute('data-pane-unfocused'));
  let primaryIdx = hasExplicitFocus
    ? items.findIndex(item => item.pane && !item.pane.hasAttribute('data-pane-unfocused'))
    : items.findIndex(item => item.hasView);
  if (primaryIdx < 0) primaryIdx = 0;
  return items.map((item, idx) => ({ ...item, primary: idx === primaryIdx }));
}

function conversationIdOf(el) {
  const id = el?.getAttribute?.('data-cascade-id');
  return /^[0-9a-f-]{36}$/i.test(id || '') ? id : '';
}

function readFiberWorkspaceHints(anchor) {
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let workspaceUri = '';
  let projectId = '';
  const key = anchor && Object.keys(anchor).find(k => k.startsWith('__reactFiber$'));
  const inspectObj = (obj, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 2) return;
    if (!workspaceUri) {
      if (typeof obj.workspaceFolderAbsoluteUri === 'string' && obj.workspaceFolderAbsoluteUri.startsWith('file://')) {
        workspaceUri = obj.workspaceFolderAbsoluteUri;
      } else if (typeof obj.workspaceUri === 'string' && obj.workspaceUri.startsWith('file://')) {
        workspaceUri = obj.workspaceUri;
      } else if (Array.isArray(obj.workspaceUris)) {
        const found = obj.workspaceUris.find(u => typeof u === 'string' && u.startsWith('file://'));
        if (found) workspaceUri = found;
      } else if (Array.isArray(obj.workspaces)) {
        for (const ws of obj.workspaces) {
          if (typeof ws?.workspaceFolderAbsoluteUri === 'string' && ws.workspaceFolderAbsoluteUri.startsWith('file://')) {
            workspaceUri = ws.workspaceFolderAbsoluteUri;
            break;
          }
        }
      }
    }
    if (!projectId) {
      const pid = obj.projectId || obj.activeProjectId || obj.selectedProjectId || obj.project?.id;
      if (typeof pid === 'string' && uuidRe.test(pid)) projectId = pid;
    }
    if ((!workspaceUri || !projectId) && depth < 2) {
      for (const field of ['value', 'project', 'selectedProject', 'activeProject', 'workspace']) {
        if (obj[field] && typeof obj[field] === 'object') inspectObj(obj[field], depth + 1);
      }
    }
  };
  for (let fiber = key && anchor[key], steps = 0; fiber && steps < 90 && (!workspaceUri || !projectId); fiber = fiber.return, steps++) {
    inspectObj(fiber.memoizedProps, 0);
    for (let dep = fiber.dependencies?.firstContext; dep && (!workspaceUri || !projectId); dep = dep.next) {
      inspectObj(dep.memoizedValue, 0);
    }
  }
  return { workspaceUri, projectId };
}

function findRightMountTarget(footer, footerLeft) {
  const turbo = footer.querySelector('[data-testid="permissions-selector-trigger"]');
  const sendBtn = footer.querySelector(
    '[data-testid="input-send-button"], [data-testid="input-cancel-button"], button[type="submit"]',
  );
  const anchor = turbo || sendBtn;
  if (anchor) {
    let container = anchor.parentElement;
    while (container && container.parentElement && container.parentElement !== footer) {
      container = container.parentElement;
    }
    if (container && container !== footerLeft && container.parentElement === footer) {
      const disp = getComputedStyle(container).display;
      if (disp.includes('flex')) {
        return { parent: container, before: container.firstChild };
      }
      return { parent: footer, before: container };
    }
  }
  const last = footer.lastElementChild;
  if (last && last !== footerLeft) {
    const disp = getComputedStyle(last).display;
    if (disp.includes('flex')) {
      return { parent: last, before: last.firstChild };
    }
    return { parent: footer, before: last };
  }
  return { parent: footer, before: null };
}

function formatUpdateReason(reason) {
  switch (reason) {
    case 'rateLimit': return 'Rate limited';
    case 'noRelease': return 'No release';
    case 'timeout': return 'Timed out';
    case 'network':
    case 'download': return 'Offline';
    case 'notInstalled': return 'Dev mode';
    case 'busy': return 'Busy';
    case 'releaseChanged': return 'Refresh needed';
    case 'permission':
    case 'locked': return 'File locked';
    default: return 'Failed';
  }
}

function installGitMonitorRuntime(owner, hash, sessionToken, bindingName, cssText, initialVersion) {
  const previous = globalThis.__agyGitMonitor;
  if (previous?.owner > owner) return 'superseded';
  previous?.dispose?.();

  let disposed = false;
  let nextPaneId = 1;
  let nextReqId = 1;
  const panes = new Map(); // footer -> paneEntry
  const pendingActions = new Map(); // reqId -> { resolve, timer }
  let versionState = {
    status: 'idle',
    currentVersion: initialVersion || '',
    latestVersion: '',
    releaseUrl: '',
    reason: '',
    manualCurrentUntil: 0,
  };
  let versionBusy = ''; // '' | 'checking' | 'updating'
  let versionResetTimer = null;

  const BRANCH_SVG =
    '<svg class="agm-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="4.5" cy="3.5" r="1.75"/>' +
    '<circle cx="11.5" cy="5" r="1.75"/>' +
    '<circle cx="4.5" cy="12.5" r="1.75"/>' +
    '<path d="M4.5 5.25v5.5M11.5 6.75v.5a3.5 3.5 0 0 1-3.5 3.5H4.5"/>' +
    '</svg>';

  const CHEV_SVG =
    '<svg class="agm-chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4.5 6.25 8 9.75l3.5-3.5"/>' +
    '</svg>';

  const SEARCH_SVG =
    '<svg class="agm-search-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="4.5"/>' +
    '<path d="m10.5 10.5 3 3"/>' +
    '</svg>';

  const CURRENT_CHECK_SVG =
    '<svg class="agm-current-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="m3.5 8.5 3 3 6-7"/>' +
    '</svg>';

  const sendAction = (action, payload = {}, timeoutMs = 18_000) => {
    const binding = globalThis[bindingName];
    if (typeof binding !== 'function') {
      return Promise.resolve({ ok: false, error: 'Sidecar bridge unavailable.' });
    }
    const reqId = String(nextReqId++);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingActions.delete(reqId);
        resolve({ ok: false, error: 'Request timed out.' });
      }, timeoutMs);
      pendingActions.set(reqId, { resolve, timer });
      try {
        binding(JSON.stringify({ token: sessionToken, reqId, action, ...payload }));
      } catch {
        clearTimeout(timer);
        pendingActions.delete(reqId);
        resolve({ ok: false, error: 'Failed to contact sidecar.' });
      }
    });
  };

  const renderAllVersionFooters = () => {
    for (const entry of panes.values()) entry.ui?.renderVersion?.();
  };

  const triggerVersionCheck = async () => {
    if (versionBusy) return;
    versionBusy = 'checking';
    renderAllVersionFooters();
    const res = await sendAction('checkUpdate', { mode: 'manual' }, 12_000);
    if (disposed) return;
    versionBusy = '';
    if (res && typeof res === 'object' && res.status) {
      versionState = {
        ...versionState,
        status: res.status,
        currentVersion: res.currentVersion || versionState.currentVersion,
        latestVersion: res.latestVersion || '',
        releaseUrl: res.releaseUrl || '',
        reason: res.reason || '',
        manualCurrentUntil: res.status === 'current' ? Date.now() + 4500 : 0,
      };
      if (versionResetTimer) clearTimeout(versionResetTimer);
      if (res.status === 'current') {
        versionResetTimer = setTimeout(() => {
          versionResetTimer = null;
          if (!disposed) renderAllVersionFooters();
        }, 4600);
      }
    } else {
      versionState = { ...versionState, status: 'error', reason: 'network' };
    }
    renderAllVersionFooters();
  };

  const triggerSelfUpdate = async () => {
    if (versionBusy || !versionState.latestVersion) return;
    versionBusy = 'updating';
    renderAllVersionFooters();
    const res = await sendAction('applyUpdate', { version: versionState.latestVersion }, 40_000);
    if (disposed) return;
    versionBusy = '';
    if (res?.status === 'updated') {
      versionState = {
        ...versionState,
        status: 'updated',
        latestVersion: res.version || versionState.latestVersion,
        reason: '',
      };
    } else {
      versionState = {
        ...versionState,
        status: 'error',
        reason: res?.reason || 'install',
      };
    }
    renderAllVersionFooters();
  };

  const createWidget = entry => {
    const host = document.createElement('div');
    host.setAttribute('data-agy-git-monitor-host', '');
    host.setAttribute('translate', 'no');
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      `<style>${cssText}</style>` +
      `<div class="agm-root" data-el="root">` +
      `  <button type="button" class="agm-pill" data-el="pill" aria-haspopup="listbox" aria-expanded="false">` +
      `    ${BRANCH_SVG}` +
      `    <span class="agm-label" data-el="label"></span>` +
      `    <span class="agm-dirty" data-el="dirty" hidden></span>` +
      `    ${CHEV_SVG}` +
      `  </button>` +
      `  <div class="agm-pop" data-el="pop" popover="manual" role="dialog" aria-label="Switch Git branch">` +
      `    <div class="agm-header" data-el="header">` +
      `      <div class="agm-current" data-el="current">` +
      `        <span data-el="currentIcon">${CURRENT_CHECK_SVG}</span>` +
      `        <span class="agm-current-name" data-el="currentName"></span>` +
      `        <span class="agm-dirty" data-el="currentDirty" hidden></span>` +
      `      </div>` +
      `      <div class="agm-search-wrap" data-el="searchWrap">` +
      `        ${SEARCH_SVG}` +
      `        <input type="text" class="agm-search" data-el="search" placeholder="Search..." autocomplete="off" spellcheck="false" aria-label="Filter local branches"/>` +
      `        <button type="button" class="agm-clear" data-el="clear" aria-label="Clear search" hidden>×</button>` +
      `      </div>` +
      `    </div>` +
      `    <div class="agm-list" data-el="list" role="listbox"></div>` +
      `    <div class="agm-status" data-el="status" role="status" aria-live="polite"></div>` +
      `    <div class="agm-footer" data-el="footer">` +
      `      <span class="agm-ver-left">` +
      `        <span class="agm-ver-dot" data-el="verDot" hidden></span>` +
      `        <span class="agm-ver-text" data-el="verText"></span>` +
      `      </span>` +
      `      <span class="agm-ver-right" data-el="verRight"></span>` +
      `    </div>` +
      `  </div>` +
      `</div>`;

    const root = shadow.querySelector('[data-el="root"]');
    const pill = shadow.querySelector('[data-el="pill"]');
    const label = shadow.querySelector('[data-el="label"]');
    const dirty = shadow.querySelector('[data-el="dirty"]');
    const pop = shadow.querySelector('[data-el="pop"]');
    const header = shadow.querySelector('[data-el="header"]');
    const currentEl = shadow.querySelector('[data-el="current"]');
    const currentIcon = shadow.querySelector('[data-el="currentIcon"]');
    const currentName = shadow.querySelector('[data-el="currentName"]');
    const currentDirty = shadow.querySelector('[data-el="currentDirty"]');
    const searchWrap = shadow.querySelector('[data-el="searchWrap"]');
    const search = shadow.querySelector('[data-el="search"]');
    const clearBtn = shadow.querySelector('[data-el="clear"]');
    const listEl = shadow.querySelector('[data-el="list"]');
    const statusEl = shadow.querySelector('[data-el="status"]');
    const verDot = shadow.querySelector('[data-el="verDot"]');
    const verText = shadow.querySelector('[data-el="verText"]');
    const verRight = shadow.querySelector('[data-el="verRight"]');

    const ui = {
      host,
      shadow,
      root,
      pill,
      label,
      dirty,
      pop,
      search,
      clearBtn,
      listEl,
      statusEl,
      open: false,
      query: '',
      activeIndex: 0,
      switchingBranch: '',
      errorText: '',
      visibleBranches: [],
      resizeObserver: null,
      layoutRaf: 0,
    };

    const positionPopover = () => {
      if (!ui.open || !pop.matches(':popover-open')) return;
      const pr = pill.getBoundingClientRect();
      if (pr.width <= 0 || pr.height <= 0) {
        closePopover(false);
        return;
      }
      const popRect = pop.getBoundingClientRect();
      const popW = popRect.width || 272;
      const popH = popRect.height || 180;
      const gap = 6;
      const margin = 8;
      let left = pr.right - popW;
      left = Math.max(margin, Math.min(left, innerWidth - popW - margin));
      let top = pr.top - popH - gap;
      if (top < margin) {
        top = Math.min(pr.bottom + gap, innerHeight - popH - margin);
      }
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(Math.max(margin, top)) + 'px';
    };

    const updateCompactMode = () => {
      const width = entry.footer.getBoundingClientRect().width;
      if (!width) return;
      if (width < 430) root.dataset.compact = 'icon';
      else if (width < 560) root.dataset.compact = 'medium';
      else root.removeAttribute('data-compact');
    };

    const renderVersion = () => {
      const cur = versionState.currentVersion ? 'v' + versionState.currentVersion : 'v0.0.0';
      const hasUpdate = versionState.status === 'update' && Boolean(versionState.latestVersion);
      verDot.hidden = !hasUpdate;
      verText.toggleAttribute('data-has-update', hasUpdate);
      let labelText;
      if (versionState.status === 'updated' && versionState.latestVersion) {
        labelText = `agy-git-monitor v${versionState.latestVersion}`;
      } else if (hasUpdate) {
        labelText = `agy-git-monitor ${cur} → v${versionState.latestVersion}`;
      } else {
        labelText = `agy-git-monitor ${cur}`;
      }
      verText.textContent = labelText;
      verText.title = versionState.releaseUrl ? `${labelText} (${versionState.releaseUrl})` : labelText;

      if (versionBusy === 'checking') {
        verRight.innerHTML =
          '<button type="button" class="agm-ver-btn" disabled><span class="agm-spinner agm-spinner-sm" aria-hidden="true"></span>Checking...</button>';
      } else if (versionBusy === 'updating') {
        verRight.innerHTML =
          '<button type="button" class="agm-ver-btn" data-primary="true" disabled><span class="agm-spinner agm-spinner-sm" aria-hidden="true"></span>Updating...</button>';
      } else if (versionState.status === 'updated') {
        verRight.innerHTML = '<span class="agm-ver-note">Updated · Reloading...</span>';
      } else if (hasUpdate) {
        verRight.innerHTML =
          '<button type="button" class="agm-ver-btn" data-ver-action="update" data-primary="true">Update</button>';
      } else if (versionState.status === 'error') {
        verRight.innerHTML =
          `<span class="agm-ver-note" data-tone="error">${escapeHtml(formatUpdateReason(versionState.reason))}</span>` +
          '<button type="button" class="agm-ver-btn" data-ver-action="check">Retry</button>';
      } else if (versionState.status === 'current' && Date.now() < versionState.manualCurrentUntil) {
        verRight.innerHTML = '<span class="agm-ver-note">Up to date</span>';
      } else {
        verRight.innerHTML =
          '<button type="button" class="agm-ver-btn" data-ver-action="check">Check</button>';
      }
      if (ui.open) requestAnimationFrame(positionPopover);
    };

    const syncHeaderSearchState = () => {
      const searching = shadow.activeElement === search || Boolean(ui.query);
      header.toggleAttribute('data-searching', searching);
    };

    const renderList = () => {
      const data = entry.data;
      const excludeCurrent = !data?.detached;
      const branches = filterBranches(data?.branches || [], ui.query, { excludeCurrent });
      ui.visibleBranches = branches;
      if (ui.activeIndex >= branches.length) ui.activeIndex = Math.max(0, branches.length - 1);
      if (ui.activeIndex < 0) ui.activeIndex = 0;

      if (data?.detached) {
        currentIcon.hidden = true;
        currentName.dataset.detached = 'true';
        currentName.innerHTML = `<span class="agm-detached-at">@</span>${escapeHtml(data.shortSha || data.branch)}`;
        currentEl.title = `Detached HEAD at @${data.shortSha || data.branch}`;
      } else {
        currentIcon.hidden = false;
        currentName.removeAttribute('data-detached');
        currentName.textContent = data?.branch || '';
        currentEl.title = `Current branch: ${data?.branch || ''}`;
      }
      currentDirty.hidden = !data?.dirty;
      syncHeaderSearchState();

      if (!branches.length) {
        const emptyText = ui.query ? 'No matching branches' : 'No other local branches';
        listEl.innerHTML = `<div class="agm-empty">${emptyText}</div>`;
      } else {
        const html = branches
          .map((item, idx) => {
            const isSwitching = ui.switchingBranch === item.name;
            const isDisabled = Boolean(ui.switchingBranch);
            const activeAttr = idx === ui.activeIndex ? ' data-active="true"' : '';
            const disabledAttr = isDisabled ? ' disabled' : '';
            const endHtml = isSwitching
              ? '<span class="agm-spinner" aria-hidden="true"></span>'
              : item.relativeDate
                ? `<span class="agm-row-age">${escapeHtml(item.relativeDate)}</span>`
                : '';
            return (
              `<button type="button" class="agm-row" role="option" data-branch="${escapeHtml(item.name)}" data-idx="${idx}"` +
              ` title="${escapeHtml(item.name)}"${activeAttr}${disabledAttr}>` +
              `<span class="agm-row-main"><span class="agm-row-name">${escapeHtml(item.name)}</span></span>` +
              `<span class="agm-row-end">${endHtml}</span>` +
              `</button>`
            );
          })
          .join('');
        listEl.innerHTML = html;
      }

      statusEl.textContent = ui.errorText || '';
      clearBtn.hidden = !ui.query;
      renderVersion();
      if (ui.open) requestAnimationFrame(positionPopover);
    };

    const renderPill = () => {
      const data = entry.data;
      if (!data?.isGit || !data.branch) {
        host.hidden = true;
        if (ui.open) closePopover(false);
        return;
      }
      host.hidden = false;
      if (data.detached) {
        label.dataset.detached = 'true';
        label.innerHTML = `<span class="agm-detached-at">@</span>${escapeHtml(data.branch)}`;
      } else {
        label.removeAttribute('data-detached');
        if (label.textContent !== data.branch) label.textContent = data.branch;
      }
      dirty.hidden = !data.dirty;
      const dirtyNote = data.dirty
        ? ` · ${data.changedCount || 1} uncommitted ${data.changedCount === 1 ? 'change' : 'changes'}`
        : '';
      const headLabel = data.detached ? `Detached HEAD @${data.branch}` : data.branch;
      pill.title = `${headLabel}${dirtyNote}`;
      pill.setAttribute('aria-label', `Git branch: ${headLabel}${dirtyNote}`);
      updateCompactMode();
      if (ui.open) renderList();
    };

    const closePopover = (restoreFocus = false) => {
      if (!ui.open) return;
      ui.open = false;
      ui.query = '';
      ui.errorText = '';
      ui.activeIndex = 0;
      search.value = '';
      header.removeAttribute('data-searching');
      pill.setAttribute('aria-expanded', 'false');
      try {
        if (pop.matches(':popover-open')) pop.hidePopover();
      } catch {}
      if (restoreFocus) pill.focus({ preventScroll: true });
    };

    const openPopover = () => {
      if (!entry.data?.isGit) return;
      // Close any other open git-monitor popover in split panes.
      for (const other of panes.values()) {
        if (other !== entry) other.ui?.closePopover(false);
      }
      ui.open = true;
      ui.query = '';
      ui.errorText = '';
      ui.activeIndex = 0;
      search.value = '';
      pill.setAttribute('aria-expanded', 'true');
      renderList();
      try {
        if (!pop.matches(':popover-open')) pop.showPopover();
      } catch {}
      positionPopover();
      requestAnimationFrame(() => positionPopover());
      // Immediately refresh repo state so newly created branches / dirty state appear at once.
      sendAction('refresh', { paneKey: entry.key }).then(res => {
        if (disposed || !res?.ok || !res.state) return;
        entry.data = res.state;
        renderPill();
      });
    };

    const executeSwitch = async branchName => {
      if (!branchName || ui.switchingBranch) return;
      const currentItem = (entry.data?.branches || []).find(b => b.name === branchName);
      if (currentItem?.current && !entry.data?.detached) {
        closePopover(true);
        return;
      }
      ui.switchingBranch = branchName;
      ui.errorText = '';
      renderList();
      const res = await sendAction('switch', { paneKey: entry.key, branch: branchName });
      if (disposed) return;
      ui.switchingBranch = '';
      if (res?.state) entry.data = res.state;
      if (res?.ok) {
        closePopover(true);
        renderPill();
      } else {
        ui.errorText = res?.error || 'Failed to switch branch.';
        renderPill();
      }
    };

    for (const evtName of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      pill.addEventListener(evtName, event => event.stopPropagation());
    }

    pill.addEventListener('click', () => {
      if (ui.open) closePopover(false);
      else openPopover();
    });

    // Prevent pointer/mouse/keyboard/input events inside the top-layer popover
    // from bubbling out of the shadow host into Antigravity's agent-input-box
    // (which otherwise steals focus back to the main composer editor).
    for (const evtName of [
      'pointerdown',
      'mousedown',
      'mouseup',
      'click',
      'dblclick',
      'focusin',
      'keydown',
      'keypress',
      'keyup',
      'beforeinput',
      'input',
      'compositionstart',
      'compositionupdate',
      'compositionend',
    ]) {
      pop.addEventListener(evtName, event => event.stopPropagation());
    }

    searchWrap.addEventListener('mousedown', event => {
      if (event.target === clearBtn) return;
      if (event.target !== search) {
        event.preventDefault();
        search.focus({ preventScroll: true });
      }
    });

    search.addEventListener('focus', syncHeaderSearchState);
    search.addEventListener('blur', syncHeaderSearchState);

    search.addEventListener('input', () => {
      ui.query = search.value;
      ui.activeIndex = 0;
      ui.errorText = '';
      renderList();
    });

    clearBtn.addEventListener('click', event => {
      event.stopPropagation();
      ui.query = '';
      ui.activeIndex = 0;
      search.value = '';
      renderList();
      search.focus({ preventScroll: true });
    });

    listEl.addEventListener('mousedown', event => {
      if (event.target.closest('.agm-row')) event.preventDefault();
    });

    listEl.addEventListener('click', event => {
      const row = event.target.closest('.agm-row');
      if (!row || row.disabled) return;
      event.stopPropagation();
      const branch = row.getAttribute('data-branch');
      if (branch) void executeSwitch(branch);
    });

    listEl.addEventListener('mousemove', event => {
      const row = event.target.closest('.agm-row');
      if (!row) return;
      const idx = Number(row.getAttribute('data-idx'));
      if (Number.isInteger(idx) && idx !== ui.activeIndex) {
        ui.activeIndex = idx;
        for (const el of listEl.querySelectorAll('.agm-row')) {
          el.toggleAttribute('data-active', Number(el.getAttribute('data-idx')) === idx);
        }
      }
    });

    const onKeyDown = event => {
      if (!ui.open) return;
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePopover(true);
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const total = ui.visibleBranches.length;
        if (!total) return;
        ui.activeIndex = event.key === 'ArrowDown' ? (ui.activeIndex + 1) % total : (ui.activeIndex - 1 + total) % total;
        renderList();
        const activeRow = listEl.querySelector(`[data-idx="${ui.activeIndex}"]`);
        activeRow?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      if (event.key === 'Enter') {
        const picked = ui.visibleBranches[ui.activeIndex];
        if (picked) {
          event.preventDefault();
          event.stopPropagation();
          void executeSwitch(picked.name);
        }
        return;
      }
      if (
        shadow.activeElement !== search &&
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        search.focus({ preventScroll: true });
        search.value += event.key;
        ui.query = search.value;
        ui.activeIndex = 0;
        ui.errorText = '';
        renderList();
      }
    };

    const onOutsideClick = event => {
      if (!ui.open) return;
      const path = event.composedPath ? event.composedPath() : [];
      if (!path.includes(host)) closePopover(false);
    };

    const onViewportChange = () => {
      updateCompactMode();
      if (ui.open) positionPopover();
    };

    document.addEventListener('pointerdown', onOutsideClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);

    if (typeof ResizeObserver !== 'undefined') {
      ui.resizeObserver = new ResizeObserver(() => {
        if (ui.layoutRaf) return;
        ui.layoutRaf = requestAnimationFrame(() => {
          ui.layoutRaf = 0;
          if (!disposed) onViewportChange();
        });
      });
      ui.resizeObserver.observe(entry.footer);
    }

    verRight.addEventListener('click', event => {
      const btn = event.target.closest('[data-ver-action]');
      if (!btn || btn.disabled) return;
      event.stopPropagation();
      const action = btn.getAttribute('data-ver-action');
      if (action === 'check') void triggerVersionCheck();
      else if (action === 'update') void triggerSelfUpdate();
    });

    ui.renderPill = renderPill;
    ui.renderVersion = renderVersion;
    ui.closePopover = closePopover;
    ui.mount = () => {
      if (ui.open && host.isConnected) return;
      const target = findRightMountTarget(entry.footer, entry.footerLeft);
      if (!target?.parent) return;
      if (host.parentElement !== target.parent || (target.before && host.nextSibling !== target.before && target.parent.firstChild !== host)) {
        if (target.before && target.before.parentElement === target.parent && target.before !== host) {
          target.parent.insertBefore(host, target.before);
        } else if (host.parentElement !== target.parent) {
          target.parent.appendChild(host);
        }
      }
    };
    ui.dispose = () => {
      closePopover(false);
      document.removeEventListener('pointerdown', onOutsideClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      ui.resizeObserver?.disconnect();
      if (ui.layoutRaf) cancelAnimationFrame(ui.layoutRaf);
      host.remove();
    };
    return ui;
  };

  const removePane = (footer, entry) => {
    entry.observer?.disconnect();
    entry.ui?.dispose();
    panes.delete(footer);
  };

  const sync = () => {
    if (disposed) return [];
    const detected = findMainComposers();
    const path = location.pathname;
    const pathId = path.match(/\/c\/([0-9a-f-]{36})/i)?.[1] || '';
    const activeFooters = new Set(detected.map(item => item.footer));
    for (const [footer, entry] of [...panes]) {
      if (!activeFooters.has(footer) || !footer.isConnected) removePane(footer, entry);
    }

    for (const item of detected) {
      const domId = conversationIdOf(item.view);
      const conversationId = domId || (item.primary && item.hasView ? pathId : '');
      let entry = panes.get(item.footer);
      if (!entry) {
        let observer = null;
        if (item.view) {
          observer = new MutationObserver(() => sync());
          observer.observe(item.view, { attributes: true, attributeFilter: ['data-cascade-id'] });
        }
        entry = {
          key: 'pane-' + nextPaneId++,
          footer: item.footer,
          footerLeft: item.footerLeft,
          view: item.view,
          primary: item.primary,
          focused: item.focused,
          conversationId,
          dataPath: path,
          data: null,
          ui: null,
          observer,
        };
        entry.ui = createWidget(entry);
        panes.set(item.footer, entry);
      } else {
        if (entry.view !== item.view) {
          entry.observer?.disconnect();
          entry.observer = null;
          if (item.view) {
            entry.observer = new MutationObserver(() => sync());
            entry.observer.observe(item.view, { attributes: true, attributeFilter: ['data-cascade-id'] });
          }
          entry.view = item.view;
        }
        if (entry.conversationId !== conversationId || (!domId && entry.dataPath !== path)) {
          entry.data = null;
          entry.ui?.renderPill();
        }
        entry.footerLeft = item.footerLeft;
        entry.primary = item.primary;
        entry.focused = item.focused;
        entry.conversationId = conversationId;
        entry.dataPath = path;
      }
      entry.ui.mount();
    }

    return [...panes.values()];
  };

  const timer = setInterval(() => sync(), 1500);

  const api = {
    owner,
    hash,
    readState(caller) {
      if (caller < owner) return 'superseded';
      if (caller !== owner || disposed) return null;
      const list = sync();
      return {
        owner,
        hash,
        path: location.pathname,
        panes: list.map(entry => {
          const hints = entry.conversationId ? { workspaceUri: '', projectId: '' } : readFiberWorkspaceHints(entry.footer);
          return {
            key: entry.key,
            primary: entry.primary,
            focused: entry.focused,
            conversationId: entry.conversationId,
            workspaceUri: hints.workspaceUri,
            projectId: hints.projectId,
            loaded: Boolean(entry.data),
          };
        }),
      };
    },
    apply(paneKey, state, caller) {
      if (caller < owner) return 'superseded';
      if (caller !== owner || disposed) return false;
      const entry = [...panes.values()].find(item => item.key === paneKey);
      if (!entry) return false;
      entry.data = state || { isGit: false };
      entry.ui.mount();
      entry.ui.renderPill();
      return true;
    },
    applyVersion(nextVersion, caller) {
      if (caller < owner) return 'superseded';
      if (caller !== owner || disposed) return false;
      if (nextVersion && typeof nextVersion === 'object') {
        versionState = {
          ...versionState,
          status: nextVersion.status || versionState.status,
          currentVersion: nextVersion.currentVersion || versionState.currentVersion,
          latestVersion: nextVersion.latestVersion || '',
          releaseUrl: nextVersion.releaseUrl || '',
          reason: nextVersion.reason || '',
        };
        renderAllVersionFooters();
      }
      return true;
    },
    resolveAction(reqId, result, caller) {
      if (caller < owner) return 'superseded';
      if (caller !== owner || disposed) return false;
      const pending = pendingActions.get(String(reqId));
      if (!pending) return false;
      clearTimeout(pending.timer);
      pendingActions.delete(String(reqId));
      pending.resolve(result);
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(timer);
      if (versionResetTimer) clearTimeout(versionResetTimer);
      for (const pending of pendingActions.values()) {
        clearTimeout(pending.timer);
        pending.resolve({ ok: false, error: 'Plugin reloaded.' });
      }
      pendingActions.clear();
      for (const [footer, entry] of [...panes]) removePane(footer, entry);
      for (const stale of document.querySelectorAll('[data-agy-git-monitor-host]')) stale.remove();
      if (globalThis.__agyGitMonitor === api) delete globalThis.__agyGitMonitor;
    },
  };

  globalThis.__agyGitMonitor = api;
  sync();
  return true;
}

export function buildRuntimeBundle(owner, sessionToken, currentVersion = '') {
  const functions = [
    escapeHtml,
    filterBranches,
    formatUpdateReason,
    findMainComposers,
    conversationIdOf,
    readFiberWorkspaceHints,
    findRightMountTarget,
    installGitMonitorRuntime,
  ]
    .map(fn => fn.toString())
    .join('\n');

  const source = functions + '\nconst COMPOSER_UI_CSS=' + JSON.stringify(COMPOSER_UI_CSS) + ';';
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16);
  const code =
    `(()=>{const INSTANCE_TS=${Number(owner)};` +
    `if(globalThis.__agyGitMonitor?.owner>INSTANCE_TS)return 'superseded';` +
    `${source}\n` +
    `return installGitMonitorRuntime(INSTANCE_TS,${JSON.stringify(hash)},${JSON.stringify(sessionToken)},${JSON.stringify(BINDING_NAME)},COMPOSER_UI_CSS,${JSON.stringify(currentVersion)});})()`;
  return { code, hash };
}
