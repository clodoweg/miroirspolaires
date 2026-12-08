import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readActivity, recordActivity } from '@/lib/admin/activity-log';
import AdminActivityCenter from './AdminActivityCenter';

const labels = { 'sync-r2': 'Synchroniser R2', 'backup-db': 'Sauvegarder la base' };

beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    // POURQUOI : happy-dom n'implémente pas showModal ; le tiroir s'en sert.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('AdminActivityCenter', () => {
    it('affiche les notifications non lues et les marque lues à l’ouverture', async () => {
        recordActivity({ tone: 'error', title: 'sync-r2', scriptId: 'sync-r2', detail: 'Échec (exit 1).' });
        recordActivity({ tone: 'running', title: 'backup-db', scriptId: 'backup-db' });
        render(<AdminActivityCenter mode="local" scriptLabels={labels} jobsHref="/admin/infra/scripts" />);

        const button = screen.getByRole('button', { name: /Activité, 1 en cours, 1 notification non lue/ });
        fireEvent.click(button);

        expect(await screen.findByText('Synchroniser R2')).toBeInTheDocument();
        expect(screen.getByText('Sauvegarder la base')).toBeInTheDocument();
        expect(screen.getByText('Échec (exit 1).')).toBeInTheDocument();
        expect(screen.getByText('Non lue :')).toBeInTheDocument();
        expect(readActivity().every((entry) => entry.read)).toBe(true);
        expect(screen.queryByRole('link', { name: 'Historique des jobs' })).not.toBeInTheDocument();
    });

    it('suit une nouvelle entrée écrite par un autre îlot', async () => {
        render(<AdminActivityCenter mode="local" scriptLabels={labels} jobsHref="/admin/infra/scripts" />);
        expect(screen.getByRole('button', { name: 'Activité' })).toBeInTheDocument();
        act(() => {
            recordActivity({ tone: 'success', title: 'Terminé' });
        });
        expect(await screen.findByRole('button', { name: /1 notification non lue/ })).toBeInTheDocument();
    });

    it('efface les notifications terminées', async () => {
        recordActivity({ tone: 'success', title: 'Fini' });
        render(<AdminActivityCenter mode="local" scriptLabels={labels} jobsHref="/admin/infra/scripts" />);
        fireEvent.click(screen.getByRole('button', { name: /Activité/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Effacer' }));
        await waitFor(() => expect(readActivity()).toEqual([]));
    });

    it('note la fin d’un job distant vu en cours', async () => {
        window.localStorage.setItem('admin-activity-known-jobs', JSON.stringify({ j1: 'running' }));
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    scripts: [],
                    jobs: [
                        {
                            id: 'j1',
                            scriptId: 'backup-db',
                            status: 'failed',
                            createdAt: '2026-12-01T10:00:00Z',
                            startedAt: null,
                        },
                        {
                            id: 'j2',
                            scriptId: 'sync-r2',
                            status: 'running',
                            createdAt: '2026-12-01T10:05:00Z',
                            startedAt: '2026-12-01T10:06:00Z',
                        },
                    ],
                }),
                { status: 200 },
            ),
        );
        vi.stubGlobal('fetch', fetchMock);
        render(<AdminActivityCenter mode="remote" scriptLabels={labels} jobsHref="/admin/infra/scripts" />);

        await waitFor(() => expect(readActivity()).toHaveLength(1));
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/jobs');
        expect(readActivity()[0]).toMatchObject({ tone: 'error', title: 'Sauvegarder la base', scriptId: 'backup-db' });
        expect(await screen.findByRole('status')).toHaveTextContent('Sauvegarder la base');
        expect(JSON.parse(window.localStorage.getItem('admin-activity-known-jobs') ?? '{}')).toEqual({
            j1: 'failed',
            j2: 'running',
        });

        fireEvent.click(screen.getByRole('button', { name: /1 en cours/ }));
        expect(await screen.findByText('GitHub Actions')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Historique des jobs' })).toHaveAttribute(
            'href',
            '/admin/infra/scripts',
        );
    });

    it('n’appelle pas l’API des jobs en local', () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        render(<AdminActivityCenter mode="local" scriptLabels={labels} jobsHref="/admin/infra/scripts" />);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
