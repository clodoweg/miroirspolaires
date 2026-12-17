import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, useConfirm } from '../ConfirmDialog';
import Callout from './Callout';
import DataTable, { type DataTableColumn } from './DataTable';
import Drawer from './Drawer';
import FilterBar, { FilterSearch, FilterSelect } from './FilterBar';
import FilterTabs from './FilterTabs';
import ListThumbnail from './ListThumbnail';
import OverflowMenu from './OverflowMenu';
import StatusBadge from './StatusBadge';

beforeAll(() => {
    // POURQUOI : selon la version de happy-dom, `showModal` peut manquer ; on simule l'attribut `open`.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

interface Row {
    id: string;
    name: string;
    amount: number;
}

const rows: Row[] = [
    { id: 'a', name: 'Béa', amount: 30 },
    { id: 'b', name: 'Alain', amount: 10 },
    { id: 'c', name: 'Chloé', amount: 20 },
];

const columns: DataTableColumn<Row>[] = [
    { id: 'name', header: 'Nom', cell: (row) => row.name, sortValue: (row) => row.name },
    { id: 'amount', header: 'Montant', cell: (row) => row.amount, sortValue: (row) => row.amount, align: 'right' },
];

const names = () =>
    screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0].textContent);

describe('DataTable', () => {
    it('trie par colonne : croissant, décroissant, puis ordre d’origine', () => {
        render(<DataTable caption="Liste" columns={columns} rows={rows} getRowId={(row) => row.id} />);
        const sortByAmount = screen.getByRole('button', { name: /Montant/ });
        fireEvent.click(sortByAmount);
        expect(names()).toEqual(['Alain', 'Chloé', 'Béa']);
        expect(screen.getByRole('columnheader', { name: /Montant/ })).toHaveAttribute('aria-sort', 'ascending');
        fireEvent.click(sortByAmount);
        expect(names()).toEqual(['Béa', 'Chloé', 'Alain']);
        fireEvent.click(sortByAmount);
        expect(names()).toEqual(['Béa', 'Alain', 'Chloé']);
        fireEvent.click(screen.getByRole('button', { name: /Nom/ }));
        expect(names()).toEqual(['Alain', 'Béa', 'Chloé']);
    });

    it('affiche les lignes par pages, trie sur toutes, et repart à une page quand la liste change', () => {
        const many: Row[] = Array.from({ length: 5 }, (_, index) => ({
            id: String(index),
            name: `Nom ${index}`,
            amount: index,
        }));
        const { rerender } = render(
            <DataTable caption="Liste" columns={columns} rows={many} getRowId={(row) => row.id} pageSize={2} />,
        );
        expect(names()).toEqual(['Nom 0', 'Nom 1']);
        expect(screen.getByRole('status')).toHaveTextContent('2 sur 5');

        fireEvent.click(screen.getByRole('button', { name: /Montant/ }));
        fireEvent.click(screen.getByRole('button', { name: /Montant/ }));
        expect(names()).toEqual(['Nom 4', 'Nom 3']);

        fireEvent.click(screen.getByRole('button', { name: 'Afficher 2 de plus' }));
        expect(names()).toHaveLength(4);
        fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
        expect(names()).toHaveLength(5);
        expect(screen.queryByRole('button', { name: 'Tout afficher' })).toBeNull();

        rerender(
            <DataTable
                caption="Liste"
                columns={columns}
                rows={many.slice(1)}
                getRowId={(row) => row.id}
                pageSize={2}
            />,
        );
        expect(names()).toHaveLength(2);
    });

    it('ouvre une ligne au clic, à Entrée et à Espace', () => {
        const onRowSelect = vi.fn();
        render(
            <DataTable
                caption="Liste"
                columns={columns}
                rows={rows}
                getRowId={(row) => row.id}
                onRowSelect={onRowSelect}
                rowLabel={(row) => `Ouvrir ${row.name}`}
            />,
        );
        const row = screen.getByRole('row', { name: 'Ouvrir Alain' });
        fireEvent.click(row);
        fireEvent.keyDown(row, { key: 'Enter' });
        fireEvent.keyDown(row, { key: ' ' });
        fireEvent.keyDown(row, { key: 'a' });
        expect(onRowSelect).toHaveBeenCalledTimes(3);
        expect(onRowSelect).toHaveBeenCalledWith(rows[1]);
        expect(row).toHaveAttribute('tabindex', '0');
    });

    it('affiche l’état vide à la place du tableau', () => {
        render(
            <DataTable caption="Liste" columns={columns} rows={[]} getRowId={(row) => row.id} empty={<p>Rien</p>} />,
        );
        expect(screen.getByText('Rien')).toBeInTheDocument();
        expect(screen.queryByRole('table')).toBeNull();
    });

    it('prépare les cartes mobiles : libellés des colonnes hors la première, colonnes masquées laissées de côté', () => {
        const withHidden: DataTableColumn<Row>[] = [
            ...columns,
            { id: 'note', header: 'Note', cell: () => 'x', className: 'hidden md:table-cell' },
        ];
        render(<DataTable caption="Liste" columns={withHidden} rows={rows} getRowId={(row) => row.id} />);
        const [nameCell, amountCell, noteCell] = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
        expect(nameCell).not.toHaveAttribute('data-label');
        expect(amountCell).toHaveAttribute('data-label', 'Montant');
        expect(amountCell.className).toContain('max-sm:flex');
        // POURQUOI : `max-sm:flex` ferait réapparaître sur téléphone une colonne masquée sur petit écran.
        expect(noteCell.className).not.toContain('max-sm:flex');
    });

    it('trie depuis le menu « Trier par » des cartes mobiles', () => {
        render(<DataTable caption="Liste" columns={columns} rows={rows} getRowId={(row) => row.id} />);
        const sortMenu = screen.getByRole('combobox', { name: 'Trier par' });
        fireEvent.change(sortMenu, { target: { value: 'amount:desc' } });
        expect(names()).toEqual(['Béa', 'Chloé', 'Alain']);
        expect(screen.getByRole('columnheader', { name: /Montant/ })).toHaveAttribute('aria-sort', 'descending');
        fireEvent.change(sortMenu, { target: { value: '' } });
        expect(names()).toEqual(['Béa', 'Alain', 'Chloé']);
    });

    it('garde le tableau sur téléphone avec mobileLayout="table"', () => {
        render(
            <DataTable caption="Liste" columns={columns} rows={rows} getRowId={(row) => row.id} mobileLayout="table" />,
        );
        expect(screen.queryByRole('combobox', { name: 'Trier par' })).toBeNull();
        expect(screen.getAllByRole('cell')[1]).not.toHaveAttribute('data-label');
    });
});

