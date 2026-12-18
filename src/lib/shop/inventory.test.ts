// @vitest-environment node
import { createClient } from '@libsql/client';
import { describe, expect, it } from 'vitest';
import {
    addStockMovement,
    decideAvailability,
    formatEstimatedMonth,
    getOrderableQuantity,
    getPreorderSettings,
    getShopAvailability,
    getShopMode,
    getStockLevel,
    getStockSummary,
    normalizeEstimatedMonth,
    listOrders,
    listStockMovements,
    orderFromCheckoutSession,
    isPreorderOpeningSoon,
    parsePreorderLimit,
    parseShopMode,
    recordPaidOrder,
    savePreorderSettings,
    updateOrder,
    type PaidOrderInput,
} from './inventory';
import type { ShopDatabase } from './shop-database';

function memoryDatabase(): ShopDatabase {
    return createClient({ url: ':memory:' }) as unknown as ShopDatabase;
}

const NOW = new Date('2026-11-29T10:00:00Z');
const NO_PREORDER = { enabled: false, estimatedMonth: null, limit: null };

function order(overrides: Partial<PaidOrderInput> = {}): PaidOrderInput {
    return {
        id: 'cs_test_aaaaaaaaaa1',
        mode: 'test',
        createdAt: NOW.toISOString(),
        carrierId: 'mondial_relay',
        carrierType: 'relay',
        quantity: 2,
        amountTotal: 7801,
        customerName: 'Camille',
        customerEmail: 'camille@example.org',
        customerPhone: '+33600000000',
        customerAddress: '',
        relay: 'Tabac de la Gare, 1 rue de la Gare, 75001 PARIS',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        ...overrides,
    };
}

