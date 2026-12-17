/**
 * Panneau « SEO des pages » (`/admin/pages`).
 *
 * Responsabilité : lister les pages génériques (`GET /api/admin/page-seo`) avec l'état de leurs longueurs, et ouvrir
 * chacune dans un tiroir (titre, description `<meta>`, aperçu du résultat Google) pour enregistrer une modification
 * page par page (`PUT`, contrôle de révision : 409 si le fichier a changé ailleurs).
 * POURQUOI une liste : une carte-formulaire par page faisait une page de plusieurs écrans, sans vue d'ensemble.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import StatusBadge from './ui/StatusBadge';
import {
    PAGE_SEO_LIMITS,
    PAGE_SEO_MAX_LENGTH,
    formatDocumentTitle,
    type PageSeoSource,
} from '@/config/page-seo-format';
import type { AdminPageSeo, PageSeoState } from '@/lib/admin/page-seo';

const INPUT_CLASSES =
    'w-full rounded-md border border-mp-border bg-transparent px-3 py-2 text-sm text-mp-text-heading focus:border-mp-accent focus:outline-none';

const SOURCE_LABELS: Record<PageSeoSource, string> = {
    admin: 'modifié',
    'seo-json': 'seo.json',
    default: 'par défaut',
};

type LoadResult = { state: PageSeoState } | { error: string };

async function fetchPageSeo(): Promise<LoadResult> {
    try {
        const response = await fetch('/api/admin/page-seo');
        const body = (await response.json()) as PageSeoState & { error?: string };
        if (!response.ok || !body.pages) return { error: body.error ?? `HTTP ${response.status}` };
        return { state: body };
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/** Avertissement de longueur, ou `null` si la longueur est dans la plage conseillée. */
export function describeLengthIssue(kind: 'title' | 'description', length: number): string | null {
    if (kind === 'title') {
        return length > PAGE_SEO_LIMITS.title ? `au-delà de ${PAGE_SEO_LIMITS.title}, Google tronque le titre` : null;
    }
    if (length < PAGE_SEO_LIMITS.descriptionMin) return `moins de ${PAGE_SEO_LIMITS.descriptionMin} : un peu court`;
    if (length > PAGE_SEO_LIMITS.descriptionMax) {
        return `au-delà de ${PAGE_SEO_LIMITS.descriptionMax}, Google tronque la description`;
    }
    return null;
}

/** Problèmes de longueur du titre et de la description enregistrés d'une page. */
function listLengthIssues(page: AdminPageSeo): string[] {
    return [
        describeLengthIssue('title', page.documentTitle.length),
        describeLengthIssue('description', page.description.trim().length),
    ].filter((issue): issue is string => issue !== null);
}

const COLUMNS: DataTableColumn<AdminPageSeo>[] = [
    {
        id: 'page',
        header: 'Page',
        sortValue: (page) => page.label,
        cell: (page) => (
            <div className="min-w-0">
                <div className="truncate text-mp-text-heading">{page.label}</div>
                <div className="truncate font-mono text-xs text-mp-text-muted">{page.path}</div>
            </div>
        ),
    },
    {
        id: 'title',
        header: 'Titre',
        className: 'hidden max-w-xs truncate md:table-cell',
        cell: (page) => <span className="text-mp-text-body">{page.documentTitle}</span>,
    },
    {
        id: 'lengths',
        header: 'Longueurs',
        className: 'w-32',
        sortValue: (page) => listLengthIssues(page).length,
        cell: (page) => {
            const issues = listLengthIssues(page);
            return issues.length === 0 ? (
                <StatusBadge tone="success">ok</StatusBadge>
            ) : (
                <StatusBadge tone="warning" title={issues.join(' ; ')}>
                    à revoir
                </StatusBadge>
            );
        },
    },
    {
        id: 'source',
        header: 'Valeurs',
        className: 'w-32',
        sortValue: (page) => (isCustomised(page) ? 1 : 0),
        cell: (page) =>
            isCustomised(page) ? (
                <StatusBadge tone="neutral">modifiées</StatusBadge>
            ) : (
                <StatusBadge tone="muted">par défaut</StatusBadge>
            ),
    },
];

function isCustomised(page: AdminPageSeo): boolean {
    return page.titleSource === 'admin' || page.descriptionSource === 'admin';
}

export default function PageSeoPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <PageSeoContent>{children}</PageSeoContent>
        </AdminProviders>
    );
}

