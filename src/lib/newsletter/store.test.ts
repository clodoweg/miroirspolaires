// @vitest-environment node
import { createClient } from '@libsql/client';
import { describe, expect, it, vi } from 'vitest';
import {
    claimBroadcast,
    completeBroadcast,
    hashForRateLimit,
    listDispatches,
    NEWSLETTER_SIGNUP_LIMITS,
    recordTestDispatch,
    registerSignupAttempt,
    resolveNewsletterDatabase,
    type NewsletterDatabase,
} from './store';

vi.mock('@/lib/db', () => {
    throw new Error('TURSO_DATABASE_URL absente');
});

function memoryDatabase(): NewsletterDatabase {
    return createClient({ url: ':memory:' }) as unknown as NewsletterDatabase;
}

const NOW = new Date('2026-11-29T10:00:00Z');

describe('resolveNewsletterDatabase', () => {
    it('renvoie la base injectée, ou null sans Turso', async () => {
        const database = memoryDatabase();
        expect(await resolveNewsletterDatabase(database)).toBe(database);
        expect(await resolveNewsletterDatabase()).toBeNull();
    });
});

describe('hashForRateLimit', () => {
    it('sépare les espaces d’empreintes et ne contient pas la valeur', () => {
        const email = hashForRateLimit('email', 'a@example.org');
        expect(email).toMatch(/^[0-9a-f]{64}$/);
        expect(email).not.toBe(hashForRateLimit('client', 'a@example.org'));
    });
});

describe('registerSignupAttempt', () => {
    it('plafonne par adresse sur 24 h', async () => {
        const database = memoryDatabase();
        for (let i = 0; i < NEWSLETTER_SIGNUP_LIMITS.perEmailPerDay; i++) {
            expect(await registerSignupAttempt('e1', `c${i}`, NOW, database)).toBe(false);
        }
        expect(await registerSignupAttempt('e1', 'autre', NOW, database)).toBe(true);
        const tomorrow = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
        expect(await registerSignupAttempt('e1', 'autre', tomorrow, database)).toBe(false);
    });

    it('plafonne par client sur une heure et purge les anciennes empreintes', async () => {
        const database = memoryDatabase();
        for (let i = 0; i < NEWSLETTER_SIGNUP_LIMITS.perClientPerHour; i++) {
            expect(await registerSignupAttempt(`e${i}`, 'c1', NOW, database)).toBe(false);
        }
        expect(await registerSignupAttempt('nouveau', 'c1', NOW, database)).toBe(true);
        const later = new Date(NOW.getTime() + 8 * 24 * 60 * 60 * 1000);
        await registerSignupAttempt('x', 'y', later, database);
        const { rows } = await database.execute('SELECT COUNT(*) AS count FROM newsletter_signups');
        expect(Number(rows[0].count)).toBe(1);
    });
});

describe('diffusions', () => {
    it('ne réserve qu’une diffusion par publication', async () => {
        const database = memoryDatabase();
        const first = await claimBroadcast('blog:2026/a', 'A', NOW, database);
        expect(first).toMatchObject({ mode: 'broadcast', status: 'sending' });
        expect(await claimBroadcast('blog:2026/a', 'A', NOW, database)).toBeNull();
        await completeBroadcast(first!.id, 'b-1', database);
        const [dispatch] = await listDispatches(10, database);
        expect(dispatch).toMatchObject({ status: 'sent', broadcastId: 'b-1', publicationKey: 'blog:2026/a' });
    });

    it('libère la réservation si Resend a refusé', async () => {
        const database = memoryDatabase();
        const claimed = await claimBroadcast('video:x', 'X', NOW, database);
        await completeBroadcast(claimed!.id, null, database);
        expect(await listDispatches(10, database)).toEqual([]);
        expect(await claimBroadcast('video:x', 'X', NOW, database)).not.toBeNull();
    });

    it('relance une erreur qui n’est pas un doublon', async () => {
        const failing: NewsletterDatabase = {
            execute: vi.fn(async (statement) => {
                if (typeof statement !== 'string' && statement.sql.startsWith('INSERT'))
                    throw new Error('disque plein');
                return { rows: [] };
            }),
        };
        await expect(claimBroadcast('blog:a', 'A', NOW, failing)).rejects.toThrow('disque plein');
    });

    it('enregistre les tests sans bloquer la diffusion, les plus récents d’abord', async () => {
        const database = memoryDatabase();
        await recordTestDispatch('blog:a', 'A', true, NOW, database);
        await recordTestDispatch('blog:a', 'A', false, new Date(NOW.getTime() + 1000), database);
        expect(await claimBroadcast('blog:a', 'A', new Date(NOW.getTime() + 500), database)).not.toBeNull();
        const dispatches = await listDispatches(10, database);
        expect(dispatches.map((item) => `${item.mode}:${item.status}`)).toEqual([
            'test:failed',
            'broadcast:sending',
            'test:sent',
        ]);
    });
});
