// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    collectDashboardMetrics: vi.fn(async (sources: { window: unknown }) => ({ window: sources.window, errors: {} })),
    resolveShopDatabase: vi.fn(async (): Promise<object | null> => null),
    readText: vi.fn(async (_path: string): Promise<string | null> => null),
    listOrders: vi.fn(async () => []),
    getStockSummary: vi.fn(async () => ({})),
    listRecentPhotos: vi.fn(async () => []),
    getNewsletterConfig: vi.fn(() => ({ apiKey: null as string | null, segmentId: null as string | null })),
    listSegmentContacts: vi.fn(async (): Promise<unknown[] | null> => []),
    listDispatches: vi.fn(async () => [
        { mode: 'broadcast', status: 'sent', createdAt: '2026-11-01T00:00:00Z' },
        { mode: 'test', status: 'sent', createdAt: '2026-11-02T00:00:00Z' },
    ]),
    recordLighthouseAudit: vi.fn(async () => undefined),
    listQualityHistory: vi.fn(async () => []),
    loadBackupStatus: vi.fn(async (): Promise<Record<string, unknown>> => ({
        configured: false,
        missingVariables: ['R2_ACCOUNT_ID'],
    })),
    listJobOutcomesSince: vi.fn(async () => [{ status: 'failed', createdAt: '2026-12-01T00:00:00Z' }]),
    dbExecute: vi.fn(async () => ({ rows: [{ key: 'comets_last_sync', value: '2026-12-01' }] })),
    resolveUmamiConfig: vi.fn((): Record<string, unknown> => ({ missingVariables: ['UMAMI_API_KEY'] })),
    fetchAudienceMetrics: vi.fn(async () => ({ configured: true })),
}));

vi.mock('@/lib/admin/dashboard-metrics', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/dashboard-metrics')>()),
    collectDashboardMetrics: mocks.collectDashboardMetrics,
}));
vi.mock('@/lib/admin/blog-files', () => ({ listPosts: vi.fn(async () => []) }));
vi.mock('@/lib/admin/voyages-files', () => ({ listVoyages: vi.fn(async () => []) }));
vi.mock('@/lib/admin/astrophotos', () => ({ listRecentPhotos: mocks.listRecentPhotos }));
vi.mock('@/lib/admin/stores/content-reader', () => ({ getContentReader: () => ({ readText: mocks.readText }) }));
vi.mock('@/lib/shop/inventory', () => ({ getStockSummary: mocks.getStockSummary, listOrders: mocks.listOrders }));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase: mocks.resolveShopDatabase }));
vi.mock('@/lib/newsletter/config', () => ({ getNewsletterConfig: mocks.getNewsletterConfig }));
vi.mock('@/lib/newsletter/resend-client', () => ({ listSegmentContacts: mocks.listSegmentContacts }));
vi.mock('@/lib/newsletter/store', () => ({ listDispatches: mocks.listDispatches }));
vi.mock('@/lib/admin/quality-history', () => ({
    recordLighthouseAudit: mocks.recordLighthouseAudit,
    listQualityHistory: mocks.listQualityHistory,
}));
vi.mock('@/lib/admin/backups', () => ({ loadBackupStatus: mocks.loadBackupStatus }));
vi.mock('@/lib/admin/job-store.mjs', () => ({ listJobOutcomesSince: mocks.listJobOutcomesSince }));
vi.mock('@/lib/db', () => ({ db: { execute: mocks.dbExecute } }));
vi.mock('@/lib/admin/umami-client', () => ({
    resolveUmamiConfig: mocks.resolveUmamiConfig,
    fetchAudienceMetrics: mocks.fetchAudienceMetrics,
}));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: () => null,
}));

import { GET } from './metrics';

type Sources = {
    window: { period: string; start: string | null };
    shop?: { mode: string; orders: () => Promise<unknown>; stock: () => Promise<unknown> };
    astrophotosCsv: () => Promise<string | null>;
    astroCompleteness: () => Promise<unknown>;
    newsletter: () => Promise<Record<string, unknown>>;
    lighthouseReport: () => Promise<string | null>;
    qualityHistory: () => Promise<unknown>;
    system: () => Promise<Record<string, unknown>>;
    audience: () => Promise<Record<string, unknown>>;
};

