import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
    AstroMetrics,
    NewsletterMetrics,
    PublicationMetrics,
    QualityMetrics,
    ShopMetrics,
    SystemMetrics,
} from '@/lib/admin/dashboard-metrics';
import type { AudienceMetrics } from '@/lib/admin/umami-client';
import {
    AstroCard,
    AudienceCard,
    KpiTile,
    NewsletterCard,
    PublicationsCard,
    QualityCard,
    ShopCard,
    SystemCard,
} from './DashboardCards';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const months = ['2026-10', '2026-11', '2026-12'];
const series = (values: number[]) => values.map((value, index) => ({ key: months[index], value }));

const shop: ShopMetrics = {
    mode: 'live',
    revenue: { value: 45_000, previous: 30_000 },
    orders: { value: 9, previous: 9 },
    copies: { value: 12, previous: 10 },
    revenueSeries: series([10_000, 0, 35_000]),
    ordersSeries: series([2, 0, 7]),
    averageBasket: 5000,
    byStatus: [{ label: 'Expédiée', value: 9 }],
    byCarrier: [{ label: 'Point relais', value: 6 }],
    stock: { available: 4, pendingPreorders: 0, sold: 12, restocked: 0, gifted: 1 },
};

const astro: AstroMetrics = {
    photos: { value: 14, previous: 10 },
    hours: { value: 62.5, previous: 40 },
    photosSeries: series([4, 5, 5]),
    hoursSeries: series([20, 20, 22.5]),
    byType: [{ label: 'Nébuleuse', value: 8 }],
    byBand: [{ label: 'Hα', value: 30 }],
    narrowbandShare: 0.6,
    telescopes: [{ label: 'Lunette 80 mm', value: 10 }],
    cameras: [{ label: 'Caméra mono', value: 10 }],
    locations: [],
    constellations: [{ label: 'Cygne', value: 3 }],
    completeness: [
        { id: 'alt', label: 'Texte alternatif', done: 70, total: 80 },
        { id: 'seo', label: 'Description SEO', done: 80, total: 80 },
    ],
};

