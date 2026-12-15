/**
 * Chiffres du tableau de bord de l'admin, en local comme à distance.
 *
 * Responsabilité : résumer la boutique (commandes à traiter, remises, alertes, stock, encaissé du mois), les
 * contenus (articles, voyages, astrophotos, brouillons, dernières publications) et le dernier rapport Lighthouse.
 * Chaque source est lue à part : l'échec de l'une est signalé sans masquer les autres. Les lectures passent par
 * des fonctions injectées pour que le calcul reste testable sans Turso ni disque.
 *
 * POURQUOI pas `/api/admin/stats` : il lisait `src/assets` et listait R2, donc ne marchait qu'en local.
 */
import Papa from 'papaparse';
import type { ShopOrder, StockSummary } from '@/lib/shop/inventory';
import type { ShopMode } from '@/lib/shop/shop-mode';
import type { PickupRequest } from '@/lib/shop/pickup-codes';
import { parseFirstImports } from './dashboard-metrics';
import { createUniqueHeaderTransform } from './shared';

export interface ShopSnapshot {
    mode: ShopMode;
    ordersToShip: number;
    ordersToHand: number;
    /** Commandes à traiter qui sont des précommandes (en attente du tirage). */
    preordersWaiting: number;
    pickupsPending: number;
    restockAlerts: number;
    stock: number;
    /** Encaissé ce mois-ci (centimes), hors commandes annulées. */
    revenueThisMonth: number;
    ordersThisMonth: number;
}

export interface RecentContent {
    kind: 'blog' | 'voyage' | 'astrophoto' | 'video';
    title: string;
    /** Date de première publication sur le site (ISO ou `AAAA-MM-JJ`) ; pour une astrophoto, son premier import. */
    date: string;
    href: string;
}

export interface ContentSnapshot {
    blog: number;
    voyages: number;
    astrophotos: number;
    videos: number;
    drafts: number;
    recent: RecentContent[];
}

export interface LighthouseSnapshot {
    performance: number;
    accessibility: number;
    bestPractices: number;
    seo: number;
    pages: number;
    auditedAt: string;
    target: string;
}

export interface DashboardSnapshot {
    shop: ShopSnapshot | null;
    content: ContentSnapshot | null;
    lighthouse: LighthouseSnapshot | null;
    /** Sources illisibles, à signaler sans bloquer le reste. */
    errors: string[];
}

interface PostLike {
    year: string;
    slug: string;
    title: string;
    date?: string;
    draft?: boolean;
}

export interface DashboardSources {
    shopMode: ShopMode;
    /** Absent : boutique non configurée sur ce déploiement (pas de carte). */
    shop?: {
        orders: () => Promise<ShopOrder[]>;
        stock: () => Promise<StockSummary>;
        pickups: () => Promise<PickupRequest[]>;
        restockAlerts: () => Promise<unknown[]>;
    };
    posts: () => Promise<PostLike[]>;
    voyages: () => Promise<PostLike[]>;
    videos: () => Promise<{ slug: string; title: string; date: string }[]>;
    readText: (relativePath: string) => Promise<string | null>;
    now?: Date;
}

const CSV_PATH = 'data/astrobin_clodoweg_gallery_python.csv';
const FIRST_IMPORTS_PATH = 'src/data/astro-first-imports.json';
const LIGHTHOUSE_PATH = 'src/data/lighthouse-results.json';
const RECENT_LIMIT = 6;

/**
 * Résume la boutique pour le tableau de bord.
 *
 * @param input - Commandes, stock, demandes de remise et alertes du mode courant.
 * @param now - Date courante (début du mois en heure de Paris approchée par le mois UTC).
 * @returns Les chiffres de la carte Boutique.
 */
export function summarizeShop(
    input: {
        mode: ShopMode;
        orders: readonly ShopOrder[];
        stock: StockSummary;
        pickups: readonly Pick<PickupRequest, 'status'>[];
        restockAlerts: number;
    },
    now: Date,
): ShopSnapshot {
    const monthPrefix = now.toISOString().slice(0, 7);
    const active = input.orders.filter((order) => order.status !== 'cancelled');
    const thisMonth = active.filter((order) => order.createdAt.startsWith(monthPrefix));
    const waiting = input.orders.filter((order) => order.status === 'to_ship' || order.status === 'to_hand');
    return {
        mode: input.mode,
        ordersToShip: input.orders.filter((order) => order.status === 'to_ship').length,
        ordersToHand: input.orders.filter((order) => order.status === 'to_hand').length,
        preordersWaiting: waiting.filter((order) => order.isPreorder).length,
        pickupsPending: input.pickups.filter((request) => request.status === 'pending').length,
        restockAlerts: input.restockAlerts,
        stock: input.stock.stock,
        revenueThisMonth: thisMonth.reduce((total, order) => total + order.amountTotal, 0),
        ordersThisMonth: thisMonth.length,
    };
}

/**
 * Lit les astrophotos du CSV : nombre et dernières publiées sur le site, à leur date de premier import
 * (`Uploaded` est la date d'acquisition).
 *
 * @param csv - Contenu du CSV AstroBin.
 * @param firstImports - Date de premier import par ID AstroBin (`astro-first-imports.json`).
 * @returns Le nombre de photos et les plus récentes.
 */
