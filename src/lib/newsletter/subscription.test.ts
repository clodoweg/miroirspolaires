// @vitest-environment node
import { createClient } from '@libsql/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsletterConfig } from './config';
import { createSignupToken } from './signup-token';
import { confirmSubscription, isSignupTokenValid, isSubscriptionConfigured, requestSubscription } from './subscription';
import type { NewsletterDatabase } from './store';

vi.mock('@/lib/db', () => {
    throw new Error('TURSO_DATABASE_URL absente');
});

const CONFIG: NewsletterConfig = {
    apiKey: 're_key',
    segmentId: 'seg-1',
    secret: 's'.repeat(40),
    from: 'MP <n@miroirspolaires.fr>',
    hasCustomSender: true,
    testRecipient: 'auteur@example.org',
    siteUrl: 'https://www.miroirspolaires.fr',
    confirmationSiteUrl: 'https://dev.miroirspolaires.fr',
};
const NOW = new Date('2026-11-29T10:00:00Z');
const fetchMock = vi.fn();

function memoryDatabase(): NewsletterDatabase {
    return createClient({ url: ':memory:' }) as unknown as NewsletterDatabase;
}

describe('subscription', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
        fetchMock.mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('isSubscriptionConfigured exige clé, segment et secret', () => {
        expect(isSubscriptionConfigured(CONFIG)).toBe(true);
        expect(isSubscriptionConfigured({ ...CONFIG, secret: null })).toBe(false);
    });

    describe('requestSubscription', () => {
        const input = { email: ' Camille@Example.org ', honeypot: '', clientAddress: '1.2.3.4' };

        it('envoie le lien de confirmation signé', async () => {
            const result = await requestSubscription(input, { config: CONFIG, database: memoryDatabase(), now: NOW });
            expect(result).toBe('sent');
            const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { to: string[]; text: string };
            expect(body.to).toEqual(['camille@example.org']);
            expect(body.text).toContain('https://dev.miroirspolaires.fr/newsletter/confirmer?token=');
            const token = decodeURIComponent(body.text.match(/token=([^\s]+)/)![1]);
            expect(isSignupTokenValid(token, CONFIG)).toBe(true);
        });

        it('fait semblant de réussir pour un robot (champ piège)', async () => {
            expect(await requestSubscription({ ...input, honeypot: 'spam' }, { config: CONFIG })).toBe('sent');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('refuse une adresse invalide', async () => {
            expect(await requestSubscription({ ...input, email: 'nope' }, { config: CONFIG })).toBe('invalidEmail');
        });

        it('est indisponible sans configuration, sans Turso ou si Resend refuse', async () => {
            expect(await requestSubscription(input, { config: { ...CONFIG, apiKey: null } })).toBe('unavailable');
            expect(await requestSubscription(input, { config: CONFIG })).toBe('unavailable');
            fetchMock.mockResolvedValueOnce(new Response('x', { status: 500 }));
            expect(await requestSubscription(input, { config: CONFIG, database: memoryDatabase(), now: NOW })).toBe(
                'unavailable',
            );
        });

        it('n’envoie plus rien au-delà du plafond, sans le dire', async () => {
            const database = memoryDatabase();
            for (let i = 0; i < 3; i++) await requestSubscription(input, { config: CONFIG, database, now: NOW });
            fetchMock.mockClear();
            expect(await requestSubscription(input, { config: CONFIG, database, now: NOW })).toBe('sent');
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('confirmSubscription', () => {
        it('abonne l’adresse du jeton', async () => {
            const token = createSignupToken('camille@example.org', CONFIG.secret!, NOW.getTime());
            expect(await confirmSubscription(token, { config: CONFIG, now: NOW })).toBe('confirmed');
            expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({
                email: 'camille@example.org',
            });
        });

        it('refuse un jeton invalide et signale une configuration ou un Resend indisponible', async () => {
            expect(await confirmSubscription('faux', { config: CONFIG, now: NOW })).toBe('invalidLink');
            expect(await confirmSubscription('faux', { config: { ...CONFIG, segmentId: null } })).toBe('unavailable');
            fetchMock.mockResolvedValueOnce(new Response('x', { status: 500 }));
            const token = createSignupToken('camille@example.org', CONFIG.secret!, NOW.getTime());
            expect(await confirmSubscription(token, { config: CONFIG, now: NOW })).toBe('unavailable');
        });
    });

    it('isSignupTokenValid refuse tout sans secret', () => {
        const token = createSignupToken('camille@example.org', CONFIG.secret!);
        expect(isSignupTokenValid(token, { ...CONFIG, secret: null })).toBe(false);
    });
});
