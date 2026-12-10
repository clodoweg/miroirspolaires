/**
 * Lecture de la mesure d'audience Umami (instance auto-hébergée du site) pour le tableau de bord de l'admin.
 *
 * Responsabilité : lire, pour une période, les totaux (visiteurs, visites, pages vues, rebond, durée), leurs
 * séries et les classements (pages, sites référents, pays, appareils), par l'API d'Umami et une clé d'API
 * (`Authorization: Bearer umami_…`). Lecture seule : uniquement des GET.
 *
 * Configuration (côté serveur, jamais exposée au navigateur) :
 * - `UMAMI_API_KEY` : clé d'API créée dans Umami (Paramètres, Clés d'API).
 * - `UMAMI_API_URL` : adresse de l'instance ; à défaut, l'origine de `PUBLIC_UMAMI_SCRIPT_URL`.
 * - `UMAMI_WEBSITE_ID` : identifiant du site ; à défaut, `PUBLIC_UMAMI_WEBSITE_ID`.
 *
 * WARNING: une clé d'API Umami a tous les droits de son utilisateur hors gestion du compte (elle pourrait supprimer
 * un site). La créer sur un utilisateur en lecture seule (rôle « View only »), dédié au tableau de bord.
 */
import {
    buildSeries,
    type PeriodTotal,
    type PeriodWindow,
    type RankingItem,
    type SeriesPoint,
} from './dashboard-period';

type Env = Record<string, string | undefined>;

export interface UmamiConfig {
    apiUrl: string;
    apiKey: string;
    websiteId: string;
}

export type AudienceMetrics =
    | { configured: false; missingVariables: string[] }
    | {
          configured: true;
          visitors: PeriodTotal;
          visits: PeriodTotal;
          pageviews: PeriodTotal;
          /** Part des visites d'une seule page (0 à 1). */
          bounceRate: { value: number | null; previous: number | null };
          /** Durée moyenne d'une visite (secondes). */
          averageVisitSeconds: { value: number | null; previous: number | null };
          visitorsSeries: SeriesPoint[];
          pageviewsSeries: SeriesPoint[];
          topPages: RankingItem[];
          referrers: RankingItem[];
          countries: RankingItem[];
          devices: RankingItem[];
      };

/** Délai maximal d'une requête : au-delà, la carte Audience affiche une erreur sans bloquer les autres. */
const REQUEST_TIMEOUT_MS = 8000;
const RANKING_LIMIT = 8;

function readEnv(env: Env, name: string): string | null {
    const value = env[name]?.trim();
    return value ? value : null;
}

function originOf(url: string | null): string | null {
    if (!url) return null;
    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}

/**
 * Lit la configuration d'Umami.
 *
 * @param env - Variables d'environnement (injectables pour les tests).
 * @returns La configuration, ou les noms des variables manquantes (jamais de valeur).
 */
export function resolveUmamiConfig(env: Env = process.env): UmamiConfig | { missingVariables: string[] } {
    const apiKey = readEnv(env, 'UMAMI_API_KEY');
    const apiUrl = readEnv(env, 'UMAMI_API_URL') ?? originOf(readEnv(env, 'PUBLIC_UMAMI_SCRIPT_URL'));
    const websiteId = readEnv(env, 'UMAMI_WEBSITE_ID') ?? readEnv(env, 'PUBLIC_UMAMI_WEBSITE_ID');
    const missingVariables = [
        apiKey ? null : 'UMAMI_API_KEY',
        apiUrl ? null : 'UMAMI_API_URL (ou PUBLIC_UMAMI_SCRIPT_URL)',
        websiteId ? null : 'UMAMI_WEBSITE_ID (ou PUBLIC_UMAMI_WEBSITE_ID)',
    ].filter((name): name is string => name !== null);
    if (missingVariables.length > 0 || !apiKey || !apiUrl || !websiteId) return { missingVariables };
    return { apiKey, apiUrl: apiUrl.replace(/\/+$/, ''), websiteId };
}

type Fetch = typeof fetch;

async function getJson<T>(
    config: UmamiConfig,
    path: string,
    query: Record<string, string>,
    fetchImpl: Fetch,
): Promise<T> {
    const url = `${config.apiUrl}/api/websites/${encodeURIComponent(config.websiteId)}${path}?${new URLSearchParams(query)}`;
    const response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        // POURQUOI pas le corps : il peut contenir des détails internes ; le code suffit à diagnostiquer (401 : clé).
        throw new Error(`Umami répond ${response.status} sur ${path || '/'}`);
    }
    return (await response.json()) as T;
}

/** Valeur d'un total Umami : un nombre (Umami 3) ou `{ value }` (Umami 2). */
function readNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object' && 'value' in value) return Number((value as { value: unknown }).value) || 0;
    return 0;
}

