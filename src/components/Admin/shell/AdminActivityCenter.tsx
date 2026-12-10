/**
 * Centre d'activité de la barre du haut : ce qui tourne et ce qui vient de se passer.
 *
 * Responsabilité : afficher un bouton (pastille des actions en cours et des notifications non lues) qui ouvre un
 * tiroir avec les jobs distants actifs et le journal du navigateur (`activity-log.ts` : scripts locaux, jobs
 * distants terminés, erreurs). À distance, relit `/api/admin/jobs` tant qu'un job tourne et note chaque fin de job.
 *
 * POURQUOI dans la coque : un job GitHub Actions dure plusieurs minutes ; on change de page entre-temps et sa fin
 * doit rester visible où que l'on soit.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    ACTIVITY_EVENT,
    ACTIVITY_STORAGE_KEY,
    clearActivity,
    countUnreadActivity,
    findFinishedJobs,
    isActiveJobStatus,
    JOBS_CACHE_KEY,
    JOBS_CHANGE_EVENT,
    markAllActivityRead,
    readActivity,
    notifyAdminDataChanged,
    recordActivity,
    type ActivityEntry,
    type ActivityTone,
    type JobSnapshot,
} from '@/lib/admin/activity-log';
import { formatDateTime, formatRelative, pluralize } from '@/lib/admin/formats';
import { readFreshCache, writeCache } from '@/lib/admin/production-status';
import AdminButton, { adminButtonClasses } from '../ui/AdminButton';
import Drawer from '../ui/Drawer';
import StatusBadge, { type StatusTone } from '../ui/StatusBadge';

interface RemoteJob extends JobSnapshot {
    createdAt: string;
    startedAt: string | null;
}

interface Props {
    mode: 'local' | 'remote';
    /** Libellés des scripts, par identifiant (`SCRIPTS`). */
    scriptLabels: Record<string, string>;
    /** Page de l'historique complet des jobs (admin distant). */
    jobsHref: string;
}

const KNOWN_STATUSES_KEY = 'admin-activity-known-jobs';
const JOBS_CACHE_MAX_AGE_MS = 15_000;
const POLL_MS = 5_000;

const TONE_TO_BADGE: Record<ActivityTone, { tone: StatusTone; label: string }> = {
    running: { tone: 'pending', label: 'En cours' },
    success: { tone: 'success', label: 'Terminé' },
    error: { tone: 'danger', label: 'Échec' },
    info: { tone: 'muted', label: 'Info' },
};

const FINISHED_JOB: Record<string, { tone: ActivityTone; detail: string }> = {
    succeeded: { tone: 'success', detail: 'Job GitHub Actions terminé.' },
    failed: { tone: 'error', detail: 'Job GitHub Actions en échec : voir son journal.' },
    cancelled: { tone: 'info', detail: 'Job GitHub Actions annulé.' },
};

function readKnownStatuses(): Record<string, string> {
    try {
        const parsed: unknown = JSON.parse(window.localStorage.getItem(KNOWN_STATUSES_KEY) ?? '{}');
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
        return {};
    }
}

function writeKnownStatuses(jobs: readonly RemoteJob[]): void {
    try {
        window.localStorage.setItem(
            KNOWN_STATUSES_KEY,
            JSON.stringify(Object.fromEntries(jobs.map((job) => [job.id, job.status]))),
        );
    } catch {
        // POURQUOI : sans stockage, on perd seulement la notification de fin ; la liste reste juste.
    }
}

/**
 * Compare les jobs relus aux états déjà vus et note ceux qui viennent de finir.
 *
 * POURQUOI lecture et écriture des états vus d'un seul tenant : deux onglets ouverts relisent les mêmes jobs ;
 * le second trouve les états déjà mis à jour et ne note pas la fin une seconde fois.
 */
function recordFinishedJobs(
    jobs: readonly RemoteJob[],
    scriptLabels: Record<string, string>,
    jobsHref: string,
): string[] {
    const finished = findFinishedJobs(readKnownStatuses(), jobs);
    writeKnownStatuses(jobs);
    if (finished.length > 0) notifyAdminDataChanged();
    return finished.map((job) => {
        const outcome = FINISHED_JOB[job.status] ?? FINISHED_JOB.succeeded;
        const label = scriptLabels[job.scriptId] ?? job.scriptId;
        recordActivity({
            tone: outcome.tone,
            title: label,
            scriptId: job.scriptId,
            detail: outcome.detail,
            href: jobsHref,
        });
        return `${label} : ${outcome.detail}`;
    });
}

function useActivityEntries(): ActivityEntry[] {
    // POURQUOI une lecture initiale directe : l'îlot est monté en `client:only`, sans rendu serveur à respecter.
    const [entries, setEntries] = useState<ActivityEntry[]>(() => readActivity());
    useEffect(() => {
        const sync = () => setEntries(readActivity());
        const onStorage = (event: StorageEvent) => {
            if (event.key === null || event.key === ACTIVITY_STORAGE_KEY) sync();
        };
        window.addEventListener(ACTIVITY_EVENT, sync);
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(ACTIVITY_EVENT, sync);
            window.removeEventListener('storage', onStorage);
        };
    }, []);
    return entries;
}

