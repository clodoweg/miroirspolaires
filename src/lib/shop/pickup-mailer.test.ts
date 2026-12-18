// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    buildMondialRelayTrackingUrl,
    escapeHtml,
    formatWithdrawalDate,
    notifyAuthorOfNewOrder,
    notifyAuthorOfWithdrawal,
    notifyAuthorOfPickupRequest,
    sendPickupCodeToBuyer,
    sendRestockConfirmationEmail,
    sendShippingNotification,
    sendRestockEmails,
    sendWithdrawalAcknowledgement,
} from './pickup-mailer';
import type { Withdrawal } from './withdrawals';
import type { PickupRequest } from './pickup-codes';
import type { ShopOrder } from './inventory';

const REQUEST: PickupRequest = {
    mode: 'live',
    id: '00000000-0000-4000-8000-000000000001',
    createdAt: '2026-11-28T10:00:00.000Z',
    name: 'Camille <b>',
    email: 'camille@example.org',
    message: 'Possible à Lyon ?',
    status: 'approved',
    code: 'MP-7K4Q-X9RT',
    decidedAt: '2026-11-28T11:00:00.000Z',
    expiresAt: '2026-12-28T11:00:00.000Z',
    stripeSessionId: null,
    usedAt: null,
    siteUrl: null,
    authorNote: null,
};

const fetchMock = vi.fn();

function sentBody(): Record<string, unknown> {
    return JSON.parse(fetchMock.mock.calls[0][1].body as string);
}

