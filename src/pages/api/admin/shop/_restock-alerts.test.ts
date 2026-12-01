import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { alerts, sendRestockEmails, resolveShopDatabase } = vi.hoisted(() => ({
    alerts: { listRestockAlerts: vi.fn(), deleteRestockAlert: vi.fn(), notifyRestockAlerts: vi.fn() },
    sendRestockEmails: vi.fn(),
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/restock-alerts', () => alerts);
vi.mock('@/lib/shop/pickup-mailer', () => ({ sendRestockEmails }));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));

import { GET, POST, resolveRestockSiteUrl } from './restock-alerts';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;

function post(body: unknown) {
    const request = new Request('http://localhost/api/admin/shop/restock-alerts', {
        method: 'POST',
        body: JSON.stringify(body),
    });
    return POST({ request, locals: GRANTED } as unknown as Parameters<typeof POST>[0]);
}

describe('API admin des alertes de retour en stock', () => {
    beforeEach(() => {
        Object.values(alerts).forEach((mock) => mock.mockReset());
        sendRestockEmails.mockReset();
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('liste les inscrits du mode demandé', async () => {
        alerts.listRestockAlerts.mockResolvedValue([{ id: 1, email: 'a@b.fr' }]);
        const url = new URL('http://localhost/api/admin/shop/restock-alerts?mode=live');
        const body = await (await GET({ url, locals: GRANTED } as unknown as Parameters<typeof GET>[0])).json();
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
        expect(sendRestockEmails).toHaveBeenCalledWith(['a@b.fr'], expect.stringMatching(/^https:\/\//));
    });

    it('en mode test, mène à la Preview où la boutique est ouverte', async () => {
        vi.stubEnv('SHOP_ADMIN_URL', 'https://dev.miroirspolaires.fr/admin');
        alerts.notifyRestockAlerts.mockImplementation(async (_mode, send) => {
            await send(['a@b.fr']);
            return { sent: 1, failed: 0 };
        });
        sendRestockEmails.mockResolvedValue(true);
        await post({ mode: 'test', action: 'notify' });
        expect(sendRestockEmails).toHaveBeenLastCalledWith(['a@b.fr'], 'https://dev.miroirspolaires.fr');
        vi.unstubAllEnvs();
    });

    it('resolveRestockSiteUrl garde le site public en live ou sans Preview valable', () => {
        vi.stubEnv('SHOP_ADMIN_URL', 'https://dev.miroirspolaires.fr/admin');
        expect(resolveRestockSiteUrl('live')).not.toContain('dev.');
        vi.stubEnv('SHOP_ADMIN_URL', 'http://pirate.example');
        expect(resolveRestockSiteUrl('test')).toMatch(/^https:\/\/www\./);
        vi.stubEnv('SHOP_ADMIN_URL', 'pas une url');
        expect(resolveRestockSiteUrl('test')).toMatch(/^https:\/\/www\./);
        vi.stubEnv('SHOP_ADMIN_URL', '');
        expect(resolveRestockSiteUrl('test')).toMatch(/^https:\/\/www\./);
        vi.unstubAllEnvs();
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
        expect((await GET({ url, locals: GRANTED } as unknown as Parameters<typeof GET>[0])).status).toBe(503);
        alerts.listRestockAlerts.mockRejectedValueOnce(new Error('x'));
        expect((await GET({ url, locals: GRANTED } as unknown as Parameters<typeof GET>[0])).status).toBe(500);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await post({ action: 'notify' })).status).toBe(503);
        alerts.notifyRestockAlerts.mockRejectedValueOnce(new Error('x'));
        expect((await post({ action: 'notify' })).status).toBe(500);
    });
});
