/**
 * Suivi et lancement des sauvegardes Turso (`/admin/infra/sauvegardes`).
 *
 * Responsabilité : afficher l'état du bucket R2 privé des sauvegardes (`/api/admin/backups` : dernière
 * sauvegarde, export complet du mois, liste) et lancer l'entrée `backup-db` de `SCRIPTS`, quotidienne ou
 * complète : console locale (`ScriptConsole`) en `npm run dev`, job GitHub Actions (`useRemoteJobs`) sur l'admin
 * distant. La restauration reste en ligne de commande (`scripts/db/restore-db.mjs`) : elle est destructive.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Clock, HardDrive, Info, RefreshCw, Terminal } from 'lucide-react';
import type { BackupStatus } from '@/lib/admin/backups';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import RemoteJobHistory from './RemoteJobHistory';
import ScriptConsole from './ScriptConsole';
import { useToast } from './Toast';
import { isJobActive, readErrorMessage, useRemoteJobs } from './useRemoteJobs';

const SCRIPT_ID = 'backup-db';
const KIND_LABELS = { daily: 'Quotidienne', monthly: 'Complète', manual: 'Partielle' } as const;

/**
 * Lit l'état du bucket des sauvegardes.
 *
 * @returns L'état, ou le message d'erreur de l'API.
 */
async function requestBackupStatus(): Promise<{ status?: BackupStatus; error?: string }> {
    try {
        const response = await fetch('/api/admin/backups');
        if (!response.ok) return { error: await readErrorMessage(response) };
        return { status: (await response.json()) as BackupStatus };
    } catch (fetchError) {
        return { error: (fetchError as Error).message };
    }
}

const formatDate = (iso: string) =>
    new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' });

const formatSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;

/**
 * Âge lisible d'une sauvegarde.
 *
 * @param hours - Âge en heures.
 * @returns « il y a 3 h », « il y a 2 j ».
 */
export function formatAge(hours: number): string {
    if (hours < 1) return 'il y a moins d’une heure';
    if (hours < 48) return `il y a ${Math.floor(hours)} h`;
    return `il y a ${Math.floor(hours / 24)} j`;
}

/**
 * Panneau des sauvegardes.
 *
 * @param props.remote - Admin distant : lancement par GitHub Actions.
 * @returns Le panneau.
 */
export default function BackupsPanel({ remote = false }: { remote?: boolean }) {
    return (
        <AdminProviders>
            <BackupsPanelInner remote={remote} />
        </AdminProviders>
    );
}

