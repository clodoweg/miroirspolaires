// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({ listVideos: vi.fn(), writeVideo: vi.fn() }));

vi.mock('@/lib/admin/videos-files', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/videos-files')>()),
    ...files,
}));

import { VideoExistsError, VideoValidationError } from '@/lib/admin/videos-files';
import { GET, POST } from './index';

type Context = Parameters<typeof GET>[0];

function context(body?: unknown) {
    const request = new Request('http://localhost/api/admin/videos', {
        method: body === undefined ? 'GET' : 'POST',
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { request, params: {}, url: new URL(request.url) } as unknown as Context;
}

const FRONTMATTER = { title: 'T', date: '2026-01-01', videoUrl: 'https://youtu.be/abcdefghijk' };

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DEV', true);
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/admin/videos', () => {
    it('liste les vidéos', async () => {
        files.listVideos.mockResolvedValue([{ slug: 'a' }]);
        expect(await (await GET(context())).json()).toEqual([{ slug: 'a' }]);
    });

    it('crée une vidéo', async () => {
        files.writeVideo.mockResolvedValue({ slug: 'a', revision: 'r' });
        const response = await POST(context({ slug: 'a', frontmatter: FRONTMATTER, body: 'B' }));
        expect(await response.json()).toEqual({ slug: 'a', revision: 'r' });
        expect(files.writeVideo).toHaveBeenCalledWith('a', FRONTMATTER, 'B', { isNew: true });
    });

    it('refuse une requête incomplète ou un slug invalide', async () => {
        expect((await POST(context('pas du json'))).status).toBe(400);
        expect((await POST(context({ slug: 'a', body: 'B' }))).status).toBe(400);
        expect((await POST(context({ slug: '../a', frontmatter: FRONTMATTER, body: 'B' }))).status).toBe(400);
        expect(files.writeVideo).not.toHaveBeenCalled();
    });

    it('traduit les erreurs de saisie et de doublon', async () => {
        files.writeVideo.mockRejectedValueOnce(new VideoValidationError('Ajoutez d’abord une vignette'));
        const invalid = await POST(context({ slug: 'a', frontmatter: FRONTMATTER, body: 'B' }));
        expect(invalid.status).toBe(400);
        expect(await invalid.json()).toEqual({ error: 'Ajoutez d’abord une vignette' });
        files.writeVideo.mockRejectedValueOnce(new VideoExistsError('a'));
        expect((await POST(context({ slug: 'a', frontmatter: FRONTMATTER, body: 'B' }))).status).toBe(409);
    });

    it('renvoie 404 hors dev', async () => {
        vi.stubEnv('DEV', false);
        expect((await GET(context())).status).toBe(404);
        expect((await POST(context({}))).status).toBe(404);
    });
});
