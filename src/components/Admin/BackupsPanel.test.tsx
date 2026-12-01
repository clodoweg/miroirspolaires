/**
 * Tests du panneau des sauvegardes : état du bucket, lancement local (console) et distant (job GitHub Actions).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BackupsPanel, { formatAge } from './BackupsPanel';

vi.mock('./ScriptConsole', () => ({
    default: ({ runId, args }: { runId: string; args: string[] }) => (
        <div data-testid="console">{[runId, ...args].join(' ')}</div>
    ),
}));

const HEALTHY = {
    configured: true,
    backups: [
        {
            key: 'turso/monthly/2026-12-01T135300Z.db.gz',
            kind: 'monthly',
            createdAt: '2026-12-01T13:53:00.000Z',
            size: 180 * 1024 * 1024,
            totalRows: 5481234,
        },
        {
            key: 'turso/daily/2026-11-30T142501Z.db.gz',
            kind: 'daily',
            createdAt: '2026-11-30T14:25:01.000Z',
            size: 5_389_397,
            totalRows: null,
        },
    ],
    latest: { createdAt: '2026-12-01T13:53:00.000Z' },
    latestMonthly: { createdAt: '2026-12-01T13:53:00.000Z' },
    latestAgeHours: 2.5,
    isStale: false,
    isMonthlyMissing: false,
    totalBytes: 180 * 1024 * 1024 + 5_389_397,
};

function mockFetch(status: unknown, statusCode = 200) {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const path = String(url);
        if (path === '/api/admin/backups') return Response.json(status, { status: statusCode });
        if (path === '/api/admin/jobs' && init?.method === 'POST') {
            return Response.json({ id: 'job-1', scriptId: 'backup-db', status: 'queued' }, { status: 201 });
        }
        if (path === '/api/admin/jobs') return Response.json({ scripts: [], jobs: [] });
        return new Response('{}', { status: 501 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('formatAge', () => {
    it('passe des heures aux jours au-delà de 48 h', () => {
        expect(formatAge(0.2)).toBe('il y a moins d’une heure');
        expect(formatAge(23.9)).toBe('il y a 23 h');
        expect(formatAge(73)).toBe('il y a 3 j');
    });
});

describe('BackupsPanel', () => {
    it('affiche l’état et la liste du bucket', async () => {
        mockFetch(HEALTHY);
        render(<BackupsPanel />);
        expect(await screen.findByText('Dernière sauvegarde il y a 2 h')).toBeInTheDocument();
        expect(screen.getByText('2 sauvegardes')).toBeInTheDocument();
        expect(screen.getByText('5 481 234')).toBeInTheDocument();
        expect(screen.getByText('Complète')).toBeInTheDocument();
        expect(screen.getByText('180.0 Mo')).toBeInTheDocument();
    });

    it('signale le retard et l’export complet manquant', async () => {
        mockFetch({ ...HEALTHY, isStale: true, isMonthlyMissing: true, latestAgeHours: 50 });
        render(<BackupsPanel />);
        expect(await screen.findByText('Les passages planifiés n’ont pas tourné récemment.')).toBeInTheDocument();
        expect(screen.getByText(/aucun ce mois-ci/)).toBeInTheDocument();
    });

    it('nomme les variables manquantes, puis les erreurs R2', async () => {
        mockFetch({ configured: false, missingVariables: ['R2_BACKUP_BUCKET_NAME'] });
        render(<BackupsPanel />);
        expect(await screen.findByText('R2_BACKUP_BUCKET_NAME')).toBeInTheDocument();
        cleanup();
        mockFetch({ error: 'Access Denied' }, 502);
        render(<BackupsPanel />);
        expect(await screen.findByText('Access Denied')).toBeInTheDocument();
    });

    it('en local, lance le script dans la console, avec --full après confirmation', async () => {
        mockFetch(HEALTHY);
        render(<BackupsPanel />);
        fireEvent.click(await screen.findByRole('button', { name: 'Sauvegarder maintenant' }));
        expect(screen.getByTestId('console')).toHaveTextContent(/^backup-db$/);

        fireEvent.click(screen.getByRole('button', { name: 'Export complet' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Lancer l’export complet' }));
        await waitFor(() => expect(screen.getByTestId('console')).toHaveTextContent('backup-db --full'));
    });

    it('à distance, lance un job backup-db avec l’option choisie', async () => {
        const fetchMock = mockFetch(HEALTHY);
        render(<BackupsPanel remote />);
        fireEvent.click(await screen.findByRole('button', { name: 'Export complet' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Lancer l’export complet' }));
        await waitFor(() => {
            const post = fetchMock.mock.calls.find(
                ([url, init]) => String(url) === '/api/admin/jobs' && init?.method === 'POST',
            );
            expect(JSON.parse(String(post?.[1]?.body))).toEqual({ scriptId: 'backup-db', options: { full: true } });
        });
    });
});
