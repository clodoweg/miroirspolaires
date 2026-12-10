import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ContentTableView, { type ContentTableRow } from './ContentTableView';

const ROWS: ContentTableRow[] = [
    {
        year: '2026',
        slug: 'fjords',
        title: 'Fjords fictifs',
        date: '2026-09-02',
        description: 'Un récit.',
        image: 'cover.jpg',
        tags: ['Norvège'],
    },
    {
        year: '2025',
        slug: 'brouillon',
        title: 'Brouillon fictif',
        date: '2025',
        description: '',
        image: '',
        draft: true,
        tags: ['Islande'],
    },
];

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ missingAltCount: 2, missingAltsByEntry: { '2026/fjords': 2 }, missingSeo: [] }), {
            headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/admin/voyages');
});

afterEach(() => vi.unstubAllGlobals());

function renderView(onSelect = vi.fn(), onCreate = vi.fn()) {
    render(
        <ContentTableView
            scope="voyages"
            rows={ROWS}
            onSelect={onSelect}
            onCreate={onCreate}
            createLabel="Nouveau voyage"
            tagLabel="Pays"
            allTagsLabel="Tous les pays"
        />,
    );
    return { onSelect, onCreate };
}

describe('ContentTableView', () => {
    it('affiche la complétude, y compris les alts manquants du serveur', async () => {
        renderView();
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/content-gaps?scope=voyages');
        expect(await screen.findByText('Alts des images (2 images)')).toBeInTheDocument();
        expect(screen.getByText('Couverture')).toBeInTheDocument();
        expect(screen.getByText('brouillon')).toBeInTheDocument();
    });

    it('filtre par complétude, garde le filtre dans l’URL et par pays', async () => {
        renderView();
        await screen.findByText('Alts des images (2 images)');
        fireEvent.click(screen.getByRole('tab', { name: /Brouillons/ }));
        expect(screen.queryByText('Fjords fictifs')).not.toBeInTheDocument();
        expect(window.location.search).toBe('?filtre=drafts');
        fireEvent.click(screen.getByRole('tab', { name: /Tous/ }));
        expect(window.location.search).toBe('');
        fireEvent.change(screen.getByLabelText('Pays'), { target: { value: 'Norvège' } });
        expect(screen.queryByText('Brouillon fictif')).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Alts manquants/ })).toHaveTextContent('1');
    });

    it('ouvre une entrée et crée un brouillon', async () => {
        const { onSelect, onCreate } = renderView();
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir Fjords fictifs' }));
        expect(onSelect).toHaveBeenCalledWith('2026', 'fjords');
        fireEvent.click(screen.getByRole('button', { name: /Nouveau voyage/ }));
        expect(onCreate).toHaveBeenCalled();
    });

    it('reste utilisable sans les manques du serveur', async () => {
        fetchMock.mockRejectedValue(new Error('réseau'));
        renderView();
        const row = await screen.findByRole('row', { name: 'Ouvrir Fjords fictifs' });
        expect(within(row).getByText('complet')).toBeInTheDocument();
    });
});