async function call(query = '', shopMode?: string): Promise<{ response: Response; sources: Sources }> {
    const cookies = {
        get: (name: string) => (name === 'admin-shop-mode' && shopMode ? { value: shopMode } : undefined),
    };
    const response = await GET({
        locals: {},
        cookies,
        url: new URL(`http://localhost/api/admin/dashboard/metrics${query}`),
    } as unknown as Parameters<typeof GET>[0]);
    return { response, sources: mocks.collectDashboardMetrics.mock.calls.at(-1)![0] as unknown as Sources };
}

afterEach(() => vi.clearAllMocks());

describe('GET /api/admin/dashboard/metrics', () => {
    it('lit la période demandée et retombe sur 12 mois', async () => {
        const { response, sources } = await call('?periode=30d');
        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(sources.window.period).toBe('30d');
        expect((await call('?periode=n-importe')).sources.window.period).toBe('12m');
    });

    it('omet la boutique sans base et lit celle du mode choisi sinon', async () => {
        expect((await call()).sources.shop).toBeUndefined();
        mocks.resolveShopDatabase.mockResolvedValueOnce({});
        const { sources } = await call('', 'test');
        expect(sources.shop?.mode).toBe('test');
        await sources.shop?.orders();
        await sources.shop?.stock();
        expect(mocks.listOrders).toHaveBeenCalledWith('test', 1000);
        expect(mocks.getStockSummary).toHaveBeenCalledWith('test');
    });

    it('lit le CSV, la complétude et enregistre un rapport Lighthouse lu', async () => {
        const { sources } = await call();
        await sources.astrophotosCsv();
        expect(mocks.readText).toHaveBeenCalledWith('data/astrobin_clodoweg_gallery_python.csv');
        await sources.astroCompleteness();
        expect(mocks.listRecentPhotos).toHaveBeenCalled();
        expect(await sources.lighthouseReport()).toBeNull();
        expect(mocks.recordLighthouseAudit).not.toHaveBeenCalled();
        mocks.readText.mockResolvedValueOnce(
            JSON.stringify({ timestamp: '2026-11-02T00:00:00Z', summary: { averagePerformance: 90 }, results: [] }),
        );
        await sources.lighthouseReport();
        expect(mocks.recordLighthouseAudit).toHaveBeenCalledWith(
            expect.objectContaining({ auditedAt: '2026-11-02T00:00:00Z' }),
        );
        await sources.qualityHistory();
        expect(mocks.listQualityHistory).toHaveBeenCalledWith(sources.window.start);
    });

    it('nomme les variables de la lettre manquantes, puis lit Resend', async () => {
        const { sources } = await call();
        expect(await sources.newsletter()).toEqual({
            configured: false,
            missingVariables: ['NEWSLETTER_RESEND_API_KEY (ou RESEND_API_KEY)', 'NEWSLETTER_SEGMENT_ID'],
        });
        mocks.getNewsletterConfig.mockReturnValueOnce({ apiKey: 're_cle', segmentId: 'segment' });
        const configured = (await call()).sources;
        const metrics = await configured.newsletter();
        expect(metrics.configured).toBe(true);
        expect(metrics.broadcasts).toEqual({ value: 1, previous: expect.any(Number) });
        mocks.listSegmentContacts.mockResolvedValueOnce(null);
        await expect(configured.newsletter()).rejects.toThrow('Resend refuse');
    });

    it('résume le système même si les sauvegardes sont illisibles', async () => {
        const { sources } = await call();
        const system = await sources.system();
        expect(system.backups).toEqual({ configured: false, missingVariables: ['R2_ACCOUNT_ID'] });
        expect(system.data).toContainEqual({ id: 'comets', label: 'Comètes', syncedAt: '2026-12-01' });
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        mocks.loadBackupStatus.mockRejectedValueOnce(new Error('R2 refuse'));
        expect((await sources.system()).backups).toMatchObject({ configured: true, isStale: true });
        error.mockRestore();
    });

    it('ne joint Umami que s’il est configuré', async () => {
        const { sources } = await call();
        expect(await sources.audience()).toEqual({ configured: false, missingVariables: ['UMAMI_API_KEY'] });
        expect(mocks.fetchAudienceMetrics).not.toHaveBeenCalled();
        mocks.resolveUmamiConfig.mockReturnValueOnce({ apiUrl: 'https://s.test', apiKey: 'k', websiteId: 'w' });
        const next = await call();
        expect(await next.sources.audience()).toEqual({ configured: true });
        expect(mocks.fetchAudienceMetrics).toHaveBeenCalledWith(
            { apiUrl: 'https://s.test', apiKey: 'k', websiteId: 'w' },
            next.sources.window,
        );
    });
});
