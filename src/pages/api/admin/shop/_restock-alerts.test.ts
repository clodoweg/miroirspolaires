import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { alerts, sendRestockEmails, resolveShopDatabase, getShopAvailability } = vi.hoisted(() => ({
    getShopAvailability: vi.fn(),
    alerts: { listRestockAlerts: vi.fn(), deleteRestockAlert: vi.fn(), notifyRestockAlerts: vi.fn() },
    sendRestockEmails: vi.fn(),
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/restock-alerts', () => alerts);
vi.mock('@/lib/shop/pickup-mailer', () => ({ sendRestockEmails }));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));
vi.mock('@/lib/shop/inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/shop/inventory')>()),
    getShopAvailability,
}));

const IN_STOCK = { stock: 12, preorder: { enabled: false, estimatedMonth: null, limit: null } };

import { GET, POST } from './restock-alerts';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;
/** Aucun choix dans le sélecteur de la barre du haut : les requêtes de ces tests précisent leur mode. */
const NO_COOKIES = { get: () => undefined };

function post(body: unknown) {
    const request = new Request('http://localhost/api/admin/shop/restock-alerts', {
        method: 'POST',
        body: JSON.stringify(body),
    });
    return POST({ request, locals: GRANTED, cookies: NO_COOKIES } as unknown as Parameters<typeof POST>[0]);
}

describe('API admin des alertes de retour en stock', () => {
    beforeEach(() => {
        Object.values(alerts).forEach((mock) => mock.mockReset());
        sendRestockEmails.mockReset();
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        getShopAvailability.mockReset();
        getShopAvailability.mockResolvedValue(IN_STOCK);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('liste les inscrits du mode demandé', async () => {
        alerts.listRestockAlerts.mockResolvedValue([{ id: 1, email: 'a@b.fr' }]);
        const url = new URL('http://localhost/api/admin/shop/restock-alerts?mode=live');
        const body = await (
            await GET({ url, locals: GRANTED, cookies: NO_COOKIES } as unknown as Parameters<typeof GET>[0])
        ).json();
        expect(body.alerts).toEqual([{ id: 1, email: 'a@b.fr' }]);
        expect(alerts.listRestockAlerts).toHaveBeenCalledWith('live');
    });

    it('prévient tout le monde avec le lien du site public', async () => {
        alerts.notifyRestockAlerts.mockImplementation(async (_mode, send) => {
            await send(['a@b.fr']);
            return { sent: 1, failed: 0 };
        });
        sendRestockEmails.mockResolvedValue(true);
        const response = await post({ mode: 'live', action: 'notify' });
        expect(await response.json()).toEqual({ sent: 1, failed: 0 });
        expect(sendRestockEmails).toHaveBeenCalledWith(['a@b.fr'], expect.stringMatching(/^https:\/\//), {
            kind: 'back-in-stock',
        });
    });

    it('annonce l’ouverture des précommandes quand il n’y a pas de stock mais des places', async () => {
        getShopAvailability.mockResolvedValue({
            stock: 0,
            preorder: { enabled: true, estimatedMonth: '2027-01', limit: 30 },
        });
        alerts.notifyRestockAlerts.mockImplementation(async (_mode, send) => {
            await send(['a@b.fr']);
            return { sent: 1, failed: 0 };
        });
        sendRestockEmails.mockResolvedValue(true);
        await post({ mode: 'live', action: 'notify' });
        expect(getShopAvailability).toHaveBeenCalledWith('live');
        expect(sendRestockEmails).toHaveBeenCalledWith(['a@b.fr'], expect.any(String), {
            kind: 'preorder-open',
            month: 'janvier 2027',
        });
    });

    it('supprime une inscription', async () => {
        alerts.deleteRestockAlert.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        expect((await post({ mode: 'live', action: 'delete', id: 3 })).status).toBe(200);
        expect(alerts.deleteRestockAlert).toHaveBeenCalledWith('live', 3);
        expect((await post({ mode: 'live', action: 'delete', id: 3 })).status).toBe(404);
    });

    it.each([[{ action: 'purge' }], [{ action: 'delete', id: 'x' }], [{ action: 'delete', id: 0 }]])(
        'refuse %o',
        async (body) => {
            expect((await post(body)).status).toBe(400);
        },
    );

    it('signale Turso absent ou en échec', async () => {
        const url = new URL('http://localhost/api/admin/shop/restock-alerts');
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect(
            (await GET({ url, locals: GRANTED, cookies: NO_COOKIES } as unknown as Parameters<typeof GET>[0])).status,
        ).toBe(503);
        alerts.listRestockAlerts.mockRejectedValueOnce(new Error('x'));
        expect(
            (await GET({ url, locals: GRANTED, cookies: NO_COOKIES } as unknown as Parameters<typeof GET>[0])).status,
        ).toBe(500);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await post({ action: 'notify' })).status).toBe(503);
        alerts.notifyRestockAlerts.mockRejectedValueOnce(new Error('x'));
        expect((await post({ action: 'notify' })).status).toBe(500);
    });
});
