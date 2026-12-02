import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareVersions, createVersionChecker, parseVersion } from '../sidecars/agy_git_monitor/version_check.mjs';

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe('version_check', () => {
  it('parses and compares SemVer strings accurately', () => {
    assert.equal(parseVersion('v0.1.0')?.version, '0.1.0');
    assert.equal(parseVersion('1.2.3-beta.1')?.pre.join('.'), 'beta.1');
    assert.equal(parseVersion('01.0.0'), null);
    assert.equal(compareVersions('0.2.0', '0.1.0'), 1);
    assert.equal(compareVersions('0.1.0', '0.1.0'), 0);
    assert.equal(compareVersions('0.1.0', '0.10.0'), -1);
    assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 1);
  });

  it('detects up-to-date and available updates, and ignores prereleases', async () => {
    let tag = 'v0.1.0';
    let prerelease = false;
    let calls = 0;
    let clock = 10_000;

    const check = createVersionChecker({
      currentVersion: '0.1.0',
      now: () => clock,
      fetchImpl: async () => {
        calls++;
        return jsonResponse({ tag_name: tag, draft: false, prerelease });
      },
    });

    const cur = await check('auto');
    assert.equal(cur.status, 'current');
    assert.equal(cur.latestVersion, '0.1.0');
    assert.equal(calls, 1);

    // Auto cache hit within 6h TTL
    clock += 60_000;
    const cached = await check('auto');
    assert.equal(cached.status, 'current');
    assert.equal(calls, 1);

    // Manual check bypasses 6h auto cache
    tag = 'v0.2.0';
    const upd = await check('manual', { fresh: true });
    assert.equal(upd.status, 'update');
    assert.equal(upd.latestVersion, '0.2.0');
    assert.match(upd.releaseUrl, /\/releases\/tag\/v0\.2\.0$/);

    // Prerelease is rejected as invalidRelease
    prerelease = true;
    const pre = await check('manual', { fresh: true });
    assert.equal(pre.status, 'error');
    assert.equal(pre.reason, 'invalidRelease');
  });

  it('handles 404 noRelease and rate limits with Retry-After backoff', async () => {
    let clock = 50_000;
    let mode = '404';
    let calls = 0;

    const check = createVersionChecker({
      currentVersion: '0.1.0',
      now: () => clock,
      fetchImpl: async () => {
        calls++;
        if (mode === '404') return jsonResponse({ message: 'Not Found' }, { status: 404 });
        return jsonResponse({ message: 'API rate limit exceeded' }, { status: 403, headers: { 'retry-after': '120' } });
      },
    });

    const missing = await check('manual');
    assert.equal(missing.status, 'error');
    assert.equal(missing.reason, 'noRelease');

    mode = 'rateLimit';
    const limited = await check('manual', { fresh: true });
    assert.equal(limited.status, 'error');
    assert.equal(limited.reason, 'rateLimit');
    assert.equal(limited.retryAt, clock + 120_000);

    // Subsequent check before retryAt does not hit network again
    const beforeCalls = calls;
    const cachedLimited = await check('manual', { fresh: true });
    assert.equal(cachedLimited.reason, 'rateLimit');
    assert.equal(calls, beforeCalls);
  });
});
