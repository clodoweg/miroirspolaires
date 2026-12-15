/**
 * GET /api/admin/dashboard/metrics?periode=30d|12m|all : chiffres des graphiques du tableau de bord
 * (`collectDashboardMetrics`), en local comme à distance.
 *
 * Sources : boutique et jobs dans Turso (mode de la barre du haut, `readAdminShopMode`), CSV des astrophotos,
 * contenus et rapport Lighthouse par `getContentReader()`, complétude des astrophotos par `listRecentPhotos`,
 * abonnés dans Resend, sauvegardes dans le bucket R2 privé, audience dans Umami. Une source absente fait
 * disparaître sa carte ; une source en erreur s'affiche dans sa carte.
 *
 * POURQUOI une écriture dans un GET : le rapport Lighthouse lu est ajouté à l'historique de qualité s'il n'y est
 * pas encore (`recordLighthouseAudit`, idempotent, jamais bloquant).
 */
import type { APIRoute } from 'astro';
import { listPosts } from '@/lib/admin/blog-files';
import { loadBackupStatus } from '@/lib/admin/backups';
import {
    collectDashboardMetrics,
    computeNewsletterMetrics,
    computeSystemMetrics,
    readLighthouseDetail,
} from '@/lib/admin/dashboard-metrics';
import { parseDashboardPeriod, resolvePeriodWindow } from '@/lib/admin/dashboard-period';
import { listJobOutcomesSince } from '@/lib/admin/job-store.mjs';
import { listRecentPhotos } from '@/lib/admin/astrophotos';
import { listQualityHistory, recordLighthouseAudit } from '@/lib/admin/quality-history';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import { getContentReader } from '@/lib/admin/stores/content-reader';
import { fetchAudienceMetrics, resolveUmamiConfig } from '@/lib/admin/umami-client';
import { listVideos } from '@/lib/admin/videos-files';
import { listVoyages } from '@/lib/admin/voyages-files';
import { getNewsletterConfig } from '@/lib/newsletter/config';
import { listSegmentContacts } from '@/lib/newsletter/resend-client';
import { listDispatches } from '@/lib/newsletter/store';
import { getStockSummary, listOrders } from '@/lib/shop/inventory';
import { resolveShopDatabase } from '@/lib/shop/shop-database';

export const prerender = false;

const CSV_PATH = 'data/astrobin_clodoweg_gallery_python.csv';
const FIRST_IMPORTS_PATH = 'src/data/astro-first-imports.json';
const LIGHTHOUSE_PATH = 'src/data/lighthouse-results.json';

interface MetadataDatabase {
    execute(
        statement: { sql: string; args?: string[] } | string,
    ): Promise<{ rows: ArrayLike<Record<string, unknown>> }>;
}

async function resolveTurso(): Promise<MetadataDatabase | null> {
    // POURQUOI import dynamique : `@/lib/db` lève une exception sans TURSO_DATABASE_URL.
    return import('@/lib/db').then(
        (module) => module.db as unknown as MetadataDatabase,
        () => null,
    );
}

async function readSyncDates(database: MetadataDatabase): Promise<Record<string, string>> {
    const result = await database.execute("SELECT key, value FROM database_metadata WHERE key LIKE '%_last_sync'");
    return Object.fromEntries(Array.from(result.rows, (row) => [String(row.key), String(row.value)]));
}

export const GET: APIRoute = async ({ locals, cookies, url }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const window = resolvePeriodWindow(parseDashboardPeriod(url.searchParams.get('periode')), new Date());
    const shopMode = readAdminShopMode(null, cookies);
    const reader = getContentReader();
    const [hasShop, turso] = await Promise.all([
        resolveShopDatabase()
            .then((database) => database !== null)
            .catch(() => false),
        resolveTurso(),
    ]);
    const newsletterConfig = getNewsletterConfig();
    const umami = resolveUmamiConfig();

    const metrics = await collectDashboardMetrics({
        window,
        shop: hasShop
            ? {
                  mode: shopMode,
                  orders: () => listOrders(shopMode, 1000),
                  stock: () => getStockSummary(shopMode),
              }
            : undefined,
        astrophotosCsv: () => reader.readText(CSV_PATH),
        astroFirstImports: () => reader.readText(FIRST_IMPORTS_PATH),
        astroCompleteness: () => listRecentPhotos(Number.MAX_SAFE_INTEGER),
        posts: listPosts,
        voyages: listVoyages,
        videos: () => listVideos(reader),
        newsletter: async () => {
            if (!newsletterConfig.apiKey || !newsletterConfig.segmentId) {
                return {
                    configured: false,
                    missingVariables: [
                        newsletterConfig.apiKey ? null : 'NEWSLETTER_RESEND_API_KEY (ou RESEND_API_KEY)',
                        newsletterConfig.segmentId ? null : 'NEWSLETTER_SEGMENT_ID',
                    ].filter((name): name is string => name !== null),
                };
            }
            const [contacts, dispatches] = await Promise.all([
                listSegmentContacts(newsletterConfig.apiKey, newsletterConfig.segmentId),
                listDispatches(500).catch(() => []),
            ]);
            if (!contacts) throw new Error('Resend refuse la lecture des abonnés (clé « Full access » requise).');
            const broadcasts = dispatches
                .filter((dispatch) => dispatch.mode === 'broadcast' && dispatch.status === 'sent')
                .map((dispatch) => dispatch.createdAt);
            return computeNewsletterMetrics(contacts, broadcasts, window);
        },
        lighthouseReport: async () => {
            const raw = await reader.readText(LIGHTHOUSE_PATH);
            const detail = readLighthouseDetail(raw);
            if (detail) await recordLighthouseAudit(detail);
            return raw;
        },
        qualityHistory: () => listQualityHistory(window.start),
        system: async () => {
            const [backups, jobs, metadata] = await Promise.all([
                loadBackupStatus().catch((error: unknown) => {
                    console.error('[admin] sauvegardes illisibles pour le tableau de bord', error);
                    return null;
                }),
                turso ? listJobOutcomesSince(turso, window.start ?? '').catch(() => []) : Promise.resolve([]),
                turso ? readSyncDates(turso).catch(() => ({})) : Promise.resolve({}),
            ]);
            return computeSystemMetrics(
                {
                    backups:
                        backups === null || backups.configured
                            ? { ...(backups ?? { isStale: true }), configured: true as const }
                            : { configured: false as const, missingVariables: backups.missingVariables ?? [] },
                    jobs,
                    metadata,
                },
                window,
            );
        },
        audience: async () =>
            'missingVariables' in umami
                ? { configured: false, missingVariables: umami.missingVariables }
                : fetchAudienceMetrics(umami, window),
    });
    return jsonResponse(metrics, 200, { 'Cache-Control': 'no-store' });
};
