/**
 * Historique des jobs GitHub Actions et journal du job choisi.
 *
 * Responsabilité : afficher les derniers jobs (état, date, auteur, commit), permettre d'en annuler un et
 * montrer le journal du job sélectionné. L'état vient de `useRemoteJobs` ; ce composant ne fait aucun appel.
 */
import { useLayoutEffect, useRef } from 'react';
import type { AdminJob, JobLogLine } from '@/lib/admin/jobs';
import { formatDateTime } from '@/lib/admin/formats';
import { isJobActive } from './useRemoteJobs';
import AdminButton from './ui/AdminButton';
import Card from './ui/Card';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';

const STATUS_LABELS: Record<string, { label: string; tone: StatusTone }> = {
    queued: { label: 'En attente du run', tone: 'muted' },
    running: { label: 'En cours', tone: 'pending' },
    succeeded: { label: 'Terminé', tone: 'success' },
    failed: { label: 'Échec', tone: 'danger' },
    cancelled: { label: 'Annulé', tone: 'muted' },
};

interface Props {
    jobs: AdminJob[];
    selectedJob: AdminJob | null;
    logs: JobLogLine[];
    /** Libellé lisible d'un script. */
    scriptLabel: (scriptId: string) => string;
    onSelect: (jobId: string) => void;
    onCancel: (job: AdminJob) => void;
    title?: string;
}

/**
 * Liste des jobs et journal.
 *
 * @param props - Jobs, job sélectionné, journal et actions.
 * @returns La section.
 */
export default function RemoteJobHistory({
    jobs,
    selectedJob,
    logs,
    scriptLabel,
    onSelect,
    onCancel,
    title = 'Derniers jobs',
}: Props) {
    const logRef = useRef<HTMLPreElement>(null);
    // POURQUOI : on suit la fin du journal tant que l'utilisateur n'est pas remonté le lire ;
    // s'il revient en bas, le suivi reprend.
    const isFollowingRef = useRef(true);
    const followedJobIdRef = useRef<string | undefined>(undefined);

    useLayoutEffect(() => {
        if (followedJobIdRef.current !== selectedJob?.id) {
            followedJobIdRef.current = selectedJob?.id;
            isFollowingRef.current = true;
        }
        const element = logRef.current;
        if (element && isFollowingRef.current) element.scrollTop = element.scrollHeight;
    }, [logs, selectedJob?.id]);

    const handleLogScroll = () => {
        const element = logRef.current;
        if (!element) return;
        isFollowingRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
    };

    return (
        <>
            <Card title={title}>
                {jobs.length === 0 ? (
                    <p className="text-sm text-mp-text-muted">Aucun job pour l’instant.</p>
                ) : (
                    <ul className="flex flex-col divide-y divide-mp-border text-sm">
                        {jobs.map((job) => {
                            const status = STATUS_LABELS[job.status] ?? STATUS_LABELS.queued;
                            const isSelected = job.id === selectedJob?.id;
                            return (
                                <li key={job.id} className="flex flex-wrap items-center gap-3 py-1.5">
                                    <button
                                        type="button"
                                        onClick={() => onSelect(job.id)}
                                        aria-pressed={isSelected}
                                        className={`min-h-touch text-left underline-offset-2 lg:min-h-9 mouse:hover:underline ${
                                            isSelected ? 'font-medium text-mp-accent-strong' : 'text-mp-text-heading'
                                        }`}
                                    >
                                        {scriptLabel(job.scriptId)}
                                    </button>
                                    <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                                    <span className="font-mono text-xs text-mp-text-muted">
                                        {formatDateTime(job.createdAt)} · @{job.actor}
                                        {job.commitSha ? ` · commit ${job.commitSha.slice(0, 7)}` : ''}
                                    </span>
                                    {isJobActive(job) && (
                                        <AdminButton variant="ghost" onClick={() => onCancel(job)}>
                                            Annuler
                                        </AdminButton>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>

            {selectedJob && (
                <Card title={`Journal : ${scriptLabel(selectedJob.scriptId)}`}>
                    <pre
                        ref={logRef}
                        onScroll={handleLogScroll}
                        aria-label="Journal du job"
                        className="max-h-[60vh] overflow-auto rounded-lg border border-mp-border bg-mp-bg p-4 font-mono text-xs whitespace-pre-wrap text-mp-text-body focus-visible:outline-2 focus-visible:outline-mp-accent"
                    >
                        {logs.length === 0
                            ? 'En attente des premières lignes…'
                            : logs.map((line) => `${line.stream === 'stderr' ? '! ' : ''}${line.line}`).join('\n')}
                    </pre>
                </Card>
            )}
        </>
    );
}
