// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stores = vi.hoisted(() => ({ readText: vi.fn(), commit: vi.fn() }));

vi.mock('@/lib/admin/stores/content-reader', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/stores/content-reader')>()),
    getContentReader: () => ({ readText: stores.readText, listDir: vi.fn() }),
}));
vi.mock('@/lib/admin/stores/content-writer', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/stores/content-writer')>()),
    getContentWriter: () => ({ commit: stores.commit }),
}));

import { computeRevision } from '@/lib/admin/stores/content-writer';
import { GET, PUT } from './index';

type Context = Parameters<typeof PUT>[0];

function put(body: unknown) {
    const request = new Request('http://localhost/api/admin/page-seo', {
        method: 'PUT',
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return PUT({ request } as unknown as Context);
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DEV', true);
    stores.readText.mockResolvedValue(null);
    stores.commit.mockResolvedValue({ commitSha: null });
});

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/admin/page-seo', () => {
    it('renvoie les pages et la révision', async () => {
        const response = await GET({} as unknown as Context);
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.revision).toBe(computeRevision(''));
        expect(body.pages.length).toBeGreaterThan(0);
    });

    it('renvoie 500 si un fichier est illisible', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        stores.readText.mockResolvedValue('pas du json');
        const response = await GET({} as unknown as Context);
        expect(response.status).toBe(500);
    });

    it('renvoie 404 hors dev', async () => {
        vi.stubEnv('DEV', false);
        const response = await GET({} as unknown as Context);
        expect(response.status).toBe(404);
        expect(stores.readText).not.toHaveBeenCalled();
    });
});

describe('PUT /api/admin/page-seo', () => {
    it('enregistre une modification', async () => {
        const response = await put({ path: '/cgv', title: 'CGV', description: '', revision: computeRevision('') });
        expect(response.status).toBe(200);
        expect(stores.commit).toHaveBeenCalledOnce();
    });

    it('renvoie 400 pour une page inconnue', async () => {
        const response = await put({ path: '/x', title: '', description: '' });
        expect(response.status).toBe(400);
        expect(stores.commit).not.toHaveBeenCalled();
    });

    it('renvoie 400 pour un corps illisible', async () => {
        expect((await put('{')).status).toBe(400);
    });

    it('renvoie 409 si la révision est périmée', async () => {
        const response = await put({ path: '/cgv', title: 'CGV', description: '', revision: 'ancienne' });
        expect(response.status).toBe(409);
        expect(stores.commit).not.toHaveBeenCalled();
    });

    it('renvoie 404 hors dev', async () => {
        vi.stubEnv('DEV', false);
        expect((await put({ path: '/cgv', title: '', description: '' })).status).toBe(404);
    });
});
