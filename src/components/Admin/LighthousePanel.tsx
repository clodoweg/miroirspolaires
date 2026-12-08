/**
 * Page Performance (`/admin/qualite/performance`) : moyennes et scores Lighthouse par page, lus dans
 * `src/data/lighthouse-results.json` (`/api/admin/lighthouse/report`) ; en local, lancement d'un audit dans la console.
 */
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Play, Search } from 'lucide-react';
import { formatBytes } from '@/lib/admin/format-bytes';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import ScriptConsole from './ScriptConsole';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import FilterTabs from './ui/FilterTabs';
import StatTile from './ui/StatTile';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';

interface Scores {
    performance: number;
    accessibility: number;
    bestPractices: number;
    seo: number;
}

interface Metrics {
    lcp: number;
    cls: number;
    tbt: number;
    fcp: number;
    ttfb: number;
    totalBytes: number;
}

interface AuditResult {
    path: string;
    name: string;
    group: string;
    scores?: Scores;
    metrics?: Metrics;
    error?: string;
}

interface LighthouseReport {
    target: string;
    mode: 'local' | 'production';
    timestamp: string;
    durationSeconds: number;
    summary: {
        averagePerformance: number;
        averageAccessibility: number;
        averageBestPractices: number;
        averageSeo: number;
    };
    results: AuditResult[];
}

const GROUP_LABELS: Record<string, string> = {
    pages_principales: 'Pages principales',
    astrophotographies: 'Astrophotos',
    voyages: 'Voyages',
    blog: 'Blog',
    videos: 'Vidéos',
    outils: 'Outils et catalogues',
};

/**
 * Page Performance.
 *
 * @param props.remote - Admin distant : pas de lancement d'audit (Lighthouse tourne sur la machine locale).
 * @returns La page.
 */
export default function LighthousePanel({ remote = false }: { remote?: boolean }) {
    return (
        <AdminProviders>
            <LighthousePanelInner remote={remote} />
        </AdminProviders>
    );
}