describe('mode, dates et disponibilité (logique pure)', () => {
    it('déduit le mode de la clé Stripe', () => {
        expect(getShopMode('sk_live_x')).toBe('live');
        expect(getShopMode('rk_live_x')).toBe('live');
        expect(getShopMode('sk_test_x')).toBe('test');
        expect(getShopMode('')).toBe('test');
        expect(parseShopMode('live')).toBe('live');
        expect(parseShopMode('prod')).toBeNull();
    });

    it('valide et met en forme les dates estimées', () => {
        expect(normalizeEstimatedMonth('2027-01')).toBe('2027-01');
        expect(normalizeEstimatedMonth('2027-01-15')).toBe('2027-01');
        expect(normalizeEstimatedMonth('2027-13')).toBeNull();
        expect(normalizeEstimatedMonth('2027-00')).toBeNull();
        expect(normalizeEstimatedMonth('01/2027')).toBeNull();
        expect(normalizeEstimatedMonth(202701)).toBeNull();
        expect(formatEstimatedMonth('2027-01')).toBe('janvier 2027');
        expect(formatEstimatedMonth('2027-01-15')).toBe('janvier 2027');
        expect(formatEstimatedMonth(null)).toBeNull();
    });

    const PREORDER_50 = { enabled: true, estimatedMonth: '2027-01', limit: 50 };

    it.each([
        [{ stock: 5, quantity: 2, preorder: NO_PREORDER }, 'available'],
        [{ stock: 2, quantity: 2, preorder: NO_PREORDER }, 'available'],
        [{ stock: 1, quantity: 2, preorder: NO_PREORDER }, 'insufficient'],
        [{ stock: 0, quantity: 1, preorder: NO_PREORDER }, 'sold_out'],
        [{ stock: -3, quantity: 1, preorder: NO_PREORDER }, 'sold_out'],
        [{ stock: 0, quantity: 1, preorder: PREORDER_50 }, 'preorder'],
        [{ stock: 1, quantity: 3, preorder: PREORDER_50 }, 'preorder'],
        [{ stock: -49, quantity: 1, preorder: PREORDER_50 }, 'preorder'],
        [{ stock: -49, quantity: 2, preorder: PREORDER_50 }, 'insufficient'],
        [{ stock: -50, quantity: 1, preorder: PREORDER_50 }, 'sold_out'],
        [{ stock: 0, quantity: 1, preorder: { ...PREORDER_50, limit: null } }, 'sold_out'],
    ])('décide %o → %s', (input, status) => {
        expect(decideAvailability(input).status).toBe(status);
    });

    it('annonce l’ouverture des précommandes seulement avec un maximum de 0 et sans stock', () => {
        const announced = { ...PREORDER_50, limit: 0 };
        expect(isPreorderOpeningSoon(0, announced)).toBe(true);
        expect(isPreorderOpeningSoon(-2, announced)).toBe(true);
        expect(isPreorderOpeningSoon(3, announced)).toBe(false);
        expect(isPreorderOpeningSoon(0, { ...announced, enabled: false })).toBe(false);
        expect(isPreorderOpeningSoon(-50, PREORDER_50)).toBe(false);
        expect(decideAvailability({ stock: 0, quantity: 1, preorder: announced }).status).toBe('sold_out');
    });

    it('compte les exemplaires encore commandables, précommandes comprises', () => {
        expect(getOrderableQuantity(3, NO_PREORDER)).toBe(3);
        expect(getOrderableQuantity(-2, NO_PREORDER)).toBe(0);
        expect(getOrderableQuantity(-10, PREORDER_50)).toBe(40);
        expect(getOrderableQuantity(2, PREORDER_50)).toBe(52);
        expect(getOrderableQuantity(-60, PREORDER_50)).toBe(0);
        expect(decideAvailability({ stock: -48, quantity: 5, preorder: PREORDER_50 })).toEqual({
            status: 'insufficient',
            stock: -48,
            remaining: 2,
        });
    });

    it.each([
        [50, 50],
        ['12', 12],
        [0, 0],
        [-1, null],
        [1.5, null],
        [10_001, null],
        ['', null],
        [null, null],
        ['beaucoup', null],
    ])('lit le maximum de précommandes %o → %o', (value, expected) => {
        expect(parsePreorderLimit(value)).toBe(expected);
    });

    it('extrait une commande d’une session Stripe terminée', () => {
        const session = {
            id: 'cs_live_bbbbbbbbbb2',
            livemode: true,
            created: NOW.getTime() / 1000,
            status: 'complete',
            payment_status: 'paid',
            amount_total: 3901,
            customer_details: {
                email: 'a@b.fr',
                name: 'Alex',
                phone: null,
                address: { line1: '2 rue Y', line2: null, postal_code: '78000', city: 'Versailles', country: 'FR' },
            },
            metadata: {
                carrier_id: 'mondial_relay',
                carrier_type: 'relay',
                quantity: '1',
                relay_name: 'Tabac',
                relay_address: '1 rue X',
                relay_zipcode: '75001',
                relay_city: 'PARIS',
                is_preorder: 'true',
                preorder_month: '2027-01',
            },
        };
        expect(orderFromCheckoutSession(session)).toMatchObject({
            id: 'cs_live_bbbbbbbbbb2',
            mode: 'live',
            createdAt: NOW.toISOString(),
            quantity: 1,
            relay: 'Tabac, 1 rue X, 75001 PARIS',
            customerPhone: '',
            customerAddress: '2 rue Y, 78000 Versailles, FR',
            isPreorder: true,
            preorderMonth: '2027-01',
            newsletterOptIn: false,
        });
        expect(
            orderFromCheckoutSession({ ...session, metadata: { ...session.metadata, newsletter_opt_in: 'true' } })
                ?.newsletterOptIn,
        ).toBe(true);
        // POURQUOI : sessions créées avant le passage au mois, avec une date complète.
        expect(
            orderFromCheckoutSession({
                ...session,
                metadata: {
                    ...session.metadata,
                    preorder_month: undefined as unknown as string,
                    preorder_date: '2027-03-15',
                },
            })?.preorderMonth,
        ).toBe('2027-03');
        expect(orderFromCheckoutSession({ ...session, status: 'open' })).toBeNull();
        // POURQUOI : paiement différé (SEPA…) : la session est terminée mais l'argent n'est pas encore arrivé.
        expect(orderFromCheckoutSession({ ...session, payment_status: 'unpaid' })).toBeNull();
        expect(orderFromCheckoutSession({ ...session, payment_status: undefined })).toBeNull();
        expect(orderFromCheckoutSession({ ...session, payment_status: 'no_payment_required' })).not.toBeNull();
        expect(orderFromCheckoutSession({ ...session, metadata: { carrier_type: 'relay' } })).toBeNull();
        expect(orderFromCheckoutSession({ ...session, metadata: null })).toBeNull();
        expect(
            orderFromCheckoutSession({
                ...session,
                livemode: false,
                customer_details: null,
                metadata: {
                    carrier_id: 'remise_main_propre',
                    carrier_type: 'pickup',
                    quantity: '1',
                    pickup_request_id: 'r1',
                },
            }),
        ).toMatchObject({ mode: 'test', carrierType: 'pickup', relay: '', pickupRequestId: 'r1', isPreorder: false });
    });
});

