// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    resolveUmamiConfig: vi.fn((): Record<string, unknown> => ({ missingVariables: ['UMAMI_API_KEY'] })),
    fetchAudienceReport: vi.fn(async (_config: unknown, window: { period: string }): Promise<unknown> => ({
        configured: true,
        window,
    })),
    blocked: null as Response | null,
}));

vi.mock('@/lib/admin/umami-client', () => ({
    resolveUmamiConfig: mocks.resolveUmamiConfig,
    fetchAudienceReport: mocks.fetchAudienceReport,
}));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: () => mocks.blocked,
}));

import { GET } from './audience';

function call(query = '') {
    return GET({
        locals: {},
        url: new URL(`https://admin.test/api/admin/audience${query}`),
    } as unknown as Parameters<typeof GET>[0]) as Promise<Response>;
}

afterEach(() => {
    mocks.blocked = null;
    vi.clearAllMocks();
});

describe('GET /api/admin/audience', () => {
    it('renvoie la garde de l’admin telle quelle', async () => {
        mocks.blocked = new Response('Not Found', { status: 404 });
        expect((await call()).status).toBe(404);
        expect(mocks.resolveUmamiConfig).not.toHaveBeenCalled();
    });

    it('nomme les variables manquantes sans interroger Umami', async () => {
        const response = await call();
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ configured: false, missingVariables: ['UMAMI_API_KEY'] });
        expect(mocks.fetchAudienceReport).not.toHaveBeenCalled();
    });

    it('lit la période demandée, 30 jours par défaut', async () => {
        mocks.resolveUmamiConfig.mockReturnValue({ apiUrl: 'https://u.test', apiKey: 'k', websiteId: 's' });
        expect((await (await call('?periode=24h')).json()).window.period).toBe('24h');
        expect((await (await call('?periode=n-importe')).json()).window.period).toBe('30d');
    });

    it('répond 502 avec le message court d’Umami', async () => {
        mocks.resolveUmamiConfig.mockReturnValue({ apiUrl: 'https://u.test', apiKey: 'k', websiteId: 's' });
        mocks.fetchAudienceReport.mockRejectedValueOnce(new Error('Umami répond 401 sur /stats'));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const response = await call('?periode=7d');
        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({ error: 'Umami répond 401 sur /stats' });
    });
});