function BackupsPanelInner({ remote }: { remote: boolean }) {
    const toast = useToast();
    const confirm = useConfirm();
    const remoteJobs = useRemoteJobs([SCRIPT_ID], { enabled: remote });
    const [status, setStatus] = useState<BackupStatus | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [localArgs, setLocalArgs] = useState<string[] | null>(null);
    const [runNonce, setRunNonce] = useState(0);

    const applyStatus = useCallback((result: { status?: BackupStatus; error?: string }) => {
        if (result.status) setStatus(result.status);
        setError(result.error ?? null);
        setLoading(false);
    }, []);
    // POURQUOI : l'état n'est posé que dans le rappel de la promesse, jamais de façon synchrone dans un effet.
    const fetchStatus = useCallback(() => requestBackupStatus().then(applyStatus), [applyStatus]);

    useEffect(() => {
        void fetchStatus();
    }, [fetchStatus]);

    // POURQUOI : relire le bucket quand le dernier job distant se termine, pour y voir la nouvelle sauvegarde.
    const latestJob = remoteJobs.data?.jobs[0];
    const wasActive = useRef(false);
    useEffect(() => {
        const active = latestJob ? isJobActive(latestJob) : false;
        if (wasActive.current && !active) void fetchStatus();
        wasActive.current = active;
    }, [latestJob, fetchStatus]);

    const launch = async (full: boolean) => {
        if (full) {
            const ok = await confirm({
                title: 'Lancer un export complet ?',
                message:
                    'Il lit environ 5,5 millions de lignes dans Turso (près de 1 % du quota mensuel gratuit) et prend 15 à 30 minutes.',
                confirmLabel: 'Lancer l’export complet',
            });
            if (!ok) return;
        }
        if (!remote) {
            setLocalArgs(full ? ['--full'] : []);
            setRunNonce((nonce) => nonce + 1);
            return;
        }
        try {
            await remoteJobs.launch(SCRIPT_ID, full ? { full: true } : undefined);
            toast.success('Job lancé : le run GitHub Actions démarre dans quelques secondes.');
        } catch (launchError) {
            toast.error((launchError as Error).message, { title: 'Lancement impossible' });
        }
    };

    const isRunning = remote ? remoteJobs.hasActiveJob : false;

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader
                breadcrumb={[{ label: 'Admin', href: '/admin' }, { label: 'Sauvegardes' }]}
                title="Sauvegardes de la base"
                description="Copies de la base Turso dans le bucket R2 privé : chaque jour sans les étoiles variables (régénérables), et un export complet par mois. Deux passages planifiés par jour rattrapent ceux que GitHub n’a pas lancés."
                actions={
                    <button
                        type="button"
                        onClick={() => {
                            setLoading(true);
                            void fetchStatus();
                        }}
                        disabled={loading}
                        className="flex items-center gap-1.5 rounded-sm border border-mp-glass-border px-2.5 py-1.5 text-xs text-mp-text-secondary hover:border-mp-accent hover:text-mp-accent disabled:opacity-50"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                        Actualiser
                    </button>
                }
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="flex flex-col gap-6">
                    <StatusSection status={status} error={error} loading={loading} />

                    <section className="rounded-lg border border-mp-glass-border bg-mp-glass-solid p-5">
                        <h2 className="flex items-center gap-2 border-b border-mp-glass-border pb-3 text-sm font-semibold text-mp-text-primary">
                            <HardDrive className="h-4 w-4 text-mp-accent" />
                            Lancer une sauvegarde
                        </h2>
                        <p className="mt-3 text-xs leading-relaxed text-mp-text-secondary">
                            {remote
                                ? 'Le job tourne dans GitHub Actions avec le jeton du bucket des sauvegardes.'
                                : 'Le script tourne sur cette machine : il lit R2_BACKUP_BUCKET_NAME et le jeton R2 du .env.'}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => void launch(false)}
                                disabled={isRunning}
                                className="rounded-sm bg-mp-accent px-3 py-2 text-xs font-semibold text-mp-ui-black hover:opacity-90 disabled:opacity-50"
                            >
                                Sauvegarder maintenant
                            </button>
                            <button
                                type="button"
                                onClick={() => void launch(true)}
                                disabled={isRunning}
                                className="rounded-sm border border-mp-glass-border px-3 py-2 text-xs text-mp-text-primary hover:border-mp-accent hover:text-mp-accent disabled:opacity-50"
                            >
                                Export complet
                            </button>
                        </div>
                    </section>

                    <section className="rounded-lg border border-mp-glass-border bg-mp-glass-solid p-5">
                        <h2 className="flex items-center gap-2 border-b border-mp-glass-border pb-3 text-sm font-semibold text-mp-text-primary">
                            <Info className="h-4 w-4 text-mp-accent" />
                            Restaurer
                        </h2>
                        <p className="mt-3 text-xs leading-relaxed text-mp-text-secondary">
                            La restauration efface les tables visées : elle se fait en ligne de commande, d’abord en
                            simulation. Le script garde une copie de l’état actuel avant d’écrire.
                        </p>
                        <pre className="mt-3 overflow-x-auto rounded-sm bg-mp-ui-black/40 p-3 font-mono text-[11px] text-mp-text-primary">
                            {
                                'node scripts/db/restore-db.mjs --list\nnode scripts/db/restore-db.mjs --from-r2=latest-daily --dry-run\nnode scripts/db/restore-db.mjs --from-r2=latest-daily --tables=shop_orders --confirm'
                            }
                        </pre>
                    </section>
                </div>

                <div className="flex flex-col gap-3 lg:sticky lg:top-16 lg:self-start">
                    {remote ? (
                        remoteJobs.data ? (
                            <RemoteJobHistory
                                title="Dernières sauvegardes lancées depuis l’admin"
                                jobs={remoteJobs.data.jobs.slice(0, 5)}
                                selectedJob={remoteJobs.selectedJob}
                                logs={remoteJobs.logs}
                                scriptLabel={() => 'Sauvegarde de la base'}
                                onSelect={remoteJobs.selectJob}
                                onCancel={(job) => void remoteJobs.cancel(job)}
                            />
                        ) : (
                            <p className="text-xs text-mp-text-muted">
                                {remoteJobs.loadError ?? 'Chargement des jobs…'}
                            </p>
                        )
                    ) : localArgs ? (
                        <ScriptConsole
                            runId={SCRIPT_ID}
                            args={localArgs}
                            runNonce={runNonce}
                            panelId="backups"
                            onExit={() => void fetchStatus()}
                            onClose={() => setLocalArgs(null)}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-mp-glass-border bg-mp-glass-solid/40 p-10 text-center">
                            <Terminal className="h-6 w-6 text-mp-accent" />
                            <p className="mt-3 max-w-[260px] text-xs leading-relaxed text-mp-text-secondary">
                                Lancez une sauvegarde pour suivre son journal ici.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function StatusSection({
    status,
    error,
    loading,
}: {
    status: BackupStatus | null;
    error: string | null;
    loading: boolean;
}) {
    if (error) {
        return (
            <section className="rounded-lg border border-red-500/30 bg-red-500/5 p-5 text-xs text-red-400">
                <p className="font-semibold">Bucket des sauvegardes illisible</p>
                <p className="mt-1 font-mono">{error}</p>
            </section>
        );
    }
    if (!status) {
        return <p className="text-xs text-mp-text-muted">{loading ? 'Lecture du bucket…' : ''}</p>;
    }
    if (!status.configured) {
        return (
            <section className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-5 text-xs text-mp-text-secondary">
                <p className="flex items-center gap-2 font-semibold text-mp-text-primary">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    Bucket des sauvegardes non configuré sur ce déploiement
                </p>
                <p className="mt-2">
                    Variables absentes : <span className="font-mono">{status.missingVariables?.join(', ')}</span>.
                </p>
            </section>
        );
    }

    const backups = status.backups ?? [];
    const latest = status.latest ?? null;
    const isHealthy = !status.isStale && !status.isMonthlyMissing;
    return (
        <section className="rounded-lg border border-mp-glass-border bg-mp-glass-solid p-5">
            <div
                className={`flex items-start gap-3 rounded-md p-3 ${isHealthy ? 'bg-emerald-500/10' : 'bg-amber-500/10'}`}
            >
                {isHealthy ? (
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                )}
                <div className="text-xs text-mp-text-secondary">
                    <p className="font-semibold text-mp-text-primary">
                        {latest && status.latestAgeHours != null
                            ? `Dernière sauvegarde ${formatAge(status.latestAgeHours)}`
                            : 'Aucune sauvegarde'}
                    </p>
                    {status.isStale && <p className="mt-1">Les passages planifiés n’ont pas tourné récemment.</p>}
                    <p className="mt-1">
                        {status.latestMonthly
                            ? `Dernier export complet : ${formatDate(status.latestMonthly.createdAt)}${status.isMonthlyMissing ? ' (aucun ce mois-ci)' : ''}`
                            : 'Aucun export complet.'}
                    </p>
                </div>
            </div>

            <h2 className="mt-5 flex items-center gap-2 text-sm font-semibold text-mp-text-primary">
                <Clock className="h-4 w-4 text-mp-accent" />
                {backups.length} sauvegarde{backups.length > 1 ? 's' : ''}
                <span className="font-normal text-mp-text-muted">· {formatSize(status.totalBytes ?? 0)}</span>
            </h2>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-mp-text-muted uppercase">
                        <tr>
                            <th className="py-1.5 pr-3 font-medium">Date</th>
                            <th className="py-1.5 pr-3 font-medium">Type</th>
                            <th className="py-1.5 pr-3 text-right font-medium">Lignes</th>
                            <th className="py-1.5 text-right font-medium">Taille</th>
                        </tr>
                    </thead>
                    <tbody className="text-mp-text-secondary">
                        {backups.map((backup) => (
                            <tr key={backup.key} className="border-t border-mp-glass-border/50" title={backup.key}>
                                <td className="py-1.5 pr-3 whitespace-nowrap">{formatDate(backup.createdAt)}</td>
                                <td className="py-1.5 pr-3">{KIND_LABELS[backup.kind]}</td>
                                <td className="py-1.5 pr-3 text-right font-mono">
                                    {backup.totalRows === null ? '—' : backup.totalRows.toLocaleString('fr-FR')}
                                </td>
                                <td className="py-1.5 text-right font-mono">{formatSize(backup.size)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
