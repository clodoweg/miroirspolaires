/**
 * Tableau de l'admin : en-tête collant, tri facultatif par colonne, ligne cliquable qui ouvre un détail.
 *
 * Responsabilité : une seule mise en forme des listes (commandes, demandes, registre…), dense à la manière de
 * Linear. Une ligne cliquable se choisit aussi au clavier : Tab jusqu'à elle, puis Entrée ou Espace.
 */
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import EmptyState from './EmptyState';

export interface DataTableColumn<Row> {
    id: string;
    header: string;
    cell: (row: Row) => ReactNode;
    /** Valeur de tri ; sans elle, la colonne ne se trie pas. */
    sortValue?: (row: Row) => string | number;
    align?: 'left' | 'right';
    /** Classes de largeur ou de troncature (`w-32`, `max-w-xs truncate`…). */
    className?: string;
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
}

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
}: Props<Row>) {
    const [sort, setSort] = useState<Sort>(null);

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

    return (
        <div className="overflow-x-auto rounded-lg border border-mp-border">
            <table className="w-full text-left text-sm">
                <caption className="sr-only">{caption}</caption>
                <thead className="sticky top-0 bg-mp-bg-secondary text-xs text-mp-text-muted">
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
                    {sortedRows.map((row) => {
                        const id = getRowId(row);
                        const isSelected = id === selectedId;
                        return (
                            <tr
                                key={id}
                                tabIndex={onRowSelect ? 0 : undefined}
                                aria-label={onRowSelect && rowLabel ? rowLabel(row) : undefined}
                                onClick={onRowSelect ? () => onRowSelect(row) : undefined}
                                onKeyDown={onRowSelect ? (event) => onRowKeyDown(event, row) : undefined}
                                className={`${onRowSelect ? 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-mp-accent mouse:hover:bg-mp-accent/5' : ''} ${isSelected ? 'bg-mp-accent/10' : ''}`}
                            >
                                {columns.map((column) => (
                                    <td
                                        key={column.id}
                                        className={`h-10 px-3 py-1.5 text-mp-text-body ${column.align === 'right' ? 'text-right font-mono' : ''} ${column.className ?? ''}`}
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
    );
}
