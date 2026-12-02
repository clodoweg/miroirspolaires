// @vitest-environment node
import { createClient } from '@libsql/client';
import { describe, expect, it, vi } from 'vitest';
import {
    deleteRestockAlert,
    listRestockAlerts,
    normalizeAlertEmail,
    notifyRestockAlerts,
    saveConfirmedRestockAlert,
} from './restock-alerts';
import type { ShopDatabase } from './shop-database';

function memoryDatabase(): ShopDatabase {
    return createClient({ url: ':memory:' }) as unknown as ShopDatabase;
}

const NOW = new Date('2026-11-29T10:00:00Z');

describe('normalizeAlertEmail', () => {
    it.each([
        [' Camille@Example.ORG ', 'camille@example.org'],
        ['pas un mail', null],
        ['a@b', null],
        [42, null],
        [`${'x'.repeat(250)}@example.org`, null],
    ])('%o → %o', (raw, expected) => {
        expect(normalizeAlertEmail(raw)).toBe(expected);
    });
});

describe('alertes de retour en stock (SQL réel, base en mémoire)', () => {
    it('enregistre une adresse confirmée une seule fois par mode', async () => {
        const database = memoryDatabase();
        expect(await saveConfirmedRestockAlert('live', 'a@b.fr', NOW, database)).toBe('created');
        expect(await saveConfirmedRestockAlert('live', 'a@b.fr', NOW, database)).toBe('duplicate');
        expect(await saveConfirmedRestockAlert('test', 'a@b.fr', NOW, database)).toBe('created');
        expect((await listRestockAlerts('live', database)).map((alert) => alert.email)).toEqual(['a@b.fr']);
    });

    it('supprime une inscription', async () => {
        const database = memoryDatabase();
        await saveConfirmedRestockAlert('live', 'a@b.fr', NOW, database);
        const [alert] = await listRestockAlerts('live', database);
        expect(await deleteRestockAlert('test', alert.id, database)).toBe(false);
        expect(await deleteRestockAlert('live', alert.id, database)).toBe(true);
        expect(await listRestockAlerts('live', database)).toEqual([]);
    });

    it('prévient par lots de 100 et n’efface que les adresses prévenues', async () => {
        const database = memoryDatabase();
        for (let index = 0; index < 150; index++) {
            await saveConfirmedRestockAlert('live', `p${index}@b.fr`, NOW, database);
        }
        await saveConfirmedRestockAlert('test', 'test@b.fr', NOW, database);
        const send = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        expect(await notifyRestockAlerts('live', send, database)).toEqual({ sent: 100, failed: 50 });
        expect(send.mock.calls[0][0]).toHaveLength(100);
        expect(send.mock.calls[1][0]).toHaveLength(50);
        expect(await listRestockAlerts('live', database)).toHaveLength(50);
        expect(await listRestockAlerts('test', database)).toHaveLength(1);
    });
});
