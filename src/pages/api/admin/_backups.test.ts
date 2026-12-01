// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    loadBackupStatus: vi.fn(),
    requireAdmin: vi.fn((): Response | null => null),
}));
vi.mock('@/lib/admin/backups', () => ({ loadBackupStatus: mocks.loadBackupStatus }));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: mocks.requireAdmin,
}));

import { GET } from './backups';

const call = () => GET({ locals: {} } as Parameters<typeof GET>[0]);

afterEach(() => vi.clearAllMocks());

describe('GET /api/admin/backups', () => {
    it('renvoie l’état sans cache', async () => {
        mocks.loadBackupStatus.mockResolvedValue({ configured: false, missingVariables: ['R2_BACKUP_BUCKET_NAME'] });
        const response = await call();
        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({ configured: false, missingVariables: ['R2_BACKUP_BUCKET_NAME'] });
    });

    it('répond 502 si R2 refuse', async () => {
        mocks.loadBackupStatus.mockRejectedValue(new Error('Access Denied'));
        const response = await call();
        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({ error: 'Access Denied' });
    });

    it('applique la garde admin', async () => {
        mocks.requireAdmin.mockReturnValueOnce(new Response('Not Found', { status: 404 }));
        expect((await call()).status).toBe(404);
        expect(mocks.loadBackupStatus).not.toHaveBeenCalled();
    });
});
