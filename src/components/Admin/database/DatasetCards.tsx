/**
 * Cartes des pages de tables Turso (exoplanètes, étoiles variables, comètes, astéroïdes).
 *
 * Responsabilité : une seule mise en forme pour les valeurs extrêmes, les répartitions et les sources des
 * quatre jeux de données, au lieu de quatre copies du même tableau.
 */
import type { ReactNode } from 'react';
import Card from '../ui/Card';
import DataTable, { type DataTableColumn } from '../ui/DataTable';
import { formatDecimal, formatInteger } from '@/lib/admin/formats';
import type { StatRange } from './types';

export interface ExtremeRow {
    id: string;
    label: ReactNode;
    range: StatRange;
    /** Décimales du minimum, du maximum et de la moyenne. */
    digits: [number, number, number];
    unit?: ReactNode;
}

const withUnit = (value: number, digits: number, unit?: ReactNode) => (
    <>
        {formatDecimal(value, digits)}
        {unit && <span className="text-mp-text-muted"> {unit}</span>}
    </>
);

const EXTREME_COLUMNS: DataTableColumn<ExtremeRow>[] = [
    { id: 'label', header: 'Paramètre', cell: (row) => row.label },
    {
        id: 'min',
        header: 'Minimum',
        align: 'right',
        cell: (row) => withUnit(row.range.min, row.digits[0], row.unit),
    },
    {
        id: 'max',
        header: 'Maximum',
        align: 'right',
        cell: (row) => withUnit(row.range.max, row.digits[1], row.unit),
    },
    {
        id: 'avg',
        header: 'Moyenne',
        align: 'right',
        cell: (row) => withUnit(row.range.avg, row.digits[2], row.unit),
    },
];

/**
 * Valeurs extrêmes d'une table (minimum, maximum, moyenne par paramètre).
 *
 * @param props.title - Titre de la carte.
 * @param props.rows - Paramètres affichés.
 * @param props.className - Placement dans la grille.
 * @returns La carte.
 */
export function ExtremesCard({ title, rows, className }: { title: string; rows: ExtremeRow[]; className?: string }) {
    return (
        <Card title={title} className={className}>
            <DataTable
                columns={EXTREME_COLUMNS}
                rows={rows}
                getRowId={(row) => row.id}
                caption={title}
                mobileLayout="table"
            />
        </Card>
    );
}

export interface ShareItem {
    label: string;
    count: number;
}

/**
 * Répartition en barres (familles, constellations…). Le chiffre est toujours écrit : la barre n'est qu'un repère.
 *
 * @param props.title - Titre de la carte.
 * @param props.items - Entrées, dans l'ordre d'affichage.
 * @param props.total - Total pour les pourcentages ; sans lui, les barres se mesurent à la plus grande entrée.
 * @param props.unit - Nom accolé au nombre (« cibles »).
 * @returns La carte, ou rien sans entrée.
 */
export function ShareCard({
    title,
    items,
    total,
    unit,
}: {
    title: string;
    items: ShareItem[];
    total?: number;
    unit?: string;
}) {
    if (items.length === 0) return null;
    const reference = total ?? Math.max(...items.map((item) => item.count));
    return (
        <Card title={title}>
            <ul className="flex flex-col gap-3">
                {items.map((item) => {
                    const share = reference > 0 ? (item.count / reference) * 100 : 0;
                    return (
                        <li key={item.label} className="block">
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="truncate text-mp-text-body">{item.label}</span>
                                <span className="shrink-0 font-mono text-xs text-mp-text-muted">
                                    {formatInteger(item.count)}
                                    {unit && ` ${unit}`}
                                    {total !== undefined && ` · ${formatDecimal(share, 1)} %`}
                                </span>
                            </div>
                            <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-mp-border">
                                <div
                                    className="h-full rounded-full bg-mp-accent-strong"
                                    style={{ width: `${share}%` }}
                                />
                            </div>
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
}

export interface DataSource {
    name: string;
    description: string;
    /** Filtre, format ou rôle, en une ligne. */
    detail: string;
}

/**
 * Sources d'une table et ce que le pipeline en tire.
 *
 * @param props.sources - Sources, de la principale à la secondaire.
 * @param props.className - Placement dans la grille.
 * @returns La carte.
 */
export function SourcesCard({ sources, className }: { sources: DataSource[]; className?: string }) {
    return (
        <Card title="Sources" className={className}>
            <dl className="grid gap-4 md:grid-cols-2">
                {sources.map((source) => (
                    <div key={source.name} className="flex flex-col gap-1">
                        <dt className="text-sm font-medium text-mp-text-heading">{source.name}</dt>
                        <dd className="text-sm text-mp-text-body">{source.description}</dd>
                        <dd className="text-xs text-mp-text-muted">{source.detail}</dd>
                    </div>
                ))}
            </dl>
        </Card>
    );
}
