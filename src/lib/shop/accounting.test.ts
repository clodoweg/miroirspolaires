// @vitest-environment node
import { createClient } from '@libsql/client';
import { describe, expect, it } from 'vitest';
import {
    addAccountingEntry,
    deleteAccountingEntry,
    getAccountingSettings,
    loadAccountingSources,
    saveAccountingSettings,
    updateAccountingEntry,
} from './accounting';
import { addStockMovement, recordPaidOrder } from './inventory';
import type { ShopDatabase } from './shop-database';

function memoryDatabase(): ShopDatabase {
    return createClient({ url: ':memory:' }) as unknown as ShopDatabase;
}

const NOW = new Date('2026-12-18T10:00:00Z');

describe('saisies de compta', () => {
    it('enregistre, sépare les modes et supprime', async () => {
        const database = memoryDatabase();
        const expense = await addAccountingEntry(
            'live',
            { kind: 'expense', date: '2026-12-01', amount: 2390, category: ' Emballages ', counterpart: 'Papeterie\n' },
            NOW,
            database,
        );
        expect(expense).toMatchObject({
            kind: 'expense',
            amount: 2390,
            category: 'Emballages',
            counterpart: 'Papeterie',
        });
        await addAccountingEntry('test', { kind: 'sale', date: '2026-12-02', amount: 0, quantity: 1 }, NOW, database);

        expect((await loadAccountingSources('live', database)).entries).toHaveLength(1);
        expect(await deleteAccountingEntry('test', expense.id, database)).toBe(false);
        expect(await deleteAccountingEntry('live', expense.id, database)).toBe(true);
        expect((await loadAccountingSources('live', database)).entries).toHaveLength(0);
    });

    it('modifie une saisie de son mode seulement', async () => {
        const database = memoryDatabase();
        const expense = await addAccountingEntry(
            'live',
            { kind: 'expense', date: '2026-12-01', amount: 2390, category: 'Emballages' },
            NOW,
            database,
        );
        const changes = {
            kind: 'expense',
            date: '2026-12-03',
            amount: 1200,
            category: 'Cartons d’envoi',
            quantity: 20,
        };
        expect(await updateAccountingEntry('test', expense.id, changes, database)).toBeNull();
        expect(await updateAccountingEntry('live', expense.id, changes, database)).toMatchObject({
            id: expense.id,
            date: '2026-12-03',
            amount: 1200,
            quantity: 20,
            createdAt: expense.createdAt,
        });
        await expect(updateAccountingEntry('live', expense.id, { ...changes, amount: 0 }, database)).rejects.toThrow(
            'Montant invalide',
        );
    });

    it.each([
        [{ kind: 'autre', date: '2026-12-01', amount: 1 }, 'Type de saisie inconnu'],
        [{ kind: 'expense', date: '2026-02-30', amount: 1, category: 'A' }, 'Date invalide'],
        [{ kind: 'expense', date: '2026-12-01', amount: 0, category: 'A' }, 'Montant invalide'],
        [{ kind: 'expense', date: '2026-12-01', amount: 12.5, category: 'A' }, 'Montant invalide'],
        [{ kind: 'expense', date: '2026-12-01', amount: 100, category: '' }, 'Indiquez une catégorie'],
        [{ kind: 'sale', date: '2026-12-01', amount: 3900, quantity: 0 }, 'Nombre d’exemplaires invalide'],
        [{ kind: 'sale', date: '2026-12-01', amount: 3900, quantity: -1 }, 'Nombre d’exemplaires invalide'],
    ])('refuse une saisie invalide (%o)', async (input, message) => {
        await expect(addAccountingEntry('live', input, NOW, memoryDatabase())).rejects.toThrow(message);
    });

    it('garde les réglages par défaut puis ceux enregistrés', async () => {
        const database = memoryDatabase();
        expect((await getAccountingSettings(database)).labelTariffs).toEqual([{ from: '2000-01-01', amount: 451 }]);
        const saved = await saveAccountingSettings(
            {
                categories: ['Impression', ' Impression', '', 'Salons'],
                labelTariffs: [
                    { from: '2027-01-01', amount: 499 },
                    { from: '2000-01-01', amount: 451 },
                ],
            },
            NOW,
            database,
        );
        expect(saved.categories).toEqual(['Impression', 'Salons']);
        expect(saved.labelTariffs.map((tariff) => tariff.from)).toEqual(['2000-01-01', '2027-01-01']);
        expect(await getAccountingSettings(database)).toEqual(saved);
        await expect(saveAccountingSettings({ categories: [], labelTariffs: [] }, NOW, database)).rejects.toThrow();
        await expect(
            saveAccountingSettings({ categories: ['A'], labelTariffs: [{ from: 'hier', amount: 1 }] }, NOW, database),
        ).rejects.toThrow('Tarif d’étiquette invalide');
    });

    it('lit les commandes et les dons du registre de stock', async () => {
        const database = memoryDatabase();
        await recordPaidOrder(
            {
                id: 'cs_live_aaaaaaaaaa1',
                mode: 'live',
                createdAt: NOW.toISOString(),
                carrierId: 'mondial_relay',
                carrierType: 'relay',
                quantity: 1,
                amountTotal: 3901,
                customerName: 'Camille',
                customerEmail: 'camille@example.org',
                customerPhone: '',
                customerAddress: '',
                relay: 'Relais',
                pickupRequestId: null,
                isPreorder: false,
                preorderMonth: null,
            },
            database,
        );
        await addStockMovement('live', { kind: 'gift', quantity: 2, recipient: 'Ness' }, NOW, database);
        const loaded = await loadAccountingSources('live', database);
        expect(loaded.orders).toEqual([expect.objectContaining({ id: 'cs_live_aaaaaaaaaa1', amountTotal: 3901 })]);
        expect(loaded.gifts).toEqual([{ createdAt: NOW.toISOString(), quantity: 2, recipient: 'Ness' }]);
        expect(loaded.stock).toBe(-3);
        expect((await loadAccountingSources('test', database)).orders).toEqual([]);
    });
});