describe('pickup-mailer', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
        fetchMock.mockResolvedValue(new Response('{"id":"x"}', { status: 200 }));
        vi.stubEnv('RESEND_API_KEY', 're_test');
        vi.stubEnv('SHOP_NOTIFY_EMAIL', 'auteur@example.org');
        vi.stubEnv('SHOP_EMAIL_FROM', '');
        vi.stubEnv('SHOP_ADMIN_URL', 'https://admin.example.vercel.app/');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('échappe le HTML', () => {
        expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    });

    it('prévient l’auteur avec le lien vers l’admin, sans HTML injecté', async () => {
        expect(await notifyAuthorOfPickupRequest(REQUEST)).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api.resend.com/emails');
        expect(init.headers.Authorization).toBe('Bearer re_test');
        const body = sentBody();
        expect(body.to).toEqual(['auteur@example.org']);
        expect(body.reply_to).toBe('camille@example.org');
        expect(body.from).toContain('onboarding@resend.dev');
        expect(body.html).toContain('https://admin.example.vercel.app/admin/boutique');
        expect(body.html).toContain('Camille &lt;b&gt;');
        expect(body.html).not.toContain('<b>');
    });

    it('sans URL d’admin, renvoie vers /admin/boutique en texte', async () => {
        vi.stubEnv('SHOP_ADMIN_URL', '');
        await notifyAuthorOfPickupRequest(REQUEST);
        expect(sentBody().html).not.toContain('<a href');
        expect(sentBody().text).toContain('/admin/boutique');
    });

    it('envoie le code à l’acheteur avec le lien vers la boutique', async () => {
        vi.stubEnv('SHOP_EMAIL_FROM', 'Boutique <boutique@miroirspolaires.fr>');
        expect(await sendPickupCodeToBuyer(REQUEST, 'https://www.miroirspolaires.fr/')).toBe(true);
        const body = sentBody();
        expect(body.to).toEqual(['camille@example.org']);
        expect(body.from).toBe('Boutique <boutique@miroirspolaires.fr>');
        expect(body.text).toContain('MP-7K4Q-X9RT');
        expect(body.text).toContain('https://www.miroirspolaires.fr/boutique/parmi-les-etoiles');
        expect(body.text).toContain('28 décembre 2026');
    });

    it('met en avant le message libre de l’auteur dans un encadré titré, échappé et avec ses retours à la ligne', async () => {
        await sendPickupCodeToBuyer({ ...REQUEST, authorNote: '  Samedi au club <b>\nà 15 h  ' }, 'https://x.fr');
        const body = sentBody();
        expect(body.text).toContain(
            'acceptée.\n\n——— Un mot de l’auteur ———\nSamedi au club <b>\nà 15 h\n———\n\nVotre code',
        );
        expect(body.html).toContain('Un mot de l’auteur</p>');
        expect(body.html).toContain('">Samedi au club &lt;b&gt;<br>à 15 h</p>');
        expect(body.html).toContain('Répondez simplement à cet e-mail.');
    });

    it('n’ajoute pas d’encadré sans message', async () => {
        await sendPickupCodeToBuyer({ ...REQUEST, authorNote: '   ' }, 'https://x.fr');
        expect(sentBody().html).not.toContain('Un mot de l’auteur');
    });

    it('n’envoie rien pour une demande sans code', async () => {
        expect(await sendPickupCodeToBuyer({ ...REQUEST, code: null }, 'https://x.fr')).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('n’envoie rien sans clé ou sans destinataire', async () => {
        vi.stubEnv('SHOP_NOTIFY_EMAIL', '');
        expect(await notifyAuthorOfPickupRequest(REQUEST)).toBe(false);
        vi.stubEnv('RESEND_API_KEY', '');
        expect(await sendPickupCodeToBuyer(REQUEST, 'https://x.fr')).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('renvoie false quand Resend refuse ou que le réseau échoue', async () => {
        fetchMock.mockResolvedValueOnce(new Response('domain not verified', { status: 403 }));
        expect(await sendPickupCodeToBuyer(REQUEST, 'https://x.fr')).toBe(false);
        fetchMock.mockRejectedValueOnce(new Error('timeout'));
        expect(await sendPickupCodeToBuyer(REQUEST, 'https://x.fr')).toBe(false);
    });

    it('annonce le retour en stock, un e-mail par personne, en un envoi groupé', async () => {
        expect(await sendRestockEmails(['a@b.fr', 'c@d.fr'], 'https://www.miroirspolaires.fr/')).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api.resend.com/emails/batch');
        const batch = JSON.parse(init.body as string);
        expect(batch.map((email: { to: string[] }) => email.to)).toEqual([['a@b.fr'], ['c@d.fr']]);
        expect(batch[0].text).toContain('https://www.miroirspolaires.fr/boutique/parmi-les-etoiles');
        expect(batch[0].reply_to).toBe('auteur@example.org');
    });

    it('annonce l’ouverture des précommandes avec le mois estimé', async () => {
        await sendRestockEmails(['a@b.fr'], 'https://www.miroirspolaires.fr', {
            kind: 'preorder-open',
            month: 'janvier 2027',
        });
        const [batch] = JSON.parse(fetchMock.mock.calls[0][1].body as string);
        expect(batch.subject).toContain('précommande');
        expect(batch.text).toContain(
            'précommandes du livre Parmi les étoiles sont ouvertes (livraison estimée en janvier 2027)',
        );
        expect(batch.html).toContain('Précommander le livre');
        expect(batch.html).toContain('<strong>Parmi les étoiles</strong>');
    });

    it('confirme une alerte d’ouverture des précommandes', async () => {
        await sendRestockConfirmationEmail('a@b.fr', 'https://x.fr/c', 'opening-soon');
        expect(sentBody().text).toContain('prévenu de l’ouverture des précommandes du livre');
    });

    it('demande de confirmer une alerte, lien échappé dans le HTML', async () => {
        const link = 'https://www.miroirspolaires.fr/boutique/alerte-stock?token=a.b&x="1"';
        expect(await sendRestockConfirmationEmail('a@b.fr', link)).toBe(true);
        const body = sentBody();
        expect(body.to).toEqual(['a@b.fr']);
        expect(body.text).toContain(link);
        expect(body.html).toContain('token=a.b&amp;x=&quot;1&quot;');
        expect(body.html).not.toContain('"1"');
    });

    it('ne fait rien pour une liste vide', async () => {
        expect(await sendRestockEmails([], 'https://x.fr')).toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    describe('notifyAuthorOfNewOrder', () => {
        const ORDER = {
            id: 'cs_test_1',
            mode: 'test' as const,
            createdAt: '2026-12-01T10:00:00.000Z',
            carrierId: 'mondial_relay',
            carrierType: 'relay' as const,
            quantity: 1,
            amountTotal: 4390,
            customerName: 'Camille <b>',
            customerEmail: 'camille@example.org',
            customerPhone: '0600000000',
            customerAddress: '',
            relay: 'Relais du Parc, 1 rue X, 69000 Lyon',
            pickupRequestId: null,
            isPreorder: true,
            preorderMonth: '2027-01',
        };

        it('écrit à l’auteur avec le détail de la commande et le lien de l’admin', async () => {
            expect(await notifyAuthorOfNewOrder(ORDER)).toBe(true);
            const body = sentBody();
            expect(body.to).toEqual(['auteur@example.org']);
            expect(body.reply_to).toBe('camille@example.org');
            expect(body.subject).toBe('[Test] Nouvelle précommande : Camille <b>');
            expect(body.text).toContain('Montant : 43,90 €');
            expect(body.text).toContain('Livraison : Mondial Relay');
            expect(body.text).toContain('Point relais : Relais du Parc');
            expect(body.text).toContain('Livraison estimée : 2027-01');
            expect(body.html).toContain('Camille &lt;b&gt;');
            expect(body.html).toContain('https://admin.example.vercel.app/admin/boutique/commandes');
        });

        it('annonce une commande réelle sans préfixe, et n’envoie rien sans destinataire', async () => {
            await notifyAuthorOfNewOrder({ ...ORDER, mode: 'live', isPreorder: false, customerName: '' });
            expect(sentBody().subject).toBe('Nouvelle commande : Parmi les étoiles');
            fetchMock.mockClear();
            vi.stubEnv('SHOP_NOTIFY_EMAIL', '');
            expect(await notifyAuthorOfNewOrder(ORDER)).toBe(false);
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });
});

describe('e-mails de rétractation', () => {
    const WITHDRAWAL: Withdrawal = {
        id: '1a2b3c4d-0000-4000-8000-000000000000',
        reference: 'RT-1A2B3C4D',
        mode: 'live',
        createdAt: '2026-12-07T10:24:00.000Z',
        name: 'Camille <b>',
        email: 'camille@example.org',
        orderDate: '2026-12-01',
        reason: '',
        orderId: 'cs_live_abc',
    };

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
        fetchMock.mockResolvedValue(new Response('{"id":"x"}', { status: 200 }));
        vi.stubEnv('RESEND_API_KEY', 're_test');
        vi.stubEnv('SHOP_NOTIFY_EMAIL', 'auteur@example.org');
        vi.stubEnv('SHOP_EMAIL_FROM', '');
        vi.stubEnv('SHOP_ADMIN_URL', 'https://admin.example.vercel.app/');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('date la demande à l’heure de Paris', () => {
        expect(formatWithdrawalDate('2026-12-07T10:24:00.000Z')).toBe('7 décembre 2026 à 11:24');
    });

    it('envoie à l’acheteur un accusé daté, échappé, sans dire si une commande a été retrouvée', async () => {
        expect(await sendWithdrawalAcknowledgement(WITHDRAWAL, 'https://www.miroirspolaires.fr/')).toBe(true);
        const body = sentBody();
        expect(body.to).toEqual(['camille@example.org']);
        expect(body.reply_to).toBe('auteur@example.org');
        expect(body.subject).toContain('RT-1A2B3C4D');
        const text = String(body.text);
        expect(text).toContain('le 7 décembre 2026 à 11:24');
        expect(text).toContain('Date de la commande : 1 décembre 2026');
        expect(text).toContain('Motif : non indiqué');
        expect(text).toContain('https://www.miroirspolaires.fr/mentions-legales#vendeur');
        expect(text).not.toContain('cs_live_abc');
        const html = String(body.html);
        expect(html).toContain('Camille &lt;b&gt;');
        expect(html).toContain('<a href="https://www.miroirspolaires.fr/cgv#dedicace">');
    });

    it('prévient l’auteur avec la commande rattachée, ou signale l’absence de correspondance', async () => {
        expect(await notifyAuthorOfWithdrawal(WITHDRAWAL)).toBe(true);
        let body = sentBody();
        expect(body.to).toEqual(['auteur@example.org']);
        expect(body.reply_to).toBe('camille@example.org');
        expect(String(body.text)).toContain('Commande rattachée : cs_live_abc');
        expect(String(body.html)).toContain('https://admin.example.vercel.app/admin/boutique/commandes');

        fetchMock.mockClear();
        await notifyAuthorOfWithdrawal({ ...WITHDRAWAL, orderId: null, mode: 'test', orderDate: null });
        body = sentBody();
        expect(body.subject).toMatch(/^\[Test\] Demande de rétractation/);
        expect(String(body.text)).toContain('Aucune commande de cette adresse retrouvée');
        expect(String(body.text)).toContain('Date de la commande : non indiquée');
    });

    it('n’envoie rien à l’auteur sans destinataire configuré', async () => {
        vi.stubEnv('SHOP_NOTIFY_EMAIL', '');
        vi.stubEnv('SHOP_ADMIN_URL', '');
        expect(await notifyAuthorOfWithdrawal(WITHDRAWAL)).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });
    describe('numéro de suivi', () => {
        const ORDER = {
            carrierType: 'relay',
            customerName: 'Camille <b>',
            customerEmail: 'camille@example.org',
            relay: 'Tabac Presse, 12 rue de la République, 69002 Lyon',
            trackingNumber: '48213907',
        } as ShopOrder;

        it('construit le lien Mondial Relay avec le code postal du point relais', () => {
            expect(buildMondialRelayTrackingUrl('48213907', ORDER.relay)).toBe(
                'https://www.mondialrelay.fr/suivi-de-colis/?numeroExpedition=48213907&codePostal=69002',
            );
            expect(buildMondialRelayTrackingUrl('1', 'Relais sans adresse')).toBe(
                'https://www.mondialrelay.fr/suivi-de-colis/?numeroExpedition=1',
            );
        });

        it('envoie le point relais, le numéro et le lien à l’acheteur', async () => {
            expect(await sendShippingNotification(ORDER)).toBe(true);
            const body = sentBody();
            expect(body.to).toEqual(['camille@example.org']);
            expect(body.reply_to).toBe('auteur@example.org');
            expect(body.subject).toBe('Votre livre est en route · Miroirs Polaires');
            expect(body.text).toContain('Tabac Presse\n12 rue de la République\n69002 Lyon');
            expect(body.html).toContain('Camille &lt;b&gt;');
            expect(body.html).toContain('48213907');
            expect(body.html).toContain('numeroExpedition=48213907&amp;codePostal=69002');
        });

        it('n’envoie rien sans numéro ni pour une remise en main propre', async () => {
            expect(await sendShippingNotification({ ...ORDER, trackingNumber: '' })).toBe(false);
            expect(await sendShippingNotification({ ...ORDER, carrierType: 'pickup' })).toBe(false);
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });
});
