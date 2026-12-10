/**
 * GET /api/admin/shop/restock-alerts?mode=test|live : personnes qui attendent le retour en stock.
 * POST /api/admin/shop/restock-alerts : `{ mode, action: 'notify' }` envoie à tout le monde l'e-mail « de retour »
 *   (livre en stock) ou « précommandes ouvertes » (sans stock, précommande ouverte), puis efface les adresses prévenues ; `{ mode, action: 'delete', id }` supprime une inscription (désinscription).
 *
 * Admin local et distant (Turso partagé avec la production). L'envoi passe par Resend (`sendRestockEmails`).
 *
 * WARNING: `notify` écrit à de vraies personnes en mode `live` ; l'admin le confirme avant.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import {
    formatEstimatedMonth,
    getOrderableQuantity,
    getShopAvailability,
    getShopMode,
    type ShopMode,
} from '@/lib/shop/inventory';
import { sendRestockEmails, type RestockAnnouncement } from '@/lib/shop/pickup-mailer';
import { deleteRestockAlert, listRestockAlerts, notifyRestockAlerts } from '@/lib/shop/restock-alerts';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

const TURSO_MISSING = { error: 'Turso n’est pas configuré sur ce déploiement.' };
const FALLBACK_SITE_URL = 'https://www.miroirspolaires.fr';

/** Ce que l'e-mail annonce, d'après le stock au moment de l'envoi. */
async function readAnnouncement(mode: ShopMode): Promise<RestockAnnouncement> {
    const { stock, preorder } = await getShopAvailability(mode);
    if (stock <= 0 && preorder.enabled && getOrderableQuantity(stock, preorder) > 0) {
        return { kind: 'preorder-open', month: formatEstimatedMonth(preorder.estimatedMonth) };
    }
    return { kind: 'back-in-stock' };
}

export const GET: APIRoute = async ({ locals, url, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = readAdminShopMode(url.searchParams.get('mode'), cookies);
    try {
        return jsonResponse({ mode, environmentMode: getShopMode(), alerts: await listRestockAlerts(mode) });
    } catch (error) {
        console.error('[admin] shop/restock-alerts: lecture impossible', error);
        return jsonResponse({ error: 'Lecture des alertes impossible (Turso).' }, 500);
    }
};

export const POST: APIRoute = async ({ locals, request, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action;
    if (action !== 'notify' && action !== 'delete') return jsonResponse({ error: 'Action inconnue.' }, 400);
    const id = Number(body?.id);
    if (action === 'delete' && (!Number.isInteger(id) || id < 1)) {
        return jsonResponse({ error: 'Identifiant invalide.' }, 400);
    }
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = readAdminShopMode(body?.mode, cookies);
    try {
        if (action === 'delete') {
            const deleted = await deleteRestockAlert(mode, id);
            return deleted ? jsonResponse({ deleted: true }) : jsonResponse({ error: 'Inscription introuvable.' }, 404);
        }
        // POURQUOI l'URL publique : l'admin tourne sur la Preview de `dev`, l'acheteur doit commander en production.
        const siteUrl = import.meta.env.SITE || FALLBACK_SITE_URL;
        const announcement = await readAnnouncement(mode);
        const result = await notifyRestockAlerts(mode, (emails) => sendRestockEmails(emails, siteUrl, announcement));
        return jsonResponse(result);
    } catch (error) {
        console.error('[admin] shop/restock-alerts: action impossible', error);
        return jsonResponse({ error: 'Action impossible (Turso).' }, 500);
    }
};
