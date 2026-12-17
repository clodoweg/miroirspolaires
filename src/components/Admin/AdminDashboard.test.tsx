import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardMetrics } from '@/lib/admin/dashboard-metrics';
import AdminDashboard from './AdminDashboard';

const dashboard = {
    shop: {
        mode: 'test',
        ordersToShip: 2,
        ordersToHand: 1,
        preordersWaiting: 0,
        pickupsPending: 1,
        restockAlerts: 3,
        stock: 0,
        revenueThisMonth: 11970,
        ordersThisMonth: 3,
    },
    content: {
        blog: 12,
        voyages: 5,
        astrophotos: 80,
        videos: 15,
        drafts: 1,
        recent: [{ kind: 'blog', title: 'Une nuit', date: '2026-11-20', href: '/admin/blog?year=2026&slug=nuit' }],
    },
    lighthouse: {
        performance: 94,
        accessibility: 45,
        bestPractices: 99,
        seo: 100,
        pages: 17,
        auditedAt: '2026-11-02T21:36:35Z',
        target: 'https://example.org',
    },
    errors: [],
};

const months = ['2026-10', '2026-11', '2026-12'];
const series = (values: number[]) => values.map((value, index) => ({ key: months[index], value }));

const metrics: DashboardMetrics = {
    window: {
        period: '12m',
        unit: 'month',
        start: '2026-01-01T00:00:00.000Z',
        end: '2026-12-10T12:00:00.000Z',
        previousStart: '2025-01-01T00:00:00.000Z',
        previousEnd: '2025-12-10T12:00:00.000Z',
    },
    shop: {
        mode: 'test',
        revenue: { value: 45_000, previous: 30_000 },
        orders: { value: 9, previous: 9 },
        copies: { value: 12, previous: 10 },
        revenueSeries: series([10_000, 15_000, 20_000]),
        ordersSeries: series([2, 3, 4]),
        averageBasket: 5000,
        byStatus: [{ label: 'Expédiée', value: 9 }],
        byCarrier: [{ label: 'Mondial Relay', value: 6 }],
        stock: { available: 4, pendingPreorders: 0, sold: 12, restocked: 0, gifted: 1 },
    },
    astro: {
        photos: { value: 14, previous: 10 },
        hours: { value: 62.5, previous: 40 },
        photosSeries: series([4, 5, 5]),
        hoursSeries: series([20, 20, 22.5]),
        narrowbandShare: 0.6,
        completeness: [{ id: 'alt', label: 'Texte alternatif', done: 70, total: 80 }],
    },
    publications: {
        totals: {
            astrophotos: { value: 2, previous: 1 },
            blog: { value: 3, previous: 2 },
            voyages: { value: 1, previous: 1 },
            videos: { value: 0, previous: 1 },
        },
        series: {
            astrophotos: series([1, 0, 1]),
            blog: series([1, 1, 1]),
            voyages: series([0, 1, 0]),
            videos: series([0, 0, 0]),
        },
        drafts: 1,
        undatedAstrophotos: 0,
    },
    newsletter: { configured: false, missingVariables: ['RESEND_API_KEY'] },
    quality: { lighthouse: null, history: [] },
    system: null,
    audience: { configured: false, missingVariables: ['UMAMI_API_KEY'] },
    errors: { system: 'sauvegardes : panne' },
};

const METRICS_URL = '/api/admin/dashboard/metrics?periode=12m';

const todo = {
    todos: [
        { section: 'Blog', title: '2 articles sans description', detail: 'Dans l’éditeur.', href: '/admin/blog' },
        {
            section: 'Infrastructure',
            title: 'Aucune sauvegarde',
            detail: 'Lancer une sauvegarde.',
            href: '/admin/infra/sauvegardes',
        },
    ],
    seoScore: 88,
    errors: ['wikipedia.json : illisible'],
};

function mockFetch(responses: Record<string, { status: number; body: unknown }>) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            const response = responses[url] ?? { status: 200, body: metrics };
            return new Response(JSON.stringify(response.body), { status: response.status });
        }),
    );
}

