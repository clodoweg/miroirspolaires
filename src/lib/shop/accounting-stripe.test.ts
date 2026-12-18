/**
 * Tests de la lecture de Stripe pour la compta : choix de la clé, rattachement aux commandes, erreurs.
 */
import { describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import {
    loadStripeFacts,
    readStripeFacts,
    resolveAccountingKey,
    type StripeAccountingReader,
} from './accounting-stripe';
import type { AccountingOrder } from './accounting-ledger';

async function* iterate<T>(items: T[]): AsyncGenerator<T> {
    yield* items;
}

const DEC_10 = Date.parse('2026-12-10T10:00:00Z') / 1000;

function reader(
    sessions: Partial<Stripe.Checkout.Session>[],
    transactions: Partial<Stripe.BalanceTransaction>[],
): StripeAccountingReader & { sessionsList: ReturnType<typeof vi.fn>; transactionsList: ReturnType<typeof vi.fn> } {
    const sessionsList = vi.fn(() => iterate(sessions as Stripe.Checkout.Session[]));
    const transactionsList = vi.fn(() => iterate(transactions as Stripe.BalanceTransaction[]));
    return {
        checkout: { sessions: { list: sessionsList } },
        balanceTransactions: { list: transactionsList },
        sessionsList,
        transactionsList,
    };
}

const ORDER: AccountingOrder = {
    id: 'cs_live_1',
    createdAt: '2026-12-10T10:00:00Z',
    carrierType: 'relay',
    quantity: 1,
    amountTotal: 3901,
    customerName: 'Camille',
    status: 'shipped',
    trackingNumber: '',
    statusChangedAt: null,
};

describe('resolveAccountingKey', () => {
    it('prend la première clé du mode affiché', () => {
        const env = { STRIPE_ACCOUNTING_KEY: 'rk_live_lecture', STRIPE_SECRET_KEY: 'sk_test_preview' };
        expect(resolveAccountingKey('live', env)).toBe('rk_live_lecture');
        expect(resolveAccountingKey('test', env)).toBe('sk_test_preview');
        expect(resolveAccountingKey('live', { STRIPE_SECRET_KEY: 'sk_test_preview' })).toBeNull();
    });
});

describe('readStripeFacts', () => {
    it('rattache frais, remboursements et virements aux commandes', async () => {
        const stripe = reader(
            [
                { id: 'cs_live_1', payment_intent: 'pi_1' },
                { id: 'cs_live_2', payment_intent: null },
            ],
            [
                {
                    created: DEC_10,
                    reporting_category: 'charge',
                    amount: 3901,
                    fee: 84,
                    source: { object: 'charge', payment_intent: 'pi_1' } as Stripe.Charge,
                },
                {
                    created: DEC_10 + 86_400 * 3,
                    reporting_category: 'refund',
                    amount: -3901,
                    fee: 0,
                    source: { object: 'refund', payment_intent: { id: 'pi_1' } } as Stripe.Refund,
                },
                {
                    created: DEC_10,
                    reporting_category: 'charge',
                    amount: 1000,
                    fee: 40,
                    source: { object: 'charge', payment_intent: 'pi_autre' } as Stripe.Charge,
                },
                {
                    created: DEC_10 + 86_400,
                    reporting_category: 'payout',
                    amount: -3817,
                    fee: 0,
                    source: {
                        object: 'payout',
                        id: 'po_1',
                        arrival_date: DEC_10 + 86_400 * 2,
                        status: 'paid',
                    } as Stripe.Payout,
                },
            ],
        );
        const facts = await readStripeFacts(stripe, 123);
        expect(facts).toEqual({
            fees: { cs_live_1: 84 },
            refunds: [{ sessionId: 'cs_live_1', date: '2026-12-13', amount: 3901 }],
            payouts: [{ id: 'po_1', date: '2026-12-12', amount: 3817, status: 'paid' }],
            truncated: false,
        });
        expect(stripe.transactionsList).toHaveBeenCalledWith(
            expect.objectContaining({ created: { gte: 123 }, expand: ['data.source'] }),
        );
    });
});

describe('loadStripeFacts', () => {
    const env = { STRIPE_ACCOUNTING_KEY: 'rk_live_lecture' };

    it('ne lit rien sans commande ou sans clé', async () => {
        const createClient = vi.fn();
        expect(await loadStripeFacts('live', [], { env, createClient })).toEqual({ status: 'no-orders', facts: null });
        expect(await loadStripeFacts('test', [ORDER], { env, createClient })).toEqual({
            status: 'no-key',
            facts: null,
        });
        expect(createClient).not.toHaveBeenCalled();
    });

    it('part un jour avant la plus ancienne commande', async () => {
        const stripe = reader([], []);
        const result = await loadStripeFacts('live', [ORDER], { env, createClient: () => stripe });
        expect(result.status).toBe('actual');
        expect(stripe.sessionsList).toHaveBeenCalledWith(
            expect.objectContaining({ created: { gte: DEC_10 - 86_400 } }),
        );
    });

    it('distingue une clé refusée d’une panne', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const failing = (type: string): StripeAccountingReader => ({
            checkout: {
                sessions: {
                    list: () =>
                        ({
                            [Symbol.asyncIterator]: () => ({
                                next: () => Promise.reject(Object.assign(new Error('secret'), { type })),
                            }),
                        }) as AsyncIterable<Stripe.Checkout.Session>,
                },
            },
            balanceTransactions: { list: () => iterate([]) },
        });
        const denied = await loadStripeFacts('live', [ORDER], {
            env,
            createClient: () => failing('StripePermissionError'),
        });
        expect(denied).toEqual({ status: 'denied', facts: null });
        const down = await loadStripeFacts('live', [ORDER], {
            env,
            createClient: () => failing('StripeConnectionError'),
        });
        expect(down).toEqual({ status: 'unavailable', facts: null });
    });
});
