import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { inventory, resolveShopDatabase } = vi.hoisted(() => ({
    inventory: {
        addStockMovement: vi.fn(),
        getPreorderSettings: vi.fn(),
        getStockSummary: vi.fn(),
        listStockMovements: vi.fn(),
        savePreorderSettings: vi.fn(),
    },
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/shop/inventory')>()),
    ...inventory,
}));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));
const { addAccountingEntry } = vi.hoisted(() => ({ addAccountingEntry: vi.fn() }));
vi.mock('@/lib/shop/accounting', () => ({ addAccountingEntry }));
vi.mock('@/lib/shop/restock-alerts', () => ({ listRestockAlerts: vi.fn().mockResolvedValue([{ id: 1 }]) }));

import { GET, POST, PUT } from './stock';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;

/** Cookies d'une requête : seul le choix du sélecteur de la barre du haut compte ici. */
function cookieJar(shopMode?: string) {
    return { get: (name: string) => (name === 'admin-shop-mode' && shopMode ? { value: shopMode } : undefined) };
}

function call(handler: typeof POST, method: string, body?: unknown, query = '', shopMode?: string) {
    const url = new URL(`http://localhost/api/admin/shop/stock${query}`);
    const request = new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    return handler({ request, url, locals: GRANTED, cookies: cookieJar(shopMode) } as unknown as Parameters<
        typeof POST
    >[0]);
}

describe('API admin du stock', () => {
    beforeEach(() => {
        Object.values(inventory).forEach((mock) => mock.mockReset());
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_dummy');
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('renvoie le stock du mode demandé, sinon celui du sélecteur, sinon les ventes réelles', async () => {
        inventory.getStockSummary.mockResolvedValue({ stock: 3 });
        inventory.listStockMovements.mockResolvedValue([]);
        inventory.getPreorderSettings.mockResolvedValue({ enabled: false, estimatedMonth: null, limit: null });
        const body = await (await call(GET, 'GET', undefined, '?mode=live')).json();
        expect(body).toMatchObject({ mode: 'live', environmentMode: 'test', summary: { stock: 3 }, pendingAlerts: 1 });
        expect(inventory.getStockSummary).toHaveBeenCalledWith('live');
        expect((await (await call(GET, 'GET', undefined, '?mode=autre')).json()).mode).toBe('live');
        expect((await (await call(GET, 'GET', undefined, '', 'test')).json()).mode).toBe('test');
    });

    it('signale Turso absent ou en échec', async () => {
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(GET, 'GET')).status).toBe(503);
        inventory.getStockSummary.mockRejectedValueOnce(new Error('x'));
        expect((await call(GET, 'GET')).status).toBe(500);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(POST, 'POST', { kind: 'restock', quantity: 1 })).status).toBe(503);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(PUT, 'PUT', { preorderEnabled: false })).status).toBe(503);
    });

    it('ajoute un mouvement et renvoie les erreurs de validation lisibles', async () => {
        inventory.addStockMovement.mockResolvedValue({ id: 1, kind: 'restock', quantity: 20 });
        const response = await call(POST, 'POST', { mode: 'live', kind: 'restock', quantity: 20, note: 'x' });
        expect(response.status).toBe(201);
        expect(inventory.addStockMovement).toHaveBeenCalledWith(
            'live',
            { kind: 'restock', quantity: 20, note: 'x', recipient: undefined },
            expect.any(Date),
        );
        inventory.addStockMovement.mockRejectedValueOnce(new Error('Quantité invalide'));
        const invalid = await call(POST, 'POST', { kind: 'restock', quantity: 0 });
        expect(invalid.status).toBe(400);
        expect((await invalid.json()).error).toBe('Quantité invalide');
        inventory.addStockMovement.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failed = await call(POST, 'POST', { kind: 'restock', quantity: 1 });
        expect(failed.status).toBe(500);
        expect(JSON.stringify(await failed.json())).not.toContain('secret');
        const notJson = await POST({
            request: new Request('http://localhost/x', { method: 'POST', body: 'pas du json' }),
            locals: GRANTED,
            cookies: cookieJar(),
        } as unknown as Parameters<typeof POST>[0]);
        expect(notJson.status).toBe(400);
    });

    it('enregistre le coût d’un tirage dans la compta avec l’arrivée de livres', async () => {
        inventory.addStockMovement.mockResolvedValue({ id: 1, kind: 'restock', quantity: 100 });
        addAccountingEntry.mockReset();
        addAccountingEntry.mockResolvedValue({ id: 7 });
        const response = await call(POST, 'POST', { mode: 'live', kind: 'restock', quantity: 100, cost: 142000 });
        expect(response.status).toBe(201);
        expect(addAccountingEntry).toHaveBeenCalledWith(
            'live',
            expect.objectContaining({ kind: 'expense', amount: 142000, category: 'Impression', quantity: 100 }),
            expect.any(Date),
        );
        expect((await call(POST, 'POST', { kind: 'restock', quantity: 1, cost: -5 })).status).toBe(400);
        expect(inventory.addStockMovement).toHaveBeenCalledTimes(1);
        addAccountingEntry.mockRejectedValueOnce(new Error('x'));
        const partial = await call(POST, 'POST', { kind: 'restock', quantity: 100, cost: 142000 });
        expect(partial.status).toBe(207);
        expect((await partial.json()).error).toContain('Compta');
        await call(POST, 'POST', { kind: 'gift', quantity: 1, cost: 500 });
        expect(addAccountingEntry).toHaveBeenCalledTimes(2);
    });

    it('enregistre la précommande après validation', async () => {
        const on = { enabled: true, estimatedMonth: '2027-01', limit: 50 };
        inventory.savePreorderSettings.mockResolvedValue(on);
        const response = await call(PUT, 'PUT', {
            mode: 'live',
            preorderEnabled: true,
            preorderMonth: '2027-01',
            preorderLimit: 50,
        });
        expect((await response.json()).preorder).toEqual(on);
        expect(inventory.savePreorderSettings).toHaveBeenCalledWith('live', on, expect.any(Date));
        expect((await call(PUT, 'PUT', { preorderEnabled: 'oui' })).status).toBe(400);
        expect((await call(PUT, 'PUT', { preorderEnabled: true, preorderMonth: '', preorderLimit: 50 })).status).toBe(
            400,
        );
        expect((await call(PUT, 'PUT', { preorderEnabled: false, preorderMonth: '01/2027' })).status).toBe(400);
        const missingLimit = await call(PUT, 'PUT', { preorderEnabled: true, preorderMonth: '2027-01' });
        expect((await missingLimit.json()).error).toContain('maximum');
        const badLimit = await call(PUT, 'PUT', { preorderEnabled: false, preorderLimit: -1 });
        expect(badLimit.status).toBe(400);
        inventory.savePreorderSettings.mockRejectedValueOnce(new Error('x'));
        expect((await call(PUT, 'PUT', { preorderEnabled: false, preorderMonth: null })).status).toBe(500);
    });
});
