// @vitest-environment node
import { createClient } from '@libsql/client';
import { describe, expect, it } from 'vitest';
import {
    addStockMovement,
    getPreorderSettings,
    getStockLevel,
    listOrders,
    recordPaidOrder,
    savePreorderSettings,
    type PaidOrderInput,
    type ShopMode,
} from './inventory';
import { approvePickupRequest, createPickupRequest, listPickupRequests, markPickupCodeUsed } from './pickup-codes';
import { listRestockAlerts, saveConfirmedRestockAlert } from './restock-alerts';
import { previewShopTestData, purgeShopTestData, type ShopTestDataDatabase } from './test-data';

const NOW = new Date('2026-12-03T10:00:00Z');
const PREORDER = { enabled: true, estimatedMonth: '2027-01', limit: 25 };

function memoryDatabase(): ShopTestDataDatabase {
    return createClient({ url: ':memory:' }) as unknown as ShopTestDataDatabase;
}

function order(overrides: Partial<PaidOrderInput>): PaidOrderInput {
    return {
        id: 'cs_test_aaaaaaaaaa1',
        mode: 'test',
        createdAt: NOW.toISOString(),
        carrierId: 'remise_main_propre',
        carrierType: 'pickup',
        quantity: 1,
        amountTotal: 3900,
        customerName: 'Camille',
        customerEmail: 'camille@example.org',
        customerPhone: '',
        customerAddress: '',
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        ...overrides,
    };
}

async function paidPickup(
    database: ShopTestDataDatabase,
    mode: ShopMode,
    sessionId: string,
    email: string,
): Promise<string> {
    const request = await createPickupRequest(
        { mode, name: 'Camille', email, message: 'Lyon', clientHash: 'h' },
        NOW,
        database,
    );
    await approvePickupRequest(request.id, NOW, database);
    await markPickupCodeUsed(request.id, sessionId, NOW, database);
    return request.id;
}

/** Remplit une base avec des données de test et des ventes réelles, mêlées. */
async function seed(database: ShopTestDataDatabase) {
    await addStockMovement('test', { kind: 'restock', quantity: 10 }, NOW, database);
    await addStockMovement('live', { kind: 'restock', quantity: 40 }, NOW, database);
    await savePreorderSettings('test', PREORDER, NOW, database);
    await savePreorderSettings('live', PREORDER, NOW, database);
    await saveConfirmedRestockAlert('test', 'test@example.org', NOW, database);
    await saveConfirmedRestockAlert('live', 'vrai@example.org', NOW, database);

    const testPickup = await paidPickup(database, 'test', 'cs_test_bbbbbbbbbb2', 'a@example.org');
    await recordPaidOrder(order({ id: 'cs_test_bbbbbbbbbb2', pickupRequestId: testPickup }), database);
    await recordPaidOrder(order({ id: 'cs_test_cccccccccc3', carrierId: 'mondial_relay' }), database);

    const livePickup = await paidPickup(database, 'live', 'cs_live_dddddddddd4', 'b@example.org');
    await recordPaidOrder(order({ id: 'cs_live_dddddddddd4', mode: 'live', pickupRequestId: livePickup }), database);

    // POURQUOI : des demandes non payées de chaque mode ; seule celle de test part.
    await createPickupRequest(
        { mode: 'test', name: 'Testeur', email: 'c@example.org', message: 'x', clientHash: 'h' },
        NOW,
        database,
    );
    const livePending = await createPickupRequest(
        { mode: 'live', name: 'Client', email: 'd@example.org', message: 'x', clientHash: 'h' },
        NOW,
        database,
    );
    return { livePickup, livePending: livePending.id };
}

describe('données de test de la boutique', () => {
    it('compte puis supprime les données de test sans toucher aux ventes réelles', async () => {
        const database = memoryDatabase();
        const { livePickup, livePending } = await seed(database);

        const expected = {
            orders: 2,
            stockMovements: 3,
            pickupRequests: 2,
            restockAlerts: 1,
            accountingEntries: 0,
            settings: 3,
        };
        expect(await previewShopTestData(database)).toEqual(expected);
        expect(await purgeShopTestData({ resetSettings: false }, database)).toEqual({ ...expected, settings: 0 });

        expect(await listOrders('test', 50, database)).toEqual([]);
        expect(await getStockLevel('test', database)).toBe(0);
        expect(await listRestockAlerts('test', database)).toEqual([]);
        expect((await getPreorderSettings('test', database)).enabled).toBe(true);

        expect((await listOrders('live', 50, database)).map((row) => row.id)).toEqual(['cs_live_dddddddddd4']);
        expect(await getStockLevel('live', database)).toBe(39);
        expect(await listRestockAlerts('live', database)).toHaveLength(1);
        expect((await getPreorderSettings('live', database)).enabled).toBe(true);

        expect(await listPickupRequests('test', 50, database)).toEqual([]);
        const remaining = await listPickupRequests('live', 50, database);
        expect(remaining.map((request) => request.id).sort()).toEqual([livePickup, livePending].sort());
        expect(await previewShopTestData(database)).toEqual({ ...EMPTY, settings: 3 });
    });

    it('réinitialise les réglages de test seulement sur demande', async () => {
        const database = memoryDatabase();
        await seed(database);
        const deleted = await purgeShopTestData({ resetSettings: true }, database);
        expect(deleted.settings).toBe(3);
        expect((await getPreorderSettings('test', database)).enabled).toBe(false);
        expect((await getPreorderSettings('live', database)).enabled).toBe(true);
    });

    it('accepte une base sans tables de la boutique', async () => {
        const database = memoryDatabase();
        expect(await previewShopTestData(database)).toEqual(EMPTY);
        expect(await purgeShopTestData({ resetSettings: true }, database)).toEqual(EMPTY);
    });

    it('ne supprime rien si la transaction échoue', async () => {
        const database = memoryDatabase();
        await seed(database);
        const failing: ShopTestDataDatabase = {
            execute: (statement) => database.execute(statement),
            batch: (statements, mode) => database.batch([...statements, { sql: 'DELETE FROM table_absente' }], mode),
        };
        await expect(purgeShopTestData({ resetSettings: true }, failing)).rejects.toThrow();
        expect(await previewShopTestData(database)).toEqual({
            orders: 2,
            stockMovements: 3,
            pickupRequests: 2,
            restockAlerts: 1,
            accountingEntries: 0,
            settings: 3,
        });
    });
});

const EMPTY = { orders: 0, stockMovements: 0, pickupRequests: 0, restockAlerts: 0, accountingEntries: 0, settings: 0 };
