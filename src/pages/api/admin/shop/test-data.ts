/**
 * GET /api/admin/shop/test-data : nombre de lignes de test que la suppression effacerait, par nature.
 * DELETE /api/admin/shop/test-data : supprime les données de test de la boutique, en une transaction.
 *   Body JSON `{ resetSettings: boolean }` : supprime aussi les réglages de précommande de test.
 *
 * Admin local et distant (Turso partagé avec la production). Périmètre et garde-fous : `src/lib/shop/test-data.ts`.
 *
 * WARNING: effet destructif. Le mode `test` est figé dans le module ; aucun paramètre de cette route ne permet de
 * viser les ventes réelles.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { resolveShopDatabase } from '@/lib/shop/shop-database';
import { previewShopTestData, purgeShopTestData } from '@/lib/shop/test-data';

export const prerender = false;

const TURSO_MISSING = { error: 'Turso n’est pas configuré sur ce déploiement.' };

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    try {
        return jsonResponse({ counts: await previewShopTestData() });
    } catch (error) {
        console.error('[admin] shop/test-data: lecture impossible', error);
        return jsonResponse({ error: 'Lecture des données de test impossible (Turso).' }, 500);
    }
};

export const DELETE: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body: unknown = await request.json().catch(() => null);
    const resetSettings = body && typeof body === 'object' ? (body as Record<string, unknown>).resetSettings : null;
    if (typeof resetSettings !== 'boolean') {
        return jsonResponse({ error: 'Indiquez si les réglages de test doivent être réinitialisés.' }, 400);
    }
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    try {
        return jsonResponse({ deleted: await purgeShopTestData({ resetSettings }) });
    } catch (error) {
        console.error('[admin] shop/test-data: suppression impossible', error);
        return jsonResponse({ error: 'Suppression impossible (Turso) : rien n’a été supprimé.' }, 500);
    }
};
