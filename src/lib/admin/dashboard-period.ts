/**
 * Période des graphiques du tableau de bord de l'admin : fenêtre de dates, pas des barres et comparaison.
 *
 * Responsabilité : traduire le choix « 30 jours / 12 mois / Tout » en bornes et en clés de regroupement
 * (`AAAA-MM-JJ`, `AAAA-MM` ou `AAAA`), communes à toutes les sources (boutique, astrophotos, audience…).
 *
 * POURQUOI en UTC : les dates des sources (Turso, CSV AstroBin, Resend, Umami interrogé en `timezone=UTC`) sont
 * en UTC ou sans heure ; une barre de jour peut donc décaler d'une heure ou deux une commande passée vers minuit.
 */

export type DashboardPeriod = '24h' | '7d' | '30d' | '12m' | 'all';
export type PeriodUnit = 'hour' | 'day' | 'month' | 'year';

export const DASHBOARD_PERIODS: { id: DashboardPeriod; label: string }[] = [
    { id: '30d', label: '30 jours' },
    { id: '12m', label: '12 mois' },
    { id: 'all', label: 'Tout' },
];

/** Périodes de la page Audience, plus fines que celles du tableau de bord (24 heures par heure, 7 jours). */
export const AUDIENCE_PERIODS: { id: DashboardPeriod; label: string }[] = [
    { id: '24h', label: '24 heures' },
    { id: '7d', label: '7 jours' },
    ...DASHBOARD_PERIODS,
];

export const DEFAULT_DASHBOARD_PERIOD: DashboardPeriod = '12m';

/** Fenêtre d'une période. Les bornes sont des instants ISO ; `start` est `null` pour « Tout ». */
export interface PeriodWindow {
    period: DashboardPeriod;
    unit: PeriodUnit;
    start: string | null;
    end: string;
    /** Période précédente de même durée, pour l'écart affiché sous les chiffres ; `null` pour « Tout ». */
    previousStart: string | null;
    previousEnd: string | null;
}

/** Point d'une série : clé de regroupement et valeur. */
export interface SeriesPoint {
    key: string;
    value: number;
}

/** Libellé et valeur d'une répartition (barres horizontales). */
export interface RankingItem {
    label: string;
    value: number;
}

/** Total d'une période et celui de la période précédente (`null` si sans objet). */
export interface PeriodTotal {
    value: number;
    previous: number | null;
}

const KEY_LENGTH: Record<PeriodUnit, number> = { hour: 13, day: 10, month: 7, year: 4 };
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Lit la période demandée (paramètre `periode` de l'URL ou de la requête).
 *
 * @param value - Valeur brute.
 * @param allowed - Périodes proposées par la page (celles du tableau de bord par défaut).
 * @param fallback - Période retenue si la valeur est absente ou inconnue.
 * @returns La période.
 */
export function parseDashboardPeriod(
    value: string | null | undefined,
    allowed: readonly { id: DashboardPeriod }[] = DASHBOARD_PERIODS,
    fallback: DashboardPeriod = DEFAULT_DASHBOARD_PERIOD,
): DashboardPeriod {
    return allowed.some(({ id }) => id === value) ? (value as DashboardPeriod) : fallback;
}

/**
 * Calcule la fenêtre d'une période.
 *
 * - `24h` : les 24 dernières heures, l'heure en cours comprise, par heure.
 * - `7d` et `30d` : les 7 ou 30 derniers jours, aujourd'hui compris, par jour.
 * - `12m` : les 12 derniers mois, le mois en cours compris, par mois.
 * - `all` : tout l'historique, par année.
 *
 * @param period - Période choisie.
 * @param now - Date courante.
 * @returns La fenêtre et celle de la période précédente.
 */
export function resolvePeriodWindow(period: DashboardPeriod, now: Date): PeriodWindow {
    const end = now.toISOString();
    if (period === 'all') {
        return { period, unit: 'year', start: null, end, previousStart: null, previousEnd: null };
    }
    if (period === '24h' || period === '7d' || period === '30d') {
        const [unit, stepMs, count]: [PeriodUnit, number, number] =
            period === '24h' ? ['hour', HOUR_MS, 24] : ['day', DAY_MS, period === '7d' ? 7 : 30];
        const startMs = Math.floor(now.getTime() / stepMs) * stepMs - (count - 1) * stepMs;
        return {
            period,
            unit,
            start: new Date(startMs).toISOString(),
            end,
            previousStart: new Date(startMs - count * stepMs).toISOString(),
            previousEnd: new Date(startMs).toISOString(),
        };
    }
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1);
    return {
        period,
        unit: 'month',
        start: new Date(start).toISOString(),
        end,
        previousStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 23, 1)).toISOString(),
        previousEnd: new Date(start).toISOString(),
    };
}

