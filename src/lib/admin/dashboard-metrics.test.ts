import { describe, expect, it, vi } from 'vitest';
import type { ShopOrder, StockSummary } from '@/lib/shop/inventory';
import type { AstroCompletenessFlags } from './astro-completeness';
import {
    classifyFilter,
    collectDashboardMetrics,
    computeAstroMetrics,
    computeNewsletterMetrics,
    computePublicationMetrics,
    computeShopMetrics,
    computeSystemMetrics,
    readAstroRows,
    readLighthouseDetail,
    summarizeCompleteness,
} from './dashboard-metrics';
import { resolvePeriodWindow } from './dashboard-period';

const NOW = new Date('2026-12-10T12:00:00Z');
const YEAR = resolvePeriodWindow('12m', NOW);
const ALL = resolvePeriodWindow('all', NOW);
const DAYS = resolvePeriodWindow('30d', NOW);

function order(overrides: Partial<ShopOrder>): ShopOrder {
    return {
        id: 'o',
        createdAt: '2026-06-01T10:00:00Z',
        carrierId: 'relay',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 3000,
        customerName: '',
        customerEmail: '',
        customerPhone: '',
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        status: 'shipped',
        ...overrides,
    } as ShopOrder;
}

const STOCK: StockSummary = {
    stock: 12,
    restocked: 50,
    soldShipped: 30,
    soldPickup: 6,
    gifted: 2,
    pendingPreorders: 1,
};

describe('computeShopMetrics', () => {
    const orders = [
        order({ id: 'a', createdAt: '2026-06-01T10:00:00Z', amountTotal: 3000, quantity: 2 }),
        order({
            id: 'b',
            createdAt: '2026-06-20T10:00:00Z',
            amountTotal: 5000,
            status: 'to_hand',
            carrierType: 'pickup',
        }),
        order({ id: 'c', createdAt: '2026-07-01T10:00:00Z', amountTotal: 9999, status: 'cancelled' }),
        order({ id: 'd', createdAt: '2025-03-01T10:00:00Z', amountTotal: 2000 }),
    ];

    it('totalise l’encaissé hors annulations, avec la période précédente', () => {
        const metrics = computeShopMetrics({ mode: 'live', orders, stock: STOCK }, YEAR);
        expect(metrics.revenue).toEqual({ value: 8000, previous: 2000 });
        expect(metrics.orders).toEqual({ value: 2, previous: 1 });
        expect(metrics.copies.value).toBe(3);
        expect(metrics.averageBasket).toBe(4000);
        expect(metrics.revenueSeries.find((point) => point.key === '2026-06')?.value).toBe(8000);
        expect(metrics.ordersSeries).toHaveLength(12);
    });

    it('répartit par état (annulées comprises) et par mode de livraison (hors annulées)', () => {
        const metrics = computeShopMetrics({ mode: 'live', orders, stock: STOCK }, YEAR);
        expect(metrics.byStatus).toEqual([
            { label: 'À remettre', value: 1 },
            { label: 'Annulées', value: 1 },
            { label: 'Expédiées', value: 1 },
        ]);
        expect(metrics.byCarrier).toEqual([
            { label: 'Point relais', value: 1 },
            { label: 'Remise en main propre', value: 1 },
        ]);
        expect(metrics.stock).toEqual({ available: 12, pendingPreorders: 1, sold: 36, restocked: 50, gifted: 2 });
    });

    it('n’a pas de panier moyen sans commande', () => {
        expect(computeShopMetrics({ mode: 'test', orders: [], stock: STOCK }, DAYS).averageBasket).toBeNull();
    });
});

const CSV = [
    'ID,Title,Uploaded,Telescopes,Cameras,Telescopes,Cameras,Constellation,Type,Integration (s),Locations,Astrodon H-alpha 3nm 36 mm - Duration,Astrodon H-alpha 3nm 36 mm - Number,Baader Red (R-CCD) 36 mm - Duration,Baader Red (R-CCD) 36 mm - Number,Aucun - Duration,Aucun - Number',
    '1,M42,2026-03-01,Lunette A,Caméra A,Lunette A,,Ori,Nébuleuse,7200,Observatoire Nord,300,12,,,,',
    '2,M31,2026-05-10,Lunette A,Caméra B,Télescope B,,And,Galaxie,10800,"Observatoire Nord, Site Sud",,,600,6,,',
    '3,M1,2024-01-05,Télescope B,Caméra B,,,Tau,Nébuleuse,3600,Site Sud,,,,,120,30',
    ',vide,2026-01-01,,,,,,,,,,,,,,',
].join('\n');

