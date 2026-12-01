// @vitest-environment node
import { createClient } from '@libsql/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsletterConfig } from './config';
import { broadcastAnnouncement, isPageLive, publicationUrl, sendTestAnnouncement } from './dispatch';
import type { Publication } from './publications';
import { listDispatches, type NewsletterDatabase } from './store';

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
const PUBLICATION: Publication = {
    key: 'blog:2026/a',
    kind: 'blog',
    title: 'A',
    description: 'D',
    path: '/blog/2026/a',
    date: '2026-11-28',
    imagePath: null,
};
const NOW = new Date('2026-11-29T10:00:00Z');
const fetchMock = vi.fn();

function memoryDatabase(): NewsletterDatabase {
    return createClient({ url: ':memory:' }) as unknown as NewsletterDatabase;
}

describe('dispatch', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
        fetchMock.mockResolvedValue(new Response('{"id":"b-1"}', { status: 200 }));
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('publicationUrl joint le site et le chemin', () => {
        expect(publicationUrl(PUBLICATION, 'https://www.miroirspolaires.fr/')).toBe(
            'https://www.miroirspolaires.fr/blog/2026/a',
        );
    });

    it('isPageLive suit la réponse HEAD', async () => {
        expect(await isPageLive('https://x')).toBe(true);
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
        expect(await isPageLive('https://x')).toBe(false);
        fetchMock.mockRejectedValueOnce(new Error('réseau'));
        expect(await isPageLive('https://x')).toBe(false);
    });

    describe('sendTestAnnouncement', () => {
        it('écrit à la seule adresse de test et l’enregistre', async () => {
            const database = memoryDatabase();
            const outcome = await sendTestAnnouncement(PUBLICATION, { config: CONFIG, database, now: NOW });
            expect(outcome).toMatchObject({ ok: true, recipient: 'auteur@example.org' });
            const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
            expect(fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
            expect(body.to).toEqual(['auteur@example.org']);
            expect(body.subject).toBe('[Test] Nouvel article : A');
            expect(body.html).toContain('https://dev.miroirspolaires.fr/newsletter/desinscription?apercu=1');
            expect(body.html).toContain('https://dev.miroirspolaires.fr/images/email/logo-mp-blanc.png');
            expect((await listDispatches(5, database))[0]).toMatchObject({ mode: 'test', status: 'sent' });
        });

        it('signale une configuration manquante', async () => {
            expect(await sendTestAnnouncement(PUBLICATION, { config: { ...CONFIG, apiKey: null } })).toMatchObject({
                ok: false,
                status: 503,
            });
            expect(
                await sendTestAnnouncement(PUBLICATION, { config: { ...CONFIG, testRecipient: null } }),
            ).toMatchObject({ ok: false, status: 503 });
        });

        it('renvoie une erreur si Resend refuse, et survit à un historique en panne', async () => {
            fetchMock.mockResolvedValueOnce(new Response('x', { status: 422 }));
            const broken: NewsletterDatabase = { execute: vi.fn().mockRejectedValue(new Error('panne')) };
            expect(await sendTestAnnouncement(PUBLICATION, { config: CONFIG, database: broken })).toMatchObject({
                ok: false,
                status: 502,
            });
        });

        it('envoie même sans Turso', async () => {
            expect(await sendTestAnnouncement(PUBLICATION, { config: CONFIG })).toMatchObject({
                ok: true,
                dispatch: null,
            });
        });
    });

    describe('broadcastAnnouncement', () => {
        const isLive = vi.fn(async () => true);

        it('diffuse une fois, puis refuse la seconde', async () => {
            const database = memoryDatabase();
            const first = await broadcastAnnouncement(PUBLICATION, { config: CONFIG, database, now: NOW, isLive });
            expect(first).toMatchObject({ ok: true, dispatch: { status: 'sent', broadcastId: 'b-1' } });
            const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as Record<string, unknown>;
            expect(body).toMatchObject({ segment_id: 'seg-1', send: true, subject: 'Nouvel article : A' });
            expect(body.html).toContain('/newsletter/desinscription?email={{{contact.email}}}');
            const second = await broadcastAnnouncement(PUBLICATION, { config: CONFIG, database, now: NOW, isLive });
            expect(second).toMatchObject({ ok: false, status: 409 });
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('refuse tant que la page n’est pas en production', async () => {
            const outcome = await broadcastAnnouncement(PUBLICATION, {
                config: CONFIG,
                database: memoryDatabase(),
                isLive: async () => false,
            });
            expect(outcome).toMatchObject({ ok: false, status: 409 });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('exige segment, expéditeur vérifié et Turso', async () => {
            const missing = await broadcastAnnouncement(PUBLICATION, {
                config: { ...CONFIG, segmentId: null, hasCustomSender: false },
                isLive,
            });
            expect(missing).toMatchObject({ ok: false, status: 503 });
            expect(!missing.ok && missing.error).toContain('NEWSLETTER_SEGMENT_ID, NEWSLETTER_EMAIL_FROM');
            expect(await broadcastAnnouncement(PUBLICATION, { config: CONFIG, isLive })).toMatchObject({
                ok: false,
                status: 503,
            });
        });

        it('libère la réservation si Resend refuse', async () => {
            const database = memoryDatabase();
            fetchMock.mockResolvedValueOnce(new Response('x', { status: 500 }));
            expect(await broadcastAnnouncement(PUBLICATION, { config: CONFIG, database, isLive })).toMatchObject({
                ok: false,
                status: 502,
            });
            expect(await listDispatches(5, database)).toEqual([]);
        });
    });
});