/**
 * Clé de regroupement d'une date (ISO ou `AAAA-MM-JJ`).
 *
 * @param date - Date de la source.
 * @param unit - Pas des barres.
 * @returns `AAAA-MM-JJTHH`, `AAAA-MM-JJ`, `AAAA-MM` ou `AAAA`.
 */
export function toBucketKey(date: string, unit: PeriodUnit): string {
    // POURQUOI : Umami écrit « 2026-12-14 08:00:00 » (espace), les clés d'heure suivent l'ISO (« T »).
    return date.replace(' ', 'T').slice(0, KEY_LENGTH[unit]);
}

/**
 * Indique si une date tombe dans la période, jour de début et jour de fin inclus.
 *
 * POURQUOI comparer les jours en chaînes : les sources mêlent `AAAA-MM-JJ` et ISO complet ; sur les dix premiers
 * caractères, l'ordre lexicographique est l'ordre chronologique.
 *
 * @param date - Date de la source.
 * @param start - Début (inclus), `null` pour aucun.
 * @param end - Fin (incluse).
 * @returns `true` si la date est dans la fenêtre.
 */
export function isWithin(date: string, start: string | null, end: string): boolean {
    const day = date.slice(0, 10);
    if (day.length < 10) return false;
    if (start && day < start.slice(0, 10)) return false;
    return day <= end.slice(0, 10);
}

/**
 * Indique si une date tombe dans la période précédente (début inclus, fin exclue).
 *
 * @param date - Date de la source.
 * @param window - Fenêtre courante.
 * @returns `true` si la date appartient à la période précédente.
 */
export function isWithinPrevious(date: string, window: PeriodWindow): boolean {
    if (!date || !window.previousStart || !window.previousEnd) return false;
    const day = date.slice(0, 10);
    return day >= window.previousStart.slice(0, 10) && day < window.previousEnd.slice(0, 10);
}

function nextKey(key: string, unit: PeriodUnit): string {
    if (unit === 'year') return String(Number(key) + 1);
    if (unit === 'month') {
        const [year, month] = key.split('-').map(Number);
        return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
    }
    if (unit === 'hour') return new Date(Date.parse(`${key}:00:00Z`) + HOUR_MS).toISOString().slice(0, 13);
    return new Date(Date.parse(`${key}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/**
 * Liste les clés de toutes les barres de la fenêtre, y compris les vides.
 *
 * @param window - Fenêtre.
 * @param firstDate - Pour « Tout » : date la plus ancienne des données (sans elle, seule l'année en cours).
 * @returns Les clés dans l'ordre chronologique.
 */
export function listBucketKeys(window: PeriodWindow, firstDate?: string | null): string[] {
    const last = toBucketKey(window.end, window.unit);
    const first = window.start
        ? toBucketKey(window.start, window.unit)
        : toBucketKey(firstDate || window.end, window.unit);
    const keys: string[] = [];
    // POURQUOI la borne : une date aberrante (an 1900 dans un CSV) ne doit pas produire des milliers de barres.
    for (let key = first <= last ? first : last; key <= last && keys.length < 400; key = nextKey(key, window.unit)) {
        keys.push(key);
    }
    return keys;
}

/**
 * Regroupe des valeurs datées en série complète sur la fenêtre (barres vides comprises).
 *
 * @param entries - Dates et valeurs (1 par entrée pour compter).
 * @param window - Fenêtre.
 * @returns La série, dans l'ordre chronologique.
 */
export function buildSeries(entries: readonly { date: string; value: number }[], window: PeriodWindow): SeriesPoint[] {
    const inside = entries.filter((entry) => isWithin(entry.date, window.start, window.end));
    const firstDate = inside.reduce<string | null>(
        (oldest, entry) => (oldest === null || entry.date < oldest ? entry.date : oldest),
        null,
    );
    const totals = new Map(listBucketKeys(window, firstDate).map((key) => [key, 0]));
    for (const entry of inside) {
        const key = toBucketKey(entry.date, window.unit);
        if (totals.has(key)) totals.set(key, (totals.get(key) ?? 0) + entry.value);
    }
    return [...totals.entries()].map(([key, value]) => ({ key, value }));
}

/**
 * Somme des valeurs de la période et de la période précédente.
 *
 * @param entries - Dates et valeurs.
 * @param window - Fenêtre.
 * @returns Le total et celui de la période précédente (`null` pour « Tout »).
 */
export function sumPeriod(entries: readonly { date: string; value: number }[], window: PeriodWindow): PeriodTotal {
    const sum = (filter: (date: string) => boolean) =>
        entries.reduce((total, entry) => (filter(entry.date) ? total + entry.value : total), 0);
    return {
        value: sum((date) => isWithin(date, window.start, window.end)),
        previous: window.previousStart ? sum((date) => isWithinPrevious(date, window)) : null,
    };
}
