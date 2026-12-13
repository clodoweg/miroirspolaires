// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    mode: vi.fn(() => 'remote'),
    trigger: vi.fn(async () => ({ runsUrl: 'https://github.com/owner/site/actions/workflows/notion-sync.yml' })),
}));
vi.mock('@/lib/admin/auth/config', () => ({
    getAdminAccessMode: mocks.mode,
    getRemoteAdminConfig: () => ({ productionBranch: 'main' }),
}));
vi.mock('@/lib/admin/notion-sync', () => ({ triggerNotionSync: mocks.trigger }));
vi.mock('@/lib/admin/stores/content-reader', () => ({ getRemoteGitHubClient: () => ({}) }));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: () => null,
}));

import { GitHubApiError } from '@/lib/admin/github/app-client';
import { POST } from './sync';

function context(body: unknown) {
    return {
        locals: {},
        request: new Request('https://admin.test/api/admin/notion/sync', {
            method: 'POST',
            body: JSON.stringify(body),
        }),
    } as unknown as Parameters<typeof POST>[0];
}

afterEach(() => vi.clearAllMocks());

describe('/api/admin/notion/sync', () => {
    it('lance la synchronisation sur la production, forcée seulement si demandé', async () => {
        const response = await POST(context({ force: true }));
        expect(await response.json()).toMatchObject({ ok: true });
        expect(mocks.trigger).toHaveBeenCalledWith(expect.objectContaining({ productionBranch: 'main', force: true }));
        await POST(context({ force: 'oui' }));
        expect(mocks.trigger).toHaveBeenLastCalledWith(expect.objectContaining({ force: false }));
    });

    it('répond 502 si GitHub refuse', async () => {
        mocks.trigger.mockRejectedValueOnce(new GitHubApiError(403, 'refus'));
        expect((await POST(context({}))).status).toBe(502);
    });

    it('n’existe qu’à distance', async () => {
        mocks.mode.mockReturnValue('local');
        expect((await POST(context({}))).status).toBe(501);
        expect(mocks.trigger).not.toHaveBeenCalled();
    });
});
