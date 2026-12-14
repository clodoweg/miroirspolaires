import { describe, expect, it } from 'vitest';
import {
    backupTone,
    describeComparison,
    describeDelta,
    DOMAIN_COLORS,
    formatBucketLabel,
    formatBucketTick,
    scoreTone,
    vitalTone,
} from './chart-format';

describe('formatBucketTick et formatBucketLabel', () => {
    it('écrit un jour, un mois ou une année', () => {
        expect(formatBucketTick('2026-11-05', 'day')).toBe('5 nov.');
        expect(formatBucketTick('2026-01', 'month')).toBe('janv.');
        expect(formatBucketTick('2024', 'year')).toBe('2024');
        expect(formatBucketLabel('2026-11-05', 'day')).toBe('5 novembre 2026');
        expect(formatBucketLabel('2026-01', 'month')).toBe('janvier 2026');
        expect(formatBucketLabel('2024', 'year')).toBe('2024');
        expect(formatBucketTick('2026-12-10T08', 'hour')).toBe('08:00');
        expect(formatBucketLabel('2026-12-10T08', 'hour')).toBe('10 décembre à 08:00 UTC');
    });

    it('rend la clé telle quelle si elle ne se lit pas', () => {
        expect(formatBucketTick('n/a', 'day')).toBe('n/a');
        expect(formatBucketLabel('n/a', 'month')).toBe('n/a');
    });
});

describe('describeDelta', () => {
    it('donne l’écart relatif signé', () => {
        expect(describeDelta({ value: 150, previous: 100 })).toEqual({ text: '+50 %', direction: 'up' });
        expect(describeDelta({ value: 75, previous: 100 })).toEqual({ text: '−25 %', direction: 'down' });
        expect(describeDelta({ value: 100, previous: 100 })).toEqual({ text: '=', direction: 'flat' });
    });

    it('signale une nouveauté et se tait sans comparaison', () => {
        expect(describeDelta({ value: 3, previous: 0 })).toEqual({ text: 'nouveau', direction: 'up' });
        expect(describeDelta({ value: 0, previous: 0 })).toBeNull();
        expect(describeDelta({ value: 3, previous: null })).toBeNull();
        expect(describeDelta({ value: null, previous: 3 })).toBeNull();
    });
});

describe('seuils et tons', () => {
    it('suit les seuils des Core Web Vitals', () => {
        expect(vitalTone('lcp', 2400)).toBe('success');
        expect(vitalTone('lcp', 3000)).toBe('warning');
        expect(vitalTone('lcp', 5000)).toBe('danger');
        expect(vitalTone('cls', 0.05)).toBe('success');
        expect(vitalTone('tbt', 700)).toBe('danger');
    });

    it('suit les seuils de Lighthouse', () => {
        expect(scoreTone(95)).toBe('success');
        expect(scoreTone(60)).toBe('warning');
        expect(scoreTone(10)).toBe('danger');
    });

    it('juge l’âge des sauvegardes', () => {
        expect(backupTone(null, true)).toBe('danger');
        expect(backupTone(5, false)).toBe('success');
        expect(backupTone(60, true)).not.toBe('success');
    });

    it('nomme la période de comparaison', () => {
        expect(describeComparison('day')).toBe('vs 30 jours précédents');
        expect(describeComparison('month')).toBe('vs 12 mois précédents');
    });
});

describe('DOMAIN_COLORS', () => {
    it('relie chaque domaine teinté à son token, et le système au texte atténué', () => {
        for (const [domain, color] of Object.entries(DOMAIN_COLORS)) {
            if (domain === 'system') continue;
            expect(color.fill).toBe(`bg-mp-domain-${domain}`);
            expect(color.css).toBe(`var(--color-mp-domain-${domain})`);
        }
        expect(DOMAIN_COLORS.system.fill).toBe('bg-mp-text-muted');
    });
});
