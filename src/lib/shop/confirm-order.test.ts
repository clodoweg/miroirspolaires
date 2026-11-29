import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { retrieve, recordPaidOrder } = vi.hoisted(() => ({ retrieve: vi.fn(), recordPaidOrder: vi.fn() }));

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

import { confirmCheckoutSession } from './confirm-order';

const SESSION = {
    id: 'cs_test_abcdefghij1',
    livemode: false,
    created: 1_800_000_000,
    status: 'complete',
    metadata: {
        carrier_id: 'mondial_relay',
        carrier_type: 'relay',
        quantity: '1',
        is_preorder: 'true',
        preorder_date: '2027-01-15',
    },
};

describe('confirmCheckoutSession', () => {
    beforeEach(() => {
        retrieve.mockReset();
        recordPaidOrder.mockReset();
        recordPaidOrder.mockResolvedValue(true);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it('enregistre une session payée et signale la précommande', async () => {
        retrieve.mockResolvedValue(SESSION);
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toEqual({
            isPreorder: true,
            preorderDate: '2027-01-15',
            carrierType: 'relay',
        });
        expect(recordPaidOrder).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'cs_test_abcdefghij1', quantity: 1 }),
        );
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
        retrieve.mockRejectedValue(new Error('No such session'));
        expect(await confirmCheckoutSession('cs_test_abcdefghij1', 'sk_test_x')).toBeNull();
        expect(recordPaidOrder).not.toHaveBeenCalled();
    });
});
