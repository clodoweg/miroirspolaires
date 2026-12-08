// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
    formatDate,
    formatDateTime,
    formatDecimal,
    formatEuros,
    formatInteger,
    formatMonth,
    formatRelative,
    pluralize,
} from './formats';

// POURQUOI : Intl sépare les milliers et précède « € » d'espaces insécables ; on les normalise pour comparer.
const plain = (text: string) => text.replace(/[\u202F\u00A0]/g, ' ');

describe('formats de l’admin', () => {
    it('sépare les milliers et écrit les montants en euros à partir des centimes', () => {
        expect(plain(formatInteger(12345))).toBe('12 345');
        expect(plain(formatEuros(2490))).toBe('24,90 €');
    });

    it('écrit les décimales à précision fixe, à la française', () => {
        expect(plain(formatDecimal(1234.5678, 2))).toBe('1 234,57');
        expect(formatDecimal(0.5, 0)).toBe('1');
        expect(formatDecimal(0.00012, 4)).toBe('0,0001');
        expect(formatDecimal(3, 9)).toBe('3,000000');
        expect(formatDecimal(Number.NaN, 2)).toBe('–');
    });

    it('affiche les dates à l’heure de Paris et ignore les dates invalides', () => {
        expect(formatDateTime('2026-12-03T13:05:00Z')).toBe('03/12/2026 14:05');
        expect(plain(formatDate('2026-12-03T13:05:00Z'))).toBe('3 déc. 2026');
        expect(formatDateTime('pas une date')).toBe('');
        expect(formatDate('')).toBe('');
    });

    it('écrit un mois en toutes lettres', () => {
        expect(formatMonth('2026-12')).toBe('décembre 2026');
        expect(formatMonth('2026-12-15')).toBe('décembre 2026');
        expect(formatMonth('??')).toBe('??');
    });

    it('écrit une date relative dans l’unité la plus parlante', () => {
        const now = new Date('2026-12-08T12:00:00Z');
        expect(formatRelative('2026-12-08T11:59:30Z', now)).toBe('il y a 30 secondes');
        expect(formatRelative('2026-12-08T09:00:00Z', now)).toBe('il y a 3 heures');
        expect(formatRelative('2026-12-07T12:00:00Z', now)).toBe('hier');
        expect(formatRelative('2026-12-10T12:00:00Z', now)).toBe('après-demain');
        expect(formatRelative('2025-12-08T12:00:00Z', now)).toBe('l’année dernière');
        expect(formatRelative('nope', now)).toBe('');
    });

    it('accorde le nom avec le nombre', () => {
        expect(pluralize(1, 'exemplaire')).toBe('1 exemplaire');
        expect(pluralize(0, 'exemplaire')).toBe('0 exemplaire');
        expect(pluralize(3, 'personne')).toBe('3 personnes');
        expect(pluralize(2, 'travail', 'travaux')).toBe('2 travaux');
    });
});
