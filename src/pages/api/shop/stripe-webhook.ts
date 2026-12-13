/**
 * @file src/pages/api/shop/stripe-webhook.ts
 * @description Webhook Stripe de la boutique : à chaque commande payée (paiement immédiat ou différé), enregistre la commande et sa sortie de stock
 * (`recordPaidOrder`, `src/lib/shop/inventory.ts`), prévient l'auteur par e-mail (`notifyAuthorOfNewOrder`), envoie à
 * l'acheteur l'e-mail de confirmation d'abonnement s'il a coché la case (`requestBuyerSubscription`) et marque
 * `used` le code de remise en main propre.
 *
 * POURQUOI la page de confirmation enregistre aussi la commande : si un événement se perd, la vente est quand
 * même comptée quand l'acheteur revient de Stripe. Les deux chemins sont idempotents.
 *
 * OPTIONS ET EXEMPLES :
 * - Stripe › Développeurs › Webhooks › Ajouter un endpoint :
 *   URL `https://www.miroirspolaires.fr/api/shop/stripe-webhook`, événements `checkout.session.completed` et
 *   `checkout.session.async_payment_succeeded` (paiements différés, comme le prélèvement SEPA : la session se termine
 *   impayée, la vente n'est comptée qu'au second événement).
 *   Recopier le secret de signature (`whsec_…`) dans la variable Vercel `STRIPE_WEBHOOK_SECRET`.
 * - En local : `stripe listen --forward-to localhost:4321/api/shop/stripe-webhook` (secret affiché par la CLI).
 *
 * WARNING: sécurité. Route publique : seul un événement dont la signature est valide est pris en compte.
 */

import type { APIRoute } from 'astro';
import Stripe from 'stripe';
import { errorResponse, jsonResponse } from '../../../lib/api/http';
import { orderFromCheckoutSession, recordPaidOrder } from '../../../lib/shop/inventory';
import { markPickupCodeUsed } from '../../../lib/shop/pickup-codes';
import { notifyAuthorOfNewOrder } from '../../../lib/shop/pickup-mailer';
import { requestBuyerSubscription } from '../../../lib/newsletter/subscription';

export const prerender = false;

function readEnv(name: string): string | undefined {
    return import.meta.env[name] || process.env[name] || undefined;
}

export const POST: APIRoute = async ({ request }) => {
    const secretKey = readEnv('STRIPE_SECRET_KEY');
    const webhookSecret = readEnv('STRIPE_WEBHOOK_SECRET');
    if (!secretKey || !webhookSecret) {
        console.error('[api] stripe-webhook: configuration Stripe incomplète');
        return errorResponse(503, 'Webhook non configuré.');
    }
    const signature = request.headers.get('stripe-signature');
    if (!signature) return errorResponse(400, 'Signature manquante.');

    const stripe = new Stripe(secretKey);
    let event: Stripe.Event;
    try {
        // POURQUOI le corps brut : la signature porte sur les octets reçus, pas sur un JSON reparsé.
        event = await stripe.webhooks.constructEventAsync(await request.text(), signature, webhookSecret);
    } catch (error) {
        console.warn('[api] stripe-webhook: signature refusée', error);
        return errorResponse(400, 'Signature invalide.');
    }

    if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
        return jsonResponse({ received: true });
    }
    const session = event.data.object;
    // POURQUOI : `null` tant que la session n'est pas payée (paiement différé) ; la vente arrive alors avec
    // `async_payment_succeeded`.
    const order = orderFromCheckoutSession(session);
    const pickupRequestId = session.metadata?.pickup_request_id;

    try {
        // POURQUOI après l'insertion seulement : la page de confirmation enregistre aussi la commande ; seul le premier
        // des deux prévient l'auteur. Un échec d'envoi ne doit pas faire rejouer l'événement par Stripe.
        if (order && (await recordPaidOrder(order))) {
            await notifyAuthorOfNewOrder(order);
            await requestBuyerSubscription(order);
        }
        // POURQUOI même impayée : la session terminée engage le code, il ne doit pas servir à une seconde commande.
        if (pickupRequestId) await markPickupCodeUsed(pickupRequestId, session.id, new Date());
        return jsonResponse({ received: true });
    } catch (error) {
        // POURQUOI 500 : Stripe renvoie l'événement plus tard, Turso aura peut-être répondu.
        console.error('[api] stripe-webhook: enregistrement de la commande impossible', error);
        return errorResponse(500, 'Erreur interne du serveur');
    }
};
