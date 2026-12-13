// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { GitHubAppClient } from './github/app-client';
import { GitHubApiError } from './github/app-client';
import { triggerNotionSync } from './notion-sync';

function fakeClient(status: number) {
    const request = vi.fn(async () => new Response(null, { status }));
    return { client: { repoPath: '/repos/owner/site', request } as unknown as GitHubAppClient, request };
}

describe('triggerNotionSync', () => {
    it('déclenche notion-sync.yml sur la branche de production, sans archivage', async () => {
        const { client, request } = fakeClient(204);
        const result = await triggerNotionSync({ client, productionBranch: 'main', force: true });
        expect(request).toHaveBeenCalledWith('/repos/owner/site/actions/workflows/notion-sync.yml/dispatches', {
            method: 'POST',
            body: JSON.stringify({ ref: 'main', inputs: { force: 'true', archive_orphans: 'false' } }),
        });
        expect(result.runsUrl).toBe('https://github.com/owner/site/actions/workflows/notion-sync.yml');
    });

    it('lève GitHubApiError si GitHub refuse', async () => {
        const { client } = fakeClient(403);
        await expect(triggerNotionSync({ client, productionBranch: 'main', force: false })).rejects.toBeInstanceOf(
            GitHubApiError,
        );
    });
});
