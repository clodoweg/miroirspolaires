/**
 * Chiffres des graphiques du tableau de bord de l'admin, pour une période (30 jours, 12 mois ou tout).
 *
 * Responsabilité : calculer, carte par carte, les séries et répartitions affichées par `AdminDashboard.tsx` :
 * boutique, astrophotos, publications, lettre d'information, qualité, système et audience (Umami). Chaque source
 * est lue à part par une fonction injectée : l'échec de l'une s'affiche dans sa carte sans masquer les autres, et
 * le calcul reste testable sans Turso, R2, Resend ni Umami.
 *
 * Les chiffres instantanés (commandes à traiter, dernières publications) restent dans `dashboard.ts`.
 */
import Papa from 'papaparse';
import type { ShopOrder, StockSummary } from '@/lib/shop/inventory';
import type { ShopMode } from '@/lib/shop/shop-mode';
import { getAstroChecks, type AstroCheckId, type AstroCompletenessFlags } from './astro-completeness';
import {
    buildSeries,
    isWithin,
    sumPeriod,
    type PeriodTotal,
    type PeriodWindow,
    type RankingItem,
    type SeriesPoint,
} from './dashboard-period';
import type { QualityHistoryEntry } from './quality-history';
import type { AudienceMetrics } from './umami-client';

export interface ShopMetrics {
    mode: ShopMode;
    /** Encaissé (centimes), hors commandes annulées. */
    revenue: PeriodTotal;
    orders: PeriodTotal;
    /** Exemplaires vendus. */
    copies: PeriodTotal;
    revenueSeries: SeriesPoint[];
    ordersSeries: SeriesPoint[];
    /** Panier moyen (centimes) sur la période, `null` sans commande. */
    averageBasket: number | null;
    byStatus: RankingItem[];
    byCarrier: RankingItem[];
    stock: { available: number; pendingPreorders: number; sold: number; restocked: number; gifted: number };
}

export interface AstroMetrics {
    photos: PeriodTotal;
    /** Heures d'intégration. */
    hours: PeriodTotal;
    photosSeries: SeriesPoint[];
    hoursSeries: SeriesPoint[];
    byType: RankingItem[];
    /** Heures par bande (Hα, OIII, SII, L, R, V, B…). */
    byBand: RankingItem[];
    /** Part des heures en bande étroite (0 à 1), `null` sans heure renseignée. */
    narrowbandShare: number | null;
    telescopes: RankingItem[];
    cameras: RankingItem[];
    locations: RankingItem[];
    constellations: RankingItem[];
    /** Complétude de tout le catalogue (pas seulement de la période), `null` si l'inventaire est illisible. */
    completeness: { id: AstroCheckId; label: string; done: number; total: number }[] | null;
}

/** Types de contenus de la carte Publications, dans l'ordre du graphique. */
export const PUBLICATION_KINDS = ['astrophotos', 'blog', 'voyages', 'videos'] as const;
export type PublicationKind = (typeof PUBLICATION_KINDS)[number];

export interface PublicationMetrics {
    /** Contenus publiés sur la période, par type, à la date de leur première publication. */
    totals: Record<PublicationKind, PeriodTotal>;
    series: Record<PublicationKind, SeriesPoint[]>;
    drafts: number;
    /** Contenus publiés sans date de première publication : absents du graphique. */
    undated: { astrophotos: number; voyages: number };
}

export type NewsletterMetrics =
    | { configured: false; missingVariables: string[] }
    | {
          configured: true;
          /** Abonnés actifs à la fin de la période (et à la fin de la précédente). */
          subscribers: PeriodTotal;
          newSubscribers: PeriodTotal;
          /** Abonnés actifs cumulés à la fin de chaque barre. */
          subscribersSeries: SeriesPoint[];
          unsubscribed: number;
          broadcasts: PeriodTotal;
      };

