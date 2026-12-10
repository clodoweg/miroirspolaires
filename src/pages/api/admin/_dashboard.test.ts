// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    collectDashboard: vi.fn(async (_sources: unknown) => ({ shop: null, content: null, lighthouse: null, errors: [] })),
    resolveShopDatabase: vi.fn(async (): Promise<object | null> => null),
    readText: vi.fn(async (_path: string) => 'contenu'),
    listOrders: vi.fn(async () => []),
    getStockSummary: vi.fn(async () => ({})),
    listPickupRequests: vi.fn(async () => []),
    listRestockAlerts: vi.fn(async () => []),
}));
vi.mock('@/lib/admin/dashboard', () => ({ collectDashboard: mocks.collectDashboard }));
vi.mock('@/lib/admin/blog-files', () => ({ listPosts: vi.fn(async () => []) }));
vi.mock('@/lib/admin/voyages-files', () => ({ listVoyages: vi.fn(async () => []) }));
vi.mock('@/lib/admin/stores/content-reader', () => ({ getContentReader: () => ({ readText: mocks.readText }) }));
vi.mock('@/lib/shop/inventory', () => ({
    getShopMode: () => 'test',
    getStockSummary: mocks.getStockSummary,
    listOrders: mocks.listOrders,
}));
vi.mock('@/lib/shop/pickup-codes', () => ({ listPickupRequests: mocks.listPickupRequests }));
vi.mock('@/lib/shop/restock-alerts', () => ({ listRestockAlerts: mocks.listRestockAlerts }));
vi.mock('@/lib/shop/shop-database', () => ({ resolveShopDatabase: mocks.resolveShopDatabase }));
vi.mock('@/lib/admin/shared', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/admin/shared')>()),
    requireAdmin: () => null,
}));

import { GET } from './dashboard';

/** Cookies d'une requête : seul le choix du sélecteur de la barre du haut compte ici. */
function cookieJar(shopMode?: string) {
    return { get: (name: string) => (name === 'admin-shop-mode' && shopMode ? { value: shopMode } : undefined) };
}

type Sources = {
    shopMode: string;
    shop?: Record<string, () => Promise<unknown>>;
    readText: (path: string) => Promise<string | null>;
};

afterEach(() => vi.clearAllMocks());

describe('GET /api/admin/dashboard', () => {
    it('omet la boutique sans base Turso', async () => {
        const response = await GET({ locals: {}, cookies: cookieJar('test') } as unknown as Parameters<typeof GET>[0]);
        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        const sources = mocks.collectDashboard.mock.calls[0][0] as Sources;
        expect(sources.shopMode).toBe('test');
        expect(sources.shop).toBeUndefined();
        expect(await sources.readText('a.json')).toBe('contenu');
        expect(mocks.readText).toHaveBeenCalledWith('a.json');
    });

    it('lit la boutique du mode choisi dans la barre du haut', async () => {
        mocks.resolveShopDatabase.mockResolvedValueOnce({});
        await GET({ locals: {}, cookies: cookieJar('test') } as unknown as Parameters<typeof GET>[0]);
        const sources = mocks.collectDashboard.mock.calls[0][0] as Sources;
        await Promise.all(Object.values(sources.shop ?? {}).map((load) => load()));
        expect(mocks.listOrders).toHaveBeenCalledWith('test', 500);
        expect(mocks.getStockSummary).toHaveBeenCalledWith('test');
        expect(mocks.listPickupRequests).toHaveBeenCalledWith('test', 200);
        expect(mocks.listRestockAlerts).toHaveBeenCalledWith('test');
    });

    it('affiche les ventes réelles tant que rien n’est choisi, malgré la clé de test du déploiement', async () => {
        await GET({ locals: {}, cookies: cookieJar() } as unknown as Parameters<typeof GET>[0]);
        expect((mocks.collectDashboard.mock.calls[0][0] as Sources).shopMode).toBe('live');
    });
});
