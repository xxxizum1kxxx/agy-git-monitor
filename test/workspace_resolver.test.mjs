import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createWorkspaceResolver,
  extractMetadataWorkspacePaths,
  uriToLocalPath,
} from '../sidecars/agy_git_monitor/workspace_resolver.mjs';

describe('workspace_resolver', () => {
  it('parses file:// URIs including encoded spaces and unicode', () => {
    assert.equal(uriToLocalPath('file:///home/wentao/Code/agy-git-monitor'), '/home/wentao/Code/agy-git-monitor');
    assert.equal(uriToLocalPath('file:///home/wentao/My%20Repo/%E6%B5%8B%E8%AF%95'), '/home/wentao/My Repo/测试');
    assert.equal(uriToLocalPath('https://example.com/repo'), null);
    assert.equal(uriToLocalPath(''), null);
  });

  it('extracts deduplicated workspace paths and projectId from agentapi metadata', () => {
    const extracted = extractMetadataWorkspacePaths({
      response: {
        conversationMetadata: {
          metadata: {
            projectId: 'cdaf6d2a-583a-4cec-8c56-ac3cb04693dd',
            workspaces: [
              {
                workspaceFolderAbsoluteUri: 'file:///home/wentao/Code/agy-git-monitor',
                gitRootAbsoluteUri: '',
              },
            ],
            workspaceUris: [
              'file:///home/wentao/Code/agy-git-monitor',
              'file:///home/wentao/Code/other-repo',
            ],
          },
        },
      },
    });
    assert.equal(extracted.projectId, 'cdaf6d2a-583a-4cec-8c56-ac3cb04693dd');
    assert.deepEqual(extracted.paths, [
      '/home/wentao/Code/agy-git-monitor',
      '/home/wentao/Code/other-repo',
    ]);
  });

  it('caches conversation lookups and resolves new conversations via workspaceUri or projectId', async () => {
    let clock = 1000;
    let metadataCalls = 0;
    const fakeRepo = { repoRoot: '/tmp/repo-a', repoName: 'repo-a', gitDir: '/tmp/repo-a/.git', gitCommonDir: '/tmp/repo-a/.git' };

    const resolver = createWorkspaceResolver({
      now: () => clock,
      fetchMetadata: async () => {
        metadataCalls++;
        return {
          response: {
            conversationMetadata: {
              metadata: {
                projectId: '11111111-1111-1111-1111-111111111111',
                workspaceUris: ['file:///tmp/repo-a'],
              },
            },
          },
        };
      },
      resolveRepo: async dir => (dir === '/tmp/repo-a' ? fakeRepo : null),
      listProjectConversations: async () => [],
    });

    const convId = '54d7d591-15a7-4d8c-93e4-ba1f669bb65d';
    const first = await resolver.resolvePane({ conversationId: convId });
    assert.deepEqual(first, fakeRepo);
    assert.equal(metadataCalls, 1);

    // Cached hit within TTL
    clock += 5000;
    const second = await resolver.resolvePane({ conversationId: convId });
    assert.deepEqual(second, fakeRepo);
    assert.equal(metadataCalls, 1);

    // New conversation resolved by cached projectId mapping
    const byProject = await resolver.resolvePane({ projectId: '11111111-1111-1111-1111-111111111111' });
    assert.deepEqual(byProject, fakeRepo);

    // New conversation resolved directly by workspaceUri
    const byUri = await resolver.resolvePane({ workspaceUri: 'file:///tmp/repo-a' });
    assert.deepEqual(byUri, fakeRepo);

    // Non-git directory returns null
    const nonGit = await resolver.resolvePane({ workspaceUri: 'file:///tmp/not-a-repo' });
    assert.equal(nonGit, null);
  });
});