describe('ShopCard', () => {
    it('affiche les chiffres et bascule le graphique entre encaissé et commandes', () => {
        render(<ShopCard metrics={shop} unit="month" />);
        const card = screen.getByRole('region', { name: 'Boutique' });
        expect(within(card).getAllByText(/450,00/).length).toBeGreaterThan(0);
        expect(within(card).getByText('+50 %')).toBeInTheDocument();
        expect(within(card).getByRole('table', { name: 'Encaissé, hors commandes annulées' })).toBeInTheDocument();

        fireEvent.click(within(card).getByRole('button', { name: 'Commandes' }));
        expect(within(card).getByRole('button', { name: 'Commandes' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(card).getByRole('table', { name: 'Commandes, hors annulées' })).toBeInTheDocument();
        expect(within(card).getByText('Point relais')).toBeInTheDocument();
    });

    it('écrit les données du graphique dans un tableau, sans les barres vides', () => {
        render(<ShopCard metrics={shop} unit="month" />);
        const table = screen.getByRole('table', { name: 'Encaissé, hors commandes annulées' });
        const rows = within(table).getAllByRole('row');
        expect(rows).toHaveLength(3);
        expect(rows[1]).toHaveTextContent('octobre 2026');
        expect(rows[2]).toHaveTextContent('décembre 2026');
    });

    it('annonce la lecture puis une source illisible', () => {
        const { rerender } = render(<ShopCard metrics={null} unit="month" />);
        expect(screen.getByText('Lecture de la boutique…')).toBeInTheDocument();
        rerender(<ShopCard metrics={null} unit="month" error="boutique : panne" />);
        expect(screen.getByText('Source illisible')).toBeInTheDocument();
        expect(screen.getByText('boutique : panne')).toBeInTheDocument();
    });
});

describe('AstroCard', () => {
    it('affiche heures, classements et complétude', () => {
        render(<AstroCard metrics={astro} unit="month" />);
        const card = screen.getByRole('region', { name: 'Astrophotos' });
        expect(within(card).getByText('62,5 h')).toBeInTheDocument();
        expect(within(card).getByText('Nébuleuse')).toBeInTheDocument();
        expect(within(card).getByText('Lunette 80 mm')).toBeInTheDocument();
        expect(within(card).getByText('70 / 80')).toBeInTheDocument();
        expect(within(card).getByText(/✓\s*80 \/ 80/)).toBeInTheDocument();

        fireEvent.click(within(card).getByRole('button', { name: 'Heures' }));
        expect(
            within(card).getByRole('table', { name: 'Heures d’intégration des photos envoyées' }),
        ).toBeInTheDocument();
    });
});

describe('AudienceCard', () => {
    it('renvoie vers la configuration sans clé Umami', () => {
        const metrics: AudienceMetrics = { configured: false, missingVariables: ['UMAMI_API_KEY'] };
        render(<AudienceCard metrics={metrics} unit="day" />);
        expect(screen.getByRole('region', { name: 'Audience' })).toHaveTextContent('UMAMI_API_KEY');
    });

    it('affiche visiteurs, rebond, durée et classements', () => {
        const metrics: AudienceMetrics = {
            configured: true,
            visitors: { value: 100, previous: 80 },
            visits: { value: 120, previous: 90 },
            pageviews: { value: 300, previous: 200 },
            bounceRate: { value: 0.5, previous: 0.4 },
            averageVisitSeconds: { value: 95, previous: 30 },
            visitorsSeries: series([20, 30, 50]),
            pageviewsSeries: series([60, 90, 150]),
            topPages: [{ label: '/carte-du-ciel', value: 90 }],
            referrers: [{ label: '(direct)', value: 50 }],
            countries: [{ label: 'France', value: 70 }],
            devices: [{ label: 'Mobile', value: 40 }],
        };
        render(<AudienceCard metrics={metrics} unit="day" />);
        const card = screen.getByRole('region', { name: 'Audience' });
        expect(within(card).getByText('50 %')).toBeInTheDocument();
        expect(within(card).getByText('1 min 35 s')).toBeInTheDocument();
        expect(within(card).getByText('/carte-du-ciel')).toBeInTheDocument();
        fireEvent.click(within(card).getByRole('button', { name: 'Pages vues' }));
        expect(within(card).getByRole('button', { name: 'Pages vues' })).toHaveAttribute('aria-pressed', 'true');
    });
});

describe('QualityCard', () => {
    it('affiche scores, Core Web Vitals, pages lentes et historique', () => {
        const metrics: QualityMetrics = {
            lighthouse: {
                auditedAt: '2026-12-01T00:00:00Z',
                target: 'https://example.org',
                scores: { performance: 94, accessibility: 45, bestPractices: 99, seo: 100 },
                vitals: { lcp: 3100, cls: 0.02, tbt: 120 },
                slowest: [{ path: '/galerie', name: 'Galerie', lcp: 4200, performance: 70 }],
                pages: 17,
            },
            history: [
                {
                    source: 'lighthouse',
                    recordedAt: '2026-11-01',
                    performance: 90,
                    accessibility: 40,
                    bestPractices: 99,
                    seo: 100,
                },
                {
                    source: 'lighthouse',
                    recordedAt: '2026-12-01',
                    performance: 94,
                    accessibility: 45,
                    bestPractices: 99,
                    seo: 100,
                },
                {
                    source: 'seo',
                    recordedAt: '2026-12-02',
                    performance: null,
                    accessibility: null,
                    bestPractices: null,
                    seo: 88,
                },
            ],
        };
        render(<QualityCard metrics={metrics} seoScore={88} now={NOW} />);
        const card = screen.getByRole('region', { name: 'Qualité' });
        expect(within(card).getAllByText('45').length).toBeGreaterThan(0);
        expect(within(card).getByText('3,1 s')).toBeInTheDocument();
        expect(within(card).getByTitle('/galerie')).toHaveTextContent('Galerie');
        expect(within(card).getByText('un seul audit')).toBeInTheDocument();
    });

    it('signale l’absence de rapport Lighthouse', () => {
        render(<QualityCard metrics={{ lighthouse: null, history: [] }} seoScore={null} now={NOW} />);
        expect(screen.getByText('Aucun rapport Lighthouse.')).toBeInTheDocument();
    });
});

describe('PublicationsCard', () => {
    it('empile les quatre types avec une légende et liste les dernières publications', () => {
        const metrics: PublicationMetrics = {
            totals: {
                astrophotos: { value: 2, previous: 0 },
                blog: { value: 3, previous: 2 },
                voyages: { value: 1, previous: 1 },
                videos: { value: 1, previous: 0 },
            },
            series: {
                astrophotos: series([1, 0, 1]),
                blog: series([1, 1, 1]),
                voyages: series([0, 1, 0]),
                videos: series([0, 0, 1]),
            },
            drafts: 2,
            undated: { astrophotos: 0, voyages: 21 },
        };
        render(
            <PublicationsCard
                metrics={metrics}
                unit="month"
                totals={{ blog: 12, voyages: 5, astrophotos: 80, videos: 15, drafts: 2 }}
                recent={[{ kind: 'voyage', title: 'Islande', date: '2026-11-20', href: '/admin/voyages?slug=islande' }]}
            />,
        );
        const card = screen.getByRole('region', { name: 'Publications' });
        const table = within(card).getByRole('table', { name: 'Publications sur le site' });
        expect(
            within(table)
                .getAllByRole('columnheader')
                .map((cell) => cell.textContent),
        ).toEqual(['Période', 'Astrophotos', 'Articles', 'Voyages', 'Vidéos']);
        expect(within(card).getByText('112 contenus sur le site · 2 brouillons')).toBeInTheDocument();
        expect(within(card).getByText(/21 voyages \(champ « date » vide\)/)).toBeInTheDocument();
        expect(within(card).getByRole('link', { name: 'Islande' })).toHaveAttribute(
            'href',
            '/admin/voyages?slug=islande',
        );
    });
});

describe('NewsletterCard', () => {
    it('affiche abonnés et diffusions', () => {
        const metrics: NewsletterMetrics = {
            configured: true,
            subscribers: { value: 40, previous: 30 },
            newSubscribers: { value: 10, previous: 5 },
            subscribersSeries: series([30, 35, 40]),
            unsubscribed: 2,
            broadcasts: { value: 3, previous: 0 },
        };
        render(<NewsletterCard metrics={metrics} unit="month" />);
        const card = screen.getByRole('region', { name: 'Lettre d’information' });
        expect(within(card).getAllByText('40').length).toBeGreaterThan(0);
        expect(within(card).getByText('nouveau')).toBeInTheDocument();
    });
});

describe('SystemCard', () => {
    it('affiche sauvegardes, jobs et fraîcheur des tables', () => {
        const metrics: SystemMetrics = {
            backups: {
                configured: true,
                latestAt: '2026-12-10T06:00:00Z',
                latestAgeHours: 6,
                isStale: false,
                count: 4,
                totalBytes: 2048,
            },
            jobs: { succeeded: [], failed: [], totals: [{ label: 'Réussis', value: 5 }] },
            data: [
                { id: 'exoplanets', label: 'Exoplanètes', syncedAt: null },
                { id: 'comets', label: 'Comètes', syncedAt: '2026-12-09T12:00:00Z' },
            ],
        };
        render(<SystemCard metrics={metrics} now={NOW} />);
        const card = screen.getByRole('region', { name: 'Système' });
        expect(within(card).getByText(/4 sauvegardes/)).toBeInTheDocument();
        expect(within(card).getByText('Réussis')).toBeInTheDocument();
        expect(within(card).getByText('jamais mise à jour')).toBeInTheDocument();
    });

    it('renvoie vers la configuration des sauvegardes', () => {
        render(
            <SystemCard
                metrics={{
                    backups: { configured: false, missingVariables: ['BACKUP_R2_BUCKET'] },
                    jobs: { succeeded: [], failed: [], totals: [] },
                    data: [],
                }}
                now={NOW}
            />,
        );
        expect(screen.getByText('Aucun job distant sur la période.')).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Système' })).toHaveTextContent('BACKUP_R2_BUCKET');
    });
});

describe('KpiTile', () => {
    it('lie le chiffre à sa carte et dit l’écart', () => {
        render(
            <KpiTile
                label="Visiteurs"
                value="100"
                total={{ value: 100, previous: 80 }}
                unit="month"
                domain="audience"
                series={series([20, 30, 50])}
                href="#carte-audience"
            />,
        );
        const tile = screen.getByRole('link', { name: /Visiteurs/ });
        expect(tile).toHaveAttribute('href', '#carte-audience');
        expect(tile).toHaveTextContent('+25 %');
        expect(tile).toHaveTextContent('vs 12 mois précédents');
    });
});