function useRemoteActiveJobs(
    enabled: boolean,
    scriptLabels: Record<string, string>,
    jobsHref: string,
    onFinished: (messages: string[]) => void,
) {
    const [jobs, setJobs] = useState<RemoteJob[]>(
        () => (enabled ? readFreshCache<RemoteJob[]>(JOBS_CACHE_KEY, JOBS_CACHE_MAX_AGE_MS) : null) ?? [],
    );
    const [error, setError] = useState<string | null>(null);
    const onFinishedRef = useRef(onFinished);
    useEffect(() => {
        onFinishedRef.current = onFinished;
    }, [onFinished]);

    const load = useCallback(async () => {
        try {
            const response = await fetch('/api/admin/jobs');
            const body = (await response.json().catch(() => ({}))) as { jobs?: RemoteJob[]; error?: string };
            if (!response.ok || !body.jobs) {
                setError(body.error ?? `HTTP ${response.status}`);
                return;
            }
            setError(null);
            writeCache(JOBS_CACHE_KEY, body.jobs);
            setJobs(body.jobs);
            const messages = recordFinishedJobs(body.jobs, scriptLabels, jobsHref);
            if (messages.length > 0) onFinishedRef.current(messages);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
        }
    }, [scriptLabels, jobsHref]);

    useEffect(() => {
        if (!enabled) return;
        const cached = readFreshCache<RemoteJob[]>(JOBS_CACHE_KEY, JOBS_CACHE_MAX_AGE_MS);
        // POURQUOI : un cache récent sans job actif (déjà affiché) évite un appel à Turso à chaque navigation.
        if (cached && !cached.some(isActiveJobStatus)) return;
        void load();
    }, [enabled, load]);

    useEffect(() => {
        if (!enabled) return;
        const onChange = () => void load();
        window.addEventListener(JOBS_CHANGE_EVENT, onChange);
        return () => window.removeEventListener(JOBS_CHANGE_EVENT, onChange);
    }, [enabled, load]);

    const hasActiveJob = jobs.some(isActiveJobStatus);
    useEffect(() => {
        if (!enabled || !hasActiveJob) return;
        const timer = window.setInterval(() => void load(), POLL_MS);
        return () => window.clearInterval(timer);
    }, [enabled, hasActiveJob, load]);

    return { activeJobs: jobs.filter(isActiveJobStatus), error, reload: load };
}

/**
 * Bouton et tiroir du centre d'activité.
 *
 * @param props.mode - `remote` active le suivi des jobs GitHub Actions.
 * @param props.scriptLabels - Libellés des scripts par identifiant.
 * @param props.jobsHref - Page de l'historique des jobs.
 * @returns Le bouton de la barre du haut et son tiroir.
 */
