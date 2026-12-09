import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AstroPhotosPanel from './AstroPhotosPanel';

const base = {
    Uploaded: '2026-11-23T10:00:00Z',
    Type: 'Nébuleuse',
    Url: 'https://example.org/photo',
    year: '2026',
    hasRaw: true,
    hasMini: true,
    hasAlt: true,
    hasWiki: true,
    hasDetails: true,
    hasSeo: true,
    hasAnnotation: true,
};

const photos = [
    { ...base, ID: 'aaa111', Title: 'Nébuleuse d’Orion', Constellation: 'Orion' },
    { ...base, ID: 'bbb222', Title: 'Galaxie du Triangle', Constellation: 'Triangle', hasWiki: false, hasSeo: false },
    { ...base, ID: 'ccc333', Title: 'Amas des Pléiades', Constellation: 'Taureau', hasMini: false },
];

beforeEach(() => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify(photos), { status: 200 })),
    );
    window.history.replaceState(null, '', '/admin/astrophotos');
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('AstroPhotosPanel', () => {
    it('liste les photos avec leur complétude et filtre par onglet', async () => {
        render(<AstroPhotosPanel />);
        expect(await screen.findByText('Nébuleuse d’Orion')).toBeInTheDocument();
        expect(screen.getByText('complète')).toBeInTheDocument();
        expect(screen.getByText('2 manques')).toBeInTheDocument();
        expect(screen.getByText('Miniature')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: /Sans Wikipedia/ }));
        expect(screen.queryByText('Nébuleuse d’Orion')).not.toBeInTheDocument();
        expect(screen.getByText('Galaxie du Triangle')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: /Toutes/ }));
        fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'pleiades' } });
        expect(screen.getByText('Amas des Pléiades')).toBeInTheDocument();
        expect(screen.queryByText('Galaxie du Triangle')).not.toBeInTheDocument();
    });

    it('ouvre le filtre demandé par l’URL, anciennes valeurs comprises', async () => {
        window.history.replaceState(null, '', '/admin/astrophotos?filtre=missing-mini');
        render(<AstroPhotosPanel />);
        expect(await screen.findByText('Amas des Pléiades')).toBeInTheDocument();
        expect(screen.queryByText('Nébuleuse d’Orion')).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Médias manquants/ })).toHaveAttribute('aria-selected', 'true');
    });

    it('ouvre le tiroir de détail avec la liste de contrôle et les actions', async () => {
        render(<AstroPhotosPanel />);
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir Galaxie du Triangle' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('Liste de contrôle')).toBeInTheDocument();
        expect(within(dialog).getByText('Dans Claude Code : /generate-seo astro.')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Éditer la fiche' })).toBeInTheDocument();
        expect(within(dialog).getByRole('link', { name: 'Retraiter la photo' })).toHaveAttribute(
            'href',
            '/admin/astrophotos/importer?refresh=bbb222',
        );
        expect(within(dialog).getByRole('link', { name: /AstroBin/ })).toHaveAttribute(
            'href',
            'https://example.org/photo',
        );
    });

    it('édite la fiche dans le tiroir, sans seconde fenêtre, et enregistre', async () => {
        const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
            url === '/api/admin/astrophotos/update'
                ? new Response(JSON.stringify({ ok: true }), { status: 200 })
                : new Response(JSON.stringify(photos), { status: 200 }),
        );
        vi.stubGlobal('fetch', fetchMock);
        render(<AstroPhotosPanel />);
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir Galaxie du Triangle' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Éditer la fiche' }));

        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(within(dialog).queryByText('Liste de contrôle')).not.toBeInTheDocument();
        fireEvent.change(within(dialog).getByLabelText(/Meta description/), {
            target: { value: 'Galaxie du Triangle, M33.' },
        });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

        await waitFor(() => expect(within(dialog).getByText('Liste de contrôle')).toBeInTheDocument());
        const updateCall = fetchMock.mock.calls.find(([url]) => url === '/api/admin/astrophotos/update');
        expect(JSON.parse(String((updateCall?.[1] as RequestInit).body))).toMatchObject({
            id: 'bbb222',
            seo: 'Galaxie du Triangle, M33.',
        });
    });

    it('annule l’édition et revient au détail', async () => {
        render(<AstroPhotosPanel />);
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir Galaxie du Triangle' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Éditer la fiche' }));
        fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
        expect(within(dialog).getByText('Liste de contrôle')).toBeInTheDocument();
    });
});
