/**
 * Panneau « Mise en production » de `/admin/publication` (admin distant).
 *
 * Responsabilité : montrer ce que la branche de contenu (`dev`) a de plus que la production (`main`),
 * ouvrir la PR de mise en production, suivre sa CI et la fusionner quand elle est verte.
 *
 * WARNING: la fusion déploie le site public ; elle passe par une confirmation et le serveur la refuse
 * si la CI n'est pas verte ou si la PR a reçu de nouveaux commits depuis l'affichage.
 */
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import EffectHint from './ui/EffectHint';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import type { ChecksState, ReleaseStatus } from '@/lib/admin/github/release';
import { publishProductionStatus } from '@/lib/admin/production-status';

/** POURQUOI : la CI dure environ 4 minutes ; relire l'état toutes les 15 s suffit à suivre son avancée. */
const PENDING_REFRESH_MS = 15_000;

const CHECKS_LABELS: Record<ChecksState, { label: string; tone: StatusTone }> = {
    none: { label: 'pas encore de CI', tone: 'muted' },
    pending: { label: 'CI en cours', tone: 'pending' },
    success: { label: 'CI verte', tone: 'success' },
    failure: { label: 'CI en échec', tone: 'danger' },
};

async function readError(response: Response): Promise<string> {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `HTTP ${response.status}`;
}

async function fetchReleaseStatus(): Promise<{ status?: ReleaseStatus; error?: string }> {
    const response = await fetch('/api/admin/release');
    if (!response.ok) return { error: await readError(response) };
    const status = (await response.json()) as ReleaseStatus;
    publishProductionStatus(status);
    return { status };
}

export default function ReleasePanel() {
    return (
        <AdminProviders>
            <ReleasePanelInner />
        </AdminProviders>
    );
}

function ReleasePanelInner() {
    const toast = useToast();
    const confirm = useConfirm();
    const [status, setStatus] = useState<ReleaseStatus | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(
        () =>
            fetchReleaseStatus().then((result) => {
                setLoadError(result.error ?? null);
                if (result.status) setStatus(result.status);
            }),
        [],
    );

    useEffect(() => {
        let cancelled = false;
        void fetchReleaseStatus().then((result) => {
            if (cancelled) return;
            setLoadError(result.error ?? null);
            if (result.status) setStatus(result.status);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const checks = status?.pullRequest?.checks;
    useEffect(() => {
        if (checks !== 'pending' && checks !== 'none') return;
        const timer = window.setInterval(() => void load(), PENDING_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [checks, load]);

    const openPullRequest = async () => {
        setBusy(true);
        try {
            const response = await fetch('/api/admin/release', { method: 'POST' });
            if (!response.ok) throw new Error(await readError(response));
            toast.success('PR de mise en production ouverte : la CI démarre.');
            await load();
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Impossible d’ouvrir la PR' });
        } finally {
            setBusy(false);
        }
    };

    const publish = async () => {
        const pull = status?.pullRequest;
        if (!status || !pull) return;
        const accepted = await confirm({
            title: 'Mettre en production ?',
            message: `Les ${status.ahead} commit(s) de ${status.contentBranch} partent sur le site public (${status.productionBranch}). Vercel le redéploie en quelques minutes.`,
            tone: 'danger',
            confirmLabel: 'Mettre en production',
        });
        if (!accepted) return;
        setBusy(true);
        try {
            const response = await fetch('/api/admin/release/merge', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pullNumber: pull.number, headSha: pull.headSha }),
            });
            if (!response.ok) throw new Error(await readError(response));
            toast.success('Fusionné : le site public se redéploie.');
            await load();
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Mise en production refusée' });
        } finally {
            setBusy(false);
        }
    };

    const header = (
        <PageHeader
            page="publication"
            meta={
                status && (
                    <StatusBadge tone="neutral">{`${status.contentBranch} → ${status.productionBranch}`}</StatusBadge>
                )
            }
            actions={
                <AdminButton onClick={() => void load()}>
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
    if (!status) {
        return (
            <div className="flex flex-col gap-6">
                {header}
                <p className="flex items-center gap-2 text-sm text-mp-text-muted">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Comparaison des branches…
                </p>
            </div>
        );
    }

    const pull = status.pullRequest;
    const canPublish = pull !== null && pull.checks === 'success' && pull.mergeable !== false && !busy;

    return (
        <div className="flex flex-col gap-6">
            {header}

            {status.ahead === 0 ? (
                <Callout title="Rien à publier">
                    {status.contentBranch} et {status.productionBranch} sont alignées.
                </Callout>
            ) : (
                <Card
                    title={`${status.ahead} commit${status.ahead > 1 ? 's' : ''} à publier`}
                    action={
                        pull && (
                            <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge tone={CHECKS_LABELS[pull.checks].tone}>
                                    {CHECKS_LABELS[pull.checks].label}
                                </StatusBadge>
                                {pull.mergeable === false && (
                                    <StatusBadge tone="danger">conflit à résoudre sur GitHub</StatusBadge>
                                )}
                                <a
                                    href={pull.url}
                                    className="inline-flex items-center gap-1 text-sm text-mp-accent-strong underline"
                                >
                                    PR #{pull.number} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                </a>
                            </div>
                        )
                    }
                >
                    <div className="flex flex-col items-start gap-1.5">
                        {pull ? (
                            <AdminButton variant="primary" disabled={!canPublish} onClick={() => void publish()}>
                                {busy && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
                                Mettre en production
                            </AdminButton>
                        ) : (
                            <AdminButton variant="primary" disabled={busy} onClick={() => void openPullRequest()}>
                                {busy && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />}
                                Préparer la mise en production
                            </AdminButton>
                        )}
                        <EffectHint
                            effects={
                                pull
                                    ? ['fusionne la PR', 'Vercel redéploie le site public']
                                    : [
                                          `ouvre la PR ${status.contentBranch} → ${status.productionBranch}`,
                                          'la CI vérifie le site avant publication',
                                      ]
                            }
                        />
                    </div>

                    <ol className="flex flex-col divide-y divide-mp-border text-sm">
                        {status.commits.map((commit) => (
                            <li key={commit.sha} className="flex flex-col gap-0.5 py-2">
                                <span className="text-mp-text-heading">{commit.message}</span>
                                <span className="font-mono text-xs text-mp-text-muted">
                                    {commit.sha.slice(0, 7)} · {commit.author}
                                    {commit.date ? ` · ${new Date(commit.date).toLocaleString('fr-FR')}` : ''}
                                </span>
                            </li>
                        ))}
                    </ol>
                </Card>
            )}
        </div>
    );
}