describe('astrophotos', () => {
    it('classe les filtres par bande', () => {
        expect(classifyFilter('Antlia 3nm Narrowband H-alpha 2"')).toEqual({ label: 'Hα', narrowband: true });
        expect(classifyFilter('Astrodon OIII 3nm 36 mm')).toEqual({ label: 'OIII', narrowband: true });
        expect(classifyFilter('Baader S-II 8nm 1.25"')).toEqual({ label: 'SII', narrowband: true });
        expect(classifyFilter('Baader UV/IR Cut / Luminance 36 mm')).toEqual({ label: 'Luminance', narrowband: false });
        expect(classifyFilter('Baader Green (G-CCD) 36 mm').label).toBe('Vert');
        expect(classifyFilter('Antlia Blue 2"').label).toBe('Bleu');
        expect(classifyFilter('Aucun').label).toBe('Sans filtre ou autre');
    });

    it('lit les colonnes répétées et ignore les lignes sans identifiant', () => {
        const rows = readAstroRows(CSV);
        expect(rows).toHaveLength(3);
        expect(rows[1].telescopes).toEqual(['Lunette A', 'Télescope B']);
        expect(rows[1].locations).toEqual(['Observatoire Nord', 'Site Sud']);
        expect(rows[0].bands.get('Hα')).toBe(3600);
    });

    it('compte photos, heures et répartitions de la période', () => {
        const metrics = computeAstroMetrics(readAstroRows(CSV), null, YEAR);
        expect(metrics.photos).toEqual({ value: 2, previous: 0 });
        expect(metrics.hours).toEqual({ value: 5, previous: 0 });
        expect(metrics.byType).toEqual([
            { label: 'Galaxie', value: 1 },
            { label: 'Nébuleuse', value: 1 },
        ]);
        expect(metrics.byBand).toEqual([
            { label: 'Hα', value: 1 },
            { label: 'Rouge', value: 1 },
        ]);
        expect(metrics.narrowbandShare).toBe(0.5);
        expect(metrics.telescopes[0]).toEqual({ label: 'Lunette A', value: 2 });
        expect(metrics.locations).toEqual([
            { label: 'Observatoire Nord', value: 2 },
            { label: 'Site Sud', value: 1 },
        ]);
        expect(metrics.completeness).toBeNull();
    });

    it('couvre tout l’historique par année', () => {
        const metrics = computeAstroMetrics(readAstroRows(CSV), null, ALL);
        expect(metrics.photosSeries).toEqual([
            { key: '2024', value: 1 },
            { key: '2025', value: 0 },
            { key: '2026', value: 2 },
        ]);
        expect(metrics.hours.value).toBe(6);
    });

    it('n’a pas de part de bande étroite sans pose renseignée', () => {
        expect(computeAstroMetrics([], null, DAYS).narrowbandShare).toBeNull();
    });

    it('résume la complétude du catalogue', () => {
        const ready: AstroCompletenessFlags = {
            hasRaw: true,
            hasMini: true,
            hasAnnotation: true,
            hasAlt: true,
            hasWiki: true,
            hasDetails: true,
            hasSeo: true,
        };
        const summary = summarizeCompleteness([ready, { ...ready, hasSeo: false }]);
        expect(summary.find((check) => check.id === 'seo')).toEqual({
            id: 'seo',
            label: 'Description SEO',
            done: 1,
            total: 2,
        });
        expect(summary).toHaveLength(7);
    });
});