function LighthousePanelInner({ remote }: { remote: boolean }) {
    const toast = useToast();
    const confirm = useConfirm();

    const [report, setReport] = useState<LighthouseReport | null>(null);
    const [loading, setLoading] = useState(true);
    const [isRunning, setIsRunning] = useState(false);
    const [runId, setRunId] = useState<string | null>(null);
    const [runNonce, setRunNonce] = useState(0);

    // Search and filters
    const [searchQuery, setSearchQuery] = useState('');
    const [activeGroup, setActiveGroup] = useState<string | 'all'>('all');
    const [scoreFilter, setScoreFilter] = useState<'all' | 'green' | 'orange' | 'red'>('all');

    const fetchReport = async () => {
        try {
            const res = await fetch('/api/admin/lighthouse/report');
            if (res.status === 404) {
                setReport(null);
            } else if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            } else {
                const data = (await res.json()) as LighthouseReport;
                setReport(data);
            }
        } catch (e) {
            console.error('Failed to load Lighthouse report', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const saved = sessionStorage.getItem('script-console-lighthouse');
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
        fetchReport();
    }, []);

    const handleRunAudit = async () => {
        const ok = await confirm({
            title: 'Lancer un audit Lighthouse complet ?',
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        L'audit va lancer Lighthouse en mode mobile sans tête (headless) sur{' '}
                        <strong>16 pages stratégiques</strong> du site.
                    </p>
                    <div className="space-y-1 rounded-md border border-mp-border p-3 text-sm text-mp-text-body">
                        <p>
                            L'audit cible le site de production en ligne{' '}
                            <strong>(https://www.miroirspolaires.fr)</strong> pour mesurer les performances réelles avec
                            la mise en cache CDN Cloudflare et les optimisations de serveurs réels.
                        </p>
                    </div>
                    <p className="text-xs text-mp-text-muted">Durée estimée : environ 2 à 3 minutes.</p>
                </div>
            ),
            confirmLabel: "Lancer l'audit",
        });

        if (!ok) return;

        setRunId('lighthouse-audit');
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    const handleAuditExit = (code: number | null) => {
        setIsRunning(false);
        if (code === 0) {
            toast.success("L'audit de performance est terminé. Les données ont été rafraîchies.", {
                title: 'Audit réussi',
            });
            fetchReport();
        } else {
            toast.error("Le script d'audit a échoué. Vérifiez la console de sortie pour plus de détails.", {
                title: "Échec de l'audit",
            });
        }
    };

    // Filter results
    const filteredResults = useMemo(() => {
        if (!report) return [];
        return report.results.filter((r) => {
            // Group filter
            if (activeGroup !== 'all' && r.group !== activeGroup) return false;

            // Search query filter
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const matchName = r.name.toLowerCase().includes(q);
                const matchPath = r.path.toLowerCase().includes(q);
                if (!matchName && !matchPath) return false;
            }

            // Score Filter
            if (scoreFilter !== 'all') {
                if (r.error) return false;
                const perf = r.scores?.performance ?? 0;
                if (scoreFilter === 'green' && perf < 90) return false;
                if (scoreFilter === 'orange' && (perf < 50 || perf >= 90)) return false;
                if (scoreFilter === 'red' && perf >= 50) return false;
            }

            return true;
        });
    }, [report, activeGroup, searchQuery, scoreFilter]);

    // Unique groups in the report
    const groups = useMemo(() => {
        if (!report) return [];
        const set = new Set<string>();
        for (const r of report.results) {
            set.add(r.group);
        }
        return Array.from(set);
    }, [report]);

    const formattedDate = report
        ? new Date(report.timestamp).toLocaleDateString('fr-FR', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '';

    const scoreCounts = report
        ? {
              all: report.results.length,
              green: report.results.filter((r) => !r.error && (r.scores?.performance ?? 0) >= 90).length,
              orange: report.results.filter(
                  (r) => !r.error && (r.scores?.performance ?? 0) >= 50 && (r.scores?.performance ?? 0) < 90,
              ).length,
              red: report.results.filter((r) => !r.error && (r.scores?.performance ?? 0) < 50).length,
          }
        : { all: 0, green: 0, orange: 0, red: 0 };

    const siteOrigin = report?.mode === 'local' ? 'http://localhost:4321' : 'https://www.miroirspolaires.fr';
    const scoreColumn = (id: keyof Scores, header: string): DataTableColumn<AuditResult> => ({
        id,
        header,
        align: 'right',
        sortValue: (r) => r.scores?.[id] ?? -1,
        cell: (r) => (r.error ? null : <ScoreBadge score={r.scores?.[id] ?? 0} />),
    });
    const columns: DataTableColumn<AuditResult>[] = [
        {
            id: 'page',
            header: 'Page',
            sortValue: (r) => r.name,
            cell: (r) => (
                <div className="flex min-w-48 flex-col gap-0.5">
                    <span className="text-mp-text-heading">{r.name}</span>
                    <a
                        href={`${siteOrigin}${r.path}`}
                        className="inline-flex w-max items-center gap-1 font-mono text-xs text-mp-text-muted mouse:hover:text-mp-accent-strong"
                    >
                        {r.path} <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                    {r.error && <span className="text-xs text-mp-astro-red">Erreur : {r.error}</span>}
                </div>
            ),
        },
        scoreColumn('performance', 'Perf.'),
        scoreColumn('accessibility', 'A11y'),
        scoreColumn('bestPractices', 'Pratiques'),
        scoreColumn('seo', 'SEO'),
        {
            id: 'lcp',
            header: 'LCP',
            align: 'right',
            sortValue: (r) => r.metrics?.lcp ?? -1,
            cell: (r) => (r.metrics ? <LcpMetric val={r.metrics.lcp} /> : null),
        },
        {
            id: 'cls',
            header: 'CLS',
            align: 'right',
            sortValue: (r) => r.metrics?.cls ?? -1,
            cell: (r) => (r.metrics ? <ClsMetric val={r.metrics.cls} /> : null),
        },
        {
            id: 'tbt',
            header: 'TBT',
            align: 'right',
            sortValue: (r) => r.metrics?.tbt ?? -1,
            cell: (r) => (r.metrics ? <TbtMetric val={r.metrics.tbt} /> : null),
        },
        {
            id: 'weight',
            header: 'Poids',
            align: 'right',
            sortValue: (r) => r.metrics?.totalBytes ?? -1,
            cell: (r) =>
                r.metrics ? (
                    <span className="font-mono text-xs whitespace-nowrap text-mp-text-muted">
                        {formatBytes(r.metrics.totalBytes)}
                    </span>
                ) : null,
        },
    ];

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader
                page="lighthouse"
                meta={report && <StatusBadge tone="neutral">{report.target}</StatusBadge>}
                actions={
                    // POURQUOI : l'audit lance Lighthouse sur cette machine ; à distance, le rapport committé suffit.
                    !remote && (
                        <AdminButton variant="primary" disabled={isRunning} onClick={() => void handleRunAudit()}>
                            <Play className="h-4 w-4" aria-hidden />
                            {isRunning ? 'Audit en cours…' : 'Lancer un audit'}
                        </AdminButton>
                    )
                }
            />

            {runId && (
                <ScriptConsole
                    runId={runId}
                    runNonce={runNonce}
                    panelId="lighthouse"
                    onExit={handleAuditExit}
                    onClose={() => {
                        setRunId(null);
                        sessionStorage.removeItem('script-console-lighthouse');
                    }}
                />
            )}

            {loading ? (
                <p className="text-sm text-mp-text-muted">Lecture du rapport…</p>
            ) : !report && !isRunning ? (
                <Callout title="Aucun rapport Lighthouse">
                    {remote
                        ? 'Lance un audit depuis l’admin local, puis committe src/data/lighthouse-results.json.'
                        : 'Lance un premier audit pour mesurer les scores du site (2 à 3 minutes).'}
                </Callout>
            ) : report ? (
                <>
                    <div className="flex flex-col gap-2">
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                            <SummaryTile label="Performance" score={report.summary.averagePerformance} />
                            <SummaryTile label="Accessibilité" score={report.summary.averageAccessibility} />
                            <SummaryTile label="Bonnes pratiques" score={report.summary.averageBestPractices} />
                            <SummaryTile label="SEO" score={report.summary.averageSeo} />
                        </div>
                        <p className="text-xs text-mp-text-muted">
                            Moyennes du dernier audit, le {formattedDate} ({report.durationSeconds} s).
                        </p>
                    </div>

                    <section className="flex flex-col gap-3" aria-label="Pages auditées">
                        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                            <FilterTabs
                                label="Filtrer par score de performance"
                                value={scoreFilter}
                                onChange={setScoreFilter}
                                tabs={[
                                    { value: 'all', label: 'Toutes', count: scoreCounts.all },
                                    { value: 'green', label: 'Bon (90+)', count: scoreCounts.green },
                                    { value: 'orange', label: 'Moyen (50-89)', count: scoreCounts.orange },
                                    { value: 'red', label: 'Critique (<50)', count: scoreCounts.red },
                                ]}
                            />
                            <div className="flex flex-wrap gap-2">
                                <select
                                    aria-label="Section"
                                    value={activeGroup}
                                    onChange={(e) => setActiveGroup(e.target.value)}
                                    className="admin-input w-auto!"
                                >
                                    <option value="all">Toutes les sections</option>
                                    {groups.map((group) => (
                                        <option key={group} value={group}>
                                            {GROUP_LABELS[group] || group}
                                        </option>
                                    ))}
                                </select>
                                <div className="relative md:w-56">
                                    <Search
                                        className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-mp-text-muted"
                                        aria-hidden
                                    />
                                    {/* POURQUOI pl-8! : .admin-input (style global hors couche) l'emporte sur un utilitaire simple. */}
                                    <input
                                        type="search"
                                        aria-label="Rechercher une page"
                                        placeholder="Rechercher une page…"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="admin-input pl-8!"
                                    />
                                </div>
                            </div>
                        </div>
                        <DataTable
                            caption="Scores Lighthouse par page"
                            columns={columns}
                            rows={filteredResults}
                            getRowId={(r) => r.path}
                            empty={
                                <p className="rounded-lg border border-dashed border-mp-border p-6 text-center text-sm text-mp-text-muted">
                                    Aucune page ne correspond.
                                </p>
                            }
                        />
                    </section>
                </>
            ) : null}
        </div>
    );
}

