import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { addRestockAlert, resolveShopDatabase } = vi.hoisted(() => ({
    addRestockAlert: vi.fn(),
    resolveShopDatabase: vi.fn(),
}));

vi.mock('../../../lib/shop/restock-alerts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../lib/shop/restock-alerts')>()),
    addRestockAlert,
}));
vi.mock('../../../lib/shop/shop-database', () => ({ resolveShopDatabase }));

import { POST } from './restock-alert';

function callRoute(body: unknown, clientAddress: string | (() => string) = '203.0.113.7') {
    const request = new Request('https://www.miroirspolaires.fr/api/shop/restock-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.1' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const context = { request } as Record<string, unknown>;
    Object.defineProperty(context, 'clientAddress', {
        get: typeof clientAddress === 'function' ? clientAddress : () => clientAddress,
    });
    return POST(context as unknown as Parameters<typeof POST>[0]);
}

describe('POST /api/shop/restock-alert', () => {
    beforeEach(() => {
        vi.stubEnv('ENABLE_BOUTIQUE', 'true');
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_dummy');
        addRestockAlert.mockReset();
        addRestockAlert.mockResolvedValue('created');
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('renvoie 403 quand la boutique est désactivée', async () => {
        vi.stubEnv('ENABLE_BOUTIQUE', 'false');
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(403);
    });

    it('inscrit l’adresse dans le mode de la clé Stripe, avec une empreinte du client', async () => {
        const response = await callRoute({ email: ' A@B.fr ' });
        expect(response.status).toBe(201);
        const [mode, email, clientHash] = addRestockAlert.mock.calls[0];
        expect(mode).toBe('live');
        expect(email).toBe('a@b.fr');
        expect(clientHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('ne dit pas qu’une adresse était déjà inscrite', async () => {
        addRestockAlert.mockResolvedValue('duplicate');
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(201);
    });

    it('retombe sur x-forwarded-for quand l’adaptateur ne fournit pas l’adresse', async () => {
        await callRoute({ email: 'a@b.fr' }, () => {
            throw new Error('indisponible');
        });
        const fallback = addRestockAlert.mock.calls[0][2];
        await callRoute({ email: 'a@b.fr' }, '198.51.100.1');
        expect(addRestockAlert.mock.calls[1][2]).toBe(fallback);
    });

    it('fait semblant d’accepter quand le champ piège est rempli', async () => {
        expect((await callRoute({ email: 'a@b.fr', website: 'spam' })).status).toBe(201);
        expect(addRestockAlert).not.toHaveBeenCalled();
    });

    it.each([['pas du json'], [{ email: 'faux' }]])('refuse %o', async (body) => {
        expect((await callRoute(body)).status).toBe(400);
    });

    it('renvoie 429 au-delà du plafond, 503 sans Turso, 500 générique sinon', async () => {
        addRestockAlert.mockResolvedValueOnce('rate_limited');
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(429);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(503);
        addRestockAlert.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failed = await callRoute({ email: 'a@b.fr' });
        expect(failed.status).toBe(500);
        expect(JSON.stringify(await failed.json())).not.toContain('secret');
    });
});