describe('stock et commandes (SQL réel, base en mémoire)', () => {
    it('additionne les mouvements et sépare les modes', async () => {
        const database = memoryDatabase();
        await addStockMovement('live', { kind: 'restock', quantity: 20, note: 'Imprimeur' }, NOW, database);
        await addStockMovement('live', { kind: 'gift', quantity: 2, recipient: 'Observatoire' }, NOW, database);
        await addStockMovement('live', { kind: 'return', quantity: 1 }, NOW, database);
        await addStockMovement('live', { kind: 'adjustment', quantity: -1, note: 'Abîmé' }, NOW, database);
        await addStockMovement('test', { kind: 'restock', quantity: 3 }, NOW, database);
        expect(await getStockLevel('live', database)).toBe(18);
        expect(await getStockLevel('test', database)).toBe(3);
        const [last] = await listStockMovements('live', 10, database);
        expect(last).toMatchObject({ kind: 'adjustment', quantity: -1, note: 'Abîmé' });
        const gift = (await listStockMovements('live', 10, database)).find((movement) => movement.kind === 'gift');
        expect(gift).toMatchObject({ quantity: -2, recipient: 'Observatoire' });
    });

    it.each([
        [{ kind: 'sale', quantity: 1 }],
        [{ kind: 'restock', quantity: 0 }],
        [{ kind: 'restock', quantity: 1.5 }],
        [{ kind: 'gift', quantity: -1 }],
        [{ kind: 'restock', quantity: 100_000 }],
        [{ kind: 'adjustment', quantity: 2 }],
    ])('refuse le mouvement %o', async (input) => {
        await expect(addStockMovement('test', input, NOW, memoryDatabase())).rejects.toThrow();
    });

    it('enregistre une vente une seule fois et la compte par mode de livraison', async () => {
        const database = memoryDatabase();
        await addStockMovement('test', { kind: 'restock', quantity: 10 }, NOW, database);
        expect(await recordPaidOrder(order(), database)).toBe(true);
        expect(await recordPaidOrder(order(), database)).toBe(false);
        await recordPaidOrder(
            order({ id: 'cs_test_cccccccccc3', carrierType: 'pickup', carrierId: 'remise_main_propre', quantity: 1 }),
            database,
        );
        await addStockMovement('test', { kind: 'gift', quantity: 1 }, NOW, database);
        expect(await getStockSummary('test', database)).toEqual({
            stock: 6,
            restocked: 10,
            soldShipped: 2,
            soldPickup: 1,
            gifted: 1,
            pendingPreorders: 0,
        });
        const orders = await listOrders('test', 10, database);
        expect(orders.map((item) => item.status).sort()).toEqual(['to_hand', 'to_ship']);
        const movements = await listStockMovements('test', 10, database);
        expect(movements.filter((item) => item.kind === 'sale').map((item) => item.customerName)).toEqual([
            'Camille',
            'Camille',
        ]);
        expect(movements.find((item) => item.kind === 'restock')?.customerName).toBe('');
        expect(await listOrders('live', 10, database)).toEqual([]);
    });

    it('fait passer le stock sous zéro avec les précommandes, puis les sert à l’arrivée', async () => {
        const database = memoryDatabase();
        await recordPaidOrder(order({ isPreorder: true, preorderMonth: '2027-01' }), database);
        let summary = await getStockSummary('test', database);
        expect(summary.stock).toBe(-2);
        expect(summary.pendingPreorders).toBe(2);
        await addStockMovement('test', { kind: 'restock', quantity: 10 }, NOW, database);
        await updateOrder('test', 'cs_test_aaaaaaaaaa1', 'ship', { trackingNumber: 'MR123' }, NOW, database);
        summary = await getStockSummary('test', database);
        expect(summary).toMatchObject({ stock: 8, pendingPreorders: 0 });
    });

    it('suit les envois, les remises et les annulations', async () => {
        const database = memoryDatabase();
        await addStockMovement('test', { kind: 'restock', quantity: 5 }, NOW, database);
        await recordPaidOrder(order(), database);
        await recordPaidOrder(
            order({ id: 'cs_test_dddddddddd4', carrierType: 'pickup', carrierId: 'remise_main_propre', quantity: 1 }),
            database,
        );

        expect(await updateOrder('test', 'cs_test_aaaaaaaaaa1', 'hand', {}, NOW, database)).toBeNull();
        const shipped = await updateOrder(
            'test',
            'cs_test_aaaaaaaaaa1',
            'ship',
            { trackingNumber: ' MR123\n' },
            NOW,
            database,
        );
        expect(shipped).toMatchObject({
            status: 'shipped',
            trackingNumber: 'MR123',
            statusChangedAt: NOW.toISOString(),
        });

        expect(await updateOrder('test', 'cs_test_dddddddddd4', 'ship', {}, NOW, database)).toBeNull();
        expect((await updateOrder('test', 'cs_test_dddddddddd4', 'hand', {}, NOW, database))?.status).toBe('handed');
        expect(await updateOrder('test', 'cs_test_dddddddddd4', 'hand', {}, NOW, database)).toBeNull();

        expect((await updateOrder('test', 'cs_test_aaaaaaaaaa1', 'cancel', {}, NOW, database))?.status).toBe(
            'cancelled',
        );
        expect(await updateOrder('test', 'cs_test_aaaaaaaaaa1', 'cancel', {}, NOW, database)).toBeNull();
        expect(await updateOrder('test', 'cs_test_aaaaaaaaaa1', 'ship', {}, NOW, database)).toBeNull();
        expect(await updateOrder('live', 'cs_test_dddddddddd4', 'cancel', {}, NOW, database)).toBeNull();

        const summary = await getStockSummary('test', database);
        expect(summary).toMatchObject({ stock: 4, soldShipped: 0, soldPickup: 1 });
    });

    it('enregistre la précommande, exige un mois et un maximum pour l’activer', async () => {
        const database = memoryDatabase();
        const off = { enabled: false, estimatedMonth: null, limit: null };
        expect(await getPreorderSettings('live', database)).toEqual(off);
        await expect(
            savePreorderSettings('live', { enabled: true, estimatedMonth: null, limit: 50 }, NOW, database),
        ).rejects.toThrow('mois');
        await expect(
            savePreorderSettings('live', { enabled: true, estimatedMonth: '2027-01', limit: null }, NOW, database),
        ).rejects.toThrow('maximum');
        await expect(
            savePreorderSettings('live', { enabled: false, estimatedMonth: '2027-13', limit: null }, NOW, database),
        ).rejects.toThrow('invalide');
        await expect(
            savePreorderSettings('live', { enabled: false, estimatedMonth: null, limit: -1 }, NOW, database),
        ).rejects.toThrow('invalide');
        const on = { enabled: true, estimatedMonth: '2027-01', limit: 50 };
        expect(await savePreorderSettings('live', on, NOW, database)).toEqual(on);
        expect(await getPreorderSettings('test', database)).toEqual(off);
        expect(await getShopAvailability('live', database)).toEqual({ stock: 0, preorder: on });
        expect(await savePreorderSettings('live', off, NOW, database)).toEqual(off);
    });
});
