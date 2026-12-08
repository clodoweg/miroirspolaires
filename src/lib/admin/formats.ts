/**
 * Formats français de l'admin : nombres entiers et décimaux, montants, dates absolues et relatives, mois.
 *
 * Responsabilité : une seule façon d'afficher un chiffre ou une date dans toutes les pages de l'admin (fuseau
 * Europe/Paris). Sans dépendance serveur : importable par les îlots React.
 */

const TIME_ZONE = 'Europe/Paris';

const integerFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const euroFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const dateTimeFormat = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
});
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: TIME_ZONE });
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const relativeFormat = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });

/**
 * Nombre entier avec séparateur de milliers (« 12 345 »).
 *
 * @param value - Nombre à afficher.
 * @returns Le nombre formaté.
 */
export function formatInteger(value: number): string {
    return integerFormat.format(value);
}

const decimalFormats = new Map<number, Intl.NumberFormat>();

/**
 * Nombre décimal à précision fixe (« 1 234,57 »), pour les mesures (distances, magnitudes, excentricités).
 *
 * @param value - Nombre à afficher.
 * @param digits - Nombre de décimales (0 à 6).
 * @returns Le nombre formaté, ou « – » s'il n'est pas fini.
 */
export function formatDecimal(value: number, digits: number): string {
    if (!Number.isFinite(value)) return '–';
    const precision = Math.min(6, Math.max(0, Math.round(digits)));
    let format = decimalFormats.get(precision);
    if (!format) {
        format = new Intl.NumberFormat('fr-FR', {
            minimumFractionDigits: precision,
            maximumFractionDigits: precision,
        });
        decimalFormats.set(precision, format);
    }
    return format.format(value);
}

/**
 * Montant en euros à partir de centimes (« 24,90 € »).
 *
 * @param cents - Montant en centimes (unité de Stripe).
 * @returns Le montant formaté.
 */
export function formatEuros(cents: number): string {
    return euroFormat.format(cents / 100);
}

/**
 * Date et heure courtes (« 03/12/2026 14:05 »).
 *
 * @param iso - Date ISO 8601.
 * @returns La date formatée, ou une chaîne vide si elle est invalide.
 */
export function formatDateTime(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : dateTimeFormat.format(date);
}

/**
 * Date seule (« 3 déc. 2026 »).
 *
 * @param iso - Date ISO 8601.
 * @returns La date formatée, ou une chaîne vide si elle est invalide.
 */
export function formatDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

/**
 * Mois en toutes lettres (« décembre 2026 »).
 *
 * @param month - Mois `AAAA-MM` (ou date `AAAA-MM-JJ`, dont seul le mois compte).
 * @returns Le mois formaté, ou la valeur reçue si elle est illisible.
 */
export function formatMonth(month: string): string {
    const date = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? month : monthFormat.format(date);
}

const RELATIVE_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 30],
    ['month', 12],
    ['year', Number.POSITIVE_INFINITY],
];

/**
 * Date relative (« il y a 3 heures », « hier », « dans 2 jours »), à afficher avec la date absolue en infobulle.
 *
 * @param iso - Date ISO 8601.
 * @param now - Instant de référence (par défaut maintenant ; paramètre pour les tests).
 * @returns La durée relative, ou une chaîne vide si la date est invalide.
 */
export function formatRelative(iso: string, now: Date = new Date()): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    let value = (date.getTime() - now.getTime()) / 1000;
    for (const [unit, size] of RELATIVE_STEPS) {
        if (Math.abs(value) < size) return relativeFormat.format(Math.round(value), unit);
        value /= size;
    }
    return '';
}

/**
 * Accorde un nom avec un nombre (« 1 exemplaire », « 3 exemplaires »).
 *
 * @param count - Nombre.
 * @param singular - Forme au singulier.
 * @param plural - Forme au pluriel (par défaut le singulier suivi de « s »).
 * @returns Le nombre formaté suivi du nom accordé.
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
    return `${formatInteger(count)} ${Math.abs(count) >= 2 ? plural : singular}`;
}