beforeEach(() => {
    window.history.replaceState(null, '', '/admin');
    window.localStorage.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('AdminDashboard', () => {
    it('affiche les chiffres, la liste à faire et les cartes', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
        });
        render(<AdminDashboard />);

        const orders = await screen.findByRole('link', { name: /Commandes à traiter/ });
        expect(orders).toHaveAttribute('href', '/admin/boutique/commandes');
        expect(orders).toHaveTextContent('3');
        expect(orders).toHaveTextContent('2 à envoyer · 1 à remettre');
        expect(screen.getByRole('link', { name: /Alertes de retour/ })).toHaveTextContent('0 exemplaire en stock');

        expect(await screen.findByText('2 articles sans description')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Ouvrir : Aucune sauvegarde' })).toHaveAttribute(
            'href',
            '/admin/infra/sauvegardes',
        );
        expect(screen.getByText('Non vérifié : wikipedia.json : illisible')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /À faire/ })).toHaveTextContent('Score SEO 88/100');

        const publications = await screen.findByRole('region', { name: 'Publications' });
        expect(await within(publications).findByRole('link', { name: 'Une nuit' })).toHaveAttribute(
            'href',
            '/admin/blog?year=2026&slug=nuit',
        );
    });

    it('affiche les chiffres clés et les cartes de la période, Boutique et Astrophotos en tête', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
            [METRICS_URL]: { status: 200, body: metrics },
        });
        render(<AdminDashboard />);

        const revenue = await screen.findByRole('link', { name: /Encaissé/ });
        expect(revenue).toHaveAttribute('href', '#carte-boutique');
        expect(revenue).toHaveTextContent(/450,00/);
        expect(revenue).toHaveTextContent('+50 %');
        expect(screen.getByRole('link', { name: /Heures d’intégration/ })).toHaveTextContent('62,5 h');
        expect(screen.getByRole('link', { name: /^Publications/ })).toHaveTextContent('6');
        expect(screen.queryByRole('link', { name: /Visiteurs/ })).not.toBeInTheDocument();

        // POURQUOI : sur mobile, l'ordre d'affichage vient de `--mobile-order` (les colonnes du bureau s'effacent).
        const displayOrder = (name: string | RegExp) =>
            Number(screen.getByRole('region', { name }).parentElement?.style.getPropertyValue('--mobile-order'));
        expect(displayOrder(/^Boutique/)).toBe(1);
        expect(displayOrder('Astrophotos')).toBe(2);
        expect(displayOrder('À faire')).toBe(3);

        expect(screen.getByRole('region', { name: 'Système' })).toHaveTextContent('sauvegardes : panne');
        expect(screen.getByRole('region', { name: 'Statistiques' })).toHaveTextContent('UMAMI_API_KEY');
    });

    it('replie et déplace un bloc, et garde la disposition pour la visite suivante', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
        });
        const { unmount } = render(<AdminDashboard />);
        await screen.findByRole('region', { name: 'Astrophotos' });

        fireEvent.click(screen.getByRole('button', { name: 'Replier le bloc À faire' }));
        expect(screen.queryByText('2 articles sans description')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Déplier le bloc À faire' })).toHaveAttribute(
            'aria-expanded',
            'false',
        );

        fireEvent.keyDown(screen.getByRole('button', { name: 'Déplacer le bloc Boutique' }), { key: 'ArrowRight' });
        expect(screen.getByRole('status')).toHaveTextContent('Boutique : colonne 2, position 1');
        expect(screen.getByRole('button', { name: 'Disposition d’origine' })).toBeInTheDocument();

        unmount();
        render(<AdminDashboard />);
        const shop = await screen.findByRole('region', { name: /^Boutique/ });
        const astro = screen.getByRole('region', { name: 'Astrophotos' });
        expect(shop.parentElement?.parentElement).toBe(astro.parentElement?.parentElement);
        expect(screen.getByRole('button', { name: 'Déplier le bloc À faire' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Disposition d’origine' }));
        expect(screen.getByRole('button', { name: 'Replier le bloc À faire' })).toBeInTheDocument();
        expect(window.localStorage.getItem('admin-dashboard-layout')).toBeNull();
    });

    it('reprend la disposition enregistrée dans Turso et y envoie chaque changement', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
            '/api/admin/dashboard/layout': {
                status: 200,
                body: { layout: { columns: [['astro'], ['shop']], collapsed: ['todo'] } },
            },
        });
        render(<AdminDashboard />);
        expect(await screen.findByRole('button', { name: 'Déplier le bloc À faire' })).toBeInTheDocument();
        expect(JSON.parse(window.localStorage.getItem('admin-dashboard-layout') ?? '{}').collapsed).toEqual(['todo']);

        fireEvent.click(screen.getByRole('button', { name: 'Déplier le bloc À faire' }));
        await vi.waitFor(() =>
            expect(vi.mocked(fetch)).toHaveBeenCalledWith(
                '/api/admin/dashboard/layout',
                expect.objectContaining({ method: 'PUT', body: expect.stringContaining('"collapsed":[]') }),
            ),
        );
    });

    it('signale une disposition que le serveur ne peut pas garder', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
            '/api/admin/dashboard/layout': { status: 503, body: { error: 'Base Turso non configurée' } },
        });
        render(<AdminDashboard />);
        expect(await screen.findByText(/Disposition non synchronisée : Base Turso non configurée/)).toBeInTheDocument();
    });

    it('change de période, relit les séries et garde le choix dans l’URL', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
        });
        render(<AdminDashboard />);
        await screen.findByRole('link', { name: /Encaissé/ });

        fireEvent.click(screen.getByRole('tab', { name: '30 jours' }));
        expect(screen.getByRole('tab', { name: '30 jours' })).toHaveAttribute('aria-selected', 'true');
        expect(window.location.search).toBe('?periode=30d');
        expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/admin/dashboard/metrics?periode=30d');
    });

    it('reprend la période de l’URL', async () => {
        window.history.replaceState(null, '', '/admin?periode=all');
        mockFetch({});
        render(<AdminDashboard />);
        expect(screen.getByRole('tab', { name: 'Tout' })).toHaveAttribute('aria-selected', 'true');
        expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/admin/dashboard/metrics?periode=all');
    });

    it('annonce des graphiques illisibles sans masquer le reste', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: dashboard },
            '/api/admin/todo': { status: 200, body: todo },
            [METRICS_URL]: { status: 500, body: { error: 'Turso en panne' } },
        });
        render(<AdminDashboard />);
        expect(await screen.findByText('Graphiques indisponibles')).toBeInTheDocument();
        expect(await screen.findByText('2 articles sans description')).toBeInTheDocument();
    });

    it('masque la boutique absente et signale les lectures en échec', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 200, body: { ...dashboard, shop: null, errors: ['contenus : X'] } },
            '/api/admin/todo': { status: 500, body: { error: 'audit en panne' } },
        });
        render(<AdminDashboard />);
        expect(await screen.findByText('Une partie du tableau de bord n’a pas pu être lue')).toBeInTheDocument();
        expect(screen.getByText('Contenus')).toBeInTheDocument();
        expect(screen.getByText('X')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /Commandes à traiter/ })).not.toBeInTheDocument();
        expect(await screen.findByText('Liste indisponible')).toBeInTheDocument();
        expect(screen.getByText('audit en panne')).toBeInTheDocument();
    });

    it('annonce une erreur du tableau de bord', async () => {
        mockFetch({
            '/api/admin/dashboard': { status: 500, body: { error: 'panne' } },
            '/api/admin/todo': { status: 200, body: { todos: [], seoScore: 100, errors: [] } },
        });
        render(<AdminDashboard />);
        expect(await screen.findByText('Chiffres indisponibles')).toBeInTheDocument();
        expect(await screen.findByText(/Rien à faire/)).toBeInTheDocument();
    });
});
