/**
 * GET /api/admin/shop/restock-alerts?mode=test|live : personnes qui attendent le retour en stock.
 * POST /api/admin/shop/restock-alerts : `{ mode, action: 'notify' }` envoie l'e-mail « de retour » à tout le monde puis
 *   efface les adresses prévenues ; `{ mode, action: 'delete', id }` supprime une inscription (désinscription).
 *
 * Admin local et distant (Turso partagé avec la production). L'envoi passe par Resend (`sendRestockEmails`).
 *
 * WARNING: `notify` écrit à de vraies personnes en mode `live` ; l'admin le confirme avant.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { getShopMode, parseShopMode, type ShopMode } from '@/lib/shop/inventory';
import { sendRestockEmails } from '@/lib/shop/pickup-mailer';
import { deleteRestockAlert, listRestockAlerts, notifyRestockAlerts } from '@/lib/shop/restock-alerts';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

const TURSO_MISSING = { error: 'Turso n’est pas configuré sur ce déploiement.' };
const FALLBACK_SITE_URL = 'https://www.miroirspolaires.fr';

function readEnv(name: string): string | undefined {
    const value = (typeof process !== 'undefined' ? process.env[name] : undefined) ?? import.meta.env?.[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * Site vers lequel pointe le lien « Commander le livre » de l'e-mail de retour en stock.
 *
 * POURQUOI : en mode `live`, l'acheteur commande sur le site public. En mode `test`, la boutique n'existe que sur la
 * Preview de `dev` (désactivée en production, où la page redirige vers la 404) : le lien mène à la Preview, dont
 * `SHOP_ADMIN_URL` donne l'adresse.
 *
 * @param mode - Mode de la boutique de l'envoi.
 * @returns L'origine du site, sans barre finale.
 */
export function resolveRestockSiteUrl(mode: ShopMode): string {
    const publicSite = import.meta.env.SITE || FALLBACK_SITE_URL;
    if (mode === 'live') return publicSite;
    const previewUrl = readEnv('SHOP_ADMIN_URL');
    if (!previewUrl) return publicSite;
    try {
        const url = new URL(previewUrl);
        return url.protocol === 'https:' || url.hostname === 'localhost' ? url.origin : publicSite;
    } catch {
        return publicSite;
    }
}

export const GET: APIRoute = async ({ locals, url }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = parseShopMode(url.searchParams.get('mode')) ?? getShopMode();
    try {
        return jsonResponse({ mode, environmentMode: getShopMode(), alerts: await listRestockAlerts(mode) });
    } catch (error) {
        console.error('[admin] shop/restock-alerts: lecture impossible', error);
        return jsonResponse({ error: 'Lecture des alertes impossible (Turso).' }, 500);
    }
};

export const POST: APIRoute = async ({ locals, request }) => {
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
    const mode = parseShopMode(body?.mode) ?? getShopMode();
    try {
        if (action === 'delete') {
            const deleted = await deleteRestockAlert(mode, id);
            return deleted ? jsonResponse({ deleted: true }) : jsonResponse({ error: 'Inscription introuvable.' }, 404);
        }
        const siteUrl = resolveRestockSiteUrl(mode);
        const result = await notifyRestockAlerts(mode, (emails) => sendRestockEmails(emails, siteUrl));
        return jsonResponse(result);
    } catch (error) {
        console.error('[admin] shop/restock-alerts: action impossible', error);
        return jsonResponse({ error: 'Action impossible (Turso).' }, 500);
    }
};
