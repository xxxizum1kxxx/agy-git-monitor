import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { downloadArchive, readRuntimeArchive } from '../sidecars/agy_git_monitor/update_archive.mjs';

export function buildUstarArchive(entries) {
  const blocks = [];
  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content || '', 'utf8');
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, 100, 'utf8');
    header.write('0000644\0', 100, 8, 'latin1');
    header.write('0000000\0', 108, 8, 'latin1');
    header.write('0000000\0', 116, 8, 'latin1');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'latin1');
    header.write('00000000000\0', 136, 12, 'latin1');
    header.fill(32, 148, 156);
    header[156] = entry.type ?? 48; // '0' regular file
    header.write('ustar\0', 257, 6, 'latin1');
    header.write('00', 263, 2, 'latin1');

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'latin1');

    blocks.push(header);
    if (data.length > 0) {
      const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512, 0);
      data.copy(padded);
      blocks.push(padded);
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(blocks));
}

describe('update_archive', () => {
  it('extracts allowlisted root and sidecar files while skipping GitHub pax header', async () => {
    const paxComment = '52 comment=0123456789abcdef0123456789abcdef01234567\n';
    const archive = buildUstarArchive([
      { name: 'pax_global_header', type: 103, content: paxComment },
      { name: 'xxxizum1kxxx-agy-git-monitor-0123456/', type: 53, content: '' },
      { name: 'xxxizum1kxxx-agy-git-monitor-0123456/plugin.json', content: '{"name":"agy-git-monitor","version":"0.2.0"}' },
      { name: 'xxxizum1kxxx-agy-git-monitor-0123456/sidecars/agy_git_monitor/server.mjs', content: 'export {};\n' },
      { name: 'xxxizum1kxxx-agy-git-monitor-0123456/test/ignored.test.mjs', content: 'ignored' },
    ]);

    const files = await readRuntimeArchive(archive);
    assert.equal(files.has('plugin.json'), true);
    assert.equal(files.has('sidecars/agy_git_monitor/server.mjs'), true);
    assert.equal(files.has('test/ignored.test.mjs'), false);
  });

  it('rejects path traversal and symlinks in archives', async () => {
    const traversal = buildUstarArchive([
      { name: 'repo-root/../evil.mjs', content: 'bad' },
    ]);
    await assert.rejects(() => readRuntimeArchive(traversal), { reason: 'archive' });

    const symlink = buildUstarArchive([
      { name: 'repo-root/plugin.json', type: 50, content: '' }, // '2' symlink
    ]);
    await assert.rejects(() => readRuntimeArchive(symlink), { reason: 'archive' });
  });

  it('enforces GitHub-only HTTPS host allowlist on redirects', async () => {
    await assert.rejects(
      () =>
        downloadArchive('https://api.github.com/repos/xxxizum1kxxx/agy-git-monitor/tarball/v0.2.0', {
          fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/tar.gz' } }),
        }),
      { reason: 'redirect' },
    );

    const payload = Buffer.from('fake-tar-gz');
    const ok = await downloadArchive('https://api.github.com/repos/xxxizum1kxxx/agy-git-monitor/tarball/v0.2.0', {
      fetchImpl: async url => {
        if (url.startsWith('https://api.github.com/')) {
          return new Response(null, { status: 302, headers: { location: 'https://codeload.github.com/xxxizum1kxxx/agy-git-monitor/legacy.tar.gz/v0.2.0' } });
        }
        return new Response(payload, { status: 200 });
      },
    });
    assert.deepEqual(ok, payload);
  });
});
