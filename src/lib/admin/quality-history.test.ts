import { createClient } from '@libsql/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listQualityHistory, recordLighthouseAudit, recordSeoAudit, type QualityDatabase } from './quality-history';

function memoryDatabase(): QualityDatabase {
    return createClient({ url: ':memory:' }) as unknown as QualityDatabase;
}

const SCORES = { performance: 94, accessibility: 95, bestPractices: 99, seo: 100 };

afterEach(() => vi.restoreAllMocks());

describe('historique de qualité', () => {
    it('n’enregistre un rapport Lighthouse qu’une fois', async () => {
        const database = memoryDatabase();
        await recordLighthouseAudit({ auditedAt: '2026-11-02T21:36:35.364Z', scores: SCORES }, database);
        await recordLighthouseAudit({ auditedAt: '2026-11-02T21:36:35.364Z', scores: SCORES }, database);
        expect(await listQualityHistory(null, database)).toEqual([
            { source: 'lighthouse', recordedAt: '2026-11-02T21:36:35.364Z', ...SCORES },
        ]);
    });

    it('garde un score SEO par jour, le dernier du jour', async () => {
        const database = memoryDatabase();
        await recordSeoAudit(80, new Date('2026-12-09T08:00:00Z'), database);
        await recordSeoAudit(90, new Date('2026-12-10T08:00:00Z'), database);
        await recordSeoAudit(92, new Date('2026-12-10T18:00:00Z'), database);
        const history = await listQualityHistory(null, database);
        expect(history.map((entry) => [entry.recordedAt.slice(0, 10), entry.seo, entry.performance])).toEqual([
            ['2026-12-09', 80, null],
            ['2026-12-10', 92, null],
        ]);
    });

    it('filtre depuis une date, les plus anciens d’abord', async () => {
        const database = memoryDatabase();
        await recordSeoAudit(70, new Date('2026-01-15T08:00:00Z'), database);
        await recordLighthouseAudit({ auditedAt: '2026-06-01T00:00:00.000Z', scores: SCORES }, database);
        await recordSeoAudit(75, new Date('2026-03-15T08:00:00Z'), database);
        const history = await listQualityHistory('2026-02-01T00:00:00.000Z', database);
        expect(history.map((entry) => entry.source)).toEqual(['seo', 'lighthouse']);
    });

    it('n’échoue jamais à l’enregistrement', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const broken: QualityDatabase = { execute: vi.fn(async () => Promise.reject(new Error('refus'))) };
        await expect(recordSeoAudit(50, new Date(), broken)).resolves.toBeUndefined();
        await expect(
            recordLighthouseAudit({ auditedAt: '2026-01-01T00:00:00Z', scores: SCORES }, broken),
        ).resolves.toBeUndefined();
        expect(error).toHaveBeenCalledTimes(2);
    });
});
