/**
 * Tests du panneau « Données de test » de `/admin/boutique` : aperçu, suppression après confirmation, puis
 * archivage Notion (job à distance, commande affichée en local).
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShopTestDataPanel from './ShopTestDataPanel';

const COUNTS = { orders: 7, stockMovements: 8, pickupRequests: 4, restockAlerts: 0, accountingEntries: 0, settings: 3 };
const EMPTY = { orders: 0, stockMovements: 0, pickupRequests: 0, restockAlerts: 0, accountingEntries: 0, settings: 0 };

type Call = [string, RequestInit | undefined];

function mockApi(options: { jobStatus?: number } = {}) {
    let remaining = COUNTS;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/admin/jobs') {
            const status = options.jobStatus ?? 201;
            return Response.json(status === 201 ? { id: 'job' } : { error: 'Un job est déjà en cours.' }, { status });
        }
        if (init?.method === 'DELETE') {
            const { resetSettings } = JSON.parse(String(init.body)) as { resetSettings: boolean };
            const deleted = { ...COUNTS, settings: resetSettings ? COUNTS.settings : 0 };
            remaining = { ...EMPTY, settings: resetSettings ? 0 : COUNTS.settings };
            return Response.json({ deleted });
        }
        return Response.json({ counts: remaining });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

async function deleteAndConfirm() {
    fireEvent.click(await screen.findByRole('button', { name: /Supprimer les données de test/ }));
    expect(await screen.findByText('Supprimer les données de test de la boutique ?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('ShopTestDataPanel', () => {
    it('affiche l’aperçu et supprime après confirmation, puis lance l’archivage Notion à distance', async () => {
        const fetchMock = mockApi();
        render(<ShopTestDataPanel remote />);
        expect(await screen.findByText('7 commande(s) de test')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('checkbox', { name: /Réinitialiser aussi/ }));
        await deleteAndConfirm();

        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/jobs',
                expect.objectContaining({ body: JSON.stringify({ scriptId: 'notion-archive-shop-orphans' }) }),
            ),
        );
        const deleteCall = (fetchMock.mock.calls as Call[]).find(([, init]) => init?.method === 'DELETE');
        expect(deleteCall?.[1]?.body).toBe(JSON.stringify({ resetSettings: true }));
        expect(await screen.findByText(/Archivage des fiches Notion lancé/)).toBeInTheDocument();
        expect(await screen.findByText('0 commande(s) de test')).toBeInTheDocument();
    });

    it('ne supprime rien si la confirmation est annulée', async () => {
        const fetchMock = mockApi();
        render(<ShopTestDataPanel remote />);
        fireEvent.click(await screen.findByRole('button', { name: /Supprimer les données de test/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
        await waitFor(() => expect(screen.queryByText('Supprimer les données de test de la boutique ?')).toBeNull());
        expect((fetchMock.mock.calls as Call[]).some(([, init]) => init?.method === 'DELETE')).toBe(false);
    });

    it('affiche la commande Notion en local, sans lancer de job', async () => {
        const fetchMock = mockApi();
        render(<ShopTestDataPanel remote={false} />);
        await deleteAndConfirm();
        expect(await screen.findByText(/--archive-orphans/)).toBeInTheDocument();
        expect((fetchMock.mock.calls as Call[]).some(([url]) => url === '/api/admin/jobs')).toBe(false);
    });

    it('signale un archivage Notion refusé après une suppression réussie', async () => {
        mockApi({ jobStatus: 409 });
        render(<ShopTestDataPanel remote />);
        await deleteAndConfirm();
        expect(await screen.findByText('Un job est déjà en cours.')).toBeInTheDocument();
    });

    it('désactive le bouton quand il n’y a rien à supprimer', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ counts: { ...EMPTY, settings: 3 } })),
        );
        render(<ShopTestDataPanel remote />);
        expect(await screen.findByText('0 commande(s) de test')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Supprimer les données de test/ })).toBeDisabled();
    });
});