describe('computePublicationMetrics', () => {
    const content = {
        astrophotos: [{ published: '2026-06-02T21:00:00Z' }, { published: '2025-03-01' }, { published: '' }],
        posts: [
            { year: '2026', date: '2026-04-01' },
            { year: '2026', date: '2026-05-01', draft: true },
            { year: '2025', date: '2025-09-01' },
            { year: '2026' },
        ],
        voyages: [{ year: '2026', date: '2026-08-15' }, { year: '2019' }],
        videos: [{ date: '2026-02-10' }, { date: '2023-04-13' }],
    };

    it('compte chaque type à sa date de publication sur la période', () => {
        const metrics = computePublicationMetrics(content, YEAR);
        expect(metrics.totals).toEqual({
            astrophotos: { value: 1, previous: 1 },
            blog: { value: 1, previous: 1 },
            voyages: { value: 1, previous: 0 },
            videos: { value: 1, previous: 0 },
        });
        expect(metrics.drafts).toBe(1);
        expect(metrics.undated).toEqual({ astrophotos: 1, voyages: 1 });
    });

    it('laisse hors du graphique les contenus sans date, même dans « Tout »', () => {
        const metrics = computePublicationMetrics(content, ALL);
        expect(metrics.totals.voyages.value).toBe(1);
        expect(metrics.totals.astrophotos.value).toBe(2);
        expect(metrics.series.voyages.find((point) => point.key === '2019')).toBeUndefined();
        expect(metrics.series.videos.find((point) => point.key === '2023')).toEqual({ key: '2023', value: 1 });
    });
});

describe('computeNewsletterMetrics', () => {
    it('cumule les abonnés actifs et compte les diffusions', () => {
        const metrics = computeNewsletterMetrics(
            [
                { createdAt: '2025-11-01T00:00:00Z', unsubscribed: false },
                { createdAt: '2026-03-01T00:00:00Z', unsubscribed: false },
                { createdAt: '2026-03-02T00:00:00Z', unsubscribed: true },
                { createdAt: '2026-11-15T00:00:00Z', unsubscribed: false },
            ],
            ['2026-04-01T00:00:00Z', '2025-02-01T00:00:00Z'],
            YEAR,
        );
        if (!metrics.configured) throw new Error('attendu configuré');
        expect(metrics.subscribers).toEqual({ value: 3, previous: 1 });
        expect(metrics.newSubscribers).toEqual({ value: 2, previous: 1 });
        expect(metrics.unsubscribed).toBe(1);
        expect(metrics.broadcasts).toEqual({ value: 1, previous: 1 });
        expect(metrics.subscribersSeries[0]).toEqual({ key: '2026-01', value: 1 });
        expect(metrics.subscribersSeries.at(-1)).toEqual({ key: '2026-12', value: 3 });
    });
});

describe('readLighthouseDetail', () => {
    const report = JSON.stringify({
        timestamp: '2026-11-02T21:36:35.364Z',
        target: 'https://exemple.test',
        summary: { averagePerformance: 94, averageAccessibility: 95, averageBestPractices: 99, averageSeo: 100 },
        results: [
            { path: '/', name: 'Accueil', scores: { performance: 100 }, metrics: { lcp: 1000, cls: 0, tbt: 0 } },
            { path: '/a', name: 'A', scores: { performance: 80 }, metrics: { lcp: 3000, cls: 0.1, tbt: 200 } },
            { path: '/b', name: 'B', scores: { performance: 90 }, metrics: { lcp: 2000.4, cls: 0.02, tbt: 50 } },
            { path: '/c', name: 'C', scores: { performance: 90 }, metrics: { lcp: 1500, cls: 0.05, tbt: 100 } },
        ],
    });

    it('calcule les médianes et les pages les plus lentes', () => {
        const detail = readLighthouseDetail(report);
        expect(detail?.scores).toEqual({ performance: 94, accessibility: 95, bestPractices: 99, seo: 100 });
        expect(detail?.vitals).toEqual({ lcp: 1750.2, cls: 0.035, tbt: 75 });
        expect(detail?.slowest.map((page) => page.path)).toEqual(['/a', '/b', '/c']);
        expect(detail?.slowest[1].lcp).toBe(2000);
        expect(detail?.pages).toBe(4);
    });

    it('rend null sans rapport exploitable', () => {
        expect(readLighthouseDetail(null)).toBeNull();
        expect(readLighthouseDetail('{}')).toBeNull();
        expect(readLighthouseDetail(JSON.stringify({ timestamp: 'x', summary: {} }))?.vitals).toEqual({
            lcp: null,
            cls: null,
            tbt: null,
        });
    });
});

