import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listOrders, getOrder, updateOrder, resolveShopDatabase, sendShippingNotification } = vi.hoisted(() => ({
    listOrders: vi.fn(),
    getOrder: vi.fn(),
    updateOrder: vi.fn(),
    sendShippingNotification: vi.fn(),
    resolveShopDatabase: vi.fn(),
}));

vi.mock('@/lib/shop/inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/shop/inventory')>()),
    listOrders,
    getOrder,
    updateOrder,
}));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase }));
vi.mock('@/lib/shop/pickup-mailer', () => ({ sendShippingNotification }));

import { GET } from './index';
import { POST } from './[id]';

const GRANTED = { adminAccess: { mode: 'local' } } as App.Locals;
const ID = 'cs_test_abcdefghij1';

/** Cookies d'une requête : seul le choix du sélecteur de la barre du haut compte ici. */
function cookieJar(shopMode?: string) {
    return { get: (name: string) => (name === 'admin-shop-mode' && shopMode ? { value: shopMode } : undefined) };
}

function post(body: unknown, id = ID) {
    const request = new Request(`http://localhost/api/admin/shop/orders/${id}`, {
        method: 'POST',
        body: JSON.stringify(body),
    });
    return POST({ request, params: { id }, locals: GRANTED, cookies: cookieJar() } as unknown as Parameters<
        typeof POST
    >[0]);
}

describe('API admin des commandes', () => {
    beforeEach(() => {
        listOrders.mockReset();
        getOrder.mockReset();
        updateOrder.mockReset();
        sendShippingNotification.mockReset();
        sendShippingNotification.mockResolvedValue(true);
        resolveShopDatabase.mockReset();
        resolveShopDatabase.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('liste les commandes du mode demandé', async () => {
        listOrders.mockResolvedValue([{ id: ID }]);
        const url = new URL('http://localhost/api/admin/shop/orders?mode=live');
        const response = await GET({ url, locals: GRANTED, cookies: cookieJar() } as unknown as Parameters<
            typeof GET
        >[0]);
        expect((await response.json()).orders).toEqual([{ id: ID }]);
        expect(listOrders).toHaveBeenCalledWith('live', 500);
    });

    it('signale Turso absent ou en échec', async () => {
        const url = new URL('http://localhost/api/admin/shop/orders');
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect(
            (await GET({ url, locals: GRANTED, cookies: cookieJar() } as unknown as Parameters<typeof GET>[0])).status,
        ).toBe(503);
        listOrders.mockRejectedValueOnce(new Error('x'));
        expect(
            (await GET({ url, locals: GRANTED, cookies: cookieJar() } as unknown as Parameters<typeof GET>[0])).status,
        ).toBe(500);
        resolveShopDatabase.mockResolvedValueOnce(null);
        expect((await post({ action: 'ship' })).status).toBe(503);
        updateOrder.mockRejectedValueOnce(new Error('x'));
        expect((await post({ action: 'ship' })).status).toBe(500);
    });

    it('fait avancer une commande', async () => {
        updateOrder.mockResolvedValue({ id: ID, status: 'shipped' });
        const response = await post({ mode: 'test', action: 'ship', trackingNumber: 'MR1' });
        expect((await response.json()).order.status).toBe('shipped');
        expect(updateOrder).toHaveBeenCalledWith('test', ID, 'ship', { trackingNumber: 'MR1' }, expect.any(Date));
        updateOrder.mockResolvedValue(null);
        expect((await post({ action: 'hand' })).status).toBe(409);
        expect(updateOrder).toHaveBeenLastCalledWith('live', ID, 'hand', expect.anything(), expect.any(Date));
    });

    it('envoie le numéro de suivi au client la première fois seulement', async () => {
        const shipped = { id: ID, status: 'shipped', trackingNumber: 'MR1' };
        updateOrder.mockResolvedValue(shipped);
        getOrder.mockResolvedValueOnce({ id: ID, status: 'to_ship', trackingNumber: '' });
        expect((await (await post({ action: 'ship', trackingNumber: 'MR1' })).json()).emailSent).toBe(true);
        expect(sendShippingNotification).toHaveBeenCalledWith(shipped);

        getOrder.mockResolvedValueOnce({ id: ID, status: 'shipped', trackingNumber: 'MR0' });
        expect((await (await post({ action: 'ship', trackingNumber: 'MR1' })).json()).emailSent).toBe(false);
        expect(sendShippingNotification).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['action inconnue', { action: 'delete' }, ID],
        ['identifiant invalide', { action: 'ship' }, '../x'],
    ])('refuse : %s', async (_label, body, id) => {
        expect((await post(body, id)).status).toBe(400);
    });
});
