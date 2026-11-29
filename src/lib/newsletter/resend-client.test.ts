// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendBroadcast, sendTransactionalEmail, subscribeContact } from './resend-client';

const fetchMock = vi.fn();

function call(index: number): { url: string; init: RequestInit; body: Record<string, unknown> | null } {
    const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
    return { url, init, body: init.body ? JSON.parse(init.body as string) : null };
}

describe('resend-client', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe('sendTransactionalEmail', () => {
        const email = { to: 'a@example.org', from: 'MP <n@mp.fr>', subject: 'S', html: '<p>h</p>', text: 't' };

        it('poste l’e-mail avec la clé, les en-têtes et la clé d’idempotence', async () => {
            fetchMock.mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
            const ok = await sendTransactionalEmail('re_key', {
                ...email,
                replyTo: 'r@example.org',
                headers: { 'X-Test': '1' },
                idempotencyKey: 'k1',
            });
            expect(ok).toBe(true);
            const { url, init, body } = call(0);
            expect(url).toBe('https://api.resend.com/emails');
            expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_key');
            expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('k1');
            expect(body).toMatchObject({
                to: ['a@example.org'],
                reply_to: 'r@example.org',
                headers: { 'X-Test': '1' },
            });
        });

        it('renvoie false si Resend refuse ou si le réseau échoue', async () => {
            fetchMock.mockResolvedValueOnce(new Response('refus', { status: 422 }));
            expect(await sendTransactionalEmail('re_key', email)).toBe(false);
            fetchMock.mockRejectedValueOnce(new Error('réseau'));
            expect(await sendTransactionalEmail('re_key', email)).toBe(false);
        });
    });

    describe('subscribeContact', () => {
        it('crée le contact dans le segment', async () => {
            fetchMock.mockResolvedValue(new Response('{"id":"c"}', { status: 201 }));
            expect(await subscribeContact('re_key', 'a@example.org', 'seg-1')).toBe(true);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(call(0).body).toEqual({ email: 'a@example.org', unsubscribed: false, segments: [{ id: 'seg-1' }] });
        });

        it('réabonne un contact existant puis le rattache au segment', async () => {
            fetchMock
                .mockResolvedValueOnce(new Response('existe', { status: 409 }))
                .mockResolvedValueOnce(new Response('{}', { status: 200 }))
                .mockResolvedValueOnce(new Response('déjà', { status: 422 }));
            expect(await subscribeContact('re_key', 'a+b@example.org', 'seg-1')).toBe(true);
            expect(call(1)).toMatchObject({
                url: 'https://api.resend.com/contacts/a%2Bb%40example.org',
                body: { unsubscribed: false },
            });
            expect(call(1).init.method).toBe('PATCH');
            expect(call(2).url).toBe('https://api.resend.com/contacts/a%2Bb%40example.org/segments/seg-1');
        });

        it.each([500, 401])('abandonne sur une erreur %s à la création', async (status) => {
            fetchMock.mockResolvedValueOnce(new Response('x', { status }));
            expect(await subscribeContact('re_key', 'a@example.org', 'seg-1')).toBe(false);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('échoue si le réabonnement ou le rattachement échoue', async () => {
            fetchMock
                .mockResolvedValueOnce(new Response('x', { status: 409 }))
                .mockResolvedValueOnce(new Response('x', { status: 404 }));
            expect(await subscribeContact('re_key', 'a@example.org', 'seg-1')).toBe(false);
            fetchMock
                .mockResolvedValueOnce(new Response('x', { status: 409 }))
                .mockResolvedValueOnce(new Response('{}', { status: 200 }))
                .mockResolvedValueOnce(new Response('x', { status: 500 }));
            expect(await subscribeContact('re_key', 'a@example.org', 'seg-1')).toBe(false);
            fetchMock.mockRejectedValueOnce(new Error('réseau'));
            expect(await subscribeContact('re_key', 'a@example.org', 'seg-1')).toBe(false);
        });
    });

    describe('sendBroadcast', () => {
        const input = { segmentId: 'seg-1', from: 'MP <n@mp.fr>', subject: 'S', html: 'h', text: 't', name: 'N' };

        it('crée et envoie la diffusion', async () => {
            fetchMock.mockResolvedValue(new Response('{"id":"b-1"}', { status: 200 }));
            expect(await sendBroadcast('re_key', { ...input, replyTo: 'r@example.org' })).toBe('b-1');
            expect(call(0).url).toBe('https://api.resend.com/broadcasts');
            expect(call(0).body).toMatchObject({ segment_id: 'seg-1', send: true, reply_to: 'r@example.org' });
        });

        it('renvoie null en cas de refus, de réponse illisible ou d’erreur réseau', async () => {
            fetchMock.mockResolvedValueOnce(new Response('x', { status: 403 }));
            expect(await sendBroadcast('re_key', input)).toBeNull();
            fetchMock.mockResolvedValueOnce(new Response('pas du json', { status: 200 }));
            expect(await sendBroadcast('re_key', input)).toBeNull();
            fetchMock.mockRejectedValueOnce(new Error('réseau'));
            expect(await sendBroadcast('re_key', input)).toBeNull();
        });
    });
});
