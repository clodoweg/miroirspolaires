/**
 * GET et PUT /api/admin/dashboard/layout : disposition des cartes du tableau de bord (ordre, cartes repliées),
 * rangée dans Turso (`dashboard-layout-store.ts`), en local comme à distance.
 *
 * GET répond `{ layout }` (`null` si rien n'est enregistré) ; PUT reçoit `{ layout }`, le remet d'aplomb
 * (identifiants inconnus retirés) et répond la disposition enregistrée. 503 sans Turso.
 */
import type { APIRoute } from 'astro';
import {
    loadDashboardLayout,
    resolvePreferencesDatabase,
    saveDashboardLayout,
} from '@/lib/admin/dashboard-layout-store';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';

export const prerender = false;

const NO_DATABASE = { error: 'Base Turso non configurée : disposition gardée dans ce navigateur seulement.' };

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const database = await resolvePreferencesDatabase();
    if (!database) return jsonResponse(NO_DATABASE, 503);
    try {
        return jsonResponse({ layout: await loadDashboardLayout(database) }, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
        console.error('[admin] disposition du tableau de bord illisible', error);
        return jsonResponse({ error: 'Disposition illisible dans Turso.' }, 500);
    }
};

export const PUT: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    let payload: { layout?: unknown };
    try {
        payload = (await request.json()) as { layout?: unknown };
    } catch {
        return jsonResponse({ error: 'JSON invalide.' }, 400);
    }
    const database = await resolvePreferencesDatabase();
    if (!database) return jsonResponse(NO_DATABASE, 503);
    try {
        return jsonResponse({ layout: await saveDashboardLayout(database, payload?.layout) });
    } catch (error) {
        console.error('[admin] disposition du tableau de bord non enregistrée', error);
        return jsonResponse({ error: 'Turso refuse l’enregistrement de la disposition.' }, 500);
    }
};