describe('computeSystemMetrics', () => {
    it('résume sauvegardes, jobs et fraîcheur des données', () => {
        const metrics = computeSystemMetrics(
            {
                backups: {
                    configured: true,
                    latest: { createdAt: '2026-12-09T02:00:00Z' },
                    latestAgeHours: 34,
                    isStale: false,
                    backups: [{}, {}],
                    totalBytes: 2048,
                },
                jobs: [
                    { status: 'succeeded', createdAt: '2026-11-01T00:00:00Z' },
                    { status: 'failed', createdAt: '2026-11-02T00:00:00Z' },
                    { status: 'succeeded', createdAt: '2026-12-01T00:00:00Z' },
                    { status: 'cancelled', createdAt: '2024-01-01T00:00:00Z' },
                ],
                metadata: { exoplanets_last_sync: '2026-12-01T00:00:00Z' },
            },
            YEAR,
        );
        expect(metrics.backups).toEqual({
            configured: true,
            latestAt: '2026-12-09T02:00:00Z',
            latestAgeHours: 34,
            isStale: false,
            count: 2,
            totalBytes: 2048,
        });
        expect(metrics.jobs.totals).toEqual([
            { label: 'Réussis', value: 2 },
            { label: 'Échoués', value: 1 },
        ]);
        expect(metrics.jobs.succeeded.find((point) => point.key === '2026-11')?.value).toBe(1);
        expect(metrics.data[0]).toEqual({ id: 'exoplanets', label: 'Exoplanètes', syncedAt: '2026-12-01T00:00:00Z' });
        expect(metrics.data[1].syncedAt).toBeNull();
    });

    it('signale des sauvegardes non configurées', () => {
        const metrics = computeSystemMetrics(
            { backups: { configured: false, missingVariables: ['R2_ACCOUNT_ID'] }, jobs: [], metadata: {} },
            DAYS,
        );
        expect(metrics.backups).toEqual({ configured: false, missingVariables: ['R2_ACCOUNT_ID'] });
        expect(metrics.jobs.totals).toEqual([]);
    });
});

describe('collectDashboardMetrics', () => {
    const base = {
        window: YEAR,
        astrophotosCsv: async () => CSV,
        posts: async () => [],
        voyages: async () => [],
        videos: async () => [],
        lighthouseReport: async () => null,
    };

    it('omet les cartes sans source et signale celles en erreur', async () => {
        const metrics = await collectDashboardMetrics({
            ...base,
            astroCompleteness: async () => Promise.reject(new Error('R2 injoignable')),
            audience: async () => Promise.reject(new Error('Umami répond 401 sur /stats')),
        });
        expect(metrics.shop).toBeNull();
        expect(metrics.newsletter).toBeNull();
        expect(metrics.system).toBeNull();
        expect(metrics.astro?.photos.value).toBe(2);
        expect(metrics.astro?.completeness).toBeNull();
        expect(metrics.audience).toBeNull();
        expect(metrics.errors).toEqual({ audience: 'Umami répond 401 sur /stats' });
        expect(metrics.quality).toEqual({ lighthouse: null, history: [] });
    });

    it('lit la boutique et filtre l’historique de qualité sur la période', async () => {
        const metrics = await collectDashboardMetrics({
            ...base,
            astrophotosCsv: async () => null,
            shop: { mode: 'test', orders: async () => [order({})], stock: async () => STOCK },
            qualityHistory: async () => [
                {
                    source: 'seo',
                    recordedAt: '2024-01-01T00:00:00Z',
                    performance: null,
                    accessibility: null,
                    bestPractices: null,
                    seo: 70,
                },
                {
                    source: 'seo',
                    recordedAt: '2026-06-01T00:00:00Z',
                    performance: null,
                    accessibility: null,
                    bestPractices: null,
                    seo: 90,
                },
            ],
            system: vi.fn(async () =>
                computeSystemMetrics(
                    { backups: { configured: false, missingVariables: [] }, jobs: [], metadata: {} },
                    YEAR,
                ),
            ),
        });
        expect(metrics.shop?.mode).toBe('test');
        expect(metrics.shop?.orders.value).toBe(1);
        expect(metrics.astro?.photos.value).toBe(0);
        expect(metrics.quality?.history.map((entry) => entry.seo)).toEqual([90]);
        expect(metrics.system?.backups.configured).toBe(false);
    });
});
