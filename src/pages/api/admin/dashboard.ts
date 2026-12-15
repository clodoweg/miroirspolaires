/**
 * GET /api/admin/dashboard : chiffres du tableau de bord (`collectDashboard`), en local comme à distance.
 *
 * Boutique lue dans Turso pour le mode choisi dans la barre du haut (`readAdminShopMode`) ; contenus et rapport Lighthouse lus par
 * `getContentReader()` (disque en local, branche dev à distance). La liste « À faire » reste sur `/api/admin/todo`,
 * plus lente (audit SEO).
 */
import type { APIRoute } from 'astro';
import { collectDashboard } from '@/lib/admin/dashboard';
import { listPosts } from '@/lib/admin/blog-files';
import { listVideos } from '@/lib/admin/videos-files';
import { listVoyages } from '@/lib/admin/voyages-files';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import { getContentReader } from '@/lib/admin/stores/content-reader';
import { getStockSummary, listOrders } from '@/lib/shop/inventory';
import { listPickupRequests } from '@/lib/shop/pickup-codes';
import { listRestockAlerts } from '@/lib/shop/restock-alerts';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

export const GET: APIRoute = async ({ locals, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const shopMode = readAdminShopMode(null, cookies);
    const reader = getContentReader();
    // POURQUOI : sans Turso, la carte Boutique disparaît au lieu d'afficher une erreur à chaque visite.
    const hasShop = (await resolveShopDatabase().catch(() => null)) !== null;
    const snapshot = await collectDashboard({
        shopMode,
        shop: hasShop
            ? {
                  orders: () => listOrders(shopMode, 500),
                  stock: () => getStockSummary(shopMode),
                  pickups: () => listPickupRequests(shopMode, 200),
                  restockAlerts: () => listRestockAlerts(shopMode),
              }
            : undefined,
        posts: listPosts,
        voyages: listVoyages,
        videos: () => listVideos(reader),
        readText: (relativePath) => reader.readText(relativePath),
    });
    return jsonResponse(snapshot, 200, { 'Cache-Control': 'no-store' });
};
