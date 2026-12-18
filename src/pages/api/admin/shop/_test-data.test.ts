import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { previewShopTestData, purgeShopTestData, resolveShopDatabase } = vi.hoisted(() => ({
    previewShopTestData: vi.fn(),
    purgeShopTestData: vi.fn(),
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/test-data', () => ({ previewShopTestData, purgeShopTestData }));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));

import { DELETE, GET } from './test-data';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;
const COUNTS = { orders: 7, stockMovements: 8, pickupRequests: 4, restockAlerts: 0, accountingEntries: 0, settings: 3 };

function call(handler: typeof GET, method: string, body?: unknown) {
    const url = new URL('http://localhost/api/admin/shop/test-data');
    const request = new Request(url, {
        method,
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return handler({ request, url, locals: GRANTED } as unknown as Parameters<typeof GET>[0]);
}

describe('API admin des données de test de la boutique', () => {
    beforeEach(() => {
        previewShopTestData.mockReset();
        purgeShopTestData.mockReset();
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it("renvoie l'aperçu", async () => {
        previewShopTestData.mockResolvedValue(COUNTS);
        const response = await call(GET, 'GET');
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ counts: COUNTS });
    });

    it('supprime avec le choix des réglages', async () => {
        purgeShopTestData.mockResolvedValue({ ...COUNTS, settings: 0 });
        const response = await call(DELETE, 'DELETE', { resetSettings: false });
        expect(response.status).toBe(200);
        expect((await response.json()).deleted.orders).toBe(7);
        expect(purgeShopTestData).toHaveBeenCalledWith({ resetSettings: false });
    });

    it('refuse un corps invalide sans rien supprimer', async () => {
        expect((await call(DELETE, 'DELETE', 'pas du json')).status).toBe(400);
        expect((await call(DELETE, 'DELETE', { resetSettings: 'oui' })).status).toBe(400);
        expect((await call(DELETE, 'DELETE', { mode: 'live' })).status).toBe(400);
        expect(purgeShopTestData).not.toHaveBeenCalled();
    });

    it('signale Turso absent ou en échec sans détail technique', async () => {
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(GET, 'GET')).status).toBe(503);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(DELETE, 'DELETE', { resetSettings: true })).status).toBe(503);

        previewShopTestData.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failedRead = await call(GET, 'GET');
        expect(failedRead.status).toBe(500);
        expect(JSON.stringify(await failedRead.json())).not.toContain('SQLITE');

        purgeShopTestData.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failedDelete = await call(DELETE, 'DELETE', { resetSettings: true });
        expect(failedDelete.status).toBe(500);
        expect((await failedDelete.json()).error).toContain('rien n’a été supprimé');
    });
});
