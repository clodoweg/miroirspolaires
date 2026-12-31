/**
 * Lecture de la mesure d'audience Umami (instance auto-hébergée du site) pour le tableau de bord de l'admin.
 *
 * Responsabilité : lire, pour une période, les totaux (visiteurs, visites, pages vues, rebond, durée), leurs
 * séries et les classements (pages, sites référents, pays, appareils), par l'API d'Umami et une clé d'API
 * (`Authorization: Bearer umami_…`) ; pour la page Audience (`fetchAudienceReport`), en plus les visiteurs en ligne
 * et toutes les répartitions d'`AUDIENCE_BREAKDOWNS`. Lecture seule : uniquement des GET.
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
          /** Vrai si les pays des robots (`BOT_COUNTRIES`) sont retirés de la période (voir `botFilterOf`). */
          excludesBotCountries: boolean;
      };

/** Délai maximal d'une requête : au-delà, la carte Audience affiche une erreur sans bloquer les autres. */
const REQUEST_TIMEOUT_MS = 8000;
const RANKING_LIMIT = 8;

/**
 * Mise en place de la règle de pare-feu Cloudflare qui écarte les robots de `umami.miroirspolaires.fr/api/send`.
 * Avant cette date, Umami les a comptés comme des visiteurs.
 */
const BOT_FIREWALL_SINCE = Date.parse('2026-12-31T10:38:00Z');
/** Chine, Singapour, Hong Kong : presque toutes leurs visites d'avant la règle viennent de centres de données. */
const BOT_COUNTRIES = 'CN,SG,HK';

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