describe('FilterTabs', () => {
    function Harness() {
        const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
        return (
            <FilterTabs
                label="Filtres"
                value={value}
                onChange={setValue}
                tabs={[
                    { value: 'a', label: 'Un', count: 1200 },
                    { value: 'b', label: 'Deux' },
                    { value: 'c', label: 'Trois' },
                ]}
            />
        );
    }

    it('change d’onglet au clic et aux flèches, en bouclant', () => {
        render(<Harness />);
        const first = screen.getByRole('tab', { name: /Un/ });
        expect(first).toHaveAttribute('aria-selected', 'true');
        expect(first.textContent?.replace(/\s/g, '')).toBe('Un1200');
        fireEvent.keyDown(first, { key: 'ArrowLeft' });
        expect(screen.getByRole('tab', { name: 'Trois' })).toHaveAttribute('aria-selected', 'true');
        fireEvent.keyDown(screen.getByRole('tab', { name: 'Trois' }), { key: 'ArrowRight' });
        expect(first).toHaveAttribute('aria-selected', 'true');
        fireEvent.click(screen.getByRole('tab', { name: 'Deux' }));
        expect(screen.getByRole('tab', { name: 'Deux' })).toHaveAttribute('tabindex', '0');
    });
});

describe('FilterBar', () => {
    function Harness() {
        const [tab, setTab] = useState<'a' | 'b'>('a');
        const [search, setSearch] = useState('');
        const [year, setYear] = useState('all');
        return (
            <>
                <FilterBar<'a' | 'b'>
                    tabs={{
                        label: 'Filtre',
                        value: tab,
                        onChange: setTab,
                        tabs: [
                            { value: 'a', label: 'A', count: 2 },
                            { value: 'b', label: 'B' },
                        ],
                    }}
                >
                    <FilterSearch value={search} onChange={setSearch} placeholder="Titre" />
                    <FilterSelect
                        label="Année"
                        value={year}
                        onChange={setYear}
                        options={[
                            { value: 'all', label: 'Toutes les années' },
                            { value: '2026', label: '2026' },
                        ]}
                    />
                </FilterBar>
                <output>{`${tab}|${search}|${year}`}</output>
            </>
        );
    }

    it('réunit onglets, recherche et listes, chacun avec un libellé accessible', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('tab', { name: 'B' }));
        fireEvent.change(screen.getByRole('searchbox', { name: 'Rechercher' }), { target: { value: 'orion' } });
        fireEvent.change(screen.getByRole('combobox', { name: 'Année' }), { target: { value: '2026' } });
        expect(screen.getByRole('status')).toHaveTextContent('b|orion|2026');
    });

    it('se passe d’onglets', () => {
        render(
            <FilterBar>
                <FilterSearch value="" onChange={() => {}} placeholder="Titre" />
            </FilterBar>,
        );
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
        expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'Titre');
    });
});

