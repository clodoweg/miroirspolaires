import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { accounting, resolveShopDatabase } = vi.hoisted(() => ({
    accounting: {
        addAccountingEntry: vi.fn(),
        deleteAccountingEntry: vi.fn(),
        loadAccountingSources: vi.fn(),
        saveAccountingSettings: vi.fn(),
        updateAccountingEntry: vi.fn(),
    },
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/accounting', () => accounting);
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));

import { DELETE, GET, POST, PUT } from './accounting';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;

function call(handler: typeof POST, method: string, body?: unknown, query = '') {
    const url = new URL(`http://localhost/api/admin/shop/accounting${query}`);
    const request = new Request(url, {
        method,
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const cookies = { get: () => undefined };
    return handler({ request, url, locals: GRANTED, cookies } as unknown as Parameters<typeof POST>[0]);
}

describe('API admin de la compta', () => {
    beforeEach(() => {
        Object.values(accounting).forEach((mock) => mock.mockReset());
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('renvoie les sources du mode demandé, sinon les ventes réelles', async () => {
        accounting.loadAccountingSources.mockResolvedValue({ orders: [], gifts: [], entries: [], settings: {} });
        const body = await (await call(GET, 'GET', undefined, '?mode=test')).json();
        expect(body).toMatchObject({ mode: 'test', orders: [], stripe: null, stripeStatus: 'no-orders' });
        await call(GET, 'GET');
        expect(accounting.loadAccountingSources).toHaveBeenLastCalledWith('live');
        accounting.loadAccountingSources.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failed = await call(GET, 'GET');
        expect(failed.status).toBe(500);
        expect(JSON.stringify(await failed.json())).not.toContain('secret');
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(GET, 'GET')).status).toBe(503);
    });

    it('ajoute une saisie et renvoie les erreurs de validation lisibles', async () => {
        accounting.addAccountingEntry.mockResolvedValue({ id: 3 });
        const created = await call(POST, 'POST', {
            mode: 'live',
            kind: 'expense',
            date: '2026-12-01',
            amount: 100,
            category: 'A',
        });
        expect(created.status).toBe(201);
        expect(accounting.addAccountingEntry).toHaveBeenCalledWith(
            'live',
            expect.objectContaining({ kind: 'expense', amount: 100, category: 'A' }),
            expect.any(Date),
        );
        accounting.addAccountingEntry.mockRejectedValueOnce(new Error('Montant invalide'));
        const invalid = await call(POST, 'POST', { kind: 'expense' });
        expect(invalid.status).toBe(400);
        expect((await invalid.json()).error).toBe('Montant invalide');
        expect((await call(POST, 'POST', 'pas du json')).status).toBe(400);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await call(POST, 'POST', { kind: 'sale' })).status).toBe(503);
    });

    it('modifie une saisie existante quand l’identifiant est donné', async () => {
        accounting.updateAccountingEntry.mockResolvedValueOnce({ id: 4 }).mockResolvedValueOnce(null);
        const body = { id: 4, mode: 'test', kind: 'expense', date: '2026-12-01', amount: 100, category: 'A' };
        expect((await call(POST, 'POST', body)).status).toBe(200);
        expect(accounting.updateAccountingEntry).toHaveBeenCalledWith(
            'test',
            4,
            expect.objectContaining({ amount: 100, category: 'A' }),
        );
        expect(accounting.addAccountingEntry).not.toHaveBeenCalled();
        expect((await call(POST, 'POST', body)).status).toBe(404);
        expect((await call(POST, 'POST', { ...body, id: 'x' })).status).toBe(400);
    });

    it('supprime une saisie existante', async () => {
        accounting.deleteAccountingEntry.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        expect((await call(DELETE, 'DELETE', undefined, '?id=4&mode=test')).status).toBe(200);
        expect(accounting.deleteAccountingEntry).toHaveBeenCalledWith('test', 4);
        expect((await call(DELETE, 'DELETE', undefined, '?id=5')).status).toBe(404);
        expect((await call(DELETE, 'DELETE', undefined, '?id=abc')).status).toBe(400);
        accounting.deleteAccountingEntry.mockRejectedValueOnce(new Error('x'));
        expect((await call(DELETE, 'DELETE', undefined, '?id=6')).status).toBe(500);
    });

    it('enregistre les réglages', async () => {
        accounting.saveAccountingSettings.mockResolvedValue({ categories: ['A'], labelTariffs: [] });
        const saved = await call(PUT, 'PUT', {
            categories: ['A'],
            labelTariffs: [{ from: '2000-01-01', amount: 451 }],
        });
        expect((await saved.json()).settings.categories).toEqual(['A']);
        accounting.saveAccountingSettings.mockRejectedValueOnce(new Error('Catégories invalides'));
        expect((await call(PUT, 'PUT', { categories: [] })).status).toBe(400);
        expect((await call(PUT, 'PUT', 'x')).status).toBe(400);
    });
});
