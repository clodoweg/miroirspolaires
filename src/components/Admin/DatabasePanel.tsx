/**
 * Pages « Données astro » : vue d'ensemble des tables Turso, une page par table et les instantanés de catalogues.
 *
 * Responsabilité : lire `/api/admin/database/stats` et lancer les scripts de mise à jour (console locale, ou job
 * GitHub Actions sur l'admin distant). Le contenu des pages de tables est décrit dans `database/DatasetDetails.tsx`.
 */
import { useEffect, useState, useMemo, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import ScriptConsole from './ScriptConsole';
import CatalogueSnapshotsSection from './CatalogueSnapshotsSection';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import RemoteJobHistory from './RemoteJobHistory';
import { useRemoteJobs } from './useRemoteJobs';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import EffectHint from './ui/EffectHint';
import StatTile from './ui/StatTile';
import StatusBadge from './ui/StatusBadge';
import DatasetDetails from './database/DatasetDetails';
import type { ActiveTab, DBStats } from './database/types';
import type { ScriptOptionValues } from '@/lib/admin/scripts';
import { getAdminPage, type AdminPageId } from '@/config/admin-sections';
import { formatBytes } from '@/lib/admin/format-bytes';
import { formatDate, formatDecimal, formatInteger, formatRelative } from '@/lib/admin/formats';

/** Partie affichée : vue d'ensemble, un jeu de données ou les instantanés de catalogues. */
export type DatabaseView = 'overview' | 'catalogues' | ActiveTab;

/** Scripts lancés par ces pages, suivis comme jobs GitHub Actions sur l'admin distant. */
const DATABASE_JOB_IDS = [
    'update-catalogues',
    'update-exoplanets',
    'update-variable-stars-ci',
    'check-variable-stars',
    'crossmatch-variable-stars',
    'update-comets',
    'update-asteroids',
];

/** Page du registre de chaque vue : titre, description et lien. */
const VIEW_PAGES: Record<DatabaseView, AdminPageId> = {
    overview: 'database',
    catalogues: 'db-catalogues',
    exoplanets: 'db-exoplanets',
    variableStars: 'db-variable-stars',
    comets: 'db-comets',
    asteroids: 'db-asteroids',
};

/** Tables mises à jour par une seule action. */
const SIMPLE_UPDATES: Partial<Record<ActiveTab, { scriptId: string; label: string; source: string }>> = {
    exoplanets: { scriptId: 'update-exoplanets', label: 'Exoplanètes', source: 'NASA Exoplanet Archive' },
    comets: { scriptId: 'update-comets', label: 'Comètes', source: 'Minor Planet Center' },
    asteroids: { scriptId: 'update-asteroids', label: 'Astéroïdes', source: 'Minor Planet Center' },
};

const DATASETS: ActiveTab[] = ['exoplanets', 'variableStars', 'comets', 'asteroids'];

const DATASET_HINTS: Record<ActiveTab, (stats: DBStats) => string> = {
    exoplanets: (stats) =>
        `${formatInteger(stats.exoplanets.confirmedCount ?? 0)} confirmées · ${formatInteger(stats.exoplanets.candidateCount ?? 0)} candidates TESS`,
    variableStars: (stats) => `VSX, magnitude ≤ ${formatDecimal(stats.variableStars.maxMagLimit, 1)}`,
    comets: (stats) =>
        `${formatInteger(stats.comets.periodicCount ?? 0)} périodiques · ${formatInteger(stats.comets.nonPeriodicCount ?? 0)} non périodiques`,
    asteroids: () => 'Géocroiseurs, distants et inhabituels',
};

interface DatasetRow {
    dataset: ActiveTab;
    stats: DBStats;
}

const DATASET_COLUMNS: DataTableColumn<DatasetRow>[] = [
    {
        id: 'table',
        header: 'Table',
        cell: ({ dataset }) => {
            const page = getAdminPage(VIEW_PAGES[dataset]);
            return (
                <a href={page.href} className="text-mp-text-heading underline-offset-2 mouse:hover:underline">
                    {page.label}
                </a>
            );
        },
    },
    {
        id: 'count',
        header: 'Entrées',
        align: 'right',
        sortValue: ({ dataset, stats }) => stats[dataset].count,
        cell: ({ dataset, stats }) => formatInteger(stats[dataset].count),
    },
    {
        id: 'size',
        header: 'Taille estimée',
        align: 'right',
        sortValue: ({ dataset, stats }) => stats[dataset].sizeBytes,
        cell: ({ dataset, stats }) => formatBytes(stats[dataset].sizeBytes),
    },
    {
        id: 'mtime',
        header: 'Dernière mise à jour',
        sortValue: ({ dataset, stats }) => stats[dataset].mtime || '',
        cell: ({ dataset, stats }) => {
            const mtime = stats[dataset].mtime;
            if (!mtime) return <span className="text-mp-text-muted">Jamais</span>;
            return <span title={formatDate(mtime)}>{formatRelative(mtime)}</span>;
        },
    },
];

/**
 * Traduit les arguments des boutons en options d'un job distant (`options` de `SCRIPTS`).
 *
 * @param args - Arguments du bouton (`--missing`, `--only=a,b`…).
 * @returns Les valeurs d'options correspondantes.
 */
export function argsToJobOptions(args: string[]): ScriptOptionValues {
    const values: ScriptOptionValues = {};
    for (const arg of args) {
        if (arg === '--missing') values.missing = true;
        else if (arg === '--force') values.force = true;
        else if (arg === '--dry-run') values.dryRun = true;
        else if (arg.startsWith('--only=')) values.only = arg.slice('--only='.length).split(',').filter(Boolean);
    }
    return values;
}

/**
 * Options du job distant d'import VSX (`update-variable-stars-ci`, toujours `--no-clean`).
 *
 * @param args - Arguments du bouton : `--fresh` pour tout réimporter, rien ou `--no-clean` pour compléter.
 * @param maxMag - Magnitude limite saisie.
 * @returns Les options déclarées dans `SCRIPTS`.
 */
export function variableStarsJobOptions(args: string[], maxMag: number): ScriptOptionValues {
    return args.includes('--fresh') ? { fresh: true, maxMag } : { maxMag };
}

/**
 * Pages de la base de données (Turso) et des instantanés de catalogues.
 *
 * @param props.view - Partie à afficher.
 * @param props.remote - Admin distant : les mises à jour tournent dans GitHub Actions.
 * @returns Le panneau.
 */
export default function DatabasePanel({
    view = 'overview',
    remote = false,
}: {
    view?: DatabaseView;
    remote?: boolean;
}) {
    return (
        <AdminProviders>
            <DatabasePanelInner view={view} remote={remote} />
        </AdminProviders>
    );
}

function DatabasePanelInner({ view, remote }: { view: DatabaseView; remote: boolean }) {
    const isDatasetView = view !== 'overview' && view !== 'catalogues';
    const remoteJobs = useRemoteJobs(DATABASE_JOB_IDS, { enabled: remote });
    const toast = useToast();
    const confirm = useConfirm();

    const [stats, setStats] = useState<DBStats | null>(null);
    const [loading, setLoading] = useState(true);
    const activeTab: ActiveTab = isDatasetView ? (view as ActiveTab) : 'exoplanets';
    const [activeScript, setActiveScript] = useState<string | null>(null);
    const [runNonce, setRunNonce] = useState(0);
    const [maxMag, setMaxMag] = useState<number>(25.0);
    const [extraArgs, setExtraArgs] = useState<string[]>([]);

    const scriptArgs = useMemo(() => {
        if (activeScript === 'update-variable-stars') {
            return ['--max-mag', String(maxMag), ...extraArgs];
        }
        return extraArgs;
    }, [activeScript, maxMag, extraArgs]);

    const fetchStats = async () => {
        try {
            // POURQUOI : la page Catalogues ne lit que les instantanés versionnés, sans dépendre de Turso.
            const res = await fetch(`/api/admin/database/stats${view === 'catalogues' ? '?part=catalogues' : ''}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = (await res.json()) as DBStats;
            setStats(data);
        } catch (e) {
            toast.error(String(e), { title: 'Erreur de chargement des statistiques' });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        // Restauration d'un éventuel script en cours d'exécution
        const saved = sessionStorage.getItem('script-console-database');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.runId) {
                    setActiveScript(parsed.runId);
                    setRunNonce(parsed.runNonce || 0);
                    if (parsed.args) {
                        if (parsed.args.includes('--max-mag')) {
                            const idx = parsed.args.indexOf('--max-mag');
                            const val = parseFloat(parsed.args[idx + 1]);
                            if (!isNaN(val)) setMaxMag(val);
                        }
                        const extra = parsed.args.filter((arg: string, idx: number) => {
                            if (arg === '--max-mag') return false;
                            if (idx > 0 && parsed.args[idx - 1] === '--max-mag') return false;
                            return true;
                        });
                        setExtraArgs(extra);
                    }
                }
            } catch {
                // POURQUOI : état sauvegardé corrompu, on repart d'une console vierge.
            }
        }
        fetchStats();
    }, []);

    useAutoRefresh(fetchStats);

    // Polling si une importation est en cours pour rafraîchir en temps réel
    useEffect(() => {
        if (!stats?.progress) return;
        const interval = setInterval(() => {
            fetchStats();
        }, 3000);
        return () => clearInterval(interval);
    }, [stats?.progress]);

    const runScript = async (scriptId: string, label: string, extra: string[] = []) => {
        // POURQUOI : à distance, l'import VSX passe par sa variante `--no-clean` (sans fichier de progression dans
        // GitHub Actions, la version locale viderait la table) ; « Tout réimporter » y ajoute `--fresh`.
        const jobScriptId = remote && scriptId === 'update-variable-stars' ? 'update-variable-stars-ci' : scriptId;
        if (remote && !DATABASE_JOB_IDS.includes(jobScriptId)) {
            toast.error('Ce script ne se lance pas depuis l’admin distant.', { title: 'Script indisponible' });
            return;
        }
        const titleLabel = scriptId === 'update-variable-stars' ? `${label} (magnitude ≤ ${maxMag})` : label;
        const remoteDuration = remote ? (
            <p>Le script tourne dans GitHub Actions : un import complet peut durer plusieurs heures.</p>
        ) : null;
        const isFresh = extra.includes('--fresh');

        let confirmTitle = `Mettre à jour : ${titleLabel} ?`;
        let confirmMessage: ReactNode = (
            <p>
                Le script interroge{' '}
                {Object.values(SIMPLE_UPDATES).find((update) => update.scriptId === scriptId)?.source ??
                    'les services distants'}{' '}
                et met à jour la table dans Turso. Compte entre 30 secondes et 2 minutes.
            </p>
        );

        if (scriptId === 'update-variable-stars') {
            if (isFresh) {
                confirmTitle = `Tout réimporter : ${titleLabel} ?`;
                confirmMessage = (
                    <>
                        <p>Efface toute la table des étoiles variables, puis la recharge depuis VizieR TAP.</p>
                        {remoteDuration}
                    </>
                );
            } else if (extra.includes('--no-clean')) {
                confirmTitle = `Compléter la table : ${titleLabel} ?`;
                confirmMessage = (
                    <>
                        <p>
                            Reparcourt toutes les magnitudes et tranches d’ascension droite et ajoute les étoiles
                            manquantes. Les étoiles déjà présentes restent.
                        </p>
                        {remoteDuration}
                    </>
                );
            } else {
                confirmTitle = `Reprendre l’import : ${titleLabel} ?`;
                confirmMessage = (
                    <p>
                        Repart de la bande de magnitude et de la tranche d’ascension droite sauvegardées, sans effacer
                        les étoiles déjà insérées.
                    </p>
                );
            }
        } else if (scriptId === 'update-catalogues') {
            const isMissingOnly = extra.includes('--missing');
            confirmTitle = isMissingOnly ? 'Générer les catalogues manquants ?' : 'Régénérer tous les catalogues ?';
            confirmMessage = (
                <>
                    <p>
                        {isMissingOnly
                            ? 'Le script télécharge depuis SIMBAD et VizieR les catalogues sans instantané.'
                            : 'Le script retélécharge tous les catalogues depuis SIMBAD et VizieR. Utile seulement si les requêtes ou la normalisation ont changé.'}
                    </p>
                    <p>
                        Un catalogue qui échoue ou revient tronqué garde son instantané actuel. Compte quelques minutes
                        si le CDS ne répond pas.
                    </p>
                </>
            );
        } else if (scriptId === 'check-variable-stars') {
            confirmTitle = 'Auditer la table des étoiles variables ?';
            confirmMessage = (
                <p>
                    Compare, magnitude par magnitude, le nombre d’étoiles de la table avec VizieR TAP, puis mesure la
                    part d’étoiles qui ont une distance Gaia DR3. Lecture seule.
                </p>
            );
        } else if (scriptId === 'crossmatch-variable-stars') {
            confirmTitle = 'Lancer le cross-match Gaia ?';
            confirmMessage = (
                <p>
                    Associe par CDS XMatch les étoiles sans distance à leur parallaxe Gaia DR3, par lots de 15 000. Tu
                    peux l’interrompre et le reprendre à tout moment.
                </p>
            );
        }

        const ok = await confirm({
            title: confirmTitle,
            message: <div className="space-y-2 text-sm leading-relaxed text-mp-text-body">{confirmMessage}</div>,
            confirmLabel: isFresh ? 'Effacer et réimporter' : 'Lancer',
            tone: isFresh ? 'danger' : 'default',
        });
        if (!ok) return;

        if (remote) {
            // POURQUOI : à distance, pas de console locale ; le script tourne dans GitHub Actions, suivi ci-dessous.
            try {
                const jobOptions =
                    jobScriptId === 'update-variable-stars-ci'
                        ? variableStarsJobOptions(extra, maxMag)
                        : argsToJobOptions(extra);
                await remoteJobs.launch(jobScriptId, jobOptions);
                toast.success('Job lancé : le run GitHub Actions démarre dans quelques secondes.');
            } catch (error) {
                toast.error(String((error as Error).message ?? error), { title: 'Lancement impossible' });
            }
            return;
        }

        setExtraArgs(extra);
        setActiveScript(scriptId);
        setRunNonce((n) => n + 1);
    };

    const handleScriptExit = (code: number | null) => {
        if (activeScript === 'update-catalogues') {
            // POURQUOI : même en échec, les catalogues déjà écrits comptent, l'état affiché doit les refléter.
            fetchStats();
            if (code === 0) {
                toast.success('Pense à committer src/data/catalogues/ pour que la production les utilise.', {
                    title: 'Instantanés générés',
                });
            } else {
                toast.error('Certains catalogues ont échoué et gardent leur état précédent. Détail dans la console.', {
                    title: 'Génération incomplète',
                });
            }
            return;
        }
        if (code === 0) {
            toast.success('La table est à jour.', { title: 'Mise à jour réussie' });
            fetchStats();
        } else {
            toast.error('Le script s’est arrêté en erreur. Détail dans la console.', {
                title: 'Échec de la mise à jour',
            });
        }
    };

    const page = VIEW_PAGES[view];
    const isBusy = activeScript !== null;
    const retryButton = (
        <AdminButton
            onClick={() => {
                setLoading(true);
                void fetchStats();
            }}
        >
            Réessayer
        </AdminButton>
    );

    if (loading && !stats) {
        return (
            <div className="flex flex-col gap-6 pb-12">
                <PageHeader page={page} />
                <p role="status" className="text-sm text-mp-text-muted">
                    Chargement des statistiques…
                </p>
            </div>
        );
    }

    if (!stats) {
        return (
            <div className="flex flex-col gap-6 pb-12">
                <PageHeader page={page} />
                <Callout
                    tone="danger"
                    title={view === 'catalogues' ? 'Instantanés illisibles' : 'Statistiques indisponibles'}
                    action={retryButton}
                >
                    {view === 'catalogues'
                        ? 'Les fichiers de src/data/catalogues/ n’ont pas pu être lus.'
                        : 'La base Turso n’a pas répondu.'}{' '}
                    Le détail est dans la notification d’erreur.
                </Callout>
            </div>
        );
    }

    const simpleUpdate = SIMPLE_UPDATES[activeTab];
    const updateCard = simpleUpdate ? (
        <Card title="Mise à jour">
            <div className="flex flex-col items-start gap-1.5">
                <AdminButton
                    variant="primary"
                    disabled={isBusy}
                    onClick={() => runScript(simpleUpdate.scriptId, simpleUpdate.label)}
                >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Relancer l’import
                </AdminButton>
                <EffectHint
                    effects={[simpleUpdate.source, 'table Turso', remote ? 'GitHub Actions' : '30 s à 2 min']}
                />
            </div>
        </Card>
    ) : (
        <Card title="Mise à jour">
            <div className="flex items-center justify-between gap-3">
                <label htmlFor="max-mag-input" className="text-sm text-mp-text-body">
                    Magnitude maximale
                </label>
                <input
                    id="max-mag-input"
                    type="number"
                    step="0.5"
                    min="1"
                    max="25"
                    disabled={isBusy}
                    value={maxMag}
                    onChange={(e) => setMaxMag(parseFloat(e.target.value) || 25.0)}
                    // POURQUOI : `.admin-input` est hors couche et l'emporte sur `w-20` ; `!` rétablit la largeur.
                    className="admin-input w-20! text-right font-mono"
                />
            </div>
            <div className="flex flex-col items-start gap-1.5">
                <AdminButton
                    variant="primary"
                    disabled={isBusy}
                    onClick={() => runScript('update-variable-stars', 'Étoiles variables', ['--no-clean'])}
                >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Compléter la table
                </AdminButton>
                <EffectHint effects={['VizieR TAP', 'ajoute les étoiles manquantes', 'n’efface rien']} />
            </div>
            {/* POURQUOI : la reprise lit un fichier de progression local, absent de GitHub Actions. */}
            {!remote && (
                <div className="flex flex-col items-start gap-1.5">
                    <AdminButton
                        disabled={isBusy}
                        onClick={() => runScript('update-variable-stars', 'Étoiles variables', [])}
                    >
                        Reprendre l’import
                    </AdminButton>
                    <EffectHint effects={['repart de la dernière tranche sauvegardée']} />
                </div>
            )}
            <div className="flex flex-col items-start gap-1.5">
                <AdminButton
                    disabled={isBusy}
                    onClick={() => runScript('crossmatch-variable-stars', 'Étoiles variables', [])}
                >
                    Cross-match Gaia
                </AdminButton>
                <EffectHint effects={['CDS XMatch', 'ajoute les distances manquantes']} />
            </div>
            <div className="flex flex-col items-start gap-1.5">
                <AdminButton
                    disabled={isBusy}
                    onClick={() => runScript('check-variable-stars', 'Étoiles variables', [])}
                >
                    Auditer la table
                </AdminButton>
                <EffectHint effects={['VizieR TAP', 'lecture seule']} />
            </div>
            <div className="flex flex-col items-start gap-1.5 border-t border-mp-border pt-3">
                <AdminButton
                    variant="danger"
                    disabled={isBusy}
                    onClick={() => runScript('update-variable-stars', 'Étoiles variables', ['--fresh'])}
                >
                    Tout réimporter
                </AdminButton>
                <EffectHint effects={['efface la table', 'plusieurs heures']} />
            </div>
        </Card>
    );

    const showProgress = stats.progress && (view === 'overview' || view === 'variableStars');

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader
                page={page}
                meta={remote ? <StatusBadge tone="neutral">scripts dans GitHub Actions</StatusBadge> : undefined}
            />

            {remote && remoteJobs.data && (
                <RemoteJobHistory
                    title="Derniers jobs de données"
                    jobs={remoteJobs.data.jobs.slice(0, 5)}
                    selectedJob={remoteJobs.selectedJob}
                    logs={remoteJobs.logs}
                    scriptLabel={(id) => remoteJobs.data?.scripts.find((script) => script.id === id)?.label ?? id}
                    onSelect={remoteJobs.selectJob}
                    onCancel={(job) => void remoteJobs.cancel(job)}
                />
            )}

            {showProgress && stats.progress && (
                <Card
                    title="Import des étoiles variables en cours"
                    action={
                        <StatusBadge tone="pending">
                            {formatInteger(stats.progress.totalInserted)} étoiles insérées
                        </StatusBadge>
                    }
                >
                    <p className="text-sm text-mp-text-body">
                        Bande de magnitude n° {stats.progress.currentBandIdx + 1}, tranche d’ascension droite{' '}
                        {stats.progress.currentSliceIdx} sur 24 (tranches de 15°).
                    </p>
                    <div
                        role="progressbar"
                        aria-label="Tranches d’ascension droite traitées dans la bande en cours"
                        aria-valuemin={0}
                        aria-valuemax={24}
                        aria-valuenow={stats.progress.currentSliceIdx}
                        className="h-1.5 overflow-hidden rounded-full bg-mp-border"
                    >
                        <div
                            className="h-full rounded-full bg-mp-accent-strong motion-safe:transition-all motion-safe:duration-500"
                            style={{ width: `${(stats.progress.currentSliceIdx / 24) * 100}%` }}
                        />
                    </div>
                </Card>
            )}

            {activeScript && (
                <Card
                    title={
                        activeScript === 'update-catalogues'
                            ? 'Génération des instantanés de catalogues'
                            : 'Mise à jour de la base'
                    }
                >
                    <ScriptConsole
                        runId={activeScript}
                        args={scriptArgs}
                        runNonce={runNonce}
                        panelId="database"
                        onExit={handleScriptExit}
                        onClose={() => {
                            setActiveScript(null);
                            sessionStorage.removeItem('script-console-database');
                        }}
                    />
                </Card>
            )}

            {view === 'overview' && (
                <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {DATASETS.map((dataset) => {
                            const datasetPage = getAdminPage(VIEW_PAGES[dataset]);
                            return (
                                <StatTile
                                    key={dataset}
                                    label={datasetPage.label}
                                    value={formatInteger(stats[dataset].count)}
                                    hint={DATASET_HINTS[dataset](stats)}
                                    href={datasetPage.href}
                                />
                            );
                        })}
                    </div>
                    <Card title="Tables Turso">
                        <DataTable
                            columns={DATASET_COLUMNS}
                            rows={DATASETS.map((dataset) => ({ dataset, stats }))}
                            getRowId={(row) => row.dataset}
                            caption="Tables Turso : entrées, taille et dernière mise à jour"
                        />
                    </Card>
                </>
            )}

            {(view === 'overview' || view === 'catalogues') && (
                <CatalogueSnapshotsSection
                    status={stats.catalogueSnapshots}
                    isDisabled={isBusy || remoteJobs.hasActiveJob}
                    onGenerate={(args) => runScript('update-catalogues', 'Catalogues', args)}
                />
            )}

            {isDatasetView && <DatasetDetails dataset={activeTab} stats={stats} updateCard={updateCard} />}
        </div>
    );
}