export interface LighthouseDetail {
    auditedAt: string;
    target: string;
    scores: { performance: number; accessibility: number; bestPractices: number; seo: number };
    /** Médianes sur les pages auditées (LCP et TBT en millisecondes). */
    vitals: { lcp: number | null; cls: number | null; tbt: number | null };
    slowest: { path: string; name: string; lcp: number; performance: number }[];
    pages: number;
}

export interface QualityMetrics {
    lighthouse: LighthouseDetail | null;
    /** Audits enregistrés dans Turso pendant la période (`quality-history.ts`), les plus anciens d'abord. */
    history: QualityHistoryEntry[];
}

export interface SystemMetrics {
    backups:
        | { configured: false; missingVariables: string[] }
        | {
              configured: true;
              latestAt: string | null;
              latestAgeHours: number | null;
              isStale: boolean;
              count: number;
              totalBytes: number;
          };
    /** Jobs distants terminés pendant la période (GitHub Actions). */
    jobs: { succeeded: SeriesPoint[]; failed: SeriesPoint[]; totals: RankingItem[] };
    /** Dernière mise à jour des tables astronomiques (Turso). */
    data: { id: string; label: string; syncedAt: string | null }[];
}

export type DashboardSection = 'shop' | 'astro' | 'publications' | 'newsletter' | 'quality' | 'system' | 'audience';

export interface DashboardMetrics {
    window: PeriodWindow;
    shop: ShopMetrics | null;
    astro: AstroMetrics | null;
    publications: PublicationMetrics | null;
    newsletter: NewsletterMetrics | null;
    quality: QualityMetrics | null;
    system: SystemMetrics | null;
    audience: AudienceMetrics | null;
    /** Message par carte dont la source est illisible. */
    errors: Partial<Record<DashboardSection, string>>;
}

interface PostLike {
    year: string;
    date?: string;
    draft?: boolean;
}

/** Sources du calcul. Une source absente fait disparaître sa carte (`null`), sans erreur. */
export interface DashboardMetricsSources {
    window: PeriodWindow;
    shop?: {
        mode: ShopMode;
        orders: () => Promise<ShopOrder[]>;
        stock: () => Promise<StockSummary>;
    };
    astrophotosCsv: () => Promise<string | null>;
    astroCompleteness?: () => Promise<AstroCompletenessFlags[]>;
    posts: () => Promise<PostLike[]>;
    voyages: () => Promise<PostLike[]>;
    videos: () => Promise<{ date: string }[]>;
    newsletter?: () => Promise<NewsletterMetrics>;
    lighthouseReport: () => Promise<string | null>;
    qualityHistory?: () => Promise<QualityHistoryEntry[]>;
    system?: () => Promise<SystemMetrics>;
    audience?: () => Promise<AudienceMetrics>;
}

const ORDER_STATUS_LABELS: Record<ShopOrder['status'], string> = {
    to_ship: 'À expédier',
    to_hand: 'À remettre',
    shipped: 'Expédiées',
    handed: 'Remises',
    cancelled: 'Annulées',
};

/** Classement décroissant, limité, sans entrée vide. */
function rank(counts: Map<string, number>, limit = 8): RankingItem[] {
    return [...counts.entries()]
        .filter(([label, value]) => label && value > 0)
        .map(([label, value]) => ({ label, value }))
        .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label, 'fr'))
        .slice(0, limit);
}

function increment(counts: Map<string, number>, label: string, value = 1): void {
    counts.set(label, (counts.get(label) ?? 0) + value);
}

/**
 * Chiffres de la boutique sur la période.
 *
 * @param input - Commandes et stock du mode courant.
 * @param window - Période.
 * @returns La carte Boutique.
 */
