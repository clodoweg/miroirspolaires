import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
            const response = responses[url];
            return new Response(JSON.stringify(response.body), { status: response.status });
        }),
    );
}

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

        const shop = screen.getByRole('region', { name: /Boutique/ });
        expect(within(shop).getByText(/119,70/)).toBeInTheDocument();
        expect(within(shop).getByText('test')).toBeInTheDocument();

        const publications = screen.getByRole('region', { name: 'Publications' });
        expect(within(publications).getByRole('link', { name: 'Une nuit' })).toHaveAttribute(
            'href',
            '/admin/blog?year=2026&slug=nuit',
        );

        const quality = screen.getByRole('region', { name: 'Qualité' });
        expect(within(quality).getByText('45')).toBeInTheDocument();
        expect(within(quality).getByText(/Lighthouse sur 17 pages/)).toBeInTheDocument();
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
        expect(await screen.findByRole('alert')).toHaveTextContent('panne');
        expect(await screen.findByText(/Rien à faire/)).toBeInTheDocument();
    });
});