/** Ton d'un score Lighthouse : vert à 90, orange à 50, rouge en dessous. */
function scoreTone(score: number): StatusTone {
    if (score >= 90) return 'success';
    if (score >= 50) return 'warning';
    return 'danger';
}

/** Moyenne d'une catégorie, en tête de page. */
function SummaryTile({ label, score }: { label: string; score: number }) {
    return (
        <StatTile
            label={label}
            value={score}
            hint={
                <StatusBadge tone={scoreTone(score)}>
                    {score >= 90 ? 'bon' : score >= 50 ? 'moyen' : 'critique'}
                </StatusBadge>
            }
            highlight={score < 90}
        />
    );
}

function ScoreBadge({ score }: { score: number }) {
    return <StatusBadge tone={scoreTone(score)}>{score}</StatusBadge>;
}

const METRIC_VERDICTS = {
    good: { label: 'bon', symbol: '✓', className: 'text-emerald-700 dark:text-emerald-300' },
    average: { label: 'à améliorer', symbol: '!', className: 'text-amber-700 dark:text-amber-300' },
    poor: { label: 'mauvais', symbol: '×', className: 'text-mp-astro-red' },
};

/**
 * Valeur d'une métrique avec son verdict Core Web Vitals (bon, à améliorer, mauvais).
 *
 * POURQUOI : la couleur ne suffit pas (WCAG 1.4.1) ; un symbole la double à l'œil et le verdict est lu en toutes
 * lettres par les lecteurs d'écran.
 */
function MetricValue({ value, good, poor, children }: { value: number; good: number; poor: number; children: string }) {
    const verdict = METRIC_VERDICTS[value <= good ? 'good' : value <= poor ? 'average' : 'poor'];
    return (
        <span className={`font-mono text-xs ${verdict.className}`} title={verdict.label}>
            {children} <span aria-hidden="true">{verdict.symbol}</span>
            <span className="sr-only"> ({verdict.label})</span>
        </span>
    );
}

function LcpMetric({ val }: { val: number }) {
    const seconds = val / 1000;
    return (
        <MetricValue value={seconds} good={2.5} poor={4}>
            {`${seconds.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} s`}
        </MetricValue>
    );
}

function ClsMetric({ val }: { val: number }) {
    return (
        <MetricValue value={val} good={0.1} poor={0.25}>
            {val.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}
        </MetricValue>
    );
}

function TbtMetric({ val }: { val: number }) {
    return (
        <MetricValue value={val} good={200} poor={600}>
            {`${Math.round(val)} ms`}
        </MetricValue>
    );
}
