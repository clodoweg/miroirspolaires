// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    database: null as object | null,
    loadDashboardLayout: vi.fn(async (_database: unknown): Promise<unknown> => null),
    saveDashboardLayout: vi.fn(async (_database: unknown, value: unknown) => value),
}));
vi.mock('@/lib/admin/dashboard-layout-store', () => ({
    resolvePreferencesDatabase: async () => mocks.database,
    loadDashboardLayout: mocks.loadDashboardLayout,
    saveDashboardLayout: mocks.saveDashboardLayout,
}));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: () => null,
}));

import { GET, PUT } from './layout';

type Context = Parameters<typeof GET>[0];
const put = (body: string) =>
    PUT({
        locals: {},
        request: new Request('http://x/api/admin/dashboard/layout', { method: 'PUT', body }),
    } as Context);

afterEach(() => {
    mocks.database = null;
    vi.clearAllMocks();
});

describe('/api/admin/dashboard/layout', () => {
    it('répond 503 sans Turso', async () => {
        expect((await GET({ locals: {} } as Context)).status).toBe(503);
        expect((await put('{"layout":{}}')).status).toBe(503);
    });

    it('lit la disposition enregistrée', async () => {
        mocks.database = {};
        mocks.loadDashboardLayout.mockResolvedValueOnce({ columns: [[], []], collapsed: [] });
        const response = await GET({ locals: {} } as Context);
        expect(await response.json()).toEqual({ layout: { columns: [[], []], collapsed: [] } });
    });

    it('enregistre la disposition reçue et refuse un JSON invalide', async () => {
        mocks.database = {};
        const response = await put('{"layout":{"collapsed":["shop"]}}');
        expect(response.status).toBe(200);
        expect(mocks.saveDashboardLayout).toHaveBeenCalledWith({}, { collapsed: ['shop'] });
        expect((await put('{pas du json')).status).toBe(400);
    });

    it('ne renvoie pas le détail d’une erreur Turso', async () => {
        mocks.database = {};
        mocks.loadDashboardLayout.mockRejectedValueOnce(new Error('SQLITE secret'));
        mocks.saveDashboardLayout.mockRejectedValueOnce(new Error('SQLITE secret'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const read = await GET({ locals: {} } as Context);
        const write = await put('{"layout":{}}');
        expect([read.status, write.status]).toEqual([500, 500]);
        expect(JSON.stringify([await read.json(), await write.json()])).not.toContain('SQLITE');
    });
});
