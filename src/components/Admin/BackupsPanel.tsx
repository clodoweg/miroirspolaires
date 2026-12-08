/**
 * Suivi et lancement des sauvegardes Turso (`/admin/infra/sauvegardes`).
 *
 * Responsabilité : afficher l'état du bucket R2 privé des sauvegardes (`/api/admin/backups` : dernière
 * sauvegarde, export complet du mois, liste) et lancer l'entrée `backup-db` de `SCRIPTS`, quotidienne ou
 * complète : console locale (`ScriptConsole`) en `npm run dev`, job GitHub Actions (`useRemoteJobs`) sur l'admin
 * distant. La restauration reste en ligne de commande (`scripts/db/restore-db.mjs`) : elle est destructive.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { BackupStatus } from '@/lib/admin/backups';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import RemoteJobHistory from './RemoteJobHistory';
import ScriptConsole from './ScriptConsole';
import { useToast } from './Toast';
import { isJobActive, readErrorMessage, useRemoteJobs } from './useRemoteJobs';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable from './ui/DataTable';
import EffectHint from './ui/EffectHint';
import StatTile from './ui/StatTile';
import StatusBadge from './ui/StatusBadge';
import { formatBytes } from '@/lib/admin/format-bytes';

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
    const isHealthy = Boolean(status?.configured) && !status?.isStale && !status?.isMonthlyMissing;

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader
                page="backups"
                meta={
                    status?.configured && (
                        <StatusBadge tone={isHealthy ? 'success' : 'warning'}>
                            {isHealthy ? 'à jour' : 'à surveiller'}
                        </StatusBadge>
                    )
                }
                help={<BackupsHelp />}
                actions={
                    <AdminButton
                        onClick={() => {
                            setLoading(true);
                            void fetchStatus();
                        }}
                        disabled={loading}
                    >
                        <RefreshCw className={`h-4 w-4 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden />
                        Actualiser
                    </AdminButton>
                }
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                    <StatusSection status={status} error={error} loading={loading} />

                    <Card title="Lancer une sauvegarde">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <AdminButton variant="primary" onClick={() => void launch(false)} disabled={isRunning}>
                                    Sauvegarder maintenant
                                </AdminButton>
                                <EffectHint
                                    effects={[
                                        remote ? 'job GitHub Actions' : 'script local',
                                        'sans les étoiles variables',
                                    ]}
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <AdminButton onClick={() => void launch(true)} disabled={isRunning}>
                                    Export complet
                                </AdminButton>
                                <EffectHint effects={['15 à 30 min', '≈ 1 % du quota Turso du mois']} />
                            </div>
                        </div>
                    </Card>
                </div>

                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-16 lg:self-start">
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
                            <p className="text-sm text-mp-text-muted">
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
                        <div className="rounded-lg border border-dashed border-mp-border p-8 text-center text-sm text-mp-text-muted">
                            Le journal de la sauvegarde lancée s'affiche ici.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

/** Mode d'emploi : planification et restauration (en ligne de commande, destructive). */
function BackupsHelp() {
    return (
        <div className="flex flex-col gap-4 text-sm text-mp-text-body">
            <p>
                Copies de la base Turso dans le bucket R2 privé : chaque jour sans les étoiles variables (régénérables),
                et un export complet par mois. Deux passages planifiés par jour rattrapent ceux que GitHub n’a pas
                lancés.
            </p>
            <h3 className="font-sans text-sm font-semibold text-mp-text-heading">Restaurer</h3>
            <p>
                La restauration efface les tables visées : elle se fait en ligne de commande, d’abord en simulation. Le
                script garde une copie de l’état actuel avant d’écrire.
            </p>
            <pre className="overflow-x-auto rounded-md border border-mp-border p-3 font-mono text-xs">
                {
                    'node scripts/db/restore-db.mjs --list\nnode scripts/db/restore-db.mjs --from-r2=latest-daily --dry-run\nnode scripts/db/restore-db.mjs --from-r2=latest-daily --tables=shop_orders --confirm'
                }
            </pre>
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
            <Callout tone="danger" title="Bucket des sauvegardes illisible">
                <span className="font-mono text-xs">{error}</span>
            </Callout>
        );
    }
    if (!status) {
        return <p className="text-sm text-mp-text-muted">{loading ? 'Lecture du bucket…' : ''}</p>;
    }
    if (!status.configured) {
        return (
            <Callout tone="warning" title="Bucket des sauvegardes non configuré sur ce déploiement">
                Variables absentes : <span className="font-mono text-xs">{status.missingVariables?.join(', ')}</span>.
            </Callout>
        );
    }

    const backups = status.backups ?? [];
    const latest = status.latest ?? null;
    return (
        <>
            {status.isStale && (
                <Callout tone="warning" title="Pas de sauvegarde récente">
                    Les passages planifiés n’ont pas tourné récemment.
                </Callout>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StatTile
                    label="Dernière sauvegarde"
                    value={latest && status.latestAgeHours != null ? formatAge(status.latestAgeHours) : 'aucune'}
                    hint={latest ? formatDate(latest.createdAt) : undefined}
                />
                <StatTile
                    label="Dernier export complet"
                    value={status.latestMonthly ? formatDate(status.latestMonthly.createdAt) : 'aucun'}
                    hint={status.isMonthlyMissing ? 'aucun ce mois-ci' : undefined}
                    highlight={status.isMonthlyMissing}
                />
                <StatTile
                    label="Sauvegardes"
                    value={backups.length.toLocaleString('fr-FR')}
                    hint={formatBytes(status.totalBytes ?? 0)}
                />
            </div>
            <Card title="Sauvegardes du bucket">
                <DataTable
                    caption="Sauvegardes de la base"
                    columns={[
                        {
                            id: 'date',
                            header: 'Date',
                            sortValue: (backup) => backup.createdAt,
                            cell: (backup) => <span className="whitespace-nowrap">{formatDate(backup.createdAt)}</span>,
                        },
                        { id: 'kind', header: 'Type', cell: (backup) => KIND_LABELS[backup.kind] },
                        {
                            id: 'rows',
                            header: 'Lignes',
                            align: 'right',
                            cell: (backup) => (
                                <span className="font-mono text-xs">
                                    {backup.totalRows === null ? '—' : backup.totalRows.toLocaleString('fr-FR')}
                                </span>
                            ),
                        },
                        {
                            id: 'size',
                            header: 'Taille',
                            align: 'right',
                            sortValue: (backup) => backup.size,
                            cell: (backup) => <span className="font-mono text-xs">{formatBytes(backup.size)}</span>,
                        },
                    ]}
                    rows={backups}
                    getRowId={(backup) => backup.key}
                    empty={<p className="text-sm text-mp-text-muted">Aucune sauvegarde dans le bucket.</p>}
                />
            </Card>
        </>
    );
}