export function computeShopMetrics(
    input: { mode: ShopMode; orders: readonly ShopOrder[]; stock: StockSummary },
    window: PeriodWindow,
): ShopMetrics {
    const active = input.orders.filter((order) => order.status !== 'cancelled');
    const revenueEntries = active.map((order) => ({ date: order.createdAt, value: order.amountTotal }));
    const orderEntries = active.map((order) => ({ date: order.createdAt, value: 1 }));
    const revenue = sumPeriod(revenueEntries, window);
    const orders = sumPeriod(orderEntries, window);
    const inPeriod = input.orders.filter((order) => isWithin(order.createdAt, window.start, window.end));
    const byStatus = new Map<string, number>();
    const byCarrier = new Map<string, number>();
    for (const order of inPeriod) {
        increment(byStatus, ORDER_STATUS_LABELS[order.status] ?? order.status);
        if (order.status !== 'cancelled') {
            increment(byCarrier, order.carrierType === 'pickup' ? 'Remise en main propre' : 'Point relais');
        }
    }
    return {
        mode: input.mode,
        revenue,
        orders,
        copies: sumPeriod(
            active.map((order) => ({ date: order.createdAt, value: order.quantity })),
            window,
        ),
        revenueSeries: buildSeries(revenueEntries, window),
        ordersSeries: buildSeries(orderEntries, window),
        averageBasket: orders.value > 0 ? Math.round(revenue.value / orders.value) : null,
        byStatus: rank(byStatus),
        byCarrier: rank(byCarrier),
        stock: {
            available: input.stock.stock,
            pendingPreorders: input.stock.pendingPreorders,
            sold: input.stock.soldShipped + input.stock.soldPickup,
            restocked: input.stock.restocked,
            gifted: input.stock.gifted,
        },
    };
}

/** Bandes reconnues dans les noms de filtres d'AstroBin, dans l'ordre d'affichage. */
const FILTER_BANDS: { label: string; pattern: RegExp; narrowband: boolean }[] = [
    { label: 'Hα', pattern: /h-?alpha|\bha\b/i, narrowband: true },
    { label: 'OIII', pattern: /o-?iii|oxygen/i, narrowband: true },
    { label: 'SII', pattern: /s-?ii|sulfur|sulphur/i, narrowband: true },
    { label: 'Luminance', pattern: /lum/i, narrowband: false },
    { label: 'Rouge', pattern: /\bred\b|r-ccd/i, narrowband: false },
    { label: 'Vert', pattern: /green|g-ccd/i, narrowband: false },
    { label: 'Bleu', pattern: /blue|b-ccd/i, narrowband: false },
];
const OTHER_BAND = 'Sans filtre ou autre';

/**
 * Bande d'un filtre d'après son nom AstroBin (« Antlia 3nm Narrowband H-alpha 2" » → Hα).
 *
 * @param filterName - Nom de la colonne sans « - Duration ».
 * @returns La bande et si elle est étroite.
 */
export function classifyFilter(filterName: string): { label: string; narrowband: boolean } {
    const band = FILTER_BANDS.find(({ pattern }) => pattern.test(filterName));
    return band ? { label: band.label, narrowband: band.narrowband } : { label: OTHER_BAND, narrowband: false };
}

interface AstroRow {
    /** Date d'acquisition (colonne `Uploaded`, malgré son nom). */
    uploaded: string;
    /** Date de publication sur AstroBin (colonne `Published`), vide pour un CSV antérieur à cette colonne. */
    published: string;
    type: string;
    constellation: string;
    seconds: number;
    telescopes: string[];
    cameras: string[];
    locations: string[];
    /** Secondes de pose par bande. */
    bands: Map<string, number>;
}

/**
 * Lit les lignes utiles du CSV AstroBin.
 *
 * POURQUOI sans en-têtes nommés : le CSV répète `Telescopes`, `Cameras` et `Mounts` (un jeu par instrument) ;
 * on lit toutes les colonnes de même nom.
 *
 * @param csv - Contenu du CSV.
 * @returns Une entrée par photo.
 */
