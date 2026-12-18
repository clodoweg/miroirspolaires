import { createClient } from '@libsql/client';
import { describe, expect, it } from 'vitest';
import { listOrders, recordPaidOrder, type PaidOrderInput, type ShopOrder } from './inventory';
import type { ShopDatabase } from './shop-database';
import {
    WITHDRAWAL_LIMITS,
    buildWithdrawalReference,
    createWithdrawal,
    isWithdrawalRateLimited,
    pickWithdrawableOrder,
    resolveWithdrawalDatabase,
    type NewWithdrawal,
} from './withdrawals';

function memoryDatabase(): ShopDatabase {
    return createClient({ url: ':memory:' }) as unknown as ShopDatabase;
}

const NOW = new Date('2026-12-07T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function paidOrder(overrides: Partial<PaidOrderInput> = {}): PaidOrderInput {
    return {
        id: 'cs_test_order1',
        mode: 'test',
        createdAt: new Date(NOW.getTime() - 5 * DAY).toISOString(),
        carrierId: 'mondial_relay',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 3901,
        customerName: 'Camille',
        customerEmail: 'Camille@Example.org',
        customerPhone: '',
        customerAddress: '',
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        ...overrides,
    };
}

function shopOrder(overrides: Partial<ShopOrder> = {}): ShopOrder {
    return {
        id: 'cs_1',
        createdAt: new Date(NOW.getTime() - 5 * DAY).toISOString(),
        carrierId: 'mondial_relay',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 3901,
        customerName: 'Camille',
        customerEmail: 'camille@example.org',
        customerPhone: '',
        customerAddress: '',
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        status: 'to_ship',
        trackingNumber: '',
        statusChangedAt: null,
        withdrawalRequestedAt: null,
        ...overrides,
    };
}

function request(overrides: Partial<NewWithdrawal> = {}): NewWithdrawal {
    return {
        mode: 'test',
        name: 'Camille',
        email: 'camille@example.org',
        orderDate: null,
        reason: '',
        clientHash: 'client-a',
        ...overrides,
    };
}

describe('buildWithdrawalReference', () => {
    it('tire une référence lisible de l’identifiant', () => {
        expect(buildWithdrawalReference('1a2b3c4d-5e6f-4000-8000-000000000000')).toBe('RT-1A2B3C4D');
    });
});

describe('pickWithdrawableOrder', () => {
    it('retient la commande la plus récente de la même adresse, sans tenir compte de la casse', () => {
        const orders = [
            shopOrder({ id: 'old', createdAt: new Date(NOW.getTime() - 40 * DAY).toISOString() }),
            shopOrder({ id: 'recent', customerEmail: ' Camille@Example.org ' }),
            shopOrder({ id: 'other', customerEmail: 'autre@example.org' }),
        ];
        expect(pickWithdrawableOrder(orders, 'camille@example.org', null, NOW)?.id).toBe('recent');
    });

    it('préfère la commande la plus proche de la date indiquée', () => {
        const orders = [
            shopOrder({ id: 'nov', createdAt: '2026-11-02T09:00:00Z' }),
            shopOrder({ id: 'dec', createdAt: '2026-12-02T09:00:00Z' }),
        ];
        expect(pickWithdrawableOrder(orders, 'camille@example.org', '2026-11-03', NOW)?.id).toBe('nov');
    });

    it('écarte les commandes annulées ou trop anciennes', () => {
        const orders = [
            shopOrder({ id: 'cancelled', status: 'cancelled' }),
            shopOrder({ id: 'ancient', createdAt: new Date(NOW.getTime() - 121 * DAY).toISOString() }),
        ];
        expect(pickWithdrawableOrder(orders, 'camille@example.org', null, NOW)).toBeNull();
        expect(pickWithdrawableOrder([], 'camille@example.org', null, NOW)).toBeNull();
    });
});

describe('createWithdrawal et isWithdrawalRateLimited (Turso en mémoire)', () => {
    it('renvoie la base injectée', async () => {
        const database = memoryDatabase();
        expect(await resolveWithdrawalDatabase(database)).toBe(database);
    });

    it('rattache la demande à la commande et la signale une seule fois', async () => {
        const database = memoryDatabase();
        await recordPaidOrder(paidOrder(), database);
        await recordPaidOrder(paidOrder({ id: 'cs_live_order', mode: 'live' }), database);

        const first = await createWithdrawal(request({ reason: 'Cadeau en double' }), NOW, database);
        expect(first).toMatchObject({
            mode: 'test',
            orderId: 'cs_test_order1',
            createdAt: NOW.toISOString(),
            reason: 'Cadeau en double',
        });
        expect(first.reference).toMatch(/^RT-[0-9A-F]{8}$/);

        const later = new Date(NOW.getTime() + 60 * 60 * 1000);
        await createWithdrawal(request(), later, database);
        const [testOrder] = await listOrders('test', 10, database);
        expect(testOrder.withdrawalRequestedAt).toBe(NOW.toISOString());
        const [liveOrder] = await listOrders('live', 10, database);
        expect(liveOrder.withdrawalRequestedAt).toBeNull();
    });

    it('enregistre aussi une demande sans commande retrouvée', async () => {
        const database = memoryDatabase();
        const withdrawal = await createWithdrawal(request({ email: 'inconnu@example.org' }), NOW, database);
        expect(withdrawal.orderId).toBeNull();
        const stored = await database.execute('SELECT email, order_id, client_hash FROM shop_withdrawals');
        expect(stored.rows[0]).toMatchObject({ email: 'inconnu@example.org', order_id: null, client_hash: 'client-a' });
    });

    it('plafonne par e-mail sur 24 h et par client sur une heure', async () => {
        const database = memoryDatabase();
        for (let index = 0; index < WITHDRAWAL_LIMITS.perEmailPerDay; index++) {
            await createWithdrawal(request({ clientHash: `client-${index}` }), NOW, database);
        }
        expect(await isWithdrawalRateLimited('camille@example.org', 'client-x', NOW, database)).toBe(true);
        expect(
            await isWithdrawalRateLimited(
                'camille@example.org',
                'client-x',
                new Date(NOW.getTime() + DAY + 1),
                database,
            ),
        ).toBe(false);

        for (let index = 0; index < WITHDRAWAL_LIMITS.perClientPerHour; index++) {
            await createWithdrawal(request({ email: `p${index}@example.org`, clientHash: 'shared' }), NOW, database);
        }
        expect(await isWithdrawalRateLimited('nouveau@example.org', 'shared', NOW, database)).toBe(true);
        expect(await isWithdrawalRateLimited('nouveau@example.org', 'other', NOW, database)).toBe(false);
    });
});
