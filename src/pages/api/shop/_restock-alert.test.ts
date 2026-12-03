import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { registerSignupAttempt, resolveNewsletterDatabase, sendConfirmation, getShopAvailability } = vi.hoisted(() => ({
    getShopAvailability: vi.fn(),
    registerSignupAttempt: vi.fn(),
    resolveNewsletterDatabase: vi.fn(),
    sendConfirmation: vi.fn(),
}));

vi.mock('../../../lib/newsletter/store', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../lib/newsletter/store')>()),
    registerSignupAttempt,
    resolveNewsletterDatabase,
}));
vi.mock('../../../lib/shop/pickup-mailer', () => ({ sendRestockConfirmationEmail: sendConfirmation }));
vi.mock('../../../lib/shop/inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../lib/shop/inventory')>()),
    getShopAvailability,
}));

import { POST } from './restock-alert';
import { verifyRestockConfirmToken } from '../../../lib/shop/restock-confirmation';

const SECRET = 'n'.repeat(40);

function callRoute(body: unknown, clientAddress: string | (() => string) = '203.0.113.7') {
    const request = new Request('https://evil.example/api/shop/restock-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.1' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const context = { request, url: new URL(request.url) } as Record<string, unknown>;
    Object.defineProperty(context, 'clientAddress', {
        get: typeof clientAddress === 'function' ? clientAddress : () => clientAddress,
    });
    return POST(context as unknown as Parameters<typeof POST>[0]);
}

describe('POST /api/shop/restock-alert', () => {
    beforeEach(() => {
        vi.stubEnv('ENABLE_BOUTIQUE', 'true');
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_dummy');
        vi.stubEnv('NEWSLETTER_SECRET', SECRET);
        vi.stubEnv('NEWSLETTER_CONFIRM_URL', '');
        registerSignupAttempt.mockReset();
        registerSignupAttempt.mockResolvedValue(false);
        resolveNewsletterDatabase.mockReset();
        resolveNewsletterDatabase.mockResolvedValue({});
        sendConfirmation.mockReset();
        sendConfirmation.mockResolvedValue(true);
        getShopAvailability.mockReset();
        getShopAvailability.mockResolvedValue({
            stock: 0,
            preorder: { enabled: false, estimatedMonth: null, limit: null },
        });
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('renvoie 403 quand la boutique est désactivée', async () => {
        vi.stubEnv('ENABLE_BOUTIQUE', 'false');
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(403);
    });

    it('n’enregistre rien et envoie un lien signé, sur l’origine configurée et non celle de la requête', async () => {
        const response = await callRoute({ email: ' A@B.fr ' });
        expect(response.status).toBe(201);
        const [to, url, kind] = sendConfirmation.mock.calls[0];
        expect(to).toBe('a@b.fr');
        expect(kind).toBe('restock');
        expect(url).toMatch(/^https:\/\/www\.miroirspolaires\.fr\/boutique\/alerte-stock\?token=/);
        const token = new URL(url).searchParams.get('token');
        expect(verifyRestockConfirmToken(token, SECRET)).toEqual({ email: 'a@b.fr', mode: 'live' });
    });

    it('parle de l’ouverture des précommandes quand la page l’annonce, du retour en stock si le stock est illisible', async () => {
        getShopAvailability.mockResolvedValueOnce({
            stock: 0,
            preorder: { enabled: true, estimatedMonth: '2027-01', limit: 0 },
        });
        await callRoute({ email: 'a@b.fr' });
        expect(sendConfirmation.mock.calls[0][2]).toBe('opening-soon');
        getShopAvailability.mockRejectedValueOnce(new Error('Turso'));
        await callRoute({ email: 'c@d.fr' });
        expect(sendConfirmation.mock.calls[1][2]).toBe('restock');
    });

    it('plafonne avec des empreintes propres aux alertes, et retombe sur x-forwarded-for', async () => {
        await callRoute({ email: 'a@b.fr' }, () => {
            throw new Error('indisponible');
        });
        await callRoute({ email: 'a@b.fr' }, '198.51.100.1');
        const [first, second] = registerSignupAttempt.mock.calls;
        expect(first[0]).toMatch(/^[0-9a-f]{64}$/);
        expect(first[1]).toBe(second[1]);
        const { hashForRateLimit } = await import('../../../lib/newsletter/store');
        expect(first[0]).not.toBe(hashForRateLimit('email', 'a@b.fr'));
    });

    it('ne dit pas qu’un plafond est atteint', async () => {
        registerSignupAttempt.mockResolvedValue(true);
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(201);
        expect(sendConfirmation).not.toHaveBeenCalled();
    });

    it('fait semblant d’accepter quand le champ piège est rempli', async () => {
        expect((await callRoute({ email: 'a@b.fr', website: 'spam' })).status).toBe(201);
        expect(sendConfirmation).not.toHaveBeenCalled();
    });

    it.each([['pas du json'], [{ email: 'faux' }]])('refuse %o', async (body) => {
        expect((await callRoute(body)).status).toBe(400);
    });

    it('renvoie 503 sans secret, sans Turso ou si l’e-mail ne part pas, 500 générique sinon', async () => {
        vi.stubEnv('NEWSLETTER_SECRET', 'court');
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(503);
        vi.stubEnv('NEWSLETTER_SECRET', SECRET);
        resolveNewsletterDatabase.mockResolvedValueOnce(null);
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(503);
        sendConfirmation.mockResolvedValueOnce(false);
        expect((await callRoute({ email: 'a@b.fr' })).status).toBe(503);
        registerSignupAttempt.mockRejectedValueOnce(new Error('SQLITE secret'));
        const failed = await callRoute({ email: 'a@b.fr' });
        expect(failed.status).toBe(500);
        expect(JSON.stringify(await failed.json())).not.toContain('secret');
    });
});