export function readAstroRows(csv: string): AstroRow[] {
    const parsed = Papa.parse<string[]>(csv, { header: false, skipEmptyLines: true });
    const [header = [], ...rows] = parsed.data;
    const indexesOf = (name: string) =>
        header.reduce<number[]>((indexes, column, index) => (column === name ? [...indexes, index] : indexes), []);
    const column = (name: string) => header.indexOf(name);
    const idIndex = column('ID');
    const filters = header
        .map((name, index) => ({ name, index }))
        .filter(({ name }) => name.endsWith(' - Duration'))
        .map(({ name, index }) => ({
            band: classifyFilter(name.replace(/ - Duration$/, '')).label,
            durationIndex: index,
            countIndex: header.indexOf(name.replace(/Duration$/, 'Number')),
        }));
    const unique = (row: string[], indexes: number[]) => [
        ...new Set(indexes.map((index) => String(row[index] ?? '').trim()).filter(Boolean)),
    ];
    return rows
        .filter((row) => String(row[idIndex] ?? '').trim())
        .map((row) => {
            const bands = new Map<string, number>();
            for (const filter of filters) {
                const seconds = Number(row[filter.durationIndex]) * Number(row[filter.countIndex]);
                if (Number.isFinite(seconds) && seconds > 0) increment(bands, filter.band, seconds);
            }
            return {
                uploaded: String(row[column('Uploaded')] ?? '').trim(),
                published: String(row[column('Published')] ?? '').trim(),
                type: String(row[column('Type')] ?? '').trim(),
                constellation: String(row[column('Constellation')] ?? '').trim(),
                seconds: Number(row[column('Integration (s)')]) || 0,
                telescopes: unique(row, indexesOf('Telescopes')),
                cameras: unique(row, indexesOf('Cameras')),
                locations: String(row[column('Locations')] ?? '')
                    .split(/[;,]/)
                    .map((value) => value.trim())
                    .filter(Boolean),
                bands,
            };
        });
}

/**
 * Chiffres des astrophotos sur la période (date d'acquisition, colonne `Uploaded`).
 *
 * @param rows - Lignes du CSV (`readAstroRows`).
 * @param flags - Complétude de chaque photo, ou `null` si l'inventaire est illisible.
 * @param window - Période.
 * @returns La carte Astrophotos.
 */
export function computeAstroMetrics(
    rows: readonly AstroRow[],
    flags: readonly AstroCompletenessFlags[] | null,
    window: PeriodWindow,
): AstroMetrics {
    const photoEntries = rows.map((row) => ({ date: row.uploaded, value: 1 }));
    const hourEntries = rows.map((row) => ({ date: row.uploaded, value: row.seconds / 3600 }));
    const inPeriod = rows.filter((row) => isWithin(row.uploaded, window.start, window.end));
    const byType = new Map<string, number>();
    const byBand = new Map<string, number>();
    const telescopes = new Map<string, number>();
    const cameras = new Map<string, number>();
    const locations = new Map<string, number>();
    const constellations = new Map<string, number>();
    let narrowbandSeconds = 0;
    let bandSeconds = 0;
    for (const row of inPeriod) {
        increment(byType, row.type || 'Non renseigné');
        if (row.constellation) increment(constellations, row.constellation);
        row.telescopes.forEach((name) => increment(telescopes, name));
        row.cameras.forEach((name) => increment(cameras, name));
        row.locations.forEach((name) => increment(locations, name));
        for (const [band, seconds] of row.bands) {
            increment(byBand, band, seconds / 3600);
            bandSeconds += seconds;
            if (FILTER_BANDS.some((entry) => entry.label === band && entry.narrowband)) narrowbandSeconds += seconds;
        }
    }
    const round = (value: number) => Math.round(value * 10) / 10;
    const roundTotal = (total: PeriodTotal): PeriodTotal => ({
        value: round(total.value),
        previous: total.previous === null ? null : round(total.previous),
    });
    return {
        photos: sumPeriod(photoEntries, window),
        hours: roundTotal(sumPeriod(hourEntries, window)),
        photosSeries: buildSeries(photoEntries, window),
        hoursSeries: buildSeries(hourEntries, window).map((point) => ({ ...point, value: round(point.value) })),
        byType: rank(byType),
        byBand: rank(byBand).map((item) => ({ ...item, value: round(item.value) })),
        narrowbandShare: bandSeconds > 0 ? narrowbandSeconds / bandSeconds : null,
        telescopes: rank(telescopes),
        cameras: rank(cameras),
        locations: rank(locations),
        constellations: rank(constellations, 10),
        completeness: flags ? summarizeCompleteness(flags) : null,
    };
}

