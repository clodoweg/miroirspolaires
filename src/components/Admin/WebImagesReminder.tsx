/**
 * Rappel des versions web manquantes
 *
 * Responsabilité : afficher, sous l'en-tête des pages de l'admin et seulement s'il y en a, le nombre d'images
 * locales qui n'ont pas encore de versions web sur R2 (`/api/admin/web-images/status`), et lancer
 * `generate-web-images.mjs --upload` sur un seul domaine à la fois. Sur les pages d'un domaine, `scope`
 * limite le bandeau à ce domaine ; ailleurs, chaque domaine a son bouton. Sans ces versions, le site
 * sert les nouvelles images par le worker, qui renvoie l'original entier au-delà de 500 Ko.
 */

import { useCallback, useEffect, useState } from 'react';
import AdminProviders from './AdminProviders';
import ScriptConsole from './ScriptConsole';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import { formatInteger } from '@/lib/admin/formats';

type WebImageScope = 'astro' | 'blog' | 'voyages';

interface WebImagesStatus {
    total: number;
    pending: number;
    totalByScope: Record<WebImageScope, number>;
    pendingByScope: Record<WebImageScope, number>;
    pendingSamples: string[];
}

const SCOPE_LABELS: Record<WebImageScope, string> = {
    astro: 'astrophotos',
    blog: 'blog',
    voyages: 'voyages',
};

const PANEL_ID = 'web-images';

/** Événement `window` à émettre quand un autre îlot de l'admin a mis à jour les versions web. */
export const WEB_IMAGES_CHANGED_EVENT = 'admin:web-images-changed';

/**
 * Bandeau de rappel, avec ses propres fournisseurs de toast et de confirmation (îlot autonome).
 *
 * @param props.scope - Domaine de la page ; absent, le bandeau propose un bouton par domaine.
 * @returns Le bandeau, ou rien tant que l'état n'est pas chargé.
 */
export default function WebImagesReminder({ scope }: { scope?: WebImageScope }) {
    return (
        <AdminProviders>
            <WebImagesReminderInner scope={scope} />
        </AdminProviders>
    );
}

function WebImagesReminderInner({ scope }: { scope?: WebImageScope }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [status, setStatus] = useState<WebImagesStatus | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [runArgs, setRunArgs] = useState<string[] | null>(null);
    const [runNonce, setRunNonce] = useState(0);
    const [isRunning, setIsRunning] = useState(false);

    const fetchStatus = useCallback(async () => {
        setError(null);
        try {
            const response = await fetch('/api/admin/web-images/status');
            if (!response.ok) throw new Error(`Erreur HTTP ${response.status}`);
            setStatus((await response.json()) as WebImagesStatus);
        } catch (fetchError) {
            setError((fetchError as Error).message);
        }
    }, []);

    useEffect(() => {
        fetchStatus();
        window.addEventListener(WEB_IMAGES_CHANGED_EVENT, fetchStatus);
        return () => window.removeEventListener(WEB_IMAGES_CHANGED_EVENT, fetchStatus);
    }, [fetchStatus]);

    const visibleScopes = status ? (scope ? [scope] : (Object.keys(status.pendingByScope) as WebImageScope[])) : [];
    const pendingScopes = visibleScopes.filter((visibleScope) => status!.pendingByScope[visibleScope] > 0);
    const pendingCount = pendingScopes.reduce((sum, pendingScope) => sum + status!.pendingByScope[pendingScope], 0);
    const panelId = `${PANEL_ID}-${scope ?? 'all'}`;

    const handleGenerate = async (targetScope: WebImageScope) => {
        const args = [`--only=${targetScope}`];
        const ok = await confirm({
            title: 'Générer et envoyer les versions web ?',
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Le script crée les versions 400, 800 et 1200 px des images sans version web, les envoie sur R2
                        sous <strong>web/</strong> (les originaux ne sont pas touchés), puis met à jour{' '}
                        <strong>src/data/web-images.json</strong>.
                    </p>
                    <div className="rounded-sm border border-mp-accent/20 bg-mp-accent/5 p-3 font-mono text-xs text-mp-accent-strong">
                        $ node scripts/build/generate-web-images.mjs --upload {args.join(' ')}
                    </div>
                </div>
            ),
            confirmLabel: 'Générer et envoyer',
        });
        if (!ok) return;
        setRunArgs(args);
        setIsRunning(true);
        setRunNonce((nonce) => nonce + 1);
    };

    const handleExit = (code: number | null) => {
        setIsRunning(false);
        if (code === 0) {
            toast.success('Committe src/data/web-images.json pour que le site les utilise.', {
                title: 'Versions web envoyées',
            });
        } else {
            toast.error('Le script a renvoyé une erreur : le détail est dans la console ci-dessous.', {
                title: 'Échec des versions web',
            });
        }
        fetchStatus();
    };

    if (error) {
        return (
            <div className="mb-6">
                <Callout tone="warning" title="État des versions web illisible">
                    {error}
                </Callout>
            </div>
        );
    }
    // POURQUOI : rien à faire, rien à afficher ; le bandeau n'apparaît que pour une action à mener.
    if (!status || (pendingCount === 0 && !runArgs)) return null;

    return (
        <div className="mb-6 flex flex-col gap-3">
            {pendingCount > 0 && (
                <Callout
                    tone="warning"
                    title={`${formatInteger(pendingCount)} image${pendingCount > 1 ? 's' : ''} sans version web`}
                    action={
                        <div className="flex flex-wrap gap-2">
                            {pendingScopes.map((pendingScope) => (
                                <AdminButton
                                    key={pendingScope}
                                    variant="primary"
                                    onClick={() => handleGenerate(pendingScope)}
                                    disabled={isRunning}
                                >
                                    {isRunning
                                        ? 'En cours…'
                                        : scope
                                          ? 'Générer et envoyer'
                                          : `Générer et envoyer : ${SCOPE_LABELS[pendingScope]}`}
                                </AdminButton>
                            ))}
                        </div>
                    }
                >
                    {pendingScopes
                        .map((pendingScope) => `${SCOPE_LABELS[pendingScope]} : ${status.pendingByScope[pendingScope]}`)
                        .join(' · ')}
                    . Sans elles, le site sert l’original entier. Versions 400, 800 et 1200 px · R2 (web/) ·
                    src/data/web-images.json à committer.
                </Callout>
            )}

            {runArgs && (
                <ScriptConsole
                    runId="generate-web-images"
                    args={runArgs}
                    runNonce={runNonce}
                    panelId={panelId}
                    onExit={handleExit}
                    onClose={() => {
                        setRunArgs(null);
                        setIsRunning(false);
                        sessionStorage.removeItem(`script-console-${panelId}`);
                    }}
                />
            )}
        </div>
    );
}
