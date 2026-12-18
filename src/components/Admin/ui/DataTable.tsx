/**
 * Tableau de l'admin : en-tête collant, tri facultatif par colonne, ligne cliquable qui ouvre un détail.
 *
 * Responsabilité : une seule mise en forme des listes (commandes, demandes, registre…), dense à la manière de
 * Linear. Une ligne cliquable se choisit aussi au clavier : Tab jusqu'à elle, puis Entrée ou Espace.
 *
 * Sous 640 px (`max-sm:`), chaque ligne devient une carte : la première colonne en titre, les suivantes en lignes
 * « libellé · valeur » (libellé tiré de `header` par `data-label`), ou libellé au-dessus pour un texte long
 * (`mobileBlock`). L'en-tête disparaît, un menu « Trier par » le remplace. `mobileLayout="table"` garde le tableau (petites grilles de chiffres qui tiennent en largeur).
 * POURQUOI des cartes : sur un téléphone, les colonnes de droite (statut, montant, actions) sortaient de l'écran et
 * ne se voyaient qu'en faisant défiler le tableau à l'horizontale.
 *
 * Les lignes s'affichent par pages de `pageSize` (50 par défaut), puis « Afficher N de plus » ou « Tout afficher ».
 * Le tri porte sur toutes les lignes. POURQUOI : 190 astrophotos ou 252 pages SEO d'un bloc faisaient une page de
 * 20 000 à 60 000 px sur un téléphone. Le compte repart à une page quand la liste change (filtre, recherche).
 */
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import AdminButton from './AdminButton';
import EmptyState from './EmptyState';

export interface DataTableColumn<Row> {
    id: string;
    header: string;
    cell: (row: Row) => ReactNode;
    /** Valeur de tri ; sans elle, la colonne ne se trie pas. */
    sortValue?: (row: Row) => string | number;
    align?: 'left' | 'right';
    /**
     * Classes de largeur ou de troncature (`w-32`, `max-w-xs truncate`…). Une colonne masquée sur petit écran
     * (`hidden md:table-cell`) l'est aussi dans les cartes.
     */
    className?: string;
    /** Texte long (description, message) : dans une carte, libellé au-dessus et valeur pleine largeur à gauche. */
    mobileBlock?: boolean;
}

interface Props<Row> {
    columns: DataTableColumn<Row>[];
    rows: Row[];
    getRowId: (row: Row) => string;
    /** Rend les lignes cliquables. */
    onRowSelect?: (row: Row) => void;
    selectedId?: string | null;
    /** Nom de la ligne pour les lecteurs d'écran (« Ouvrir la commande de … »). */
    rowLabel?: (row: Row) => string;
    empty?: ReactNode;
    /** Légende lue par les lecteurs d'écran. */
    caption: string;
    /** Rendu sous 640 px : cartes (par défaut) ou tableau. */
    mobileLayout?: 'cards' | 'table';
    /** Lignes affichées avant « Afficher plus » (50 par défaut). */
    pageSize?: number;
}

/** Nombre de lignes affichées d'emblée par un `DataTable`. */
export const DEFAULT_PAGE_SIZE = 50;

type Sort = { columnId: string; direction: 'asc' | 'desc' } | null;