/**
 * Nombre de photos prêtes pour chaque contrôle de complétude.
 *
 * @param flags - Indicateurs de chaque photo.
 * @returns Un compte par contrôle, dans l'ordre de `getAstroChecks`.
 */
export function summarizeCompleteness(
    flags: readonly AstroCompletenessFlags[],
): { id: AstroCheckId; label: string; done: number; total: number }[] {
    const totals = new Map<AstroCheckId, { label: string; done: number }>();
    for (const photo of flags) {
        for (const check of getAstroChecks(photo)) {
            const current = totals.get(check.id) ?? { label: check.label, done: 0 };
            totals.set(check.id, { label: check.label, done: current.done + (check.ok ? 1 : 0) });
        }
    }
    return [...totals.entries()].map(([id, { label, done }]) => ({ id, label, done, total: flags.length }));
}

/**
 * Chiffres des publications (astrophotos, articles, voyages et vidéos) sur la période, chacune à la date de sa
 * première publication : `Published` d'AstroBin pour une astrophoto (le site les reprend d'AstroBin), `date` du
 * frontmatter pour les articles, voyages et vidéos.
 *
 * POURQUOI sans date de repli : la date d'acquisition d'une photo ou l'année du dossier d'un voyage (l'année du
 * voyage) placeraient la publication des années trop tôt ; un contenu sans date est seulement compté à part.
 *
 * @param content - Contenus de chaque type.
 * @param window - Période.
 * @returns La carte Publications.
 */
export function computePublicationMetrics(
    content: {
        astrophotos: readonly Pick<AstroRow, 'published'>[];
        posts: readonly PostLike[];
        voyages: readonly PostLike[];
        videos: readonly { date: string }[];
    },
    window: PeriodWindow,
): PublicationMetrics {
    const toEntries = (dates: (string | undefined)[]) =>
        dates.filter((date): date is string => Boolean(date)).map((date) => ({ date, value: 1 }));
    const published = (entry: PostLike) => !entry.draft;
    const entries: Record<PublicationKind, { date: string; value: number }[]> = {
        astrophotos: toEntries(content.astrophotos.map((row) => row.published)),
        blog: toEntries(content.posts.filter(published).map((entry) => entry.date)),
        voyages: toEntries(content.voyages.filter(published).map((entry) => entry.date)),
        videos: toEntries(content.videos.map((entry) => entry.date)),
    };
    const byKind = <T>(compute: (kind: PublicationKind) => T) =>
        Object.fromEntries(PUBLICATION_KINDS.map((kind) => [kind, compute(kind)])) as Record<PublicationKind, T>;
    return {
        totals: byKind((kind) => sumPeriod(entries[kind], window)),
        series: byKind((kind) => buildSeries(entries[kind], window)),
        drafts: [...content.posts, ...content.voyages].filter((entry) => entry.draft).length,
        undated: {
            astrophotos: content.astrophotos.filter((row) => !row.published).length,
            voyages: content.voyages.filter((entry) => published(entry) && !entry.date).length,
        },
    };
}

/**
 * Chiffres des abonnés de la lettre d'information.
 *
 * POURQUOI les désinscrits sont exclus de la courbe : Resend ne donne pas la date de désinscription ; les compter
 * jusqu'à une date inconnue gonflerait les mois passés.
 *
 * @param contacts - Contacts du segment Resend.
 * @param broadcastDates - Dates des diffusions à tous les abonnés.
 * @param window - Période.
 * @returns La carte Lettre d'information.
 */