function PageSeoContent({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const [state, setState] = useState<PageSeoState | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [selectedPath, setSelectedPath] = useState<string | null>(null);
    const selectedPage = state?.pages.find((page) => page.path === selectedPath) ?? null;

    const applyResult = useCallback((result: LoadResult) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setState(result.state);
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchPageSeo().then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [applyResult]);

    const save = async (path: string, title: string, description: string): Promise<boolean> => {
        if (!state) return false;
        try {
            const response = await fetch('/api/admin/page-seo', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path, title, description, revision: state.revision }),
            });
            const body = (await response.json().catch(() => ({}))) as Partial<PageSeoState> & {
                error?: string;
                message?: string;
            };
            if (!response.ok || !body.pages || !body.revision) {
                throw new Error(body.message ?? body.error ?? `HTTP ${response.status}`);
            }
            setState({ revision: body.revision, pages: body.pages });
            toast.success('SEO enregistré. Il sera en ligne après le prochain déploiement.');
            return true;
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Enregistrement impossible' });
            return false;
        }
    };

    return (
        <div className="flex flex-col gap-6">
            {/* POURQUOI sans rechargement automatique : le tiroir est un formulaire, le relire effacerait la saisie. */}
            <PageHeader page="pages" help={children} />
            {loadError && (
                <Callout tone="danger" title="Chargement impossible">
                    {loadError}
                </Callout>
            )}
            {!loadError && (
                <DataTable
                    caption="Pages du site"
                    columns={COLUMNS}
                    rows={state?.pages ?? []}
                    getRowId={(page) => page.path}
                    onRowSelect={(page) => setSelectedPath(page.path)}
                    selectedId={selectedPath}
                    rowLabel={(page) => `Modifier le SEO de ${page.label}`}
                    empty={state ? 'Aucune page.' : 'Chargement…'}
                />
            )}
            <Drawer
                open={selectedPage !== null}
                onClose={() => setSelectedPath(null)}
                title={selectedPage?.label ?? ''}
                subtitle={
                    selectedPage && (
                        <a href={selectedPage.path} className="font-mono text-xs text-mp-accent-strong hover:underline">
                            {selectedPage.path}
                        </a>
                    )
                }
            >
                {selectedPage && state && (
                    <PageSeoForm key={`${selectedPage.path}:${state.revision}`} page={selectedPage} onSave={save} />
                )}
            </Drawer>
        </div>
    );
}

function LengthHint({ kind, length }: { kind: 'title' | 'description'; length: number }) {
    const issue = describeLengthIssue(kind, length);
    return (
        <span className={`text-xs ${issue ? 'text-mp-astro-red' : 'text-mp-text-muted'}`}>
            {length} caractères{issue ? ` · ${issue}` : ''}
        </span>
    );
}

function PageSeoForm({
    page,
    onSave,
}: {
    page: AdminPageSeo;
    onSave: (path: string, title: string, description: string) => Promise<boolean>;
}) {
    const [title, setTitle] = useState(page.title);
    const [description, setDescription] = useState(page.description);
    const [busy, setBusy] = useState(false);
    const isDirty = title !== page.title || description !== page.description;
    const documentTitle = formatDocumentTitle(title.trim() || page.defaultTitle);

    const submit = async (nextTitle: string, nextDescription: string) => {
        setBusy(true);
        await onSave(page.path, nextTitle, nextDescription);
        setBusy(false);
    };

    return (
        <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-mp-text-secondary">
                <span className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                        Titre <span className="text-xs text-mp-text-muted">({SOURCE_LABELS[page.titleSource]})</span>
                    </span>
                    <LengthHint kind="title" length={documentTitle.length} />
                </span>
                <input
                    type="text"
                    value={title}
                    maxLength={PAGE_SEO_MAX_LENGTH.title}
                    onChange={(event) => setTitle(event.target.value)}
                    className={`${INPUT_CLASSES} min-h-touch`}
                />
            </label>

            <label className="flex flex-col gap-1 text-sm text-mp-text-secondary">
                <span className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                        Description{' '}
                        <span className="text-xs text-mp-text-muted">({SOURCE_LABELS[page.descriptionSource]})</span>
                    </span>
                    <LengthHint kind="description" length={description.trim().length} />
                </span>
                <textarea
                    value={description}
                    rows={3}
                    maxLength={PAGE_SEO_MAX_LENGTH.description}
                    onChange={(event) => setDescription(event.target.value)}
                    className={INPUT_CLASSES}
                />
            </label>

            <div role="group" className="rounded-lg bg-mp-surface p-3" aria-label="Aperçu dans Google">
                <p className="truncate text-base text-mp-accent-strong">{documentTitle}</p>
                <p className="font-mono text-xs text-mp-text-body">www.miroirspolaires.fr{page.path}</p>
                <p className="line-clamp-2 text-sm text-mp-text-body">
                    {description.trim() || page.defaultDescription}
                </p>
            </div>

            <div className="flex flex-wrap gap-2">
                <AdminButton disabled={busy || !isDirty} onClick={() => void submit(title, description)}>
                    Enregistrer
                </AdminButton>
                {isCustomised(page) && (
                    <AdminButton variant="ghost" disabled={busy} onClick={() => void submit('', '')}>
                        Revenir aux valeurs par défaut
                    </AdminButton>
                )}
            </div>
        </div>
    );
}
