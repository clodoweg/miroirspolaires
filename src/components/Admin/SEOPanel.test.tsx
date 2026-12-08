/**
 * Tests du panneau d'audit SEO : chiffres clés, contrôles techniques et filtre des descriptions manquantes.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SEOPanel from './SEOPanel';

const REPORT = {
    summary: {
        score: 82,
        totalAuditedItems: 3,
        missingDescriptionsCount: 1,
        missingAltsCount: 1,
        totalPhotos: 1,
        technicalStatus: {},
    },
    technicalChecks: [{ name: 'Sitemap', status: 'ok', message: 'Généré au build.' }],
    items: [
        {
            id: 'index',
            type: 'page',
            name: 'Accueil',
            path: '/',
            hasDescription: true,
            description: 'Page d’accueil fictive.',
            descriptionLength: 23,
        },
        {
            id: 'm31',
            type: 'astrophoto',
            name: 'Galaxie fictive',
            path: '/astrophotographie/m31',
            hasDescription: false,
            description: '',
            descriptionLength: 0,
            hasAltText: false,
        },
        {
            id: 'v1',
            type: 'voyage',
            name: 'Voyage fictif',
            path: '/voyages/2026/fictif',
            hasDescription: true,
            description: 'Un récit.',
            descriptionLength: 9,
        },
    ],
};

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('SEOPanel', () => {
    it('affiche les chiffres, les contrôles et filtre les pages sans description', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json(REPORT)),
        );
        render(<SEOPanel remote />);

        expect(await screen.findByText('82 / 100')).toBeInTheDocument();
        expect(screen.getByText('Généré au build.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /script d’audit/ })).toBeNull();
        const table = screen.getByRole('table');
        expect(within(table).getAllByRole('row')).toHaveLength(4);

        fireEvent.click(screen.getByRole('tab', { name: /Sans description/ }));
        expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
        expect(screen.getByText('Galaxie fictive')).toBeInTheDocument();
        expect(screen.getByText('manquante')).toBeInTheDocument();
    });

    it('signale une erreur de chargement', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('{}', { status: 500 })),
        );
        render(<SEOPanel />);
        expect(await screen.findByText('Audit SEO illisible')).toBeInTheDocument();
    });
});
