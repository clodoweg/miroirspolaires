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
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        ...overrides,
    };
}

async function paidPickup(database: ShopTestDataDatabase, sessionId: string, email: string): Promise<string> {
    const request = await createPickupRequest(
        { name: 'Camille', email, message: 'Lyon', clientHash: 'h' },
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

    const testPickup = await paidPickup(database, 'cs_test_bbbbbbbbbb2', 'a@example.org');
    await recordPaidOrder(order({ id: 'cs_test_bbbbbbbbbb2', pickupRequestId: testPickup }), database);
    await recordPaidOrder(order({ id: 'cs_test_cccccccccc3', carrierId: 'mondial_relay' }), database);

    const livePickup = await paidPickup(database, 'cs_live_dddddddddd4', 'b@example.org');
    await recordPaidOrder(order({ id: 'cs_live_dddddddddd4', mode: 'live', pickupRequestId: livePickup }), database);

    // POURQUOI : ni payée ni rattachée à un mode, elle peut venir d'un vrai client.
    await createPickupRequest(
        { name: 'Inconnu', email: 'c@example.org', message: 'x', clientHash: 'h' },
        NOW,
        database,
    );
    return { livePickup };
}

describe('données de test de la boutique', () => {
    it('compte puis supprime les données de test sans toucher aux ventes réelles', async () => {
        const database = memoryDatabase();
        const { livePickup } = await seed(database);

        const expected = { orders: 2, stockMovements: 3, pickupRequests: 1, restockAlerts: 1, settings: 3 };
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

        const remaining = await listPickupRequests(50, database);
        expect(remaining.map((request) => request.status).sort()).toEqual(['pending', 'used']);
        expect(remaining.some((request) => request.id === livePickup)).toBe(true);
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

    it('garde une demande payée en test mais rattachée à une commande réelle', async () => {
        const database = memoryDatabase();
        const pickup = await paidPickup(database, 'cs_test_eeeeeeeeee5', 'd@example.org');
        await recordPaidOrder(order({ id: 'cs_live_ffffffffff6', mode: 'live', pickupRequestId: pickup }), database);
        expect((await previewShopTestData(database)).pickupRequests).toBe(0);
        await purgeShopTestData({ resetSettings: true }, database);
        expect(await listPickupRequests(50, database)).toHaveLength(1);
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
            pickupRequests: 1,
            restockAlerts: 1,
            settings: 3,
        });
    });
});

const EMPTY = { orders: 0, stockMovements: 0, pickupRequests: 0, restockAlerts: 0, settings: 0 };