export default function AdminActivityCenter({ mode, scriptLabels, jobsHref }: Props) {
    const [open, setOpen] = useState(false);
    const [announcement, setAnnouncement] = useState('');
    // POURQUOI : ouvrir le tiroir marque tout comme lu ; on garde quelles entrées étaient nouvelles pour les
    // distinguer tant qu'il reste ouvert.
    const [freshIds, setFreshIds] = useState<ReadonlySet<string>>(new Set());
    const entries = useActivityEntries();
    const { activeJobs, error, reload } = useRemoteActiveJobs(mode === 'remote', scriptLabels, jobsHref, (messages) =>
        setAnnouncement(messages.join(' ')),
    );

    const runningEntries = entries.filter((entry) => entry.tone === 'running');
    const finishedEntries = entries.filter((entry) => entry.tone !== 'running');
    const runningCount = activeJobs.length + runningEntries.length;
    const unreadCount = countUnreadActivity(finishedEntries);
    const labelOf = (entry: ActivityEntry) =>
        (entry.scriptId ? scriptLabels[entry.scriptId] : undefined) ?? entry.title;

    const buttonLabel = [
        'Activité',
        runningCount > 0 ? `${runningCount} en cours` : null,
        unreadCount > 0 ? pluralize(unreadCount, 'notification non lue', 'notifications non lues') : null,
    ]
        .filter(Boolean)
        .join(', ');

    const openCenter = () => {
        setFreshIds(new Set(finishedEntries.filter((entry) => !entry.read).map((entry) => entry.id)));
        setOpen(true);
        markAllActivityRead();
        if (mode === 'remote') void reload();
    };

    return (
        <>
            <button
                type="button"
                onClick={openCenter}
                aria-label={buttonLabel}
                title={buttonLabel}
                className="relative inline-flex h-touch-icon w-touch-icon shrink-0 items-center justify-center rounded-md text-mp-text-muted transition-colors duration-200 lg:h-8 lg:w-8 mouse:hover:bg-mp-accent/10 mouse:hover:text-mp-accent-strong"
            >
                <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {runningCount > 0 && (
                    <span
                        aria-hidden="true"
                        className="absolute right-1 bottom-1 h-2 w-2 rounded-full bg-mp-accent-strong ring-2 ring-mp-bg motion-safe:animate-pulse"
                    />
                )}
                {unreadCount > 0 && (
                    <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-mp-accent-strong px-1 font-mono text-micro-desktop leading-none text-mp-deep-space"
                    >
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>
            <span role="status" aria-live="polite" className="sr-only">
                {announcement}
            </span>

            <Drawer
                open={open}
                onClose={() => setOpen(false)}
                title="Activité"
                subtitle={
                    mode === 'remote'
                        ? 'Jobs GitHub Actions et notifications de ce navigateur.'
                        : 'Scripts lancés depuis ce navigateur. En local, un script s’arrête si tu quittes sa page.'
                }
                footer={
                    <div className="flex flex-wrap items-center gap-2">
                        {mode === 'remote' && (
                            <a href={jobsHref} className={adminButtonClasses('secondary')}>
                                Historique des jobs
                            </a>
                        )}
                        <AdminButton
                            variant="ghost"
                            onClick={() => clearActivity()}
                            disabled={finishedEntries.length === 0}
                        >
                            Effacer
                        </AdminButton>
                    </div>
                }
            >
                <div className="flex flex-col gap-6">
                    {error && mode === 'remote' && (
                        <p className="text-sm text-mp-astro-red">Jobs distants illisibles : {error}</p>
                    )}
                    <section aria-labelledby="activity-running" className="flex flex-col gap-2">
                        <h3 id="activity-running" className="font-sans text-sm font-semibold text-mp-text-heading">
                            En cours
                        </h3>
                        {runningCount === 0 ? (
                            <p className="text-sm text-mp-text-muted">Rien ne tourne.</p>
                        ) : (
                            <ul className="flex flex-col divide-y divide-mp-border-light">
                                {activeJobs.map((job) => (
                                    <ActivityRow
                                        key={job.id}
                                        tone={job.status === 'queued' ? 'muted' : 'pending'}
                                        badge={job.status === 'queued' ? 'En attente' : 'En cours'}
                                        title={scriptLabels[job.scriptId] ?? job.scriptId}
                                        detail="GitHub Actions"
                                        at={job.startedAt ?? job.createdAt}
                                        href={jobsHref}
                                    />
                                ))}
                                {runningEntries.map((entry) => (
                                    <ActivityRow
                                        key={entry.id}
                                        tone="pending"
                                        badge="En cours"
                                        title={labelOf(entry)}
                                        detail={entry.detail}
                                        at={entry.at}
                                        href={entry.href}
                                    />
                                ))}
                            </ul>
                        )}
                    </section>
                    <section aria-labelledby="activity-recent" className="flex flex-col gap-2">
                        <h3 id="activity-recent" className="font-sans text-sm font-semibold text-mp-text-heading">
                            Notifications
                        </h3>
                        {finishedEntries.length === 0 ? (
                            <p className="text-sm text-mp-text-muted">
                                Rien pour l’instant. Les scripts terminés, les jobs distants et les erreurs s’affichent
                                ici.
                            </p>
                        ) : (
                            <ul className="flex flex-col divide-y divide-mp-border-light">
                                {finishedEntries.map((entry) => (
                                    <ActivityRow
                                        key={entry.id}
                                        tone={TONE_TO_BADGE[entry.tone].tone}
                                        badge={TONE_TO_BADGE[entry.tone].label}
                                        title={labelOf(entry)}
                                        detail={entry.detail}
                                        at={entry.updatedAt ?? entry.at}
                                        href={entry.href}
                                        unread={freshIds.has(entry.id) || !entry.read}
                                    />
                                ))}
                            </ul>
                        )}
                    </section>
                </div>
            </Drawer>
        </>
    );
}

interface RowProps {
    tone: StatusTone;
    badge: string;
    title: string;
    detail?: string;
    at: string;
    href?: string;
    unread?: boolean;
}

function ActivityRow({ tone, badge, title, detail, at, href, unread = false }: RowProps) {
    return (
        <li className="flex items-start gap-3 py-2.5">
            <span
                aria-hidden="true"
                className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${unread ? 'bg-mp-accent-strong' : 'bg-transparent'}`}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-mp-text-heading">
                        {unread && <span className="sr-only">Non lue : </span>}
                        {title}
                    </span>
                    <StatusBadge tone={tone}>{badge}</StatusBadge>
                </div>
                {detail && <p className="text-sm break-words text-mp-text-body">{detail}</p>}
                <div className="flex flex-wrap items-center gap-3 text-xs text-mp-text-muted">
                    <time dateTime={at} title={formatDateTime(at)}>
                        {formatRelative(at)}
                    </time>
                    {href && (
                        <a href={href} className="text-mp-accent-strong underline-offset-2 mouse:hover:underline">
                            Ouvrir
                        </a>
                    )}
                </div>
            </div>
        </li>
    );
}
