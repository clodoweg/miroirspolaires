/**
 * @file src/components/Admin/CachePanel.tsx
 * @description Panneau de contrôle d'administration pour la gestion du Cache CDN et du Worker d'images.
 *
 * Responsabilité :
 * - Afficher l'état de santé du Cloudflare Worker CDN (latence, statut du Health Check).
 * - Superviser les variables de configuration critiques du CDN et de stockage R2.
 * - Rappeler la politique du worker (limites CPU, taille d'image, JPEG) telle que l'API la renvoie (`cachePolicy`),
 *   jamais écrite en dur.
 * - Offrir des boutons interactifs pour déclencher le préchauffage ou la purge complète du cache CDN.
 * - Streamer les logs des scripts en temps réel via la console intégrée ScriptConsole (local), ou lancer ces
 *   actions comme jobs GitHub Actions (`warm-cache-ci`, `purge-cache-ci`) et les suivre (admin distant).
 */

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { RefreshCw, RotateCw, Zap } from 'lucide-react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import EffectHint from './ui/EffectHint';
import StatusBadge from './ui/StatusBadge';
import RemoteJobHistory from './RemoteJobHistory';
import ScriptConsole from './ScriptConsole';
import { useRemoteJobs } from './useRemoteJobs';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';

interface CachePolicy {
    widths: number[];
    format: string;
    cpuLimitMs: number;
    sizeLimitKb: number;
    megapixelLimit: number;
    cachingMaxAge: string;
}

interface CacheStatusPayload {
    configured: boolean;
    workerUrl: string;
    purgeKeyConfigured: boolean;
    cdnPurgeConfigured?: boolean;
    r2Configured: boolean;
    online: boolean;
    pingStatus: number;
    pingStatusText: string;
    pingTime: number;
    errorMessage: string | null;
    cachePolicy: CachePolicy;
}

/** Dossiers proposés quand la liste des dossiers ne peut pas être lue (admin distant). */
const DOMAIN_FOLDERS = ['astrophotographies', 'blog', 'voyages'];

/** Jobs distants équivalents aux scripts locaux de la page. */
const REMOTE_CACHE_JOBS = { 'warm-cache': 'warm-cache-ci', 'purge-cache': 'purge-cache-ci' } as const;

/**
 * Composant enveloppe principal pour le panneau d'administration du cache.
 * Fournit les contextes d'administration (Toasts, Boîtes de confirmation).
 *
 * @param props.remote - Admin distant : actions lancées dans GitHub Actions, dossiers limités aux trois domaines.
 * @returns {JSX.Element} Panneau de contrôle enveloppé dans ses fournisseurs de contexte.
 */
export default function CachePanel({ remote = false }: { remote?: boolean }) {
    return (
        <AdminProviders>
            <CachePanelInner remote={remote} />
        </AdminProviders>
    );
}

/**
 * Composant de panneau interne gérant l'état et l'interface utilisateur.
 *
 * @returns {JSX.Element} L'interface utilisateur du panneau de cache CDN.
 */
