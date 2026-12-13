import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { retrieve, recordPaidOrder, notifyAuthor, requestBuyerSubscription } = vi.hoisted(() => ({
    retrieve: vi.fn(),
    recordPaidOrder: vi.fn(),
    notifyAuthor: vi.fn(),
    requestBuyerSubscription: vi.fn(),
}));

vi.mock('stripe', () => {
    function Stripe() {
        return { checkout: { sessions: { retrieve } } };
    }
    return { default: Stripe };
});
vi.mock('./inventory', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./inventory')>()),
    recordPaidOrder,
}));

vi.mock('./pickup-mailer', () => ({ notifyAuthorOfNewOrder: notifyAuthor }));
vi.mock('../newsletter/subscription', () => ({ requestBuyerSubscription }));

import { confirmCheckoutSession } from './confirm-order';

const SESSION = {
    id: 'cs_test_abcdefghij1',
    livemode: false,
    created: 1_800_000_000,
    status: 'complete',
    payment_status: 'paid',
    metadata: {
        carrier_id: 'mondial_relay',
        carrier_type: 'relay',
        quantity: '1',
        is_preorder: 'true',
        preorder_month: '2027-01',
    },
};

describe('confirmCheckoutSession', () => {
    beforeEach(() => {
        retrieve.mockReset();
        recordPaidOrder.mockReset();
        recordPaidOrder.mockResolvedValue(true);
        notifyAuthor.mockReset();
        requestBuyerSubscription.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('enregistre une session payée et signale la précommande', async () => {
        retrieve.mockResolvedValue(SESSION);
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toEqual({
            isPreorder: true,
            preorderMonth: '2027-01',
            carrierType: 'relay',
        });
        expect(recordPaidOrder).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_abcdefghij1', quantity: 1 }),
        );
        expect(notifyAuthor).toHaveBeenCalledWith(expect.objectContaining({ id: 'cs_test_abcdefghij1' }));
        expect(requestBuyerSubscription).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_abcdefghij1', newsletterOptIn: false }),
        );
    });

    it('ne prévient pas l’auteur si le webhook a déjà enregistré la commande', async () => {
        retrieve.mockResolvedValue(SESSION);
        recordPaidOrder.mockResolvedValueOnce(false);
        await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x');
        expect(notifyAuthor).not.toHaveBeenCalled();
        expect(requestBuyerSubscription).not.toHaveBeenCalled();
    });

    it.each([[null], ['pas-une-session'], ['cs_test_<script>']])(
        'ignore l’identifiant %s sans appeler Stripe',
        async (id) => {
            expect(await confirmCheckoutSession(id, 'sk_test_x')).toBeNull();
            expect(retrieve).not.toHaveBeenCalled();
        },
    );

    it('ignore une session non payée, une clé absente ou une erreur', async () => {
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', undefined)).toBeNull();
        retrieve.mockResolvedValue({ ...SESSION, status: 'open' });
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toBeNull();
        // POURQUOI : retour de Stripe après un prélèvement SEPA, terminé mais pas encore payé.
        retrieve.mockResolvedValue({ ...SESSION, payment_status: 'unpaid' });
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toBeNull();
        retrieve.mockRejectedValue(new Error('No such session'));
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toBeNull();
        expect(recordPaidOrder).not.toHaveBeenCalled();
    });
});