const LANGUAGE_NAMES = (() => {
    try {
        return new Intl.DisplayNames(['fr'], { type: 'language' });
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

/** Canaux d'acquisition calculés par Umami 3 (`type=channel`). */
const CHANNEL_LABELS: Record<string, string> = {
    direct: 'Accès direct',
    referral: 'Sites référents',
    organicSearch: 'Moteurs de recherche',
    paidSearch: 'Recherche payante',
    organicSocial: 'Réseaux sociaux',
    paidSocial: 'Réseaux sociaux (payant)',
    organicVideo: 'Vidéo',
    paidVideo: 'Vidéo (payant)',
    organicShopping: 'Comparateurs d’achat',
    paidShopping: 'Comparateurs d’achat (payant)',
    paidAds: 'Publicité',
    email: 'E-mail',
    sms: 'SMS',
    affiliate: 'Affiliation',
    llm: 'Assistants IA',
};

function labelOf(labels: Record<string, string>) {
    return (value: string) => labels[value] ?? value;
}

function toRanking(
    points: unknown,
    label: (value: string) => string = (value) => value,
    limit = RANKING_LIMIT,
    emptyLabel = '(direct)',
): RankingItem[] {
    if (!Array.isArray(points)) return [];
    return points
        .filter((point): point is UmamiPoint => point && typeof point === 'object' && 'x' in point)
        .map((point) => ({ label: point.x ? label(String(point.x)) : emptyLabel, value: Number(point.y) || 0 }))
        .slice(0, limit);
}

const countryLabel = (code: string) => COUNTRY_NAMES?.of(code.toUpperCase()) ?? code;
const languageLabel = (code: string) => {
    try {
        return LANGUAGE_NAMES?.of(code) ?? code;
    } catch {
        // POURQUOI : `Intl.DisplayNames` lève sur une étiquette mal formée (« xx_YY ») ; on garde la valeur brute.
        return code;
    }
};

interface UmamiRange {
    startAt: string;
    endAt: string;
    /** Filtre par pays joint à chaque lecture (vide si la période est postérieure à la règle anti-robots). */
    filter: Record<string, string>;
    /** Fenêtre des séries : pour « Tout », commence à la création du site. */
    seriesWindow: PeriodWindow;
}

/**
 * Filtre qui corrige l'historique : retire les pays des robots dès que la période, ou celle qui lui sert de
 * comparaison, commence avant la règle de pare-feu.
 *
 * POURQUOI par pays : Umami ne garde ni adresse IP ni réseau, rien d'autre ne distingue ces robots. Rien n'est effacé
 * dans Umami. Les vrais visiteurs de ces pays disparaissent aussi, d'où l'arrêt automatique du filtre ensuite.
 */
function botFilterOf(earliestMs: number): Record<string, string> {
    return earliestMs < BOT_FIREWALL_SINCE ? { country: `neq.${BOT_COUNTRIES}` } : {};
}

async function resolveRange(config: UmamiConfig, window: PeriodWindow, fetchImpl: Fetch): Promise<UmamiRange> {
    let startMs = window.start ? Date.parse(window.start) : null;
    if (startMs === null) {
        // POURQUOI : pour « Tout », Umami exige une date de début ; la création du site en est une sûre.
        const website = await getJson<{ createdAt?: string }>(config, '', {}, fetchImpl);
        startMs = Date.parse(website.createdAt ?? '') || Date.UTC(new Date(window.end).getUTCFullYear(), 0, 1);
    }
    return {
        startAt: String(startMs),
        endAt: String(Date.parse(window.end)),
        filter: botFilterOf(window.previousStart ? Date.parse(window.previousStart) : startMs),
        seriesWindow: window.start ? window : { ...window, start: new Date(startMs).toISOString() },
    };
}

function fetchRanking(config: UmamiConfig, range: UmamiRange, type: string, limit: number, fetchImpl: Fetch) {
    return getJson<unknown>(
        config,
        '/metrics',
        { ...range.filter, startAt: range.startAt, endAt: range.endAt, type, limit: String(limit) },
        fetchImpl,
    );
}

/**
 * Lit l'audience d'une période.
 *
 * @param config - Configuration (`resolveUmamiConfig`).
 * @param window - Période.
 * @param fetchImpl - `fetch` (injectable pour les tests).
 * @param rankingLimit - Nombre de lignes par classement (8 sur le tableau de bord).
 * @returns Les chiffres de la carte Audience.
 * @throws Si Umami refuse une requête ou ne répond pas à temps.
 */
export async function fetchAudienceMetrics(
    config: UmamiConfig,
    window: PeriodWindow,
    fetchImpl: Fetch = fetch,
    rankingLimit = RANKING_LIMIT,
): Promise<AudienceMetrics> {
    return fetchOverview(config, window, await resolveRange(config, window, fetchImpl), fetchImpl, rankingLimit);
}

async function fetchOverview(
    config: UmamiConfig,
    window: PeriodWindow,
    range: UmamiRange,
    fetchImpl: Fetch,
    rankingLimit: number,
): Promise<Extract<AudienceMetrics, { configured: true }>> {
    const { startAt, endAt, filter } = range;
    const ranking = (type: string) => fetchRanking(config, range, type, rankingLimit, fetchImpl);
    const [stats, series, pages, referrers, countries, devices] = await Promise.all([
        getJson<UmamiStats>(config, '/stats', { ...filter, startAt, endAt, compare: 'prev' }, fetchImpl),
        getJson<{ pageviews?: UmamiPoint[]; sessions?: UmamiPoint[] }>(
            config,
            '/pageviews',
            { ...filter, startAt, endAt, unit: window.unit, timezone: 'UTC' },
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
    const { seriesWindow } = range;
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
        topPages: toRanking(pages, undefined, rankingLimit),
        referrers: toRanking(referrers, undefined, rankingLimit),
        countries: toRanking(countries, countryLabel, rankingLimit),
        devices: toRanking(devices, labelOf(DEVICE_LABELS), rankingLimit),
        excludesBotCountries: 'country' in filter,
    };
}

/** Thème d'une répartition, qui range les blocs de la page Audience. */
export type AudienceBreakdownGroup = 'pages' | 'sources' | 'lieux' | 'technique' | 'evenements';

/** Répartitions de la page Audience, dans l'ordre d'affichage : type de `/metrics` d'Umami 3 et titre. */
export const AUDIENCE_BREAKDOWNS: readonly { type: string; title: string; group: AudienceBreakdownGroup }[] = [
    { type: 'path', title: 'Pages les plus vues', group: 'pages' },
    { type: 'entry', title: 'Pages d’entrée', group: 'pages' },
    { type: 'exit', title: 'Pages de sortie', group: 'pages' },
    { type: 'title', title: 'Titres de page', group: 'pages' },
    { type: 'channel', title: 'Canaux', group: 'sources' },
    { type: 'referrer', title: 'Sites référents', group: 'sources' },
    { type: 'utmSource', title: 'Campagnes : source', group: 'sources' },
    { type: 'utmMedium', title: 'Campagnes : support', group: 'sources' },
    { type: 'utmCampaign', title: 'Campagnes : nom', group: 'sources' },
    { type: 'country', title: 'Pays', group: 'lieux' },
    { type: 'region', title: 'Régions', group: 'lieux' },
    { type: 'city', title: 'Villes', group: 'lieux' },
    { type: 'language', title: 'Langues', group: 'lieux' },
    { type: 'device', title: 'Appareils', group: 'technique' },
    { type: 'browser', title: 'Navigateurs', group: 'technique' },
    { type: 'os', title: 'Systèmes', group: 'technique' },
    { type: 'screen', title: 'Tailles d’écran', group: 'technique' },
    { type: 'event', title: 'Événements', group: 'evenements' },
];

const BREAKDOWN_LABELS: Record<string, (value: string) => string> = {
    channel: labelOf(CHANNEL_LABELS),
    country: countryLabel,
    language: languageLabel,
    device: labelOf(DEVICE_LABELS),
};

/** Répartition de la page Audience ; `error` si Umami a refusé ce classement (les autres restent affichés). */
export interface AudienceBreakdown {
    type: string;
    title: string;
    group: AudienceBreakdownGroup;
    items: RankingItem[];
    error?: string;
}

export type AudienceReport =
    | { configured: false; missingVariables: string[] }
    | {
          configured: true;
          window: PeriodWindow;
          /** Visiteurs des cinq dernières minutes (`null` si Umami ne répond pas sur ce point). */
          activeVisitors: number | null;
          overview: Extract<AudienceMetrics, { configured: true }>;
          breakdowns: AudienceBreakdown[];
      };

/** Lignes par répartition sur la page Audience. */
export const REPORT_RANKING_LIMIT = 20;

/** Répartitions déjà lues par `fetchOverview`, pour ne pas les redemander. */
const OVERVIEW_RANKINGS: Record<string, keyof Extract<AudienceMetrics, { configured: true }>> = {
    path: 'topPages',
    referrer: 'referrers',
    country: 'countries',
    device: 'devices',
};

/**
 * Lit tout ce qu'affiche la page Audience : totaux et séries, visiteurs en ligne et chaque répartition.
 *
 * @param config - Configuration (`resolveUmamiConfig`).
 * @param window - Période.
 * @param fetchImpl - `fetch` (injectable pour les tests).
 * @returns Le rapport ; une répartition refusée porte son erreur sans faire échouer le reste.
 * @throws Si Umami refuse les totaux ou ne répond pas à temps.
 */
export async function fetchAudienceReport(
    config: UmamiConfig,
    window: PeriodWindow,
    fetchImpl: Fetch = fetch,
): Promise<Extract<AudienceReport, { configured: true }>> {
    const range = await resolveRange(config, window, fetchImpl);
    const extraTypes = AUDIENCE_BREAKDOWNS.filter(({ type }) => !(type in OVERVIEW_RANKINGS));
    const [overview, active, extras] = await Promise.all([
        fetchOverview(config, window, range, fetchImpl, REPORT_RANKING_LIMIT),
        getJson<{ visitors?: unknown; x?: unknown }>(config, '/active', {}, fetchImpl).catch(() => null),
        Promise.allSettled(
            extraTypes.map(({ type }) => fetchRanking(config, range, type, REPORT_RANKING_LIMIT, fetchImpl)),
        ),
    ]);
    const extraByType = new Map(extraTypes.map(({ type }, index) => [type, extras[index]]));
    const breakdowns = AUDIENCE_BREAKDOWNS.map((breakdown): AudienceBreakdown => {
        const overviewKey = OVERVIEW_RANKINGS[breakdown.type];
        if (overviewKey) return { ...breakdown, items: overview[overviewKey] as RankingItem[] };
        const result = extraByType.get(breakdown.type);
        if (!result || result.status === 'rejected') {
            const reason = result?.status === 'rejected' ? result.reason : null;
            return { ...breakdown, items: [], error: reason instanceof Error ? reason.message : 'Umami muet' };
        }
        const emptyLabel = breakdown.type === 'channel' ? 'Accès direct' : '(inconnu)';
        return {
            ...breakdown,
            items: toRanking(result.value, BREAKDOWN_LABELS[breakdown.type], REPORT_RANKING_LIMIT, emptyLabel),
        };
    });
    return {
        configured: true,
        window,
        // POURQUOI les deux formes : Umami 3 répond `{ visitors }`, Umami 2 répondait `{ x }`.
        activeVisitors: active ? readNumber(active.visitors ?? active.x) : null,
        overview,
        breakdowns,
    };
}
