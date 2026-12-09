/**
 * Liste des articles de blog ou des récits de voyage, affichée par les éditeurs tant qu'aucune entrée n'est ouverte.
 *
 * Responsabilité : en-tête du registre avec l'action de création, recherche, filtres (année, catégorie ou pays),
 * onglets de complétude (`content-completeness.ts`, gardés dans `?filtre=`) et tableau compact. Une ligne ouvre
 * l'entrée dans l'éditeur. Les alts et le SEO manquants viennent de `/api/admin/content-gaps`.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { normalizeForSearch } from '@/lib/admin/command-palette';
import {
    getContentChecks,
    getContentListFilters,
    matchesContentListFilter,
    parseContentListFilter,
    type ContentGapsSummary,
    type ContentListFilter,
    type ContentListRow,
    type ContentScope,
} from '@/lib/admin/content-completeness';
import { formatDate } from '@/lib/admin/formats';
import PageHeader from '../PageHeader';
import AdminButton from '../ui/AdminButton';
import DataTable, { type DataTableColumn } from '../ui/DataTable';
import FilterTabs from '../ui/FilterTabs';
import ListThumbnail from '../ui/ListThumbnail';
import StatusBadge from '../ui/StatusBadge';

export interface ContentTableRow extends ContentListRow {
    /** Date affichée (ISO `AAAA-MM-JJ`), ou l'année seule. */
    date?: string;
    /** Catégories (blog) ou pays (voyages), pour la colonne et le filtre. */
    tags: string[];
    /** Miniature de la couverture, URL par ordre de préférence (`list-thumbnails.ts`). */
    thumbnailUrls?: string[];
}

interface Props {
    scope: ContentScope;
    rows: ContentTableRow[];
    loading?: boolean;
    onSelect: (year: string, slug: string) => void;
    onCreate: () => void;
    createLabel: string;
    /** Libellé de la colonne et du filtre `tags` (« Catégorie », « Pays »). */
    tagLabel: string;
    /** Contenu ajouté sous l'en-tête (rappels, avis). */
    children?: ReactNode;
}

function readInitialFilter(scope: ContentScope): ContentListFilter {
    if (typeof window === 'undefined') return 'all';
    return parseContentListFilter(scope, new URLSearchParams(window.location.search).get('filtre'));
}

/**
 * Vue de liste d'un domaine de contenu.
 *
 * @param props.scope - `blog` ou `voyages`.
 * @param props.rows - Entrées listées par l'API du domaine.
 * @param props.onSelect - Ouvre une entrée dans l'éditeur.
 * @param props.onCreate - Ouvre un nouveau brouillon.
 * @returns La vue.
 */