export default function DataTable<Row>({
    columns,
    rows,
    getRowId,
    onRowSelect,
    selectedId = null,
    rowLabel,
    empty,
    caption,
    mobileLayout = 'cards',
    pageSize = DEFAULT_PAGE_SIZE,
}: Props<Row>) {
    const isCards = mobileLayout === 'cards';
    const [sort, setSort] = useState<Sort>(null);
    // POURQUOI une signature plutôt que l'identité de `rows` : les panneaux recalculent la liste à chaque rendu (et
    // au rechargement automatique) ; seul un vrai changement de contenu (filtre, recherche) ramène à une page.
    const rowsSignature = `${rows.length}:${rows.length > 0 ? getRowId(rows[0]) : ''}`;
    const [paging, setPaging] = useState({ signature: rowsSignature, visibleCount: pageSize });
    if (paging.signature !== rowsSignature) setPaging({ signature: rowsSignature, visibleCount: pageSize });
    const visibleCount = paging.signature === rowsSignature ? paging.visibleCount : pageSize;
    const showMore = (count: number) => setPaging({ signature: rowsSignature, visibleCount: count });

    const sortedRows = useMemo(() => {
        const column = sort && columns.find((candidate) => candidate.id === sort.columnId);
        if (!sort || !column?.sortValue) return rows;
        const value = column.sortValue;
        const factor = sort.direction === 'asc' ? 1 : -1;
        return [...rows].sort((left, right) => {
            const a = value(left);
            const b = value(right);
            return (
                (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'fr')) *
                factor
            );
        });
    }, [rows, columns, sort]);

    const toggleSort = (columnId: string) =>
        setSort((current) =>
            current?.columnId === columnId
                ? current.direction === 'asc'
                    ? { columnId, direction: 'desc' }
                    : null
                : { columnId, direction: 'asc' },
        );

    const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: Row) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onRowSelect?.(row);
    };

    // POURQUOI : une phrase seule devient un `EmptyState`, pour que toutes les listes vides se ressemblent.
    if (rows.length === 0) {
        if (empty === undefined || typeof empty === 'string') return <EmptyState title={empty ?? 'Rien à afficher.'} />;
        return <>{empty}</>;
    }

    const sortableColumns = columns.filter((column) => column.sortValue);
    const sortKey = sort ? `${sort.columnId}:${sort.direction}` : '';
    const onMobileSortChange = (value: string) => {
        const [columnId, direction] = value.split(':');
        setSort(columnId ? { columnId, direction: direction === 'desc' ? 'desc' : 'asc' } : null);
    };

    return (
        <div className="flex flex-col gap-2">
            {isCards && sortableColumns.length > 0 && (
                <label className="flex items-center gap-2 self-end text-xs whitespace-nowrap text-mp-text-muted sm:hidden">
                    Trier par
                    <select
                        value={sortKey}
                        onChange={(event) => onMobileSortChange(event.target.value)}
                        className="admin-input min-h-touch w-auto py-1"
                    >
                        <option value="">ordre par défaut</option>
                        {sortableColumns.map((column) => [
                            <option key={`${column.id}:asc`} value={`${column.id}:asc`}>
                                {column.header} ↑
                            </option>,
                            <option key={`${column.id}:desc`} value={`${column.id}:desc`}>
                                {column.header} ↓
                            </option>,
                        ])}
                    </select>
                </label>
            )}
            <div className="overflow-x-auto rounded-lg border border-mp-border">
                <table className={`w-full text-left text-sm ${isCards ? CARD_TABLE : ''}`}>
                    <caption className="sr-only">{caption}</caption>
                    <thead
                        className={`sticky top-0 bg-mp-bg-secondary text-xs text-mp-text-muted ${isCards ? 'max-sm:hidden' : ''}`}
                    >
                        <tr>
                            {columns.map((column) => {
                                const direction = sort?.columnId === column.id ? sort.direction : null;
                                return (
                                    <th
                                        key={column.id}
                                        scope="col"
                                        aria-sort={
                                            direction ? (direction === 'asc' ? 'ascending' : 'descending') : undefined
                                        }
                                        className={`px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''} ${column.className ?? ''}`}
                                    >
                                        {column.sortValue ? (
                                            <button
                                                type="button"
                                                onClick={() => toggleSort(column.id)}
                                                className="inline-flex items-center gap-1 mouse:hover:text-mp-text-heading"
                                            >
                                                {column.header}
                                                <span aria-hidden="true">
                                                    {direction === 'asc' ? '↑' : direction === 'desc' ? '↓' : '↕'}
                                                </span>
                                            </button>
                                        ) : (
                                            column.header
                                        )}
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-mp-border">
                        {sortedRows.slice(0, visibleCount).map((row) => {
                            const id = getRowId(row);
                            const isSelected = id === selectedId;
                            return (
                                <tr
                                    key={id}
                                    tabIndex={onRowSelect ? 0 : undefined}
                                    aria-label={onRowSelect && rowLabel ? rowLabel(row) : undefined}
                                    onClick={onRowSelect ? () => onRowSelect(row) : undefined}
                                    onKeyDown={onRowSelect ? (event) => onRowKeyDown(event, row) : undefined}
                                    className={`${isCards ? CARD_ROW : ''} ${onRowSelect ? 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-mp-accent mouse:hover:bg-mp-accent/5' : ''} ${isSelected ? 'bg-mp-accent/10' : ''}`}
                                >
                                    {columns.map((column, index) => (
                                        <td
                                            key={column.id}
                                            data-label={isCards && index > 0 ? column.header : undefined}
                                            className={`h-10 px-3 py-1.5 text-mp-text-body ${column.align === 'right' ? 'text-right font-mono' : ''} ${column.className ?? ''} ${isCards ? cardCellClass(column, index) : ''}`}
                                        >
                                            {column.cell(row)}
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {sortedRows.length > visibleCount && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-mp-text-muted">
                    <span role="status">
                        {visibleCount} sur {sortedRows.length}
                    </span>
                    <span className="flex gap-2">
                        <AdminButton onClick={() => showMore(visibleCount + pageSize)}>
                            Afficher {Math.min(pageSize, sortedRows.length - visibleCount)} de plus
                        </AdminButton>
                        <AdminButton variant="ghost" onClick={() => showMore(sortedRows.length)}>
                            Tout afficher
                        </AdminButton>
                    </span>
                </div>
            )}
        </div>
    );
}

const CARD_TABLE = 'max-sm:block max-sm:[&>tbody]:block';
const CARD_ROW = 'max-sm:flex max-sm:flex-col max-sm:gap-1 max-sm:px-3 max-sm:py-2.5';
// POURQUOI ces remises à zéro : les largeurs et troncatures pensées pour une colonne (`w-28`, `max-w-0`,
// `truncate`) écraseraient la valeur dans une carte.
const CARD_CELL_RESET =
    'max-sm:h-auto max-sm:w-auto max-sm:max-w-none max-sm:p-0 max-sm:overflow-visible max-sm:whitespace-normal';
const CARD_TITLE_CELL = 'max-sm:block max-sm:pb-0.5';
const CARD_LABEL =
    'max-sm:before:shrink-0 max-sm:before:text-left max-sm:before:font-sans max-sm:before:text-xs max-sm:before:text-mp-text-muted max-sm:before:content-[attr(data-label)]';
const CARD_FIELD_CELL = `max-sm:flex max-sm:min-h-6 max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:text-right ${CARD_LABEL}`;
const CARD_BLOCK_CELL = `max-sm:flex max-sm:flex-col max-sm:items-start max-sm:gap-0.5 max-sm:text-left ${CARD_LABEL}`;

/**
 * Classes d'une cellule dans le rendu en cartes (sous 640 px).
 *
 * @param column - Colonne de la cellule.
 * @param index - Rang de la colonne : la première sert de titre à la carte.
 * @returns Les classes `max-sm:` de la cellule.
 */
function cardCellClass<Row>(column: DataTableColumn<Row>, index: number): string {
    // POURQUOI : une colonne déjà masquée sur petit écran le reste ; `max-sm:flex` la ferait réapparaître.
    if (/(^|\s)hidden(\s|$)/.test(column.className ?? '')) return '';
    if (index === 0) return `${CARD_CELL_RESET} ${CARD_TITLE_CELL}`;
    return `${CARD_CELL_RESET} ${column.mobileBlock ? CARD_BLOCK_CELL : CARD_FIELD_CELL}`;
}
