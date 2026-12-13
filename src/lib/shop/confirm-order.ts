/**
 * Enregistrement d'une commande au retour de Stripe (`/boutique/confirmation`).
 *
 * Responsabilité : relire la session Checkout indiquée dans l'URL de retour, enregistrer la commande et sa sortie de
 * stock (`recordPaidOrder`), prévenir l'auteur s'il s'agit d'une nouvelle commande (et envoyer à l'acheteur l'e-mail de
 * confirmation d'abonnement s'il a coché la case) et dire à la page s'il s'agit d'une précommande.
 *
 * POURQUOI en plus du webhook : si un événement Stripe se perd ou que le webhook n'est pas configuré, la vente est
 * quand même comptée. `recordPaidOrder` est idempotent, les deux chemins peuvent passer.
 *
 * WARNING: sécurité. L'identifiant vient de l'URL : il n'est utilisé que pour relire la session chez Stripe, avec la
 * clé secrète du serveur ; seule une session réellement terminée est enregistrée.
 */
import Stripe from 'stripe';
import { orderFromCheckoutSession, recordPaidOrder } from './inventory';
import { notifyAuthorOfNewOrder } from './pickup-mailer';
import { requestBuyerSubscription } from '../newsletter/subscription';

const SESSION_ID_PATTERN = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

export interface ConfirmedOrder {
    isPreorder: boolean;
    preorderMonth: string | null;
    carrierType: 'relay' | 'pickup';
}

/**
 * Relit la session Stripe de retour et enregistre la commande.
 *
 * @param sessionId - Valeur brute du paramètre `session_id`.
 * @param secretKey - Clé secrète Stripe du déploiement.
 * @returns Ce que la page doit afficher, ou `null` si la session est absente, invalide ou pas encore payée.
 *   N'échoue jamais : une erreur est journalisée et la page garde son message générique.
 */
export async function confirmCheckoutSession(
    sessionId: string | null,
    secretKey: string | undefined,
): Promise<ConfirmedOrder | null> {
    if (!sessionId || !SESSION_ID_PATTERN.test(sessionId) || !secretKey) return null;
    try {
        const session = await new Stripe(secretKey).checkout.sessions.retrieve(sessionId);
        const order = orderFromCheckoutSession(session);
        if (!order) return null;
        // POURQUOI après l'insertion seulement : le webhook enregistre aussi la commande ; seul le premier prévient l'auteur.
        if (await recordPaidOrder(order)) {
            await notifyAuthorOfNewOrder(order);
            await requestBuyerSubscription(order);
        }
        return { isPreorder: order.isPreorder, preorderMonth: order.preorderMonth, carrierType: order.carrierType };
    } catch (error) {
        console.error('[shop] confirmation: enregistrement de la commande impossible', error);
        return null;
    }
}