export function computeNewsletterMetrics(
    contacts: readonly { createdAt: string; unsubscribed: boolean }[],
    broadcastDates: readonly string[],
    window: PeriodWindow,
): NewsletterMetrics {
    const active = contacts.filter((contact) => !contact.unsubscribed && contact.createdAt);
    const entries = active.map((contact) => ({ date: contact.createdAt, value: 1 }));
    const newPerBucket = buildSeries(entries, window);
    const before = window.start
        ? active.filter((contact) => contact.createdAt.slice(0, 10) < window.start!.slice(0, 10)).length
        : 0;
    let running = before;
    const subscribersSeries = newPerBucket.map((point) => ({ key: point.key, value: (running += point.value) }));
    const newSubscribers = sumPeriod(entries, window);
    return {
        configured: true,
        subscribers: {
            value: active.length,
            previous: window.previousEnd ? before : null,
        },
        newSubscribers,
        subscribersSeries,
        unsubscribed: contacts.length - active.length,
        broadcasts: sumPeriod(
            broadcastDates.map((date) => ({ date, value: 1 })),
            window,
        ),
    };
}

/** Tables astronomiques suivies et clé de leur dernière mise à jour dans `database_metadata`. */
const DATA_TABLES: { id: string; label: string; key: string }[] = [
    { id: 'exoplanets', label: 'Exoplanètes', key: 'exoplanets_last_sync' },
    { id: 'variable-stars', label: 'Étoiles variables', key: 'variable_stars_last_sync' },
    { id: 'comets', label: 'Comètes', key: 'comets_last_sync' },
    { id: 'asteroids', label: 'Astéroïdes', key: 'asteroids_last_sync' },
];

/**
 * Chiffres de la carte Système : sauvegardes, jobs distants de la période et fraîcheur des données astronomiques.
 *
 * @param input - État des sauvegardes, jobs terminés et métadonnées des tables.
 * @param window - Période.
 * @returns La carte Système.
 */
export function computeSystemMetrics(
    input: {
        backups:
            | { configured: false; missingVariables: string[] }
            | {
                  configured: true;
                  latest?: { createdAt: string } | null;
                  latestAgeHours?: number | null;
                  isStale?: boolean;
                  backups?: unknown[];
                  totalBytes?: number;
              };
        jobs: readonly { status: string; createdAt: string }[];
        metadata: Readonly<Record<string, string>>;
    },
    window: PeriodWindow,
): SystemMetrics {
    const jobsWith = (status: string) =>
        input.jobs.filter((job) => job.status === status).map((job) => ({ date: job.createdAt, value: 1 }));
    const totals = new Map<string, number>();
    for (const job of input.jobs) {
        if (!isWithin(job.createdAt, window.start, window.end)) continue;
        increment(totals, { succeeded: 'Réussis', failed: 'Échoués', cancelled: 'Annulés' }[job.status] ?? job.status);
    }
    const backups = input.backups;
    return {
        backups: backups.configured
            ? {
                  configured: true,
                  latestAt: backups.latest?.createdAt ?? null,
                  latestAgeHours: backups.latestAgeHours ?? null,
                  isStale: backups.isStale ?? true,
                  count: backups.backups?.length ?? 0,
                  totalBytes: backups.totalBytes ?? 0,
              }
            : { configured: false, missingVariables: backups.missingVariables },
        jobs: {
            succeeded: buildSeries(jobsWith('succeeded'), window),
            failed: buildSeries(jobsWith('failed'), window),
            totals: rank(totals),
        },
        data: DATA_TABLES.map(({ id, label, key }) => ({ id, label, syncedAt: input.metadata[key] || null })),
    };
}

