import { describe, expect, it } from 'vitest';
import {
    AUDIENCE_PERIODS,
    buildSeries,
    isWithin,
    isWithinPrevious,
    listBucketKeys,
    parseDashboardPeriod,
    resolvePeriodWindow,
    sumPeriod,
    toBucketKey,
} from './dashboard-period';

const NOW = new Date('2026-12-10T12:00:00Z');

describe('parseDashboardPeriod', () => {
    it('accepte les trois périodes et retombe sur 12 mois sinon', () => {
        expect(parseDashboardPeriod('30d')).toBe('30d');
        expect(parseDashboardPeriod('all')).toBe('all');
        expect(parseDashboardPeriod('12m')).toBe('12m');
        expect(parseDashboardPeriod('7d')).toBe('12m');
        expect(parseDashboardPeriod(null)).toBe('12m');
    });

    it('accepte les périodes de la page Audience quand elle les propose', () => {
        expect(parseDashboardPeriod('7d', AUDIENCE_PERIODS, '30d')).toBe('7d');
        expect(parseDashboardPeriod('24h', AUDIENCE_PERIODS, '30d')).toBe('24h');
        expect(parseDashboardPeriod('3j', AUDIENCE_PERIODS, '30d')).toBe('30d');
    });
});

describe('resolvePeriodWindow', () => {
    it('30 jours : par jour, aujourd’hui compris, et les 30 jours d’avant', () => {
        const window = resolvePeriodWindow('30d', NOW);
        expect(window.unit).toBe('day');
        expect(window.start).toBe('2026-11-11T00:00:00.000Z');
        expect(window.previousStart).toBe('2026-10-12T00:00:00.000Z');
        expect(window.previousEnd).toBe(window.start);
        expect(listBucketKeys(window)).toHaveLength(30);
    });

    it('24 heures : par heure, l’heure en cours comprise', () => {
        const window = resolvePeriodWindow('24h', new Date('2026-12-10T12:34:00Z'));
        expect(window.unit).toBe('hour');
        expect(window.start).toBe('2026-12-09T13:00:00.000Z');
        expect(window.previousStart).toBe('2026-12-08T13:00:00.000Z');
        const keys = listBucketKeys(window);
        expect(keys).toHaveLength(24);
        expect([keys[0], keys.at(-1)]).toEqual(['2026-12-09T13', '2026-12-10T12']);
        // POURQUOI : Umami écrit les heures avec une espace.
        expect(buildSeries([{ date: '2026-12-10 12:00:00', value: 3 }], window).at(-1)).toEqual({
            key: '2026-12-10T12',
            value: 3,
        });
    });

    it('7 jours : par jour, aujourd’hui compris', () => {
        const window = resolvePeriodWindow('7d', NOW);
        expect(window.start).toBe('2026-12-04T00:00:00.000Z');
        expect(window.previousStart).toBe('2026-11-27T00:00:00.000Z');
        expect(listBucketKeys(window)).toHaveLength(7);
    });

    it('12 mois : par mois, le mois en cours compris', () => {
        const window = resolvePeriodWindow('12m', NOW);
        expect(window.unit).toBe('month');
        expect(window.start).toBe('2026-01-01T00:00:00.000Z');
        expect(window.previousStart).toBe('2025-01-01T00:00:00.000Z');
        expect(listBucketKeys(window)).toEqual([
            '2026-01',
            '2026-02',
            '2026-03',
            '2026-04',
            '2026-05',
            '2026-06',
            '2026-07',
            '2026-08',
            '2026-09',
            '2026-10',
            '2026-11',
            '2026-12',
        ]);
    });

    it('tout : par année depuis la donnée la plus ancienne, sans comparaison', () => {
        const window = resolvePeriodWindow('all', NOW);
        expect(window).toMatchObject({ unit: 'year', start: null, previousStart: null });
        expect(listBucketKeys(window, '2023-05-01')).toEqual(['2023', '2024', '2025', '2026']);
        expect(listBucketKeys(window)).toEqual(['2026']);
    });

    it('borne le nombre de barres face à une date aberrante', () => {
        expect(listBucketKeys(resolvePeriodWindow('all', NOW), '1200-01-01').length).toBeLessThanOrEqual(400);
    });
});

describe('dates', () => {
    it('regroupe par jour, mois ou année', () => {
        expect(toBucketKey('2026-03-04T10:00:00Z', 'day')).toBe('2026-03-04');
        expect(toBucketKey('2026-03-04 10:00:00', 'month')).toBe('2026-03');
        expect(toBucketKey('2026-03-04', 'year')).toBe('2026');
    });

    it('inclut les jours de début et de fin et rejette une date vide', () => {
        expect(isWithin('2026-01-01', '2026-01-01T00:00:00Z', '2026-12-10T12:00:00Z')).toBe(true);
        expect(isWithin('2026-12-10T23:00:00Z', '2026-01-01T00:00:00Z', '2026-12-10T12:00:00Z')).toBe(true);
        expect(isWithin('2025-12-31', '2026-01-01T00:00:00Z', '2026-12-10T12:00:00Z')).toBe(false);
        expect(isWithin('', null, '2026-12-10T12:00:00Z')).toBe(false);
        expect(isWithin('2026', null, '2026-12-10T12:00:00Z')).toBe(false);
    });

    it('situe la période précédente, fin exclue', () => {
        const window = resolvePeriodWindow('12m', NOW);
        expect(isWithinPrevious('2025-06-01', window)).toBe(true);
        expect(isWithinPrevious('2026-01-01', window)).toBe(false);
        expect(isWithinPrevious('2025-06-01', resolvePeriodWindow('all', NOW))).toBe(false);
    });
});

describe('séries et totaux', () => {
    const entries = [
        { date: '2025-06-15', value: 5 },
        { date: '2026-02-01', value: 2 },
        { date: '2026-02-20T08:00:00Z', value: 3 },
        { date: '2026-12-01', value: 1 },
    ];

    it('remplit les barres vides et ignore ce qui sort de la fenêtre', () => {
        const series = buildSeries(entries, resolvePeriodWindow('12m', NOW));
        expect(series).toHaveLength(12);
        expect(series.find((point) => point.key === '2026-02')?.value).toBe(5);
        expect(series.find((point) => point.key === '2026-03')?.value).toBe(0);
        expect(series.reduce((total, point) => total + point.value, 0)).toBe(6);
    });

    it('part de la donnée la plus ancienne pour « Tout »', () => {
        expect(buildSeries(entries, resolvePeriodWindow('all', NOW))).toEqual([
            { key: '2025', value: 5 },
            { key: '2026', value: 6 },
        ]);
    });

    it('totalise la période et la précédente', () => {
        expect(sumPeriod(entries, resolvePeriodWindow('12m', NOW))).toEqual({ value: 6, previous: 5 });
        expect(sumPeriod(entries, resolvePeriodWindow('all', NOW))).toEqual({ value: 11, previous: null });
    });
});
