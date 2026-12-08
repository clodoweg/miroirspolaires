/**
 * Panneau des scripts de l'admin distant (`/admin/infra/scripts` sur la Preview de `dev`).
 *
 * Responsabilité : lister les scripts lançables dans GitHub Actions, en lancer un, suivre l'état et le
 * journal des jobs (relus toutes les 3 s tant qu'un job tourne) et annuler un job.
 *
 * POURQUOI un panneau distinct de `ScriptsRunner` : en local, les scripts tournent sur la machine et
 * diffusent leur sortie en SSE ; à distance, ils tournent dans un run GitHub Actions et leur journal
 * transite par Turso.
 */
import { useState } from 'react';
import { Loader2, Play, RefreshCw } from 'lucide-react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import RemoteJobHistory from './RemoteJobHistory';
import ScriptOptionsForm, { previewScriptArgs } from './ScriptOptionsForm';
import { useToast } from './Toast';
import { useRemoteJobs, type RemoteScript } from './useRemoteJobs';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import StatusBadge from './ui/StatusBadge';
import { hasDestructiveOption, type ScriptOptionValues } from '@/lib/admin/scripts';

export default function RemoteJobsPanel() {
    return (
        <AdminProviders>
            <RemoteJobsPanelInner />
        </AdminProviders>
    );
}

function RemoteJobsPanelInner() {
    const toast = useToast();
    const confirm = useConfirm();
    const { data, loadError, refresh, selectedJob, logs, selectJob, launch, cancel } = useRemoteJobs();
    const [busy, setBusy] = useState(false);

    const [optionValues, setOptionValues] = useState<Record<string, ScriptOptionValues>>({});

    const launchScript = async (script: RemoteScript) => {
        const values = optionValues[script.id] ?? {};
        const destructive = hasDestructiveOption(script, values);
        const accepted = await confirm({
            title: `Lancer « ${script.label} » ?`,
            message: destructive
                ? 'Une option destructive est cochée : des données seront effacées avant le traitement.'
                : script.writes
                  ? 'Le script tourne dans GitHub Actions. Ce qu’il écrit (Turso, ou fichiers de src/data/ committés sur dev) prend effet sans autre confirmation.'
                  : 'Le script tourne dans GitHub Actions, en lecture seule.',
            tone: script.writes || destructive ? 'danger' : 'default',
            confirmLabel: 'Lancer',
        });
        if (!accepted) return;
        setBusy(true);
        try {
            await launch(script.id, values);
            toast.success('Job lancé : le run GitHub Actions démarre dans quelques secondes.');
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Lancement impossible' });
        } finally {
            setBusy(false);
        }
    };

    const cancelJob = async (job: Parameters<typeof cancel>[0]) => {
        if (!(await confirm({ title: 'Annuler ce job ?', tone: 'danger', confirmLabel: 'Annuler le job' }))) return;
        const error = await cancel(job);
        if (error) toast.error(error, { title: 'Annulation impossible' });
    };

    const header = (
        <PageHeader
            page="scripts"
            meta={<StatusBadge tone="muted">GitHub Actions, sur dev</StatusBadge>}
            actions={
                <AdminButton onClick={() => void refresh()}>
                    <RefreshCw className="h-4 w-4" aria-hidden />
                    Actualiser
                </AdminButton>
            }
        />
    );

    if (loadError) {
        return (
            <div className="flex flex-col gap-6">
                {header}
                <Callout tone="danger" title="Chargement impossible">
                    {loadError}
                </Callout>
            </div>
        );
    }
    if (!data) {
        return (
            <div className="flex flex-col gap-6">
                {header}
                <p className="flex items-center gap-2 text-sm text-mp-text-muted">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Chargement des scripts…
                </p>
            </div>
        );
    }

    const scriptLabel = (id: string) => data.scripts.find((script) => script.id === id)?.label ?? id;

    return (
        <div className="flex flex-col gap-6 pb-12">
            {header}
            {data.error && <Callout tone="danger" title={data.error} />}

            <ul className="grid gap-3 md:grid-cols-2">
                {data.scripts.map((script) => (
                    <li
                        key={script.id}
                        className="flex flex-col gap-2 rounded-lg border border-mp-border bg-mp-bg-secondary p-4"
                    >
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-sans text-sm font-medium text-mp-text-heading">{script.label}</h2>
                            <StatusBadge tone={script.writes ? 'neutral' : 'muted'}>
                                {script.writes ? 'écrit' : 'lecture seule'}
                            </StatusBadge>
                        </div>
                        <p className="text-sm text-mp-text-muted">{script.description}</p>
                        <ScriptOptionsForm
                            options={script.options ?? []}
                            values={optionValues[script.id] ?? {}}
                            disabled={busy}
                            onChange={(values) => setOptionValues((current) => ({ ...current, [script.id]: values }))}
                        />
                        {(script.options ?? []).length > 0 && (
                            <code className="font-mono text-xs text-mp-text-muted">
                                {['…', ...previewScriptArgs(script.options ?? [], optionValues[script.id] ?? {})].join(
                                    ' ',
                                )}
                            </code>
                        )}
                        <div className="mt-auto pt-1">
                            <AdminButton
                                disabled={busy || Boolean(data.error)}
                                onClick={() => void launchScript(script)}
                                aria-label={`Lancer ${script.label}`}
                            >
                                <Play className="h-4 w-4" aria-hidden />
                                Lancer
                            </AdminButton>
                        </div>
                    </li>
                ))}
            </ul>

            <RemoteJobHistory
                jobs={data.jobs}
                selectedJob={selectedJob}
                logs={logs}
                scriptLabel={scriptLabel}
                onSelect={selectJob}
                onCancel={(job) => void cancelJob(job)}
            />
        </div>
    );
}
