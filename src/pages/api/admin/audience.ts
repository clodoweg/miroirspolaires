/**
 * GET /api/admin/audience?periode=24h|7d|30d|12m|all : statistiques complètes d'Umami pour la page Audience
 * (`fetchAudienceReport`), en local comme à distance.
 *
 * Lecture seule : la route ne fait que des GET vers Umami, avec la clé d'API côté serveur (`UMAMI_API_KEY`).
 * Sans configuration, elle répond 200 avec la liste des variables manquantes (jamais leur valeur).
 */
import type { APIRoute } from 'astro';
import { AUDIENCE_PERIODS, parseDashboardPeriod, resolvePeriodWindow } from '@/lib/admin/dashboard-period';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { fetchAudienceReport, resolveUmamiConfig } from '@/lib/admin/umami-client';

export const prerender = false;

export const GET: APIRoute = async ({ locals, url }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const umami = resolveUmamiConfig();
    if ('missingVariables' in umami) {
        return jsonResponse({ configured: false, missingVariables: umami.missingVariables }, 200, {
            'Cache-Control': 'no-store',
        });
    }
    const period = parseDashboardPeriod(url.searchParams.get('periode'), AUDIENCE_PERIODS, '30d');
    try {
        const report = await fetchAudienceReport(umami, resolvePeriodWindow(period, new Date()));
        return jsonResponse(report, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
        console.error('[admin] lecture d’Umami impossible', error);
        // POURQUOI le message : il vient de `getJson` (code HTTP et chemin, jamais le corps ni la clé) ou du délai.
        const message = error instanceof Error ? error.message : 'Umami ne répond pas';
        return jsonResponse({ error: message }, 502, { 'Cache-Control': 'no-store' });
    }
};
