/**
 * Compta de la boutique : frais réels, remboursements et virements lus chez Stripe.
 *
 * Responsabilité : choisir la clé qui lit le compte Stripe du jeu de données affiché (ventes réelles ou de test),
 * parcourir ses mouvements de solde depuis la première commande et les rattacher aux commandes (sessions Checkout).
 * Le résultat (`StripeFacts`) remplace les frais estimés dans `buildLedger`.
 *
 * POURQUOI une clé à part (`STRIPE_ACCOUNTING_KEY`) : l'admin tourne sur la Preview, dont `STRIPE_SECRET_KEY` est une
 * clé de test ; les ventes réelles se lisent avec une clé restreinte `rk_live_…` en lecture seule (droits : solde,
 * paiements et remboursements, sessions Checkout, virements). En mode test, la clé de test du déploiement suffit.
 */
import Stripe from 'stripe';
import { toParisDate, type AccountingOrder, type StripeFacts } from './accounting-ledger';
import { getShopMode, type ShopMode } from './shop-mode';

/** `actual` : frais lus ; `no-key` : aucune clé pour ce mode ; `denied` : clé refusée ou droits manquants. */
export type StripeFactsStatus = 'actual' | 'no-orders' | 'no-key' | 'denied' | 'unavailable';

/** Ce dont la lecture a besoin d'un client Stripe (injectable dans les tests). */
export interface StripeAccountingReader {
    checkout: { sessions: { list(params: Stripe.Checkout.SessionListParams): AsyncIterable<Stripe.Checkout.Session> } };
    balanceTransactions: {
        list(params: Stripe.BalanceTransactionListParams): AsyncIterable<Stripe.BalanceTransaction>;
    };
}

/** Plafond de lignes lues par liste. */
// shortcut: au-delà, les plus anciens mouvements sont ignorés ; mettre en cache dans Turso si la boutique en arrive là.
export const MAX_STRIPE_ITEMS = 2000;

type Env = Record<string, string | undefined>;

function readEnv(env: Env, name: string): string {
    return (env[name] ?? '').trim();
}

/**
 * Clé qui lit le compte Stripe d'un jeu de données.
 *
 * @param mode - Jeu de données affiché.
 * @param env - Variables d'environnement.
 * @returns `STRIPE_ACCOUNTING_KEY` ou `STRIPE_SECRET_KEY`, la première du même mode ; `null` sinon.
 */
export function resolveAccountingKey(mode: ShopMode, env: Env = process.env): string | null {
    const candidates = [readEnv(env, 'STRIPE_ACCOUNTING_KEY'), readEnv(env, 'STRIPE_SECRET_KEY')];
    return candidates.find((key) => key !== '' && getShopMode(key) === mode) ?? null;
}

function objectId(value: string | { id: string } | null | undefined): string | null {
    if (!value) return null;
    return typeof value === 'string' ? value : value.id;
}

async function collect<T>(items: AsyncIterable<T>, visit: (item: T) => void): Promise<boolean> {
    let count = 0;
    for await (const item of items) {
        visit(item);
        count += 1;
        if (count >= MAX_STRIPE_ITEMS) return true;
    }
    return false;
}

/**
 * Frais, remboursements et virements depuis une date, rattachés aux sessions Checkout.
 *
 * POURQUOI deux listes : un mouvement de solde pointe vers le paiement (charge ou remboursement), qui ne connaît que
 * son PaymentIntent ; seule la session Checkout, dont l'identifiant est celui de la commande, fait le lien.
 *
 * @param stripe - Client Stripe (ou double de test).
 * @param since - Instant de départ (secondes Unix).
 * @returns Les faits, et `truncated` si un plafond a été atteint.
 */
export async function readStripeFacts(
    stripe: StripeAccountingReader,
    since: number,
): Promise<StripeFacts & { truncated: boolean }> {
    const sessionByPaymentIntent = new Map<string, string>();
    const sessionsTruncated = await collect(
        stripe.checkout.sessions.list({ created: { gte: since }, limit: 100 }),
        (session) => {
            const paymentIntent = objectId(session.payment_intent);
            if (paymentIntent) sessionByPaymentIntent.set(paymentIntent, session.id);
        },
    );

    const facts: StripeFacts = { fees: {}, refunds: [], payouts: [] };
    const transactionsTruncated = await collect(
        stripe.balanceTransactions.list({ created: { gte: since }, limit: 100, expand: ['data.source'] }),
        (transaction) => {
            const date = toParisDate(new Date(transaction.created * 1000).toISOString());
            const source = transaction.source && typeof transaction.source === 'object' ? transaction.source : null;
            if (transaction.reporting_category === 'payout' && source && source.object === 'payout') {
                facts.payouts.push({
                    id: source.id,
                    date: toParisDate(new Date(source.arrival_date * 1000).toISOString()),
                    amount: -transaction.amount,
                    status: source.status,
                });
                return;
            }
            const paymentIntent =
                source && (source.object === 'charge' || source.object === 'refund')
                    ? objectId(source.payment_intent)
                    : null;
            const sessionId = paymentIntent ? sessionByPaymentIntent.get(paymentIntent) : undefined;
            if (!sessionId) return;
            // POURQUOI les frais du remboursement aussi : Stripe en rend parfois une partie (montant négatif).
            facts.fees[sessionId] = (facts.fees[sessionId] ?? 0) + transaction.fee;
            if (transaction.reporting_category === 'refund') {
                facts.refunds.push({ sessionId, date, amount: -transaction.amount });
            }
        },
    );
    return { ...facts, truncated: sessionsTruncated || transactionsTruncated };
}

/**
 * Faits Stripe de la page Compta, sans jamais la faire échouer.
 *
 * @param mode - Jeu de données affiché.
 * @param orders - Commandes du livre (la lecture part de la plus ancienne).
 * @param options.env - Variables d'environnement.
 * @param options.createClient - Fabrique du client (tests).
 * @returns L'état de la lecture et les faits, `null` si rien n'a été lu.
 */
export async function loadStripeFacts(
    mode: ShopMode,
    orders: AccountingOrder[],
    options: { env?: Env; createClient?: (key: string) => StripeAccountingReader } = {},
): Promise<{ status: StripeFactsStatus; facts: StripeFacts | null; truncated?: boolean }> {
    if (orders.length === 0) return { status: 'no-orders', facts: null };
    const key = resolveAccountingKey(mode, options.env ?? process.env);
    if (!key) return { status: 'no-key', facts: null };
    const oldest = orders.reduce((min, order) => Math.min(min, Date.parse(order.createdAt)), Date.now());
    // POURQUOI un jour plus tôt : la session Checkout est créée avant le paiement, et reste ouverte jusqu'à 24 h.
    const since = Math.floor(oldest / 1000) - 86_400;
    const client = options.createClient?.(key) ?? new Stripe(key, { timeout: 10_000, maxNetworkRetries: 1 });
    try {
        const { truncated, ...facts } = await readStripeFacts(client, since);
        return { status: 'actual', facts, truncated };
    } catch (error) {
        console.error('[admin] shop/accounting: lecture Stripe impossible', error);
        const type = (error as { type?: string }).type;
        const denied = type === 'StripePermissionError' || type === 'StripeAuthenticationError';
        return { status: denied ? 'denied' : 'unavailable', facts: null };
    }
}
