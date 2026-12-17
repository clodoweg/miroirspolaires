/**
 * @file src/components/Admin/SEOPanel.tsx
 * @description Tableau de bord récapitulatif de l'optimisation et de la couverture SEO.
 * Responsabilité : Offrir un aperçu immédiat de la santé du référencement du site,
 * lister toutes les pages, photos et voyages, et indiquer précisément les descriptions
 * ou les textes alternatifs manquants avec des filtres interactifs.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { formatInteger, pluralize } from '@/lib/admin/formats';
import AdminProviders from './AdminProviders';
import ClaudeCodeNotice from './ClaudeCodeNotice';
import PageHeader from './PageHeader';
import HelpText from './ui/HelpText';
import { useAutoRefresh } from './useAutoRefresh';
import ScriptConsole from './ScriptConsole';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import FilterBar, { FilterSearch } from './ui/FilterBar';
import type { FilterTab } from './ui/FilterTabs';
import StatTile from './ui/StatTile';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';

interface TechnicalStatus {
    astroSeoImplemented: boolean;
    sitemapConfigured: boolean;
    sitemapGenerated: boolean;
    robotsTxtValid: boolean;
    prefetchingEnabled: boolean;
    structuredDataFilesCount: number;
}

interface TechnicalCheck {
    name: string;
    status: 'ok' | 'warning' | 'error';
    message: string;
}

interface AuditedItem {
    id: string;
    type: 'page' | 'astrophoto' | 'voyage' | 'blog';
    name: string;
    path: string;
    hasDescription: boolean;
    description: string;
    descriptionLength: number;
    hasAltText?: boolean;
    altText?: string;
}

interface SeoResponse {
    summary: {
        score: number;
        totalAuditedItems: number;
        missingDescriptionsCount: number;
        missingAltsCount: number;
        totalPhotos: number;
        technicalStatus: TechnicalStatus;
    };
    technicalChecks: TechnicalCheck[];
    items: AuditedItem[];
}

/**
 * Composant principal de tableau de bord pour l'administration et le suivi du SEO.
 * Enveloppe le panneau de suivi dans les fournisseurs d'administration requis (Toast, Dialogues, etc.).
 *
 * @returns {JSX.Element} Le panneau d'administration SEO complet avec son fournisseur de contexte.
 */
/** Domaine affiché : tout l'audit, ou les seules pages (« Pages du site »), ou les astrophotos (« Fiches & textes »). */
export type SeoScope = 'all' | 'page' | 'astrophoto';

type SeoTab = 'all' | 'missing-desc' | 'missing-alt' | 'pages' | 'photos' | 'voyages' | 'blog';

const TAB_TYPES = { pages: 'page', photos: 'astrophoto', voyages: 'voyage', blog: 'blog' } as const;
const TAB_TYPE_LABELS = { pages: 'Pages', photos: 'Astrophotos', voyages: 'Voyages', blog: 'Blog' } as const;
const ITEM_TYPE_LABELS: Record<AuditedItem['type'], string> = {
    page: 'Page',
    astrophoto: 'Astrophoto',
    voyage: 'Voyage',
    blog: 'Blog',
};
const CHECK_TONES: Record<TechnicalCheck['status'], { tone: StatusTone; label: string }> = {
    ok: { tone: 'success', label: 'ok' },
    warning: { tone: 'warning', label: 'à vérifier' },
    error: { tone: 'danger', label: 'erreur' },
};

const SCOPE_COMMANDS: Record<SeoScope, string[]> = {
    all: ['/generate-seo astro', '/generate-seo voyages'],
    // POURQUOI : `/generate-seo` ne couvre que les astrophotos et les voyages ; les pages se rédigent à la main.
    page: [],
    astrophoto: ['/generate-seo astro'],
};

export default function SEOPanel({ scope = 'all', remote = false }: { scope?: SeoScope; remote?: boolean }) {
    return (
        <AdminProviders>
            <SEOPanelInner scope={scope} remote={remote} />
        </AdminProviders>
    );
}

