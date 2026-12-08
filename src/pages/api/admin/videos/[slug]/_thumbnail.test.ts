// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({
    readVideoThumbnail: vi.fn(),
    saveVideoThumbnail: vi.fn(),
    fetchYouTubeThumbnail: vi.fn(),
}));

vi.mock('@/lib/admin/videos-files', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/videos-files')>()),
    ...files,
}));

import { MAX_THUMBNAIL_UPLOAD_BYTES, VideoValidationError } from '@/lib/admin/videos-files';
import { GET, POST, PUT } from './thumbnail';

type Context = Parameters<typeof GET>[0];

function context(slug: string, init: RequestInit = {}) {
    const request = new Request(`http://localhost/api/admin/videos/${slug}/thumbnail`, init);
    return { request, params: { slug }, url: new URL(request.url) } as unknown as Context;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DEV', true);
});
afterEach(() => vi.unstubAllEnvs());

describe('GET thumbnail', () => {
    it('sert la vignette sans cache, 404 sinon', async () => {
        files.readVideoThumbnail.mockResolvedValueOnce(Buffer.from('jpg'));
        const response = await GET(context('a'));
        expect(response.headers.get('content-type')).toBe('image/jpeg');
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.text()).toBe('jpg');
        files.readVideoThumbnail.mockResolvedValueOnce(null);
        expect((await GET(context('a'))).status).toBe(404);
        expect((await GET(context('A_b'))).status).toBe(400);
    });
});

describe('PUT thumbnail', () => {
    it('enregistre l’image envoyée', async () => {
        files.saveVideoThumbnail.mockResolvedValue({ width: 1920, height: 1080 });
        const response = await PUT(
            context('a', { method: 'PUT', headers: { 'content-type': 'image/png' }, body: 'png' }),
        );
        expect(await response.json()).toEqual({ ok: true, width: 1920, height: 1080 });
        expect(String(files.saveVideoThumbnail.mock.calls[0][1])).toBe('png');
    });

    it('refuse un type, un poids ou un contenu invalides', async () => {
        expect((await PUT(context('a', { method: 'PUT', body: 'x' }))).status).toBe(415);
        const heavy = await PUT(
            context('a', {
                method: 'PUT',
                headers: { 'content-type': 'image/jpeg', 'content-length': String(MAX_THUMBNAIL_UPLOAD_BYTES + 1) },
                body: 'x',
            }),
        );
        expect(heavy.status).toBe(413);
        const tooBig = new Uint8Array(MAX_THUMBNAIL_UPLOAD_BYTES + 1);
        expect(
            (await PUT(context('a', { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: tooBig })))
                .status,
        ).toBe(413);
        expect(
            (await PUT(context('a', { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: '' }))).status,
        ).toBe(400);
        expect((await PUT(context('../a', { method: 'PUT' }))).status).toBe(400);
        files.saveVideoThumbnail.mockRejectedValue(new VideoValidationError('Image illisible'));
        const unreadable = await PUT(
            context('a', { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: 'x' }),
        );
        expect(unreadable.status).toBe(400);
        expect(files.saveVideoThumbnail).toHaveBeenCalledTimes(1);
    });
});

describe('POST thumbnail', () => {
    it('reprend la vignette YouTube', async () => {
        files.fetchYouTubeThumbnail.mockResolvedValue(Buffer.from('yt'));
        files.saveVideoThumbnail.mockResolvedValue({ width: 1280, height: 720 });
        const response = await POST(
            context('a', { method: 'POST', body: JSON.stringify({ videoUrl: 'https://youtu.be/abcdefghijk' }) }),
        );
        expect(await response.json()).toEqual({ ok: true, width: 1280, height: 720 });
        expect(files.fetchYouTubeThumbnail).toHaveBeenCalledWith('abcdefghijk');
    });

    it('refuse une URL qui n’est pas YouTube et traduit les échecs', async () => {
        const refused = await POST(
            context('a', { method: 'POST', body: JSON.stringify({ videoUrl: 'https://example.org' }) }),
        );
        expect(refused.status).toBe(400);
        expect(files.fetchYouTubeThumbnail).not.toHaveBeenCalled();
        expect((await POST(context('../a', { method: 'POST' }))).status).toBe(400);
        files.fetchYouTubeThumbnail.mockRejectedValue(new VideoValidationError('Vignette YouTube introuvable'));
        const missing = await POST(
            context('a', { method: 'POST', body: JSON.stringify({ videoUrl: 'https://youtu.be/abcdefghijk' }) }),
        );
        expect(await missing.json()).toEqual({ error: 'Vignette YouTube introuvable' });
    });

    it('renvoie 404 hors dev', async () => {
        vi.stubEnv('DEV', false);
        for (const handler of [GET, PUT, POST]) expect((await handler(context('a'))).status).toBe(404);
    });
});
