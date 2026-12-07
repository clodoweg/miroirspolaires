import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store, mailer } = vi.hoisted(() => ({
    store: {
        resolveWithdrawalDatabase: vi.fn(),
        isWithdrawalRateLimited: vi.fn(),
        createWithdrawal: vi.fn(),
    },
    mailer: {
        sendWithdrawalAcknowledgement: vi.fn(),
        notifyAuthorOfWithdrawal: vi.fn(),
    },
}));

vi.mock('../../../lib/shop/withdrawals', () => store);
vi.mock('../../../lib/shop/pickup-mailer', () => mailer);

import { POST } from './withdrawal';

const VALID = { name: 'Camille', email: 'Camille@example.org', orderDate: '2026-12-01', reason: '' };

function callRoute(body: unknown, clientAddress: string | (() => string) = '203.0.113.7') {
    const request = new Request('https://www.miroirspolaires.fr/api/shop/withdrawal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const context = { request, url: new URL(request.url) } as Record<string, unknown>;
    Object.defineProperty(context, 'clientAddress', {
        get: typeof clientAddress === 'function' ? clientAddress : () => clientAddress,
    });
    return POST(context as unknown as Parameters<typeof POST>[0]);
}

describe('POST /api/shop/withdrawal', () => {
    beforeEach(() => {
        vi.stubEnv('ENABLE_BOUTIQUE', 'true');
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_x');
        vi.stubEnv('DEV', false);
        vi.stubEnv('VERCEL_ENV', 'production');
        Object.values(store).forEach((mock) => mock.mockReset());
        Object.values(mailer).forEach((mock) => mock.mockReset());
        store.resolveWithdrawalDatabase.mockResolvedValue({});
        store.isWithdrawalRateLimited.mockResolvedValue(false);
        store.createWithdrawal.mockImplementation(async (input, now: Date) => ({
            ...input,
            id: 'w1',
            reference: 'RT-AAAAAAAA',
            createdAt: now.toISOString(),
            orderId: null,
        }));
        mailer.sendWithdrawalAcknowledgement.mockResolvedValue(true);
        mailer.notifyAuthorOfWithdrawal.mockResolvedValue(true);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('enregistre la demande, envoie les deux e-mails et renvoie la référence datée', async () => {
        const response = await callRoute(VALID);
        expect(response.status).toBe(201);
        const body = await response.json();
        expect(body).toMatchObject({ ok: true, reference: 'RT-AAAAAAAA', acknowledgementSent: true });
        expect(Number.isNaN(Date.parse(body.receivedAt))).toBe(false);

        const [input] = store.createWithdrawal.mock.calls[0];
        expect(input).toMatchObject({ email: 'camille@example.org', orderDate: '2026-12-01', mode: 'live' });
        expect(input.clientHash).toMatch(/^[0-9a-f]{64}$/);
        expect(input).not.toHaveProperty('clientAddress');
        expect(mailer.sendWithdrawalAcknowledgement.mock.calls[0][1]).toBe('https://www.miroirspolaires.fr');
        expect(mailer.notifyAuthorOfWithdrawal).toHaveBeenCalledOnce();
    });

    it('signale un accusé non envoyé sans faire échouer la demande', async () => {
        mailer.sendWithdrawalAcknowledgement.mockResolvedValue(false);
        const response = await callRoute(VALID);
        expect(response.status).toBe(201);
        expect((await response.json()).acknowledgementSent).toBe(false);
    });

    it('reprend l’origine de la requête sur la Preview', async () => {
        vi.stubEnv('VERCEL_ENV', 'preview');
        await callRoute(VALID);
        expect(mailer.sendWithdrawalAcknowledgement.mock.calls[0][1]).toBe('https://www.miroirspolaires.fr');
    });

    it('lit l’adresse dans x-forwarded-for si l’adaptateur ne la fournit pas', async () => {
        await callRoute(VALID, () => {
            throw new Error('clientAddress indisponible');
        });
        expect(store.createWithdrawal).toHaveBeenCalledOnce();
    });

    it('fait semblant d’accepter un robot qui remplit le champ piège', async () => {
        const response = await callRoute({ ...VALID, website: 'spam.example' });
        expect(response.status).toBe(201);
        expect((await response.json()).reference).toBeNull();
        expect(store.createWithdrawal).not.toHaveBeenCalled();
    });

    it('refuse une boutique désactivée, un corps invalide ou des champs invalides', async () => {
        expect((await callRoute('pas du json')).status).toBe(400);
        expect((await callRoute({ ...VALID, email: 'x' })).status).toBe(400);
        expect((await callRoute({ ...VALID, orderDate: '2099-01-01' })).status).toBe(400);
        vi.stubEnv('ENABLE_BOUTIQUE', 'false');
        expect((await callRoute(VALID)).status).toBe(403);
        expect(store.createWithdrawal).not.toHaveBeenCalled();
    });

    it('renvoie vers l’e-mail sans Turso, et 429 au-delà des plafonds', async () => {
        store.resolveWithdrawalDatabase.mockResolvedValueOnce(null);
        const unavailable = await callRoute(VALID);
        expect(unavailable.status).toBe(503);
        expect((await unavailable.json()).error).toContain('boutique@miroirspolaires.fr');

        store.isWithdrawalRateLimited.mockResolvedValueOnce(true);
        expect((await callRoute(VALID)).status).toBe(429);
        expect(store.createWithdrawal).not.toHaveBeenCalled();
    });

    it('masque le détail d’une erreur interne', async () => {
        store.createWithdrawal.mockRejectedValueOnce(new Error('SQLITE_BUSY secret'));
        const response = await callRoute(VALID);
        expect(response.status).toBe(500);
        expect(JSON.stringify(await response.json())).not.toContain('SQLITE_BUSY');
    });
});