export default function ContentTableView({
    scope,
    rows,
    loading = false,
    onSelect,
    onCreate,
    createLabel,
    tagLabel,
    children,
}: Props) {
    const [gaps, setGaps] = useState<ContentGapsSummary | null>(null);
    const [search, setSearch] = useState('');
    const [year, setYear] = useState('all');
    const [tag, setTag] = useState('all');
    const [filter, setFilter] = useState<ContentListFilter>(() => readInitialFilter(scope));

    useEffect(() => {
        let cancelled = false;
        fetch(`/api/admin/content-gaps?scope=${scope}`)
            .then((response) => (response.ok ? response.json() : null))
            .then((data: ContentGapsSummary | null) => {
                if (!cancelled && data?.missingAltsByEntry) setGaps(data);
            })
            // POURQUOI : sans les manques du serveur, la liste reste utilisable (contrôles d'alts et SEO omis).
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [scope]);

    const changeFilter = (next: ContentListFilter) => {
        setFilter(next);
        // POURQUOI : garder le filtre dans l'URL pour les liens du tableau de bord et le retour depuis l'éditeur.
        const url = new URL(window.location.href);
        if (next === 'all') url.searchParams.delete('filtre');
        else url.searchParams.set('filtre', next);
        window.history.replaceState(window.history.state, '', url);
    };

    const years = useMemo(() => [...new Set(rows.map((row) => row.year))].sort((a, b) => b.localeCompare(a)), [rows]);
    const tags = useMemo(
        () => [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) => a.localeCompare(b, 'fr')),
        [rows],
    );

    const checked = useMemo(
        () => rows.map((row) => ({ row, checks: getContentChecks(scope, row, gaps) })),
        [rows, scope, gaps],
    );

    const searched = useMemo(() => {
        const query = normalizeForSearch(search.trim());
        return checked.filter(({ row }) => {
            if (year !== 'all' && row.year !== year) return false;
            if (tag !== 'all' && !row.tags.includes(tag)) return false;
            if (!query) return true;
            return [row.title, row.slug, row.description, ...row.tags].some((field) =>
                normalizeForSearch(field).includes(query),
            );
        });
    }, [checked, search, year, tag]);

    const tabs = getContentListFilters(scope).map((option) => ({
        ...option,
        count: searched.filter(({ row, checks }) => matchesContentListFilter(option.value, row, checks)).length,
    }));
    const visible = searched.filter(({ row, checks }) => matchesContentListFilter(filter, row, checks));

    type Row = (typeof visible)[number];
    const columns: DataTableColumn<Row>[] = [
        {
            id: 'title',
            header: 'Titre',
            sortValue: ({ row }) => row.title,
            cell: ({ row }) => (
                <div className="flex min-w-0 items-center gap-3">
                    <ListThumbnail urls={row.thumbnailUrls} />
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="truncate text-mp-text-heading">{row.title || 'Sans titre'}</span>
                            {row.draft && <StatusBadge tone="muted">brouillon</StatusBadge>}
                        </div>
                        <div className="truncate font-mono text-xs text-mp-text-muted">
                            {row.year}/{row.slug}
                        </div>
                    </div>
                </div>
            ),
        },
        {
            id: 'date',
            header: 'Date',
            sortValue: ({ row }) => row.date ?? row.year,
            className: 'w-32 whitespace-nowrap',
            cell: ({ row }) => (
                <span className="text-mp-text-muted">
                    {row.date && /^\d{4}-\d{2}-\d{2}/.test(row.date) ? formatDate(row.date) : (row.date ?? row.year)}
                </span>
            ),
        },
        {
            id: 'tags',
            header: tagLabel,
            className: 'hidden max-w-56 truncate lg:table-cell',
            cell: ({ row }) => <span className="text-mp-text-muted">{row.tags.join(', ') || '–'}</span>,
        },
        {
            id: 'completeness',
            header: 'Complétude',
            className: 'w-44',
            sortValue: ({ checks }) => checks.filter((check) => !check.ok).length,
            cell: ({ checks }) => {
                const missing = checks.filter((check) => !check.ok);
                if (missing.length === 0) return <StatusBadge tone="success">complet</StatusBadge>;
                const label =
                    missing.length === 1
                        ? `${missing[0].label}${missing[0].detail ? ` (${missing[0].detail})` : ''}`
                        : `${missing.length} manques`;
                return (
                    <StatusBadge tone="warning" title={missing.map((check) => check.label).join(', ')}>
                        {label}
                    </StatusBadge>
                );
            },
        },
    ];

    return (
        <div className="flex w-full flex-col gap-6 pb-12">
            <PageHeader
                page={scope}
                meta={<span className="font-mono text-sm text-mp-text-muted">{rows.length} entrées</span>}
                actions={
                    <AdminButton variant="primary" onClick={onCreate}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {createLabel}
                    </AdminButton>
                }
            />
            {children}
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem_14rem]">
                <label className="flex flex-col gap-1 text-sm text-mp-text-muted">
                    Rechercher
                    <input
                        type="search"
                        placeholder="Titre, slug, description"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        className="admin-input min-h-touch lg:min-h-9"
                    />
                </label>
                <label className="flex flex-col gap-1 text-sm text-mp-text-muted">
                    Année
                    <select
                        value={year}
                        onChange={(event) => setYear(event.target.value)}
                        className="admin-input min-h-touch lg:min-h-9"
                    >
                        <option value="all">Toutes</option>
                        {years.map((value) => (
                            <option key={value} value={value}>
                                {value}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-mp-text-muted">
                    {tagLabel}
                    <select
                        value={tag}
                        onChange={(event) => setTag(event.target.value)}
                        className="admin-input min-h-touch lg:min-h-9"
                    >
                        <option value="all">Tous</option>
                        {tags.map((value) => (
                            <option key={value} value={value}>
                                {value}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            <FilterTabs<ContentListFilter> label="Complétude" value={filter} onChange={changeFilter} tabs={tabs} />
            <DataTable
                caption={scope === 'blog' ? 'Articles du blog' : 'Récits de voyage'}
                columns={columns}
                rows={visible}
                getRowId={({ row }) => `${row.year}/${row.slug}`}
                onRowSelect={({ row }) => onSelect(row.year, row.slug)}
                rowLabel={({ row }) => `Ouvrir ${row.title || row.slug}`}
                empty={loading ? 'Chargement…' : 'Aucune entrée pour ces filtres.'}
            />
        </div>
    );
}
