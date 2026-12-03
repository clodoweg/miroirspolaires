/**
 * Panneau « SEO des pages » (`/admin/pages`).
 *
 * Responsabilité : afficher le titre et la description `<meta>` de chaque page générique
 * (`GET /api/admin/page-seo`), avec un aperçu du résultat Google et les longueurs conseillées, et enregistrer une
 * modification page par page (`PUT`, contrôle de révision : 409 si le fichier a changé ailleurs).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import {
    PAGE_SEO_LIMITS,
    PAGE_SEO_MAX_LENGTH,
    formatDocumentTitle,
    type PageSeoSource,
} from '@/config/page-seo-format';
import type { AdminPageSeo, PageSeoState } from '@/lib/admin/page-seo';

const INPUT_CLASSES =
    'w-full rounded-md border border-mp-glass-border bg-transparent px-3 py-2 text-sm text-mp-text-primary focus:border-mp-accent focus:outline-none';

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

    const reload = async () => applyResult(await fetchPageSeo());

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
            <PageHeader
                title="SEO des pages"
                actions={
                    <button
                        type="button"
                        onClick={() => void reload()}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        Actualiser
                    </button>
                }
            />
            {children}
            {loadError && <p className="text-mp-astro-red">{loadError}</p>}
            {!state && !loadError && <p className="text-sm text-mp-text-muted">Chargement…</p>}
            {state?.pages.map((page) => (
                <PageSeoCard key={`${page.path}:${state.revision}`} page={page} onSave={save} />
            ))}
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

function PageSeoCard({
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
    const isCustomised = page.titleSource === 'admin' || page.descriptionSource === 'admin';
    const documentTitle = formatDocumentTitle(title.trim() || page.defaultTitle);

    const submit = async (nextTitle: string, nextDescription: string) => {
        setBusy(true);
        await onSave(page.path, nextTitle, nextDescription);
        setBusy(false);
    };

    return (
        <section className="flex flex-col gap-3 rounded-xl border border-mp-glass-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-sans text-base font-semibold text-mp-text-heading">{page.label}</h2>
                <a href={page.path} className="font-mono text-xs text-mp-accent hover:underline">
                    {page.path}
                </a>
            </div>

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

            <div className="rounded-lg bg-mp-surface p-3" aria-label="Aperçu dans Google">
                <p className="truncate text-base text-mp-accent">{documentTitle}</p>
                <p className="font-mono text-xs text-mp-text-muted">www.miroirspolaires.fr{page.path}</p>
                <p className="line-clamp-2 text-sm text-mp-text-body">
                    {description.trim() || page.defaultDescription}
                </p>
            </div>

            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    disabled={busy || !isDirty}
                    onClick={() => void submit(title, description)}
                    className="min-h-touch rounded-md border border-mp-border-accent px-4 text-sm font-semibold text-mp-accent disabled:opacity-50"
                >
                    Enregistrer
                </button>
                {isCustomised && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void submit('', '')}
                        className="min-h-touch rounded-md border border-mp-glass-border px-4 text-sm text-mp-text-secondary hover:text-mp-text-primary disabled:opacity-50"
                    >
                        Revenir aux valeurs par défaut
                    </button>
                )}
            </div>
        </section>
    );
}
