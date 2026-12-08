import { describe, expect, it } from 'vitest';
import type { ShopOrder } from '@/lib/shop/inventory';
import {
    collectDashboard,
    readAstrophotoEntries,
    summarizeContent,
    summarizeLighthouse,
    summarizeShop,
} from './dashboard';

const NOW = new Date('2026-12-08T10:00:00Z');

function order(overrides: Partial<ShopOrder>): ShopOrder {
    return {
        id: 'cs_test_x',
        createdAt: '2026-12-02T10:00:00Z',
        carrierId: 'relay',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 3990,
        customerName: 'Personne Fictive',
        customerEmail: 'acheteur@example.org',
        customerPhone: '',
        relay: '',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        status: 'to_ship',
        trackingNumber: '',
        statusChangedAt: null,
        withdrawalRequestedAt: null,
        ...overrides,
    };
}

const stock = { stock: 7, restocked: 10, soldShipped: 2, soldPickup: 1, gifted: 0, pendingPreorders: 0 };

describe('summarizeShop', () => {
    it('compte ce qui reste à traiter et l’encaissé du mois', () => {
        const summary = summarizeShop(
            {
                mode: 'live',
                orders: [
                    order({ id: 'a' }),
                    order({ id: 'b', status: 'to_hand', carrierType: 'pickup', isPreorder: true }),
                    order({ id: 'c', status: 'shipped', amountTotal: 4500 }),
                    order({ id: 'd', status: 'cancelled', amountTotal: 9999 }),
                    order({ id: 'e', status: 'handed', createdAt: '2026-11-30T23:00:00Z' }),
                ],
                stock,
                pickups: [{ status: 'pending' }, { status: 'approved' }, { status: 'pending' }],
                restockAlerts: 4,
            },
            NOW,
        );
        expect(summary).toEqual({
            mode: 'live',
            ordersToShip: 1,
            ordersToHand: 1,
            preordersWaiting: 1,
            pickupsPending: 2,
            restockAlerts: 4,
            stock: 7,
            revenueThisMonth: 3990 + 3990 + 4500,
            ordersThisMonth: 3,
        });
    });
});

const CSV = [
    'ID,Title,Uploaded,Type',
    'abc,Nébuleuse d’Orion,2026-10-01,neb',
    'def,Galaxie d’Andromède,2026-11-15,gal',
    ',Sans identifiant,2026-12-01,gal',
    'ghi,Sans date,,gal',
].join('\n');

describe('contenus', () => {
    it('lit les astrophotos du CSV', () => {
        const { count, recent } = readAstrophotoEntries(CSV);
        expect(count).toBe(3);
        expect(recent.map((entry) => entry.title)).toEqual(['Galaxie d’Andromède', 'Nébuleuse d’Orion']);
        expect(recent[0].href).toBe('/admin/astrophotos');
    });

    it('mêle les dernières publications et compte les brouillons', () => {
        const summary = summarizeContent(
            [
                { year: '2026', slug: 'nuit', title: 'Une nuit', date: '2026-11-20' },
                { year: '2026', slug: 'brouillon', title: 'Brouillon', date: '2026-12-01', draft: true },
            ],
            [{ year: '2025', slug: 'nord', title: 'Le nord' }],
            readAstrophotoEntries(CSV),
        );
        expect(summary).toMatchObject({ blog: 2, voyages: 1, astrophotos: 3, drafts: 1 });
        expect(summary.recent.map((entry) => `${entry.kind}:${entry.title}`)).toEqual([
            'blog:Une nuit',
            'astrophoto:Galaxie d’Andromède',
            'astrophoto:Nébuleuse d’Orion',
            'voyage:Le nord',
        ]);
        expect(summary.recent[0].href).toBe('/admin/blog?year=2026&slug=nuit');
        expect(summary.recent[3].href).toBe('/admin/voyages?year=2025&slug=nord');
    });
});

describe('summarizeLighthouse', () => {
    it('lit les moyennes du rapport', () => {
        const raw = JSON.stringify({
            timestamp: '2026-11-02T21:36:35Z',
            target: 'https://example.org',
            summary: { averagePerformance: 94, averageAccessibility: 95, averageBestPractices: 99, averageSeo: 100 },
            results: [{}, {}],
        });
        expect(summarizeLighthouse(raw)).toEqual({
            performance: 94,
            accessibility: 95,
            bestPractices: 99,
            seo: 100,
            pages: 2,
            auditedAt: '2026-11-02T21:36:35Z',
            target: 'https://example.org',
        });
    });

    it('rend null sans rapport exploitable', () => {
        expect(summarizeLighthouse(null)).toBeNull();
        expect(summarizeLighthouse('{}')).toBeNull();
    });
});

describe('collectDashboard', () => {
    const files: Record<string, string> = { 'data/astrobin_clodoweg_gallery_python.csv': CSV };
    const base = {
        shopMode: 'test' as const,
        posts: async () => [],
        voyages: async () => [],
        readText: async (path: string) => files[path] ?? null,
        now: NOW,
    };

    it('rassemble les cartes et omet la boutique sans base', async () => {
        const snapshot = await collectDashboard(base);
        expect(snapshot.shop).toBeNull();
        expect(snapshot.content?.astrophotos).toBe(3);
        expect(snapshot.lighthouse).toBeNull();
        expect(snapshot.errors).toEqual([]);
    });

    it('signale une source illisible sans masquer les autres', async () => {
        const snapshot = await collectDashboard({
            ...base,
            shop: {
                orders: async () => {
                    throw new Error('Turso injoignable');
                },
                stock: async () => stock,
                pickups: async () => [],
                restockAlerts: async () => [],
            },
            readText: async (path: string) => (path.endsWith('.json') ? '{pas du json' : (files[path] ?? null)),
        });
        expect(snapshot.shop).toBeNull();
        expect(snapshot.content).not.toBeNull();
        expect(snapshot.errors).toEqual([
            'boutique : Turso injoignable',
            expect.stringMatching(/^rapport Lighthouse :/),
        ]);
    });

    it('résume la boutique quand elle est lisible', async () => {
        const snapshot = await collectDashboard({
            ...base,
            shop: {
                orders: async () => [order({})],
                stock: async () => stock,
                pickups: async () => [],
                restockAlerts: async () => [{}, {}],
            },
        });
        expect(snapshot.shop).toMatchObject({ mode: 'test', ordersToShip: 1, restockAlerts: 2, stock: 7 });
    });
});
