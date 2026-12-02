import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildRuntimeBundle, escapeHtml, filterBranches } from '../sidecars/agy_git_monitor/composer_ui.mjs';

describe('composer_ui', () => {
  it('builds a syntactically valid runtime bundle with deterministic hash and version', () => {
    const a = buildRuntimeBundle(1700000000000, 'tok-a', '0.1.0');
    const b = buildRuntimeBundle(1700000000001, 'tok-b', '0.1.0');
    assert.equal(a.hash.length, 16);
    assert.equal(a.hash, b.hash);
    assert.doesNotThrow(() => new Function(a.code));
    assert.match(a.code, /__agyGitMonitor/);
    assert.match(a.code, /__agyGitMonitorCall/);
    assert.match(a.code, /applyVersion/);
    assert.match(a.code, /"0\.1\.0"/);
  });

  it('filters branches with prefix matches prioritized over substring matches and optional current exclusion', () => {
    const branches = [
      { name: 'main', current: true },
      { name: 'fix/main-bug', current: false },
      { name: 'maintenance', current: false },
      { name: 'feat/git-pill', current: false },
    ];
    assert.deepEqual(
      filterBranches(branches, 'main').map(b => b.name),
      ['main', 'maintenance', 'fix/main-bug'],
    );
    assert.deepEqual(
      filterBranches(branches, 'main', { excludeCurrent: true }).map(b => b.name),
      ['maintenance', 'fix/main-bug'],
    );
    assert.deepEqual(
      filterBranches(branches, '', { excludeCurrent: true }).map(b => b.name),
      ['fix/main-bug', 'maintenance', 'feat/git-pill'],
    );
    assert.deepEqual(
      filterBranches(branches, 'GIT').map(b => b.name),
      ['feat/git-pill'],
    );
    assert.deepEqual(filterBranches(branches, '   ').length, 4);
    assert.deepEqual(filterBranches(branches, 'nonexistent'), []);
  });

  it('escapes special HTML characters in branch names', () => {
    assert.equal(escapeHtml('feat/<script>"x"&\'y\''), 'feat/&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;');
  });
});