function CachePanelInner({ remote }: { remote: boolean }) {
    const toast = useToast();
    const confirm = useConfirm();
    const remoteJobs = useRemoteJobs(Object.values(REMOTE_CACHE_JOBS), { enabled: remote });

    const [status, setStatus] = useState<CacheStatusPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // États d'exécution de script en arrière-plan
    const [activeScriptId, setActiveScriptId] = useState<string | null>(null);
    const [runNonce, setRunNonce] = useState(0);
    const [folders, setFolders] = useState<string[]>(DOMAIN_FOLDERS);
    // POURQUOI : chaque action porte sur un seul dossier, jamais sur tous les domaines à la fois.
    const [selectedFolder, setSelectedFolder] = useState<string>('astrophotographies');
    const folderSelectId = useId();

    /**
     * Récupère l'état complet du cache et du Worker depuis le point d'accès API Astro.
     */
    const fetchStatus = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/admin/cache/status');
            if (!res.ok) {
                throw new Error(`Échec du chargement : statut HTTP ${res.status}`);
            }
            const data: CacheStatusPayload = await res.json();
            setStatus(data);
        } catch (err: any) {
            setError(err.message || String(err));
            toast.error(err.message || 'Erreur réseau', { title: 'État CDN inaccessible' });
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        const saved = remote ? null : sessionStorage.getItem('script-console-cache');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.runId) {
                    setActiveScriptId(parsed.runId);
                    setRunNonce(parsed.runNonce || 0);
                    if (parsed.args && parsed.args.length > 0) {
                        setSelectedFolder(parsed.args[0]);
                    }
                }
            } catch {
                // POURQUOI : état sauvegardé corrompu, on repart d'une console vierge.
            }
        }
        fetchStatus();
    }, [fetchStatus, remote]);

    /**
     * Récupère la liste de tous les dossiers d'assets locaux et distants.
     */
    const fetchFolders = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/r2/status');
            if (res.ok) {
                const data = await res.json();
                const keys = new Set([
                    ...DOMAIN_FOLDERS,
                    ...Object.keys(data.local.categories),
                    ...Object.keys(data.r2.categories),
                ]);
                setFolders(Array.from(keys).sort());
            }
        } catch (e) {
            console.error("Erreur lors du scan des dossiers d'assets pour le cache :", e);
        }
    }, []);

    useEffect(() => {
        // POURQUOI : à distance, la route lit le disque local et répond 501 ; les trois domaines suffisent.
        if (!remote) void fetchFolders();
    }, [fetchFolders, remote]);

    /**
     * Admin distant : lance l'action comme job GitHub Actions sur le dossier choisi.
     */
    const launchRemote = async (scriptId: keyof typeof REMOTE_CACHE_JOBS) => {
        try {
            await remoteJobs.launch(REMOTE_CACHE_JOBS[scriptId], { prefix: [selectedFolder] });
            toast.success('Job lancé : le run GitHub Actions démarre dans quelques secondes.');
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Lancement impossible' });
        }
    };

    /**
     * Déclenche le script de préchauffage du CDN (Warm).
     */
    const handleWarmCdn = () => {
        const folderLabel = `le dossier "${selectedFolder}"`;
        if (remote) {
            void launchRemote('warm-cache');
            return;
        }
        toast.info(`Lancement du préchauffage pour ${folderLabel}. Suivez la console pour voir la progression.`, {
            title: 'Préchauffage CDN',
        });
        setActiveScriptId('warm-cache');
        setRunNonce((n) => n + 1);
    };

    /**
     * Déclenche le script de purge complète de cache après confirmation.
     */
    const handlePurgeCache = async () => {
        const folderLabel = `le dossier "${selectedFolder}"`;
        const ok = await confirm({
            title: `Purger le cache CDN pour ${folderLabel} ?`,
            message: (
                <div className="space-y-2">
                    <p className="text-sm text-mp-text-secondary">
                        Cette opération va invalider de manière destructive toutes les versions optimisées d'images
                        stockées sur les serveurs Edge de Cloudflare pour <strong>{folderLabel}</strong>.
                    </p>
                    <p className="text-sm font-semibold text-mp-accent-strong">
                        Les requêtes suivantes subiront une augmentation temporaire de la latence (Cache Miss) le temps
                        que les images soient régénérées.
                    </p>
                </div>
            ),
            confirmLabel: 'Purger définitivement',
        });

        if (!ok) return;
        if (remote) {
            await launchRemote('purge-cache');
            return;
        }

        toast.info(`Lancement de la purge pour ${folderLabel}...`, { title: 'Purge CDN' });
        setActiveScriptId('purge-cache');
        setRunNonce((n) => n + 1);
    };

    const isBusy = activeScriptId !== null || remoteJobs.hasActiveJob;
    const policy = status?.cachePolicy;

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader
                page="cache"
                meta={
                    status &&
                    (status.online ? (
                        <StatusBadge tone="success" title="Health check direct sur le worker">
                            worker en ligne · {status.pingTime} ms
                        </StatusBadge>
                    ) : (
                        <StatusBadge tone="danger" title={status.errorMessage ?? undefined}>
                            worker injoignable
                        </StatusBadge>
                    ))
                }
                actions={
                    <AdminButton onClick={() => void fetchStatus()} disabled={loading}>
                        <RefreshCw className={`h-4 w-4 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden />
                        Actualiser
                    </AdminButton>
                }
            />

            {error && (
                <Callout tone="danger" title="État du worker illisible">
                    <span className="font-mono text-xs">{error}</span>
                </Callout>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                    <Card title="Actions">
                        <label htmlFor={folderSelectId} className="text-sm text-mp-text-body">
                            Dossier
                        </label>
                        <select
                            id={folderSelectId}
                            value={selectedFolder}
                            onChange={(e) => setSelectedFolder(e.target.value)}
                            className="admin-input font-mono"
                        >
                            {folders.map((folder) => (
                                <option key={folder} value={folder}>
                                    {folder.includes('/') ? `\u00A0\u00A0↳ ${folder}` : folder}
                                </option>
                            ))}
                        </select>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <AdminButton
                                    variant="primary"
                                    onClick={handleWarmCdn}
                                    disabled={!status?.online || isBusy}
                                >
                                    <Zap className="h-4 w-4" aria-hidden />
                                    Préchauffer CDN
                                </AdminButton>
                                <EffectHint
                                    effects={[
                                        remote ? 'job GitHub Actions' : 'script local',
                                        'demande chaque variante au worker',
                                    ]}
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <AdminButton
                                    variant="danger"
                                    onClick={() => void handlePurgeCache()}
                                    disabled={!status?.online || !status?.purgeKeyConfigured || isBusy}
                                >
                                    <RotateCw className="h-4 w-4" aria-hidden />
                                    Purger le cache
                                </AdminButton>
                                <EffectHint effects={['cache du worker', 'images plus lentes le temps de régénérer']} />
                            </div>
                        </div>
                    </Card>

                    <Card title="Configuration">
                        {loading && !status ? (
                            <p className="text-sm text-mp-text-muted">Lecture de la configuration…</p>
                        ) : status ? (
                            <dl className="divide-y divide-mp-border text-sm">
                                <ConfigRow label="URL du worker">
                                    <span className="truncate font-mono text-xs" title={status.workerUrl}>
                                        {status.workerUrl ? status.workerUrl.replace(/^https?:\/\//, '') : '—'}
                                    </span>
                                </ConfigRow>
                                <ConfigRow label="Clé de purge du worker">
                                    <StatusBadge tone={status.purgeKeyConfigured ? 'success' : 'warning'}>
                                        {status.purgeKeyConfigured ? 'présente' : 'absente'}
                                    </StatusBadge>
                                </ConfigRow>
                                <ConfigRow label="Purge du CDN de R2 (images remplacées)">
                                    <StatusBadge
                                        tone={status.cdnPurgeConfigured ? 'success' : 'warning'}
                                        title="CLOUDFLARE_ZONE_ID, CLOUDFLARE_API_TOKEN et PUBLIC_R2_URL"
                                    >
                                        {status.cdnPurgeConfigured ? 'configurée' : 'non configurée'}
                                    </StatusBadge>
                                </ConfigRow>
                                <ConfigRow label="Identifiants R2">
                                    <StatusBadge tone={status.r2Configured ? 'success' : 'danger'}>
                                        {status.r2Configured ? 'présents' : 'manquants'}
                                    </StatusBadge>
                                </ConfigRow>
                            </dl>
                        ) : null}
                    </Card>

                    {policy && (
                        <Card title="Politique du worker">
                            <dl className="divide-y divide-mp-border text-sm">
                                <ConfigRow label="Redimensionnement">
                                    jusqu'à {formatNumber(policy.sizeLimitKb)} Ko et{' '}
                                    {formatNumber(policy.megapixelLimit)} Mpx
                                </ConfigRow>
                                <ConfigRow label="Largeurs servies">
                                    <span className="font-mono text-xs">
                                        {policy.widths.map((width) => `${width}`).join(' · ')} px
                                    </span>
                                </ConfigRow>
                                <ConfigRow label="Budget CPU">{policy.cpuLimitMs} ms par requête</ConfigRow>
                            </dl>
                            <ul className="flex flex-col gap-2 text-sm text-mp-text-body">
                                <li className="list-item">
                                    Au-delà de {formatNumber(policy.sizeLimitKb)} Ko ou{' '}
                                    {formatNumber(policy.megapixelLimit)} Mpx, le worker sert l'original sans le
                                    redimensionner (limite CPU du plan gratuit). Les listes utilisent donc les{' '}
                                    <code className="font-mono text-xs">-thumb.jpg</code> ou les versions web.
                                </li>
                                <li className="list-item">
                                    Sortie toujours en JPEG : Photon ne produit que du WebP sans perte, environ 5 fois
                                    plus lourd.
                                </li>
                                <li className="list-item">
                                    Cache : <span className="font-mono text-xs">{policy.cachingMaxAge}</span>
                                </li>
                            </ul>
                        </Card>
                    )}
                </div>

                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-16 lg:self-start">
                    {remote ? (
                        remoteJobs.data ? (
                            <RemoteJobHistory
                                title="Derniers jobs de cache"
                                jobs={remoteJobs.data.jobs.slice(0, 5)}
                                selectedJob={remoteJobs.selectedJob}
                                logs={remoteJobs.logs}
                                scriptLabel={(id) =>
                                    remoteJobs.data?.scripts.find((script) => script.id === id)?.label ?? id
                                }
                                onSelect={remoteJobs.selectJob}
                                onCancel={(job) => void remoteJobs.cancel(job)}
                            />
                        ) : (
                            <p className="text-sm text-mp-text-muted">
                                {remoteJobs.loadError ?? 'Chargement des jobs…'}
                            </p>
                        )
                    ) : activeScriptId ? (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-mp-text-heading">
                                        {activeScriptId === 'warm-cache' ? 'Préchauffage' : 'Purge'} · {selectedFolder}
                                    </p>
                                    <p className="truncate font-mono text-xs text-mp-text-muted">
                                        node scripts/r2/
                                        {activeScriptId === 'warm-cache' ? 'warm-cache.mjs' : 'purge-cache.mjs'}{' '}
                                        {selectedFolder}
                                    </p>
                                </div>
                                <AdminButton
                                    variant="ghost"
                                    onClick={() => {
                                        setRunNonce((n) => n + 1);
                                        toast.info("Relancement de l'action…", { title: 'Console réinitialisée' });
                                    }}
                                >
                                    <RotateCw className="h-4 w-4" aria-hidden />
                                    Relancer
                                </AdminButton>
                            </div>
                            <ScriptConsole
                                runId={activeScriptId}
                                args={[selectedFolder]}
                                runNonce={runNonce}
                                panelId="cache"
                                onClose={() => {
                                    setActiveScriptId(null);
                                    sessionStorage.removeItem('script-console-cache');
                                }}
                            />
                        </>
                    ) : (
                        <div className="rounded-lg border border-dashed border-mp-border p-8 text-center text-sm text-mp-text-muted">
                            La sortie du préchauffage ou de la purge s'affiche ici.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

/** Nombre au format français (1,8 ; 500). */
function formatNumber(value: number): string {
    return value.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
}

/** Ligne libellé / valeur des cartes Configuration et Politique. */
function ConfigRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3 py-2">
            <dt className="text-mp-text-muted">{label}</dt>
            <dd className="flex min-w-0 justify-end text-right text-mp-text-body">{children}</dd>
        </div>
    );
}
