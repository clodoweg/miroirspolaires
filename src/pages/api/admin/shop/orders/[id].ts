/**
 * POST /api/admin/shop/orders/:id : suivi d'une commande.
 * Body JSON `{ mode, action: 'ship' | 'hand' | 'cancel', trackingNumber? }` :
 * - `ship` : point relais envoyé (renvoyer l'action corrige le numéro de suivi). Le premier numéro de suivi saisi
 *   part par e-mail à l'acheteur (`sendShippingNotification`) ; une correction ne renvoie rien ;
 * - `hand` : remise en main propre faite ;
 * - `cancel` : commande annulée, les exemplaires reviennent en stock (le remboursement se fait dans Stripe).
 *
 * Réponse : `{ order, emailSent }`. 409 si l'état de la commande ne permet pas l'action.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import { getOrder, updateOrder, type OrderAction } from '@/lib/shop/inventory';
import { sendShippingNotification } from '@/lib/shop/pickup-mailer';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

const ACTIONS: OrderAction[] = ['ship', 'hand', 'cancel'];
const ID_PATTERN = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

export const POST: APIRoute = async ({ locals, params, request, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const id = params.id ?? '';
    if (!ID_PATTERN.test(id)) return jsonResponse({ error: 'Identifiant invalide.' }, 400);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action as OrderAction;
    if (!ACTIONS.includes(action)) return jsonResponse({ error: 'Action inconnue.' }, 400);
    if (!(await resolveShopDatabase())) {
        return jsonResponse({ error: 'Turso n’est pas configuré sur ce déploiement.' }, 503);
    }
    try {
        const mode = readAdminShopMode(body?.mode, cookies);
        const before = action === 'ship' ? await getOrder(mode, id) : null;
        const order = await updateOrder(mode, id, action, { trackingNumber: body?.trackingNumber }, new Date());
        if (!order) return jsonResponse({ error: 'Commande introuvable ou action impossible dans son état.' }, 409);
        const isFirstTrackingNumber = Boolean(before && !before.trackingNumber && order.trackingNumber);
        const emailSent = isFirstTrackingNumber ? await sendShippingNotification(order) : false;
        return jsonResponse({ order, emailSent });
    } catch (error) {
        console.error('[admin] shop/orders: mise à jour impossible', error);
        return jsonResponse({ error: 'Enregistrement impossible (Turso).' }, 500);
    }
};
