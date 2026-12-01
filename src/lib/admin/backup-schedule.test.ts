import { describe, expect, it } from 'vitest';
import { BACKUP_MAX_AGE_HOURS, chooseAutoBackupKind, parseBackupKey, summarizeBackups } from './backup-schedule.mjs';

const daily = (stamp: string) => `turso/daily/${stamp}.db.gz`;
const monthly = (stamp: string) => `turso/monthly/${stamp}.db.gz`;

describe('parseBackupKey', () => {
    it('lit le type et la date en UTC', () => {
        expect(parseBackupKey(daily('2026-11-30T142501Z'))).toEqual({
            key: daily('2026-11-30T142501Z'),
            kind: 'daily',
            createdAt: new Date('2026-11-30T14:25:01Z'),
        });
        expect(parseBackupKey('turso/manual/2026-11-30T142501Z.db.gz')?.kind).toBe('manual');
    });

    it('ignore les clés hors format', () => {
        for (const key of ['turso/daily/x.db.gz', 'turso/other/2026-11-30T142501Z.db.gz', 'web/a.jpg']) {
            expect(parseBackupKey(key)).toBeNull();
        }
    });
});

describe('chooseAutoBackupKind', () => {
    const now = new Date('2026-12-01T15:17:00Z');

    it('rattrape la sauvegarde complète absente du mois, même un autre jour que le 1er', () => {
        expect(chooseAutoBackupKind([], now)).toBe('monthly');
        expect(chooseAutoBackupKind([daily('2026-12-01T034100Z'), monthly('2026-11-01T041300Z')], now)).toBe('monthly');
        expect(chooseAutoBackupKind([monthly('2026-11-15T100000Z')], new Date('2026-11-20T03:41:00Z'))).toBe('daily');
    });

    it('fait la quotidienne s’il n’y a rien du jour', () => {
        expect(
            chooseAutoBackupKind(
                [monthly('2026-12-01T040000Z'), daily('2026-11-30T034100Z')],
                new Date('2026-12-02T03:41:00Z'),
            ),
        ).toBe('daily');
    });

    it('ne fait rien si le jour est déjà couvert, par une quotidienne ou la complète', () => {
        expect(chooseAutoBackupKind([monthly('2026-12-01T040000Z')], now)).toBeNull();
        expect(
            chooseAutoBackupKind(
                [monthly('2026-12-01T040000Z'), daily('2026-12-02T034100Z')],
                new Date('2026-12-02T15:17:00Z'),
            ),
        ).toBeNull();
    });

    it('ne compte pas une sauvegarde manuelle partielle comme sauvegarde du jour', () => {
        expect(
            chooseAutoBackupKind(
                [monthly('2026-12-01T040000Z'), 'turso/manual/2026-12-02T100000Z.db.gz'],
                new Date('2026-12-02T15:17:00Z'),
            ),
        ).toBe('daily');
    });
});

describe('summarizeBackups', () => {
    const now = new Date('2026-12-01T13:52:00Z');

    it('trie, repère la dernière sauvegarde et signale le retard et la complète manquante', () => {
        const summary = summarizeBackups(
            [
                { key: daily('2026-11-29T173047Z'), size: 100, totalRows: 82270 },
                { key: daily('2026-11-30T142501Z'), size: 200, totalRows: null },
                { key: 'turso/readme.txt', size: 5, totalRows: null },
            ],
            now,
        );
        expect(summary.backups.map((entry) => entry.createdAt)).toEqual([
            '2026-11-30T14:25:01.000Z',
            '2026-11-29T17:30:47.000Z',
        ]);
        expect(summary.latest?.key).toBe(daily('2026-11-30T142501Z'));
        expect(summary.latestAgeHours).toBeCloseTo(23.45, 1);
        expect(summary.isStale).toBe(false);
        expect(summary.latestMonthly).toBeNull();
        expect(summary.isMonthlyMissing).toBe(true);
        expect(summary.totalBytes).toBe(300);
    });

    it('signale un bucket vide ou une sauvegarde trop ancienne', () => {
        expect(summarizeBackups([], now)).toMatchObject({ latest: null, latestAgeHours: null, isStale: true });
        const old = summarizeBackups([{ key: monthly('2026-11-29T000000Z'), size: 1, totalRows: 1 }], now);
        expect(old.latestAgeHours).toBeGreaterThan(BACKUP_MAX_AGE_HOURS);
        expect(old).toMatchObject({ isStale: true, isMonthlyMissing: true });
    });

    it('accepte la complète du mois en cours', () => {
        const summary = summarizeBackups(
            [{ key: monthly('2026-12-01T135300Z'), size: 1, totalRows: 1 }],
            new Date('2026-12-01T14:30:00Z'),
        );
        expect(summary).toMatchObject({ isStale: false, isMonthlyMissing: false });
        expect(summary.latestMonthly?.kind).toBe('monthly');
    });
});