interface UmamiStats {
    pageviews?: unknown;
    visitors?: unknown;
    visits?: unknown;
    bounces?: unknown;
    totaltime?: unknown;
    comparison?: UmamiStats;
}

interface UmamiPoint {
    x: string;
    y: number;
}

function ratio(numerator: number, denominator: number): number | null {
    return denominator > 0 ? numerator / denominator : null;
}

const COUNTRY_NAMES = (() => {
    try {
        return new Intl.DisplayNames(['fr'], { type: 'region' });
    } catch {
        return null;
    }
})();

const DEVICE_LABELS: Record<string, string> = {
    desktop: 'Ordinateur',
    laptop: 'Portable',
    mobile: 'Mobile',
    tablet: 'Tablette',
};

function toRanking(points: unknown, label: (value: string) => string = (value) => value): RankingItem[] {
    if (!Array.isArray(points)) return [];
    return points
        .filter((point): point is UmamiPoint => point && typeof point === 'object' && 'x' in point)
        .map((point) => ({ label: point.x ? label(String(point.x)) : '(direct)', value: Number(point.y) || 0 }))
        .slice(0, RANKING_LIMIT);
}

/**
 * Lit l'audience d'une période.
 *
 * @param config - Configuration (`resolveUmamiConfig`).
 * @param window - Période.
 * @param fetchImpl - `fetch` (injectable pour les tests).
 * @returns Les chiffres de la carte Audience.
 * @throws Si Umami refuse une requête ou ne répond pas à temps.
 */
export async function fetchAudienceMetrics(
    config: UmamiConfig,
    window: PeriodWindow,
    fetchImpl: Fetch = fetch,
): Promise<AudienceMetrics> {
    let startMs = window.start ? Date.parse(window.start) : null;
    if (startMs === null) {
        // POURQUOI : pour « Tout », Umami exige une date de début ; la création du site en est une sûre.
        const website = await getJson<{ createdAt?: string }>(config, '', {}, fetchImpl);
        startMs = Date.parse(website.createdAt ?? '') || Date.UTC(new Date(window.end).getUTCFullYear(), 0, 1);
    }
    const range = { startAt: String(startMs), endAt: String(Date.parse(window.end)) };
    const ranking = (type: string) =>
        getJson<unknown>(config, '/metrics', { ...range, type, limit: String(RANKING_LIMIT) }, fetchImpl);
    const [stats, series, pages, referrers, countries, devices] = await Promise.all([
        getJson<UmamiStats>(config, '/stats', { ...range, compare: 'prev' }, fetchImpl),
        getJson<{ pageviews?: UmamiPoint[]; sessions?: UmamiPoint[] }>(
            config,
            '/pageviews',
            { ...range, unit: window.unit, timezone: 'UTC' },
            fetchImpl,
        ),
        ranking('path'),
        ranking('referrer'),
        ranking('country'),
        ranking('device'),
    ]);
    const current = {
        visitors: readNumber(stats.visitors),
        visits: readNumber(stats.visits),
        pageviews: readNumber(stats.pageviews),
        bounces: readNumber(stats.bounces),
        totaltime: readNumber(stats.totaltime),
    };
    const hasPrevious = window.previousStart !== null && stats.comparison !== undefined;
    const previous = stats.comparison ?? {};
    const previousValue = (name: keyof UmamiStats) => (hasPrevious ? readNumber(previous[name]) : null);
    const toEntries = (points: UmamiPoint[] | undefined) =>
        (points ?? []).map((point) => ({ date: String(point.x), value: Number(point.y) || 0 }));
    const seriesWindow = window.start ? window : { ...window, start: new Date(startMs).toISOString() };
    const previousVisits = previousValue('visits');
    return {
        configured: true,
        visitors: { value: current.visitors, previous: previousValue('visitors') },
        visits: { value: current.visits, previous: previousVisits },
        pageviews: { value: current.pageviews, previous: previousValue('pageviews') },
        bounceRate: {
            value: ratio(current.bounces, current.visits),
            previous: previousVisits === null ? null : ratio(previousValue('bounces') ?? 0, previousVisits),
        },
        averageVisitSeconds: {
            value: ratio(current.totaltime, current.visits),
            previous: previousVisits === null ? null : ratio(previousValue('totaltime') ?? 0, previousVisits),
        },
        visitorsSeries: buildSeries(toEntries(series.sessions), seriesWindow),
        pageviewsSeries: buildSeries(toEntries(series.pageviews), seriesWindow),
        topPages: toRanking(pages),
        referrers: toRanking(referrers),
        countries: toRanking(countries, (code) => COUNTRY_NAMES?.of(code.toUpperCase()) ?? code),
        devices: toRanking(devices, (device) => DEVICE_LABELS[device] ?? device),
    };
}
