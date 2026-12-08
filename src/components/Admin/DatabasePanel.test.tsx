/**
 * Tests des pages « Données astro » : options des jobs distants (catalogues, import VSX) et rendu des tables.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { getScript, buildScriptArgs } from '@/lib/admin/scripts';
import DatabasePanel, { argsToJobOptions, variableStarsJobOptions } from './DatabasePanel';

describe('argsToJobOptions', () => {
    it('traduit les arguments connus en options déclarées', () => {
        expect(argsToJobOptions(['--missing'])).toEqual({ missing: true });
        expect(argsToJobOptions(['--only=messier,caldwell', '--force', '--dry-run'])).toEqual({
            only: ['messier', 'caldwell'],
            force: true,
            dryRun: true,
        });
    });

    it('ignore les arguments inconnus : le serveur ne recevra que des options déclarées', () => {
        expect(argsToJobOptions(['--fresh', '--max-mag', '14'])).toEqual({});
        expect(argsToJobOptions([])).toEqual({});
    });
});

describe('variableStarsJobOptions', () => {
    const script = getScript('update-variable-stars-ci')!;

    it('complète sans effacer par défaut', () => {
        expect(variableStarsJobOptions(['--no-clean'], 15)).toEqual({ maxMag: 15 });
        expect(buildScriptArgs(script, variableStarsJobOptions([], 25))).toEqual(['--max-mag', '25']);
    });

    it('ajoute --fresh pour tout réimporter, avec des options acceptées par le serveur', () => {
        expect(buildScriptArgs(script, variableStarsJobOptions(['--fresh'], 12.5))).toEqual([
            '--fresh',
            '--max-mag',
            '12.5',
        ]);
    });
});

const range = (min: number, max: number, avg: number) => ({ min, max, avg });

const STATS = {
    progress: null,
    catalogueSnapshots: {
        generatedCount: 3,
        totalCount: 4,
        entryCount: 12345,
        sizeBytes: 2_500_000,
        lastGeneratedAt: '2026-12-01T10:00:00Z',
        missing: [{ slug: 'fictif', shortName: 'Catalogue fictif' }],
    },
    exoplanets: {
        exists: true,
        sizeBytes: 1_200_000,
        mtime: '2026-12-01T10:00:00Z',
        count: 6021,
        confirmedCount: 5800,
        candidateCount: 221,
        topConstellations: [{ name: 'Cygnus', count: 300 }],
        stats: {
            distance: range(4.2, 27000, 1800.5),
            period: range(0.09, 400000, 120.4),
            mass: range(0.0001, 80, 2.1),
            radius: range(0.03, 4.1, 0.9),
            vMag: range(-1, 20, 12),
        },
        historicalCount: 16,
    },
    variableStars: {
        exists: true,
        sizeBytes: 9_000_000,
        mtime: '',
        maxMagLimit: 12.5,
        count: 1000,
        typesDistribution: { eclipsing: 600, mira: 400 },
        topConstellations: [{ name: 'Sagittarius', count: 90 }],
        stats: {
            distance: range(10, 9000, 500),
            period: range(0.05, 3000, 40),
            vMagMin: range(1, 12, 9),
            vMagMax: range(2, 14, 10),
            amplitude: range(0.01, 8, 1),
        },
    },
    comets: {
        exists: true,
        sizeBytes: 100_000,
        mtime: '2026-12-01T10:00:00Z',
        count: 900,
        periodicCount: 600,
        nonPeriodicCount: 300,
        stats: { q: range(0.1, 10, 2), e: range(0.1, 1.1, 0.7), mag: range(1, 20, 12) },
    },
    asteroids: {
        exists: true,
        sizeBytes: 300_000,
        mtime: '2026-12-01T10:00:00Z',
        count: 2500,
        stats: { a: range(0.6, 50, 2.5), e: range(0, 0.99, 0.3), h: range(5, 30, 20) },
    },
};

describe('DatabasePanel', () => {
    beforeEach(() => {
        global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => STATS }) as unknown as typeof fetch;
    });

    it('résume les tables en chiffres français avec un lien vers chaque page', async () => {
        render(<DatabasePanel view="overview" />);
        const tile = await screen.findByRole('link', { name: /Exoplanètes.*6\s021/ });
        expect(tile).toHaveAttribute('href', '/admin/donnees/exoplanetes');
        expect(screen.getByRole('table', { name: /Tables Turso/ })).toBeInTheDocument();
        expect(screen.getByText('Catalogue fictif')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Générer les manquants' })).toBeEnabled();
    });

    it('range l’effacement en dernier et écrit les mesures à la française', async () => {
        render(<DatabasePanel view="variableStars" />);
        await screen.findByRole('button', { name: 'Compléter la table' });
        const buttons = screen.getAllByRole('button').map((button) => button.textContent?.trim());
        expect(buttons.at(-1)).toBe('Tout réimporter');
        expect(screen.getByText('Binaires à éclipses')).toBeInTheDocument();
        expect(screen.getByLabelText('Magnitude maximale')).toHaveValue(25);
        expect(screen.getByRole('row', { name: /Distance/ })).toHaveTextContent(/10,0\s*al.*9\s000\s*al.*500,0\s*al/);
    });
});
