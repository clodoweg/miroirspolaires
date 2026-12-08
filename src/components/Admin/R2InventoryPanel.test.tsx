/**
 * Tests du panneau d'inventaire R2 : affichage par dossier, sélection des orphelins et suppression confirmée.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import R2InventoryPanel from './R2InventoryPanel';

const INVENTORY = {
    totalCount: 3,
    totalBytes: 3 * 1024 * 1024,
    prefixes: [{ prefix: 'blog/', count: 3, sizeBytes: 3 * 1024 * 1024 }],
    orphans: [
        { key: 'blog/2020/ancien/a.jpg', size: 2048, reason: 'Article supprimé' },
        { key: 'blog/2020/ancien/b.jpg', size: 2048, reason: 'Article supprimé' },
    ],
};

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('R2InventoryPanel', () => {
    it('supprime les orphelins cochés après confirmation', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (url === '/api/admin/r2/orphans') return Response.json({ deleted: ['blog/2020/ancien/a.jpg'] });
            return Response.json(INVENTORY);
        });
        vi.stubGlobal('fetch', fetchMock);
        render(<R2InventoryPanel />);

        expect(await screen.findByText('Fichiers dans le bucket')).toBeInTheDocument();
        expect(screen.getByRole('row', { name: /blog\/.*3 Mo/ })).toBeInTheDocument();
        // POURQUOI : à distance, la page ne lit pas le disque (route 501).
        expect(fetchMock.mock.calls.some(([url]) => url === '/api/admin/r2/status')).toBe(false);
        expect(screen.getByText('Article supprimé (2)')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('checkbox', { name: /blog\/2020\/ancien\/a\.jpg/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Supprimer la sélection (1)' }));
        const confirmButtons = await screen.findAllByRole('button', { name: 'Supprimer' });
        fireEvent.click(confirmButtons[confirmButtons.length - 1]);

        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/r2/orphans',
                expect.objectContaining({ body: JSON.stringify({ keys: ['blog/2020/ancien/a.jpg'] }) }),
            ),
        );
        await waitFor(() =>
            expect(fetchMock.mock.calls.filter(([url]) => url === '/api/admin/r2/inventory')).toHaveLength(2),
        );
    });

    it('coche tout un groupe et affiche une erreur de lecture', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json(INVENTORY)),
        );
        render(<R2InventoryPanel />);
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Tout cocher' }));
        expect(screen.getByRole('button', { name: 'Supprimer la sélection (2)' })).toBeEnabled();
        cleanup();

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ error: 'R2 injoignable' }, { status: 502 })),
        );
        render(<R2InventoryPanel />);
        expect(await screen.findByText(/R2 injoignable/)).toBeInTheDocument();
    });

    it('en local, compare src/assets et R2, et range les suppressions dans le tiroir du dossier', async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (url === '/api/admin/r2/status') {
                return Response.json({
                    local: {
                        totalFiles: 2,
                        totalSize: 4 * 1024 ** 3,
                        categories: { blog: { files: 2, size: 4 * 1024 ** 3, hasMissingR2: true } },
                    },
                    r2: { totalFiles: 1, totalSize: 1024, categories: { blog: { files: 1, size: 1024 } } },
                });
            }
            if (url === '/api/admin/r2/delete') return Response.json({ ok: true });
            return Response.json({ ...INVENTORY, orphans: [] });
        });
        vi.stubGlobal('fetch', fetchMock);
        render(<R2InventoryPanel local />);

        expect(await screen.findByText(/En local : 2 fichiers, 4 Go/)).toBeInTheDocument();
        expect(screen.getAllByText('manque sur R2').length).toBeGreaterThan(0);
        expect(screen.queryByRole('button', { name: 'Vider sur R2' })).toBeNull();

        fireEvent.click(screen.getByRole('row', { name: 'Ouvrir le dossier blog' }));
        fireEvent.click(await screen.findByRole('button', { name: /Vider sur R2/ }));
        const confirmButtons = await screen.findAllByRole('button', { name: 'Vider sur R2' });
        fireEvent.click(confirmButtons[confirmButtons.length - 1]);

        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/r2/delete',
                expect.objectContaining({ body: JSON.stringify({ target: 'r2', folder: 'blog' }) }),
            ),
        );
    });
});