function SEOPanelInner({ scope, remote }: { scope: SeoScope; remote: boolean }) {
    const toast = useToast();
    const confirm = useConfirm();

    const [report, setReport] = useState<SeoResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeTab, setActiveTab] = useState<SeoTab>('all');
    const [isRunning, setIsRunning] = useState(false);
    const [runId, setRunId] = useState<string | null>(null);
    const [runNonce, setRunNonce] = useState(0);

    // Fetch SEO audit payload
    const fetchSeoReport = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/admin/seo');
            if (!res.ok) {
                throw new Error(`Code erreur : ${res.status}`);
            }
            const data: SeoResponse = await res.json();
            setReport(data);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const saved = sessionStorage.getItem('script-console-seo');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.runId) {
                    setRunId(parsed.runId);
                    setRunNonce(parsed.runNonce || 0);
                }
            } catch {
                // POURQUOI : état sauvegardé corrompu, on repart d'une console vierge.
            }
        }
        fetchSeoReport();
    }, [fetchSeoReport]);
    useAutoRefresh(fetchSeoReport);

    const handleRunAudit = async () => {
        const ok = await confirm({
            title: "Lancer l'analyse SEO complète ?",
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Le script va scanner en lecture seule la couverture SEO, les balises de données structurées et
                        la validité technique du sitemap et de robots.txt.
                    </p>
                    <p className="font-mono text-xs text-mp-text-muted">scripts/audit/seo-coverage.mjs</p>
                </div>
            ),
            confirmLabel: "Lancer l'analyse",
        });

        if (!ok) return;

        setRunId('seo-check');
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    const handleAuditExit = (code: number | null) => {
        setIsRunning(false);
        if (code === 0) {
            toast.success("L'analyse SEO est terminée. Les données ont été rafraîchies.", { title: 'Analyse réussie' });
            fetchSeoReport();
        } else {
            toast.error("Le script d'analyse SEO a échoué. Le détail est dans la console de sortie.", {
                title: "Échec de l'analyse",
            });
        }
    };

    // Filtering items based on search query and active tab
    // POURQUOI : une page de domaine (pages, astrophotos) ne montre que ses éléments ; l'audit global montre tout.
    const scopedItems = useMemo(
        () => (report ? report.items.filter((item) => scope === 'all' || item.type === scope) : []),
        [report, scope],
    );

    const filteredItems = useMemo(() => {
        return scopedItems.filter((item) => {
            // Search query match
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const matchName = item.name.toLowerCase().includes(q);
                const matchPath = item.path.toLowerCase().includes(q);
                const matchDesc = item.description.toLowerCase().includes(q);
                if (!matchName && !matchPath && !matchDesc) return false;
            }

            // Tab selection filter
            if (activeTab === 'missing-desc') return !item.hasDescription;
            if (activeTab === 'missing-alt') return item.type === 'astrophoto' && !item.hasAltText;
            if (activeTab !== 'all') return item.type === TAB_TYPES[activeTab];

            return true;
        });
    }, [scopedItems, searchQuery, activeTab]);

    // POURQUOI : seuls les astrophotos et les voyages ont une commande ; les pages se rédigent à la main.
    const generatableMissingCount = scopedItems.filter(
        (item) => !item.hasDescription && (item.type === 'astrophoto' || item.type === 'voyage'),
    ).length;

    const header = (
        <PageHeader
            page={scope === 'astrophoto' ? 'astro-textes' : 'seo'}
            help={
                <HelpText>
                    <p>
                        L’admin ne génère ni description SEO ni alt : sans le récit, un modèle se trompe de lieu ou de
                        sujet.
                    </p>
                    {SCOPE_COMMANDS[scope].length > 0 && (
                        <p>
                            Dans Claude Code :{' '}
                            {SCOPE_COMMANDS[scope].map((command, index) => (
                                <span key={command}>
                                    {index > 0 && ', '}
                                    <code>{command}</code>
                                </span>
                            ))}
                            .
                        </p>
                    )}
                    {scope !== 'astrophoto' && (
                        <p>
                            Les descriptions des pages se rédigent dans <code>src/data/seo.json</code> (clé de la page,
                            par exemple <code>voyages/index</code>).
                        </p>
                    )}
                </HelpText>
            }
            actions={
                <>
                    {
                        // POURQUOI : l'audit affiché est recalculé à chaque chargement ; le script ne sert qu'en local.
                        scope === 'all' && !remote && (
                            <AdminButton variant="primary" disabled={isRunning} onClick={() => void handleRunAudit()}>
                                <Play className="h-4 w-4" aria-hidden />
                                {isRunning ? 'Analyse en cours…' : 'Lancer le script d’audit'}
                            </AdminButton>
                        )
                    }
                </>
            }
        />
    );

    if (loading && !report) {
        return (
            <div className="flex flex-col gap-6">
                {header}
                <p className="text-sm text-mp-text-muted">Calcul de l'audit…</p>
            </div>
        );
    }

    if (error || !report) {
        return (
            <div className="flex flex-col gap-6">
                {header}
                <Callout
                    tone="danger"
                    title="Audit SEO illisible"
                    action={<AdminButton onClick={() => void fetchSeoReport()}>Réessayer</AdminButton>}
                >
                    {error || 'Réponse vide.'}
                </Callout>
            </div>
        );
    }

    const { summary, technicalChecks } = report;
    const isGlobal = scope === 'all';
    const missingDescriptionsCount = scopedItems.filter((item) => !item.hasDescription).length;
    const missingAltsCount = scopedItems.filter((item) => item.type === 'astrophoto' && !item.hasAltText).length;

    const tabs: FilterTab<SeoTab>[] = [
        { value: 'all', label: 'Tous', count: scopedItems.length },
        { value: 'missing-desc', label: 'Sans description', count: missingDescriptionsCount },
        ...(scope !== 'page'
            ? [{ value: 'missing-alt' as const, label: 'Alts manquants', count: missingAltsCount }]
            : []),
        ...(isGlobal
            ? (['pages', 'photos', 'voyages', 'blog'] as const).map((value) => ({
                  value,
                  label: TAB_TYPE_LABELS[value],
                  count: scopedItems.filter((item) => item.type === TAB_TYPES[value]).length,
              }))
            : []),
    ];

    const columns: DataTableColumn<AuditedItem>[] = [
        {
            id: 'name',
            header: 'Page',
            sortValue: (item) => item.name,
            className: 'max-w-xs',
            cell: (item) => (
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-mp-text-heading">{item.name}</span>
                    <a
                        href={item.path}
                        className="inline-flex w-max max-w-full items-center gap-1 truncate font-mono text-xs text-mp-text-muted mouse:hover:text-mp-accent-strong"
                    >
                        {item.path} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                    </a>
                </div>
            ),
        },
        ...(isGlobal
            ? [
                  {
                      id: 'type',
                      header: 'Type',
                      sortValue: (item: AuditedItem) => item.type,
                      cell: (item: AuditedItem) => (
                          <span className="text-mp-text-muted">{ITEM_TYPE_LABELS[item.type]}</span>
                      ),
                  },
              ]
            : []),
        {
            id: 'description',
            header: 'Description',
            mobileBlock: true,
            sortValue: (item) => item.descriptionLength,
            cell: (item) =>
                item.hasDescription ? (
                    <p className="max-w-xl text-mp-text-body">
                        {item.description}
                        <span className="ml-2 font-mono text-xs text-mp-text-muted">{item.descriptionLength} car.</span>
                    </p>
                ) : (
                    <StatusBadge tone="danger" title="Absente de src/data/seo.json">
                        manquante
                    </StatusBadge>
                ),
        },
        ...(scope !== 'page'
            ? [
                  {
                      id: 'alt',
                      header: 'Alt',
                      mobileBlock: true,
                      className: 'w-48',
                      cell: (item: AuditedItem) =>
                          item.type !== 'astrophoto' ? (
                              <span className="text-mp-text-muted">—</span>
                          ) : item.hasAltText ? (
                              <span className="block max-w-48 truncate text-mp-text-body" title={item.altText}>
                                  {item.altText}
                              </span>
                          ) : (
                              <StatusBadge tone="warning" title="Absent de src/data/alt.json">
                                  manquant
                              </StatusBadge>
                          ),
                  },
              ]
            : []),
    ];

    return (
        <div className="flex flex-col gap-6 pb-12">
            {header}

            {SCOPE_COMMANDS[scope].length > 0 && generatableMissingCount > 0 && (
                <ClaudeCodeNotice
                    message={pluralize(
                        generatableMissingCount,
                        'description SEO manquante',
                        'descriptions SEO manquantes',
                    )}
                    commands={SCOPE_COMMANDS[scope]}
                />
            )}

            {runId && (
                <ScriptConsole
                    runId={runId}
                    runNonce={runNonce}
                    panelId="seo"
                    onExit={handleAuditExit}
                    onClose={() => {
                        setRunId(null);
                        sessionStorage.removeItem('script-console-seo');
                    }}
                />
            )}

            {isGlobal && (
                <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <StatTile
                            label="Score SEO"
                            value={`${summary.score} / 100`}
                            hint="contrôles techniques et descriptions"
                            highlight={summary.score < 90}
                        />
                        <StatTile
                            label="Descriptions manquantes"
                            value={formatInteger(summary.missingDescriptionsCount)}
                            hint={`sur ${formatInteger(summary.totalAuditedItems)} pages`}
                            highlight={summary.missingDescriptionsCount > 0}
                        />
                        <StatTile
                            label="Alts manquants"
                            value={formatInteger(summary.missingAltsCount)}
                            hint={`sur ${formatInteger(summary.totalPhotos)} astrophotos`}
                            highlight={summary.missingAltsCount > 0}
                        />
                    </div>

                    <Card title="Contrôles techniques">
                        <ul className="flex flex-col divide-y divide-mp-border">
                            {technicalChecks.map((check) => (
                                <li key={check.name} className="flex items-start justify-between gap-3 py-2">
                                    <div className="min-w-0">
                                        <p className="text-sm text-mp-text-heading">{check.name}</p>
                                        <p className="text-sm text-mp-text-muted">{check.message}</p>
                                    </div>
                                    <StatusBadge tone={CHECK_TONES[check.status].tone}>
                                        {CHECK_TONES[check.status].label}
                                    </StatusBadge>
                                </li>
                            ))}
                        </ul>
                    </Card>
                </>
            )}

            <section className="flex flex-col gap-3" aria-label="Pages auditées">
                <FilterBar tabs={{ label: "Filtrer l'audit", value: activeTab, onChange: setActiveTab, tabs }}>
                    <FilterSearch
                        label="Rechercher une page"
                        value={searchQuery}
                        onChange={setSearchQuery}
                        placeholder="Titre ou adresse"
                    />
                </FilterBar>
                <DataTable
                    caption="Descriptions et alts par page"
                    columns={columns}
                    rows={filteredItems}
                    getRowId={(item) => `${item.type}:${item.id}`}
                    empty="Aucune page ne correspond."
                />
            </section>
        </div>
    );
}
