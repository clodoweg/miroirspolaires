import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { constructEvent, markUsed, recordPaidOrder, notifyAuthor, requestBuyerSubscription } = vi.hoisted(() => ({
    constructEvent: vi.fn(),
    markUsed: vi.fn(),
    recordPaidOrder: vi.fn(),
    notifyAuthor: vi.fn(),
    requestBuyerSubscription: vi.fn(),
}));

vi.mock('stripe', () => {
    function Stripe() {
        return { webhooks: { constructEventAsync: constructEvent } };
    }
    return { default: Stripe };
});
vi.mock('../../../lib/shop/pickup-codes', () => ({ markPickupCodeUsed: markUsed }));
vi.mock('../../../lib/shop/pickup-mailer', () => ({ notifyAuthorOfNewOrder: notifyAuthor }));
vi.mock('../../../lib/newsletter/subscription', () => ({ requestBuyerSubscription }));
vi.mock('../../../lib/shop/inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../lib/shop/inventory')>()),
    recordPaidOrder,
}));

import { POST } from './stripe-webhook';

function callRoute(signature: string | null = 't=1,v1=abc') {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (signature) headers.set('stripe-signature', signature);
    const request = new Request('https://www.miroirspolaires.fr/api/shop/stripe-webhook', {
        method: 'POST',
        headers,
        body: '{"id":"evt_1"}',
    });
    return POST({ request } as Parameters<typeof POST>[0]);
}

function completed(metadata: Record<string, string>, paymentStatus = 'paid', type = 'checkout.session.completed') {
    return {
        type,
        data: {
            object: {
                id: 'cs_test_1',
                livemode: false,
                created: 1_800_000_000,
                status: 'complete',
                payment_status: paymentStatus,
                metadata,
            },
        },
    };
}

describe('POST /api/shop/stripe-webhook', () => {
    beforeEach(() => {
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_dummy');
        vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_dummy');
        constructEvent.mockReset();
        markUsed.mockReset();
        markUsed.mockResolvedValue(true);
        recordPaidOrder.mockReset();
        recordPaidOrder.mockResolvedValue(true);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('renvoie 503 sans secret de webhook', async () => {
        vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
        expect((await callRoute()).status).toBe(503);
    });

    it('refuse une requête sans signature ou mal signée', async () => {
        expect((await callRoute(null)).status).toBe(400);
        constructEvent.mockRejectedValue(new Error('No signatures found'));
        expect((await callRoute()).status).toBe(400);
        expect(markUsed).not.toHaveBeenCalled();
    });

    it('vérifie la signature sur le corps brut', async () => {
        constructEvent.mockResolvedValue({ type: 'payment_intent.created', data: { object: {} } });
        expect((await callRoute()).status).toBe(200);
        expect(constructEvent).toHaveBeenCalledWith('{"id":"evt_1"}', 't=1,v1=abc', 'whsec_dummy');
        expect(markUsed).not.toHaveBeenCalled();
    });

    it('marque le code utilisé à la fin d’un paiement de remise en main propre', async () => {
        constructEvent.mockResolvedValue(completed({ pickup_request_id: 'r1' }));
        expect((await callRoute()).status).toBe(200);
        expect(markUsed).toHaveBeenCalledWith('r1', 'cs_test_1', expect.any(Date));
    });

    it('enregistre la commande et sa sortie de stock, sans code pour Mondial Relay', async () => {
        constructEvent.mockResolvedValue(
            completed({ carrier_id: 'mondial_relay', carrier_type: 'relay', quantity: '2' }),
        );
        expect((await callRoute()).status).toBe(200);
        expect(recordPaidOrder).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_1', mode: 'test', quantity: 2, carrierType: 'relay' }),
        );
        expect(markUsed).not.toHaveBeenCalled();
        expect(notifyAuthor).toHaveBeenCalledWith(expect.objectContaining({ id: 'cs_test_1' }));
        expect(requestBuyerSubscription).toHaveBeenCalledWith(expect.objectContaining({ newsletterOptIn: false }));
    });

    it('transmet la case d’abonnement cochée', async () => {
        constructEvent.mockResolvedValue(
            completed({ carrier_id: 'mondial_relay', carrier_type: 'relay', quantity: '1', newsletter_opt_in: 'true' }),
        );
        expect((await callRoute()).status).toBe(200);
        expect(requestBuyerSubscription).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_1', newsletterOptIn: true }),
        );
    });

    it('ne prévient pas l’auteur d’une commande déjà enregistrée', async () => {
        notifyAuthor.mockClear();
        requestBuyerSubscription.mockClear();
        recordPaidOrder.mockResolvedValueOnce(false);
        constructEvent.mockResolvedValue(
            completed({ carrier_id: 'mondial_relay', carrier_type: 'relay', quantity: '1' }),
        );
        expect((await callRoute()).status).toBe(200);
        expect(notifyAuthor).not.toHaveBeenCalled();
        expect(requestBuyerSubscription).not.toHaveBeenCalled();
    });

    it('attend le paiement différé avant d’enregistrer la vente, mais engage le code dès la fin de la session', async () => {
        const metadata = {
            carrier_id: 'remise_main_propre',
            carrier_type: 'pickup',
            quantity: '1',
            pickup_request_id: 'r1',
        };
        constructEvent.mockResolvedValue(completed(metadata, 'unpaid'));
        expect((await callRoute()).status).toBe(200);
        expect(recordPaidOrder).not.toHaveBeenCalled();
        expect(markUsed).toHaveBeenCalledWith('r1', 'cs_test_1', expect.any(Date));

        constructEvent.mockResolvedValue(completed(metadata, 'paid', 'checkout.session.async_payment_succeeded'));
        expect((await callRoute()).status).toBe(200);
        expect(recordPaidOrder).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_1', carrierType: 'pickup' }),
        );
    });

    it('ignore l’échec d’un paiement différé', async () => {
        constructEvent.mockResolvedValue(
            completed(
                { carrier_id: 'mondial_relay', carrier_type: 'relay', quantity: '1' },
                'unpaid',
                'checkout.session.async_payment_failed',
            ),
        );
        expect((await callRoute()).status).toBe(200);
        expect(recordPaidOrder).not.toHaveBeenCalled();
    });

    it('n’enregistre rien pour une session sans métadonnées de la boutique', async () => {
        constructEvent.mockResolvedValue(completed({}));
        expect((await callRoute()).status).toBe(200);
        expect(recordPaidOrder).not.toHaveBeenCalled();
    });

    it('renvoie 500 si l’enregistrement de la commande échoue', async () => {
        constructEvent.mockResolvedValue(
            completed({ carrier_id: 'mondial_relay', carrier_type: 'relay', quantity: '1' }),
        );
        recordPaidOrder.mockRejectedValue(new Error('turso down'));
        expect((await callRoute()).status).toBe(500);
    });

    it('renvoie 500 pour que Stripe réessaie si Turso échoue', async () => {
        constructEvent.mockResolvedValue(completed({ pickup_request_id: 'r1' }));
        markUsed.mockRejectedValue(new Error('turso down'));
        const response = await callRoute();
        expect(response.status).toBe(500);
        expect(JSON.stringify(await response.json())).not.toContain('turso');
    });
});
