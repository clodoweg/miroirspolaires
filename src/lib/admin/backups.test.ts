// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { listBackupObjects, loadBackupStatus, resolveBackupBucket } from './backups';

const ENV = {
    R2_ACCOUNT_ID: 'acc',
    R2_BACKUP_BUCKET_NAME: 'backups',
    R2_BACKUP_ACCESS_KEY_ID: 'backup-key',
    R2_BACKUP_SECRET_ACCESS_KEY: 'backup-secret',
    R2_BUCKET_NAME: 'images',
};

/** Faux client S3 : deux pages de liste, puis un HEAD par objet. */
function fakeClient(metadata: Record<string, Record<string, string> | Error>) {
    const send = vi.fn(async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (command.constructor.name === 'ListObjectsV2Command') {
            expect(command.input.Prefix).toBe('turso/');
            if (!command.input.ContinuationToken) {
                return {
                    Contents: [{ Key: 'turso/daily/2026-11-30T142501Z.db.gz', Size: 5_389_397 }, { Size: 1 }],
                    IsTruncated: true,
                    NextContinuationToken: 'next',
                };
            }
            return { Contents: [{ Key: 'turso/monthly/2026-12-01T135300Z.db.gz', Size: 200_000_000 }] };
        }
        const result = metadata[command.input.Key as string];
        if (result instanceof Error) throw result;
        return { Metadata: result };
    });
    return { client: { send } as never, bucket: 'backups', send };
}

describe('resolveBackupBucket', () => {
    it('préfère le jeton dédié au bucket des sauvegardes', async () => {
        const target = resolveBackupBucket(ENV);
        expect('bucket' in target && target.bucket).toBe('backups');
        const credentials =
            'client' in target
                ? await (
                      target.client as never as { config: { credentials: () => Promise<{ accessKeyId: string }> } }
                  ).config.credentials()
                : null;
        expect(credentials?.accessKeyId).toBe('backup-key');
    });

    it('se rabat sur les clés R2 générales', async () => {
        const target = resolveBackupBucket({
            R2_ACCOUNT_ID: 'acc',
            R2_BACKUP_BUCKET_NAME: 'backups',
            R2_ACCESS_KEY_ID: 'general',
            R2_SECRET_ACCESS_KEY: 'secret',
        });
        const credentials =
            'client' in target
                ? await (
                      target.client as never as { config: { credentials: () => Promise<{ accessKeyId: string }> } }
                  ).config.credentials()
                : null;
        expect(credentials?.accessKeyId).toBe('general');
    });

    it('nomme les variables manquantes', () => {
        expect(resolveBackupBucket({})).toEqual({
            missingVariables: ['R2_ACCOUNT_ID', 'R2_BACKUP_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
        });
    });

    it('refuse le bucket des images', () => {
        expect(resolveBackupBucket({ ...ENV, R2_BACKUP_BUCKET_NAME: 'images' })).toEqual({
            missingVariables: ['R2_BACKUP_BUCKET_NAME'],
        });
    });
});

describe('listBackupObjects', () => {
    it('parcourt toutes les pages et lit le nombre de lignes, sans échouer sur un HEAD raté', async () => {
        const target = fakeClient({
            'turso/daily/2026-11-30T142501Z.db.gz': { 'total-rows': '82277' },
            'turso/monthly/2026-12-01T135300Z.db.gz': new Error('HEAD refusé'),
        });
        expect(await listBackupObjects(target)).toEqual([
            { key: 'turso/daily/2026-11-30T142501Z.db.gz', size: 5_389_397, totalRows: 82277 },
            { key: 'turso/monthly/2026-12-01T135300Z.db.gz', size: 200_000_000, totalRows: null },
        ]);
    });
});

describe('loadBackupStatus', () => {
    it('signale une configuration absente sans appeler R2', async () => {
        expect(await loadBackupStatus({ env: {} })).toMatchObject({ configured: false });
    });

    it('résume le bucket', async () => {
        const target = fakeClient({
            'turso/daily/2026-11-30T142501Z.db.gz': { 'total-rows': '82277' },
            'turso/monthly/2026-12-01T135300Z.db.gz': { 'total-rows': '5481234' },
        });
        const status = await loadBackupStatus({ bucket: target, now: new Date('2026-12-01T14:30:00Z') });
        expect(status).toMatchObject({ configured: true, isStale: false, isMonthlyMissing: false });
        expect(status.latest?.totalRows).toBe(5481234);
        expect(status.backups).toHaveLength(2);
    });
});