function median(values: number[]): number | null {
    const sorted = values.filter((value) => Number.isFinite(value)).sort((left, right) => left - right);
    if (sorted.length === 0) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Détail du dernier rapport Lighthouse : scores moyens, médianes des Core Web Vitals et pages les plus lentes.
 *
 * @param raw - Contenu de `src/data/lighthouse-results.json`, ou `null`.
 * @returns Le détail, ou `null` sans rapport exploitable.
 */
export function readLighthouseDetail(raw: string | null): LighthouseDetail | null {
    if (!raw) return null;
    const report = JSON.parse(raw) as {
        timestamp?: string;
        target?: string;
        summary?: Record<string, number>;
        results?: {
            path?: string;
            name?: string;
            scores?: Record<string, number>;
            metrics?: Record<string, number>;
        }[];
    };
    if (!report.summary || !report.timestamp) return null;
    const results = Array.isArray(report.results) ? report.results : [];
    const metric = (name: string) => results.map((result) => Number(result.metrics?.[name]));
    return {
        auditedAt: report.timestamp,
        target: String(report.target ?? ''),
        scores: {
            performance: Number(report.summary.averagePerformance ?? 0),
            accessibility: Number(report.summary.averageAccessibility ?? 0),
            bestPractices: Number(report.summary.averageBestPractices ?? 0),
            seo: Number(report.summary.averageSeo ?? 0),
        },
        vitals: { lcp: median(metric('lcp')), cls: median(metric('cls')), tbt: median(metric('tbt')) },
        slowest: results
            .filter((result) => Number.isFinite(Number(result.metrics?.lcp)))
            .map((result) => ({
                path: String(result.path ?? ''),
                name: String(result.name ?? result.path ?? ''),
                lcp: Math.round(Number(result.metrics?.lcp)),
                performance: Number(result.scores?.performance ?? 0),
            }))
            .sort((left, right) => right.lcp - left.lcp)
            .slice(0, 3),
        pages: results.length,
    };
}

function describe(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
}

/**
 * Rassemble les chiffres de toutes les cartes pour une période.
 *
 * @param sources - Lectures injectées et période.
 * @returns Les cartes disponibles et, pour chaque carte illisible, le message d'erreur.
 */
export async function collectDashboardMetrics(sources: DashboardMetricsSources): Promise<DashboardMetrics> {
    const { window } = sources;
    const errors: DashboardMetrics['errors'] = {};
    const settle = async <T>(section: DashboardSection, task: (() => Promise<T>) | undefined): Promise<T | null> => {
        if (!task) return null;
        try {
            return await task();
        } catch (error) {
            errors[section] = describe(error);
            return null;
        }
    };
    const shopSource = sources.shop;
    // POURQUOI une seule lecture : les cartes Astrophotos et Publications lisent le même CSV.
    let astrophotosCsv: Promise<string | null> | undefined;
    const readAstrophotosCsv = () => (astrophotosCsv ??= sources.astrophotosCsv());
    const [shop, astro, publications, newsletter, quality, system, audience] = await Promise.all([
        settle(
            'shop',
            shopSource &&
                (async () => {
                    const [orders, stock] = await Promise.all([shopSource.orders(), shopSource.stock()]);
                    return computeShopMetrics({ mode: shopSource.mode, orders, stock }, window);
                }),
        ),
        settle('astro', async () => {
            const [csv, flags] = await Promise.all([
                readAstrophotosCsv(),
                // POURQUOI : sans inventaire des fichiers (R2 injoignable), le reste de la carte s'affiche quand même.
                sources.astroCompleteness ? sources.astroCompleteness().catch(() => null) : Promise.resolve(null),
            ]);
            return computeAstroMetrics(csv ? readAstroRows(csv) : [], flags, window);
        }),
        settle('publications', async () => {
            const [csv, posts, voyages, videos] = await Promise.all([
                readAstrophotosCsv(),
                sources.posts(),
                sources.voyages(),
                sources.videos(),
            ]);
            return computePublicationMetrics(
                { astrophotos: csv ? readAstroRows(csv) : [], posts, voyages, videos },
                window,
            );
        }),
        settle('newsletter', sources.newsletter),
        settle('quality', async () => {
            const [report, history] = await Promise.all([
                sources.lighthouseReport(),
                sources.qualityHistory ? sources.qualityHistory() : Promise.resolve([]),
            ]);
            return {
                lighthouse: readLighthouseDetail(report),
                history: history.filter((entry) => isWithin(entry.recordedAt, window.start, window.end)),
            };
        }),
        settle('system', sources.system),
        settle('audience', sources.audience),
    ]);
    return { window, shop, astro, publications, newsletter, quality, system, audience, errors };
}
