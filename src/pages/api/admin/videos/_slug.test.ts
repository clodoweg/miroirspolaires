// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({ readVideo: vi.fn(), writeVideo: vi.fn(), deleteVideo: vi.fn() }));

vi.mock('@/lib/admin/videos-files', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/videos-files')>()),
    ...files,
}));

import { ContentConflictError } from '@/lib/admin/stores/content-writer';
import { DELETE, GET, PUT } from './[slug]';

type Context = Parameters<typeof GET>[0];

function context(slug: string, init: RequestInit = {}) {
    const request = new Request(`http://localhost/api/admin/videos/${slug}`, init);
    return { request, params: { slug }, url: new URL(request.url) } as unknown as Context;
}

const FRONTMATTER = { title: 'T' };

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DEV', true);
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/admin/videos/[slug]', () => {
    it('lit une vidéo, 404 si elle manque, 400 si le slug est invalide', async () => {
        files.readVideo.mockResolvedValueOnce({ slug: 'a' });
        expect(await (await GET(context('a'))).json()).toEqual({ slug: 'a' });
        files.readVideo.mockResolvedValueOnce(null);
        expect((await GET(context('a'))).status).toBe(404);
        expect((await GET(context('..'))).status).toBe(400);
    });

    it('enregistre avec la révision lue', async () => {
        files.writeVideo.mockResolvedValue({ slug: 'a', revision: 'r2' });
        const response = await PUT(
            context('a', {
                method: 'PUT',
                body: JSON.stringify({ frontmatter: FRONTMATTER, body: 'B', revision: 'r1' }),
            }),
        );
        expect(await response.json()).toEqual({ slug: 'a', revision: 'r2' });
        expect(files.writeVideo).toHaveBeenCalledWith('a', FRONTMATTER, 'B', { expectedRevision: 'r1' });
    });

    it('refuse une saisie incomplète et signale un conflit', async () => {
        expect((await PUT(context('a', { method: 'PUT', body: '{}' }))).status).toBe(400);
        expect((await PUT(context('_a', { method: 'PUT', body: '{}' }))).status).toBe(400);
        files.writeVideo.mockRejectedValue(new ContentConflictError('src/content/videos/a.md'));
        const conflict = await PUT(
            context('a', { method: 'PUT', body: JSON.stringify({ frontmatter: FRONTMATTER, body: 'B', revision: 7 }) }),
        );
        expect(conflict.status).toBe(409);
        expect(files.writeVideo).toHaveBeenCalledWith('a', FRONTMATTER, 'B', { expectedRevision: undefined });
    });

    it('supprime une vidéo', async () => {
        expect(await (await DELETE(context('a', { method: 'DELETE' }))).json()).toEqual({ ok: true });
        expect(files.deleteVideo).toHaveBeenCalledWith('a');
        expect((await DELETE(context('..', { method: 'DELETE' }))).status).toBe(400);
        files.deleteVideo.mockRejectedValue(new ContentConflictError('x'));
        expect((await DELETE(context('a', { method: 'DELETE' }))).status).toBe(409);
    });

    it('renvoie 404 hors dev', async () => {
        vi.stubEnv('DEV', false);
        for (const handler of [GET, PUT, DELETE]) expect((await handler(context('a'))).status).toBe(404);
    });
});