describe('OverflowMenu', () => {
    it('ouvre ses actions, se parcourt au clavier et se ferme par Échap', () => {
        const onDelete = vi.fn();
        render(
            <OverflowMenu
                label="Autres actions"
                items={[
                    { label: 'Envoyer sur R2', onSelect: () => {} },
                    { label: 'Supprimer', onSelect: onDelete, tone: 'danger' },
                ]}
            />,
        );
        const trigger = screen.getByRole('button', { name: 'Autres actions' });
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(trigger);
        const menu = screen.getByRole('menu', { name: 'Autres actions' });
        const [first, second] = within(menu).getAllByRole('menuitem');
        expect(first).toHaveFocus();
        fireEvent.keyDown(menu, { key: 'ArrowDown' });
        expect(second).toHaveFocus();
        fireEvent.keyDown(menu, { key: 'Escape' });
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();

        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole('menuitem', { name: 'Supprimer' }));
        expect(onDelete).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
});

describe('Drawer', () => {
    it('ne rend son contenu qu’ouvert et se ferme par le bouton ou le fond', () => {
        const onClose = vi.fn();
        const { rerender } = render(
            <Drawer open={false} onClose={onClose} title="Détail">
                Contenu
            </Drawer>,
        );
        expect(screen.queryByText('Contenu')).toBeNull();
        rerender(
            <Drawer open onClose={onClose} title="Détail" footer={<button type="button">Agir</button>}>
                Contenu
            </Drawer>,
        );
        expect(screen.getByText('Contenu')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Détail' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
        fireEvent.click(screen.getByText('Contenu').closest('dialog') as HTMLDialogElement);
        expect(onClose).toHaveBeenCalledTimes(2);
    });

    it('bloque le défilement de la page tant qu’il est ouvert', () => {
        const { rerender } = render(
            <Drawer open onClose={() => {}} title="Détail" size="full">
                Contenu
            </Drawer>,
        );
        expect(document.documentElement.style.overflow).toBe('hidden');
        expect(screen.getByText('Contenu').closest('dialog')).toHaveClass('max-w-none');
        rerender(
            <Drawer open={false} onClose={() => {}} title="Détail" size="full">
                Contenu
            </Drawer>,
        );
        expect(document.documentElement.style.overflow).toBe('');
    });

    it('reste ouvert sous une confirmation, qui se ferme seule à Échap', async () => {
        const onClose = vi.fn();
        function DrawerWithConfirm() {
            const confirm = useConfirm();
            return (
                <Drawer
                    open
                    onClose={onClose}
                    title="Détail"
                    footer={
                        <button type="button" onClick={() => void confirm({ title: 'Annuler la commande ?' })}>
                            Annuler…
                        </button>
                    }
                >
                    Contenu
                </Drawer>
            );
        }
        render(
            <ConfirmProvider>
                <DrawerWithConfirm />
            </ConfirmProvider>,
        );
        const dialog = screen.getByText('Contenu').closest('dialog') as HTMLDialogElement;
        expect(dialog.open).toBe(true);

        fireEvent.click(screen.getByRole('button', { name: 'Annuler…' }));
        expect(await screen.findByRole('heading', { name: 'Annuler la commande ?' })).toBeInTheDocument();
        expect(dialog.open).toBe(true);
        const confirmDialog = screen.getByRole('heading', { name: 'Annuler la commande ?' }).closest('dialog')!;

        act(() => {
            fireEvent(confirmDialog, new Event('cancel', { cancelable: true }));
        });
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'Annuler la commande ?' })).toBeNull());
        expect(dialog.open).toBe(true);
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('StatusBadge et Callout', () => {
    it('donne un symbole en plus de la couleur', () => {
        render(<StatusBadge tone="success">Envoyée</StatusBadge>);
        expect(screen.getByText('Envoyée').textContent).toBe('✓Envoyée');
    });

    it('n’annonce comme alerte que les erreurs', () => {
        const { rerender } = render(<Callout title="Info">Détail</Callout>);
        expect(screen.queryByRole('alert')).toBeNull();
        rerender(<Callout tone="danger" title="Erreur" />);
        expect(screen.getByRole('alert')).toHaveTextContent('Erreur');
    });
});

describe('ListThumbnail', () => {
    it('essaie l’URL suivante quand une image échoue, puis affiche un emplacement vide', () => {
        const { container } = render(<ListThumbnail urls={['/a.jpg', '/b.jpg']} />);
        expect(container.querySelector('img')).toHaveAttribute('src', '/a.jpg');
        fireEvent.error(container.querySelector('img')!);
        expect(container.querySelector('img')).toHaveAttribute('src', '/b.jpg');
        fireEvent.error(container.querySelector('img')!);
        expect(container.querySelector('img')).toBeNull();
        expect(screen.getByTestId('image-off-icon')).toBeInTheDocument();
    });

    it('affiche l’emplacement vide sans URL', () => {
        const { container } = render(<ListThumbnail />);
        expect(container.querySelector('img')).toBeNull();
    });
});