export function readAstrophotoEntries(
    csv: string,
    firstImports: Record<string, string | null>,
): { count: number; recent: RecentContent[] } {
    const parsed = Papa.parse<Record<string, string>>(csv, {
        header: true,
        skipEmptyLines: true,
        transformHeader: createUniqueHeaderTransform(),
    });
    const rows = (parsed.data ?? []).filter((row) => String(row.ID ?? '').trim());
    const recent = rows
        .map((row) => ({
            kind: 'astrophoto' as const,
            title: String(row.Title ?? row.ID).trim(),
            date: firstImports[String(row.ID).trim()] ?? '',
            href: '/admin/astrophotos',
        }))
        .filter((entry) => entry.date)
        .sort((left, right) => right.date.localeCompare(left.date))
        .slice(0, RECENT_LIMIT);
    return { count: rows.length, recent };
}

/**
 * Résume les contenus : comptes, brouillons et dernières publications toutes sources confondues.
 *
 * @param posts - Articles du blog.
 * @param voyages - Récits de voyage.
 * @param videos - Vidéos.
 * @param astrophotos - Astrophotos lues dans le CSV.
 * @returns Les chiffres de la carte Publications.
 */
export function summarizeContent(
    posts: readonly PostLike[],
    voyages: readonly PostLike[],
    videos: readonly { slug: string; title: string; date: string }[],
    astrophotos: { count: number; recent: RecentContent[] },
): ContentSnapshot {
    const toRecent = (kind: 'blog' | 'voyage', base: string) => (entry: PostLike) => ({
        kind,
        title: entry.title,
        date: entry.date ?? '',
        href: `${base}?year=${encodeURIComponent(entry.year)}&slug=${encodeURIComponent(entry.slug)}`,
    });
    const published = (entry: PostLike) => !entry.draft;
    const recent = [
        ...posts.filter(published).map(toRecent('blog', '/admin/blog')),
        ...voyages.filter(published).map(toRecent('voyage', '/admin/voyages')),
        ...videos.map((video) => ({
            kind: 'video' as const,
            title: video.title,
            date: video.date,
            href: '/admin/videos',
        })),
        ...astrophotos.recent,
    ]
        // POURQUOI sans date de repli : l'année du dossier d'un voyage est celle du voyage, pas de sa publication.
        .filter((entry) => entry.date)
        .sort((left, right) => right.date.localeCompare(left.date))
        .slice(0, RECENT_LIMIT);
    return {
        blog: posts.length,
        voyages: voyages.length,
        astrophotos: astrophotos.count,
        videos: videos.length,
        drafts: posts.filter((entry) => entry.draft).length + voyages.filter((entry) => entry.draft).length,
        recent,
    };
}

/**
 * Lit le résumé du dernier rapport Lighthouse.
 *
 * @param raw - Contenu de `src/data/lighthouse-results.json`, ou `null` s'il n'existe pas.
 * @returns Les moyennes et la date d'audit, ou `null` sans rapport.
 */
export function summarizeLighthouse(raw: string | null): LighthouseSnapshot | null {
    if (!raw) return null;
    const report = JSON.parse(raw) as {
        timestamp?: string;
        target?: string;
        summary?: Record<string, number>;
        results?: unknown[];
    };
    if (!report.summary || !report.timestamp) return null;
    return {
        performance: Number(report.summary.averagePerformance ?? 0),
        accessibility: Number(report.summary.averageAccessibility ?? 0),
        bestPractices: Number(report.summary.averageBestPractices ?? 0),
        seo: Number(report.summary.averageSeo ?? 0),
        pages: Array.isArray(report.results) ? report.results.length : 0,
        auditedAt: report.timestamp,
        target: String(report.target ?? ''),
    };
}

function describeError(label: string, reason: unknown): string {
    return `${label} : ${reason instanceof Error ? reason.message : String(reason)}`;
}

/**
 * Rassemble les chiffres du tableau de bord.
 *
 * @param sources - Lectures injectées (boutique, contenus, fichiers du dépôt).
 * @returns Les cartes disponibles et les sources illisibles.
 */
export async function collectDashboard(sources: DashboardSources): Promise<DashboardSnapshot> {
    const now = sources.now ?? new Date();
    const errors: string[] = [];

    const shopPromise = sources.shop
        ? Promise.all([
              sources.shop.orders(),
              sources.shop.stock(),
              sources.shop.pickups(),
              sources.shop.restockAlerts(),
          ]).then(([orders, stock, pickups, alerts]) =>
              summarizeShop({ mode: sources.shopMode, orders, stock, pickups, restockAlerts: alerts.length }, now),
          )
        : Promise.resolve(null);
    const contentPromise = Promise.all([
        sources.posts(),
        sources.voyages(),
        sources.videos(),
        Promise.all([sources.readText(CSV_PATH), sources.readText(FIRST_IMPORTS_PATH)]).then(([csv, firstImports]) =>
            csv ? readAstrophotoEntries(csv, parseFirstImports(firstImports)) : { count: 0, recent: [] },
        ),
    ]).then(([posts, voyages, videos, astrophotos]) => summarizeContent(posts, voyages, videos, astrophotos));
    const lighthousePromise = sources.readText(LIGHTHOUSE_PATH).then(summarizeLighthouse);

    const [shop, content, lighthouse] = await Promise.allSettled([shopPromise, contentPromise, lighthousePromise]);
    const valueOf = <T>(result: PromiseSettledResult<T>, label: string): T | null => {
        if (result.status === 'fulfilled') return result.value;
        errors.push(describeError(label, result.reason));
        return null;
    };
    return {
        shop: valueOf(shop, 'boutique'),
        content: valueOf(content, 'contenus'),
        lighthouse: valueOf(lighthouse, 'rapport Lighthouse'),
        errors,
    };
}
