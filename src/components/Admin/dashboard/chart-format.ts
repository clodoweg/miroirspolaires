/**
 * Mise en forme des graphiques du tableau de bord : libellés des barres, écarts avec la période précédente,
 * couleurs de domaine et seuils des Core Web Vitals.
 *
 * Responsabilité : la logique pure partagée par les cartes (`DashboardCards.tsx`) et les graphiques
 * (`charts.tsx`), testable sans rendu.
 */
import type { DashboardPeriod, PeriodUnit } from '@/lib/admin/dashboard-period';
import type { StatusTone } from '../ui/StatusBadge';

/** Domaines des cartes. Chaque domaine garde la même teinte partout (icône, séries). */
export type DashboardDomain = 'shop' | 'astro' | 'blog' | 'voyages' | 'audience' | 'newsletter' | 'system';

/**
 * Couleur d'un domaine : classe de fond (pastille, barre HTML) et valeur CSS (SVG de Recharts).
 *
 * POURQUOI « système » sans teinte : ses chiffres sont des états (sauvegarde récente ou non), portés par les
 * couleurs d'état ; une teinte de domaine s'y confondrait.
 */
export const DOMAIN_COLORS: Record<DashboardDomain, { fill: string; css: string }> = {
    shop: { fill: 'bg-mp-domain-shop', css: 'var(--color-mp-domain-shop)' },
    astro: { fill: 'bg-mp-domain-astro', css: 'var(--color-mp-domain-astro)' },
    blog: { fill: 'bg-mp-domain-blog', css: 'var(--color-mp-domain-blog)' },
    voyages: { fill: 'bg-mp-domain-voyages', css: 'var(--color-mp-domain-voyages)' },
    audience: { fill: 'bg-mp-domain-audience', css: 'var(--color-mp-domain-audience)' },
    newsletter: { fill: 'bg-mp-domain-newsletter', css: 'var(--color-mp-domain-newsletter)' },
    system: { fill: 'bg-mp-text-muted', css: 'var(--color-mp-text-muted)' },
};

/**
 * Teintes des graphiques d'audience (carte du tableau de bord et page Statistiques), pour ne pas tout peindre en rose.
 *
 * POURQUOI les teintes de domaine : déjà validées pour le daltonisme dans les deux thèmes ; elles servent ici de
 * palette par sujet (les pages vues et les pages partagent le violet).
 */
export const AUDIENCE_COLORS = {
    visitors: 'audience',
    pageviews: 'blog',
    pages: 'blog',
    sources: 'voyages',
    lieux: 'shop',
    technique: 'astro',
    evenements: 'newsletter',
} as const satisfies Record<string, DashboardDomain>;

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' });
const longMonthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const hourFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const longHourFormat = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
});
const longDayFormat = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
});

function formatHourKey(key: string, format: Intl.DateTimeFormat): string {
    const date = new Date(`${key}:00:00Z`);
    return Number.isNaN(date.getTime()) ? key : format.format(date);
}

/**
 * Libellé court d'une barre (axe horizontal).
 *
 * @param key - Clé `AAAA-MM-JJTHH`, `AAAA-MM-JJ`, `AAAA-MM` ou `AAAA`.
 * @param unit - Pas des barres.
 * @returns « 08:00 » (UTC), « 11 nov. », « janv. » ou « 2026 ».
 */
export function formatBucketTick(key: string, unit: PeriodUnit): string {
    if (unit === 'year') return key;
    if (unit === 'hour') return formatHourKey(key, hourFormat);
    const date = new Date(`${unit === 'month' ? `${key}-01` : key}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return key;
    return unit === 'month' ? monthFormat.format(date) : dayFormat.format(date);
}

/**
 * Libellé complet d'une barre (infobulle, tableau des données).
 *
 * @param key - Clé de la barre.
 * @param unit - Pas des barres.
 * @returns « 14 décembre à 08:00 » (UTC), « 11 novembre 2026 », « novembre 2026 » ou « 2026 ».
 */
export function formatBucketLabel(key: string, unit: PeriodUnit): string {
    if (unit === 'year') return key;
    if (unit === 'hour') return `${formatHourKey(key, longHourFormat)} UTC`;
    const date = new Date(`${unit === 'month' ? `${key}-01` : key}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return key;
    return unit === 'month' ? longMonthFormat.format(date) : longDayFormat.format(date);
}

/** Écart d'un total avec la période précédente, prêt à afficher. */
export interface DeltaDisplay {
    /** « +12 % », « −5 % », « = » ou « nouveau ». */
    text: string;
    direction: 'up' | 'down' | 'flat';
}

const percentFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });

/**
 * Écart relatif avec la période précédente.
 *
 * @param total - Total de la période et de la précédente.
 * @returns L'écart, ou `null` sans période précédente (« Tout ») ou sans rien des deux côtés.
 */
export function describeDelta(total: { value: number | null; previous: number | null }): DeltaDisplay | null {
    const { value, previous } = total;
    if (value === null || previous === null) return null;
    if (previous === 0) return value === 0 ? null : { text: 'nouveau', direction: 'up' };
    const change = (value - previous) / Math.abs(previous);
    if (Math.abs(change) < 0.005) return { text: '=', direction: 'flat' };
    return {
        text: `${percentFormat.format(Math.round(change * 100)).replace('-', '−')} %`,
        direction: change > 0 ? 'up' : 'down',
    };
}

/**
 * Libellé de la comparaison selon la période.
 *
 * @param unit - Pas des barres (suffit pour les périodes du tableau de bord).
 * @param period - Période, pour distinguer 7 et 30 jours (page Audience).
 * @returns « vs 30 jours précédents »…
 */
export function describeComparison(unit: PeriodUnit, period?: DashboardPeriod): string {
    if (unit === 'hour') return 'vs 24 heures précédentes';
    if (unit === 'day') return period === '7d' ? 'vs 7 jours précédents' : 'vs 30 jours précédents';
    return 'vs 12 mois précédents';
}

/**
 * Seuils des Core Web Vitals (Google) : bon, à améliorer, mauvais.
 *
 * @param metric - Mesure.
 * @param value - Valeur (millisecondes pour LCP et TBT).
 * @returns Le ton de la pastille.
 */
export function vitalTone(metric: 'lcp' | 'cls' | 'tbt', value: number): StatusTone {
    const [good, poor] = { lcp: [2500, 4000], cls: [0.1, 0.25], tbt: [200, 600] }[metric];
    if (value <= good) return 'success';
    if (value <= poor) return 'warning';
    return 'danger';
}

/**
 * Ton d'un score Lighthouse ou SEO (0 à 100), aux seuils de Lighthouse.
 *
 * @param score - Score.
 * @returns Le ton de la pastille.
 */
export function scoreTone(score: number): StatusTone {
    if (score >= 90) return 'success';
    if (score >= 50) return 'warning';
    return 'danger';
}

/**
 * Ton de l'âge de la dernière sauvegarde.
 *
 * @param ageHours - Âge en heures, `null` sans sauvegarde.
 * @param isStale - Verdict de `summarizeBackups` (au-delà du délai prévu).
 * @returns Le ton de la pastille.
 */
export function backupTone(ageHours: number | null, isStale: boolean): StatusTone {
    if (ageHours === null) return 'danger';
    if (!isStale) return 'success';
    return ageHours > 24 * 30 ? 'danger' : 'warning';
}
