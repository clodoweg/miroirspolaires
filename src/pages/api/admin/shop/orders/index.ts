/**
 * GET /api/admin/shop/orders?mode=test|live : commandes payées, les plus récentes d'abord.
 *
 * Admin local et distant (Turso partagé avec la production). Les commandes sont enregistrées par le webhook Stripe et
 * la page de confirmation (`recordPaidOrder`).
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import { getShopMode, listOrders } from '@/lib/shop/inventory';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

export const GET: APIRoute = async ({ locals, url, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) {
        return jsonResponse({ error: 'Turso n’est pas configuré sur ce déploiement.' }, 503);
    }
    const mode = readAdminShopMode(url.searchParams.get('mode'), cookies);
    try {
        return jsonResponse({ mode, environmentMode: getShopMode(), orders: await listOrders(mode, 500) });
    } catch (error) {
        console.error('[admin] shop/orders: lecture impossible', error);
        return jsonResponse({ error: 'Lecture des commandes impossible (Turso).' }, 500);
    }
};
