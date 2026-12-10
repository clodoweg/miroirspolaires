/**
 * Synchronisation entre `src/assets` et le bucket R2, dossier par dossier (`/admin/infra/r2`, en local seulement).
 *
 * Responsabilité : comparer le disque et le bucket (`/api/admin/r2/status`), lancer téléchargement, envoi ou miroir
 * (`ScriptConsole`), et, depuis le tiroir d'un dossier, préchauffer ou purger son cache, ou le supprimer.
 * Monté dans `R2InventoryPanel`, qui porte l'en-tête de la page et ses fournisseurs (toasts, confirmations).
 *
 * WARNING: destructif. « Vider sur R2 », « Supprimer en local » et le mode miroir (`mirror-r2`, `--delete-first`)
 * effacent des fichiers ; chacun passe par une confirmation.
 */
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, RotateCw, Trash2, Zap } from 'lucide-react';
import { formatBytes } from '@/lib/admin/format-bytes';
import ScriptConsole from './ScriptConsole';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import EffectHint from './ui/EffectHint';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import { STATUS_TEXT_CLASSES } from './ui/status-tones';

interface CategoryStats {
    files: number;
    size: number;
    hasNewerLocal?: boolean;
    hasMissingR2?: boolean;
    hasMissingLocal?: boolean;
    isIdentical?: boolean;
}

interface R2StatusPayload {
    local: {
        totalFiles: number;
        totalSize: number;
        categories: Record<string, CategoryStats>;
    };
    r2: {
        totalFiles: number;
        totalSize: number;
        categories: Record<string, CategoryStats>;
    };
}

interface FolderRow {
    folder: string;
    local: CategoryStats;
    r2: CategoryStats;
    coherence: { label: string; tone: StatusTone; detail: string };
}

const EMPTY_STATS: CategoryStats = { files: 0, size: 0 };

/**
 * État d'un dossier, d'après les drapeaux calculés par `/api/admin/r2/status`.
 *
 * @param local - Statistiques locales du dossier.
 * @returns Libellé, ton de la pastille et explication.
 */
export function describeCoherence(local: CategoryStats): FolderRow['coherence'] {
    if (local.hasNewerLocal) {
        return {
            label: 'plus récent en local',
            tone: 'pending',
            detail: 'Des fichiers locaux sont plus récents ou absents de R2.',
        };
    }
    if (local.hasMissingR2) {
        return { label: 'manque sur R2', tone: 'warning', detail: 'Des fichiers locaux ne sont pas sur R2.' };
    }
    if (local.hasMissingLocal) {
        return {
            label: 'manque en local',
            tone: 'warning',
            detail: 'Des fichiers de R2 ne sont pas sur cette machine.',
        };
    }
    if (local.isIdentical === false) {
        return { label: 'écart', tone: 'warning', detail: 'Des tailles ou des noms de fichiers diffèrent.' };
    }
    return { label: 'conforme', tone: 'success', detail: 'Mêmes fichiers, mêmes tailles, des deux côtés.' };
}

/**
 * Section de synchronisation locale.
 *
 * @param props.refreshKey - Incrémenté quand la page se recharge (`useAutoRefresh`) pour relire l'état.
 * @returns La carte de synchronisation et le tableau des dossiers.
 */
export default function R2Panel({ refreshKey = 0 }: { refreshKey?: number }) {
    const toast = useToast();
    const confirm = useConfirm();

    const [status, setStatus] = useState<R2StatusPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Dynamic execution state
    const [isRunning, setIsRunning] = useState(false);
    const [runId, setRunId] = useState<string | null>(null);
    const [runArgs, setRunArgs] = useState<string[]>([]);
    const [runNonce, setRunNonce] = useState(0);
    const fieldId = useId();

    // Download form states
    // POURQUOI : chaque action porte sur un seul dossier, jamais sur tous les domaines à la fois.
    const [downloadFolder, setDownloadFolder] = useState<string>('astrophotographies');
    const [downloadForce, setDownloadForce] = useState<boolean>(false);
    const [downloadSkipRaw, setDownloadSkipRaw] = useState<boolean>(true);

    // Upload form states
    const [uploadFolder, setUploadFolder] = useState<string>('astrophotographies');
    const [uploadForce, setUploadForce] = useState<boolean>(false);
    const [uploadDeleteFirst, setUploadDeleteFirst] = useState<boolean>(false);

    // Fetch live status mapping
    const fetchStatus = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/admin/r2/status');
            if (!res.ok) {
                throw new Error(`Erreur HTTP ${res.status}`);
            }
            const data: R2StatusPayload = await res.json();
            setStatus(data);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setLoading(false);
        }
    }, []);

    const [openFolder, setOpenFolder] = useState<string | null>(null);

    useEffect(() => {
        const saved = sessionStorage.getItem('script-console-r2');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.runId) {
                    setRunId(parsed.runId);
                    setRunArgs(parsed.args || []);
                    setRunNonce(parsed.runNonce || 0);
                }
            } catch {
                // POURQUOI : état sauvegardé corrompu, on repart d'une console vierge.
            }
        }
        fetchStatus();
    }, [fetchStatus, refreshKey]);

    const handleRunDownload = async () => {
        const folderLabel = `le dossier "${downloadFolder}"`;
        const args: string[] = [downloadFolder];
        if (downloadForce) args.push('--force');
        if (downloadSkipRaw) args.push('--skip-raw');

        const ok = await confirm({
            title: `Lancer le téléchargement depuis R2 ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action va rapatrier les fichiers depuis Cloudflare R2 vers votre stockage local pour{' '}
                        <strong>{folderLabel}</strong>.
                    </p>
                    <div className="rounded-sm border border-mp-accent/20 bg-mp-accent/5 p-3 font-mono text-xs text-mp-accent-strong">
                        $ node scripts/r2/download_r2_to_local.js {args.join(' ')}
                    </div>
                </div>
            ),
            confirmLabel: 'Lancer le téléchargement',
        });

        if (!ok) return;

        setRunId('download-r2');
        setRunArgs(args);
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    const handleRunUpload = async () => {
        const folderLabel = `le dossier "${uploadFolder}"`;
        const args: string[] = [uploadFolder];
        if (uploadForce) args.push('--force');

        const targetScript = uploadDeleteFirst ? 'mirror-r2' : 'upload-missing-r2';
        const commandPreview = uploadDeleteFirst
            ? `node scripts/r2/upload_local_to_r2.js --delete-first ${args.join(' ')}`
            : `node scripts/r2/upload_local_to_r2.js --incremental ${args.join(' ')}`;

        const warningMsg = uploadDeleteFirst
            ? 'Mode miroir : le dossier distant est vidé sur R2 avant de renvoyer tout le contenu local.'
            : 'Seuls les fichiers absents de R2 sont envoyés ; rien n’est effacé.';

        const ok = await confirm({
            title: `Lancer l'envoi vers R2 ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action envoie tes médias locaux vers Cloudflare R2 pour <strong>{folderLabel}</strong>.
                    </p>
                    <p className={`text-xs font-semibold ${STATUS_TEXT_CLASSES.warning}`}>{warningMsg}</p>
                    <div className="rounded-sm border border-mp-accent/20 bg-mp-accent/5 p-3 font-mono text-xs text-mp-accent-strong">
                        $ {commandPreview}
                    </div>
                </div>
            ),
            confirmLabel: "Lancer l'envoi",
            tone: uploadDeleteFirst ? 'danger' : 'default',
        });

        if (!ok) return;

        setRunId(targetScript);
        setRunArgs(args);
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    const handleExit = (code: number | null) => {
        setIsRunning(false);
        if (code === 0) {
            let title = 'Synchronisation réussie';
            let msg = "L'opération R2 s'est terminée avec succès. Les volumes ont été actualisés.";

            // POURQUOI: Permet d'afficher des messages de succès spécifiques et haut de gamme
            // pour les actions de préchauffage (warm) et de purge (purge) exécutées sur un dossier.
            if (runId === 'warm-cache') {
                title = 'Préchauffage CDN réussi';
                msg = 'Le cache CDN a été entièrement préchauffé pour le dossier sélectionné.';
            } else if (runId === 'purge-cache') {
                title = 'Purge CDN réussie';
                msg = 'Le cache CDN a été purgé avec succès pour le dossier sélectionné.';
            }

            toast.success(msg, { title });
            fetchStatus();
        } else {
            toast.error('Le script a renvoyé une erreur. Veuillez consulter la console ci-dessous.', {
                title: "Échec de l'opération",
            });
        }
    };

    const handleDeleteR2 = async (folder: string) => {
        const ok = await confirm({
            title: `Supprimer le dossier R2 ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action va supprimer définitivement TOUT le contenu du répertoire distant{' '}
                        <strong>"{folder}"</strong> dans le bucket Cloudflare R2.
                    </p>
                    <p className="text-xs font-semibold text-mp-astro-red">
                        Irréversible : tous les fichiers de ce dossier sur R2 seront supprimés.
                    </p>
                </div>
            ),
            confirmLabel: 'Vider sur R2',
            tone: 'danger',
        });

        if (!ok) return;
        setOpenFolder(null);

        try {
            setLoading(true);
            const res = await fetch('/api/admin/r2/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target: 'r2', folder }),
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || `Erreur HTTP ${res.status}`);
            }

            toast.success(`Le dossier R2 "${folder}" a été vidé.`, { title: 'Suppression R2 réussie' });
            fetchStatus();
        } catch (e) {
            toast.error((e as Error).message, { title: 'Échec de la suppression R2' });
            setLoading(false);
        }
    };

    const handleDeleteLocal = async (folder: string) => {
        const ok = await confirm({
            title: `Supprimer le dossier local ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action va supprimer définitivement le répertoire local <strong>"{folder}"</strong> et ses
                        sous-dossiers de votre disque local.
                    </p>
                    <p className="text-xs font-semibold text-mp-astro-red">
                        Irréversible : les fichiers locaux de ce dossier seront définitivement perdus.
                    </p>
                </div>
            ),
            confirmLabel: 'Supprimer en local',
            tone: 'danger',
        });

        if (!ok) return;
        setOpenFolder(null);

        try {
            setLoading(true);
            const res = await fetch('/api/admin/r2/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target: 'local', folder }),
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || `Erreur HTTP ${res.status}`);
            }

            toast.success(`Le dossier local "${folder}" a été supprimé.`, { title: 'Suppression locale réussie' });
            fetchStatus();
        } catch (e) {
            toast.error((e as Error).message, { title: 'Échec de la suppression locale' });
            setLoading(false);
        }
    };

    /**
     * Déclenche l'exécution du script de préchauffage du cache CDN (warm-cache.mjs)
     * pour un répertoire spécifique de médias.
     *
     * POURQUOI: Permet de réchauffer sélectivement un dossier sans surcharger le CDN
     * et l'origine avec toutes les catégories.
     *
     * Options disponibles dans le script warm-cache.mjs:
     * - `[folder]` : Nom du sous-dossier à réchauffer (ex: 'blog', 'astrophotographies/ciel-profond')
     * - `--force`  : Optionnel. Force le préchauffage même si déjà considéré comme chaud.
     *
     * Exemple d'utilisation dans la console:
     *   handleWarmFolder('blog/2025') -> lance le script avec l'argument correspondant.
     *
     * @param {string} folder - Le chemin relatif du dossier cible (ex: 'blog').
     * @returns {Promise<void>}
     */
    const handleWarmFolder = async (folder: string): Promise<void> => {
        const ok = await confirm({
            title: `Réchauffer le CDN pour ce dossier ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action va interroger systématiquement le CDN Cloudflare pour toutes les variantes d'images
                        sous le répertoire <strong>"{folder}"</strong> afin de remplir le cache.
                    </p>
                    <div className="rounded-sm border border-mp-accent/20 bg-mp-accent/5 p-3 font-mono text-xs text-mp-accent-strong">
                        $ node scripts/r2/warm-cache.mjs {folder}
                    </div>
                </div>
            ),
            confirmLabel: 'Lancer le préchauffage',
        });

        if (!ok) return;
        setOpenFolder(null);

        setRunId('warm-cache');
        setRunArgs([folder]);
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    /**
     * Déclenche l'exécution du script de purge du cache (purge-cache.mjs)
     * pour un répertoire spécifique de médias.
     *
     * POURQUOI: Permet de vider sélectivement le cache d'images du Worker sans invalider
     * tout le reste du site. Demande une confirmation car le premier accès suivant
     * subira une pénalité de latence lors de la régénération à la volée.
     *
     * Options disponibles dans le script purge-cache.mjs:
     * - `[folder]` : Nom du sous-dossier à purger (ex: 'blog', 'astrophotographies/systeme-solaire')
     *
     * Exemple d'utilisation dans la console:
     *   handlePurgeFolder('voyages') -> purge les variantes du cache associées.
     *
     * @param {string} folder - Le chemin relatif du dossier cible (ex: 'voyages').
     * @returns {Promise<void>}
     */
    const handlePurgeFolder = async (folder: string): Promise<void> => {
        const ok = await confirm({
            title: `Purger le cache CDN pour ce dossier ?`,
            message: (
                <div className="space-y-3 text-sm leading-relaxed text-mp-text-secondary">
                    <p>
                        Cette action envoie des requêtes de purge de cache au Worker d'images pour toutes les images du
                        répertoire local <strong>"{folder}"</strong>.
                    </p>
                    <p className={`text-xs font-semibold ${STATUS_TEXT_CLASSES.warning}`}>
                        Le premier chargement de ces images sera ensuite plus lent, le temps de reconstruire le cache.
                    </p>
                    <div className="rounded-sm border border-mp-accent/20 bg-mp-accent/5 p-3 font-mono text-xs text-mp-accent-strong">
                        $ node scripts/r2/purge-cache.mjs {folder}
                    </div>
                </div>
            ),
            confirmLabel: 'Purger le cache',
        });

        if (!ok) return;
        setOpenFolder(null);

        setRunId('purge-cache');
        setRunArgs([folder]);
        setIsRunning(true);
        setRunNonce((n) => n + 1);
    };

    const rows = useMemo<FolderRow[]>(() => {
        if (!status) return [];
        const folders = new Set([...Object.keys(status.local.categories), ...Object.keys(status.r2.categories)]);
        return [...folders].sort().map((folder) => {
            const local = status.local.categories[folder] ?? EMPTY_STATS;
            return {
                folder,
                local,
                r2: status.r2.categories[folder] ?? EMPTY_STATS,
                coherence: describeCoherence(local),
            };
        });
    }, [status]);

    const misalignedCount = rows.filter((row) => row.coherence.tone !== 'success').length;
    const openRow = rows.find((row) => row.folder === openFolder) ?? null;

    const folderOptions = rows.map((row) => (
        <option key={row.folder} value={row.folder}>
            {row.folder.includes('/') ? `\u00A0\u00A0↳ ${row.folder}` : row.folder}
        </option>
    ));

    const columns: DataTableColumn<FolderRow>[] = [
        {
            id: 'folder',
            header: 'Dossier',
            cell: (row) =>
                row.folder.includes('/') ? (
                    <span className="pl-4 font-mono text-xs text-mp-text-body">
                        ↳ {row.folder.split('/').slice(1).join('/')}
                    </span>
                ) : (
                    <span className="font-mono text-xs font-medium text-mp-text-heading">{row.folder}</span>
                ),
        },
        {
            id: 'local',
            header: 'Local',
            align: 'right',
            sortValue: (row) => row.local.size,
            cell: (row) => <SizeCell stats={row.local} />,
        },
        {
            id: 'r2',
            header: 'R2',
            align: 'right',
            sortValue: (row) => row.r2.size,
            cell: (row) => <SizeCell stats={row.r2} />,
        },
        {
            id: 'state',
            header: 'État',
            sortValue: (row) => row.coherence.label,
            cell: (row) => (
                <StatusBadge tone={row.coherence.tone} title={row.coherence.detail}>
                    {row.coherence.label}
                </StatusBadge>
            ),
        },
    ];

    if (loading && !status) {
        return <p className="text-sm text-mp-text-muted">Comparaison de src/assets et du bucket…</p>;
    }

    if (error || !status) {
        return (
            <Callout
                tone="danger"
                title="Comparaison avec src/assets impossible"
                action={<AdminButton onClick={() => void fetchStatus()}>Réessayer</AdminButton>}
            >
                {error || 'Réponse vide.'}
            </Callout>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <Card
                title="Synchronisation avec src/assets"
                action={
                    <StatusBadge tone={misalignedCount === 0 ? 'success' : 'warning'}>
                        {misalignedCount === 0
                            ? 'tout est aligné'
                            : `${misalignedCount} dossier${misalignedCount > 1 ? 's' : ''} à aligner`}
                    </StatusBadge>
                }
            >
                <p className="text-sm text-mp-text-muted">
                    En local : {status.local.totalFiles.toLocaleString('fr-FR')} fichiers,{' '}
                    {formatBytes(status.local.totalSize)}. Sur R2 : {status.r2.totalFiles.toLocaleString('fr-FR')}{' '}
                    fichiers, {formatBytes(status.r2.totalSize)}.
                </p>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    <fieldset className="flex flex-col gap-3 rounded-lg border border-mp-border p-4">
                        <legend className="flex items-center gap-2 px-1 text-sm font-medium text-mp-text-heading">
                            <ArrowDown className="h-4 w-4" aria-hidden />
                            R2 vers src/assets
                        </legend>
                        <label htmlFor={`${fieldId}-download-folder`} className="text-sm text-mp-text-body">
                            Dossier
                        </label>
                        <select
                            id={`${fieldId}-download-folder`}
                            value={downloadFolder}
                            onChange={(e) => setDownloadFolder(e.target.value)}
                            className="admin-input font-mono"
                        >
                            {folderOptions}
                        </select>
                        <Checkbox checked={downloadSkipRaw} onChange={setDownloadSkipRaw}>
                            Sans les originaux RAW des astrophotos
                        </Checkbox>
                        <Checkbox checked={downloadForce} onChange={setDownloadForce}>
                            Écraser les fichiers locaux existants
                        </Checkbox>
                        <div className="mt-auto flex flex-col gap-1.5">
                            <AdminButton onClick={() => void handleRunDownload()} disabled={isRunning}>
                                <ArrowDown className="h-4 w-4" aria-hidden />
                                Télécharger
                            </AdminButton>
                            <EffectHint effects={['écrit dans src/assets', 'ne touche pas R2']} />
                        </div>
                    </fieldset>

                    <fieldset className="flex flex-col gap-3 rounded-lg border border-mp-border p-4">
                        <legend className="flex items-center gap-2 px-1 text-sm font-medium text-mp-text-heading">
                            <ArrowUp className="h-4 w-4" aria-hidden />
                            src/assets vers R2
                        </legend>
                        <label htmlFor={`${fieldId}-upload-folder`} className="text-sm text-mp-text-body">
                            Dossier
                        </label>
                        <select
                            id={`${fieldId}-upload-folder`}
                            value={uploadFolder}
                            onChange={(e) => setUploadFolder(e.target.value)}
                            className="admin-input font-mono"
                        >
                            {folderOptions}
                        </select>
                        <div role="radiogroup" aria-label="Mode d'envoi" className="flex flex-col gap-2">
                            <label className="grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-2 text-sm">
                                <input
                                    type="radio"
                                    name={`${fieldId}-upload-mode`}
                                    checked={!uploadDeleteFirst}
                                    onChange={() => setUploadDeleteFirst(false)}
                                    className="h-4 w-4 accent-mp-accent"
                                />
                                <span className="text-mp-text-heading">Fichiers manquants seulement</span>
                                <span className="col-start-2 text-xs text-mp-text-muted">Recommandé.</span>
                            </label>
                            <label className="grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-2 text-sm">
                                <input
                                    type="radio"
                                    name={`${fieldId}-upload-mode`}
                                    checked={uploadDeleteFirst}
                                    onChange={() => setUploadDeleteFirst(true)}
                                    className="h-4 w-4 accent-mp-accent"
                                />
                                <span className="text-mp-text-heading">Miroir</span>
                                <span className="col-start-2 text-xs text-mp-text-muted">
                                    Vide le dossier sur R2, puis envoie tout le contenu local.
                                </span>
                            </label>
                        </div>
                        <Checkbox
                            checked={uploadForce && !uploadDeleteFirst}
                            onChange={setUploadForce}
                            disabled={uploadDeleteFirst}
                        >
                            Renvoyer même les fichiers identiques
                        </Checkbox>
                        <div className="mt-auto flex flex-col gap-1.5">
                            <AdminButton
                                variant={uploadDeleteFirst ? 'danger' : 'secondary'}
                                onClick={() => void handleRunUpload()}
                                disabled={isRunning}
                            >
                                <ArrowUp className="h-4 w-4" aria-hidden />
                                {uploadDeleteFirst ? 'Envoyer en miroir' : 'Envoyer'}
                            </AdminButton>
                            <EffectHint
                                effects={
                                    uploadDeleteFirst
                                        ? ['R2 de production', 'efface le dossier distant d’abord']
                                        : ['R2 de production', 'ajoute sans rien effacer']
                                }
                            />
                        </div>
                    </fieldset>
                </div>
            </Card>

            {runId && (
                <ScriptConsole
                    runId={runId}
                    args={runArgs}
                    runNonce={runNonce}
                    panelId="r2"
                    onExit={handleExit}
                    onClose={() => {
                        setRunId(null);
                        setRunArgs([]);
                        sessionStorage.removeItem('script-console-r2');
                    }}
                />
            )}

            <Card title="Dossiers">
                <DataTable
                    caption="Dossiers de src/assets et du bucket R2"
                    columns={columns}
                    rows={rows}
                    getRowId={(row) => row.folder}
                    onRowSelect={(row) => setOpenFolder(row.folder)}
                    selectedId={openFolder}
                    rowLabel={(row) => `Ouvrir le dossier ${row.folder}`}
                />
            </Card>

            <Drawer
                open={openRow !== null}
                onClose={() => setOpenFolder(null)}
                title={<span className="font-mono">{openRow?.folder}</span>}
                subtitle={openRow && <StatusBadge tone={openRow.coherence.tone}>{openRow.coherence.label}</StatusBadge>}
            >
                {openRow && (
                    <div className="flex flex-col gap-6">
                        <p className="text-sm text-mp-text-body">{openRow.coherence.detail}</p>
                        <dl className="grid grid-cols-2 gap-3 text-sm">
                            <div className="rounded-lg border border-mp-border p-3">
                                <dt className="text-xs text-mp-text-muted">Local</dt>
                                <dd className="font-mono text-mp-text-heading">
                                    {openRow.local.files.toLocaleString('fr-FR')} · {formatBytes(openRow.local.size)}
                                </dd>
                            </div>
                            <div className="rounded-lg border border-mp-border p-3">
                                <dt className="text-xs text-mp-text-muted">R2</dt>
                                <dd className="font-mono text-mp-text-heading">
                                    {openRow.r2.files.toLocaleString('fr-FR')} · {formatBytes(openRow.r2.size)}
                                </dd>
                            </div>
                        </dl>

                        <section className="flex flex-col gap-2">
                            <h3 className="font-sans text-sm font-semibold text-mp-text-heading">Cache du worker</h3>
                            <div className="flex flex-wrap gap-2">
                                <AdminButton
                                    onClick={() => void handleWarmFolder(openRow.folder)}
                                    disabled={openRow.r2.files === 0 || isRunning}
                                >
                                    <Zap className="h-4 w-4" aria-hidden />
                                    Préchauffer
                                </AdminButton>
                                <AdminButton
                                    onClick={() => void handlePurgeFolder(openRow.folder)}
                                    disabled={openRow.local.files === 0 || isRunning}
                                >
                                    <RotateCw className="h-4 w-4" aria-hidden />
                                    Purger
                                </AdminButton>
                            </div>
                        </section>

                        <section className="flex flex-col gap-2 rounded-lg border border-mp-astro-red/40 p-4">
                            <h3 className="font-sans text-sm font-semibold text-mp-astro-red">Suppression</h3>
                            <div className="flex flex-wrap gap-2">
                                <AdminButton
                                    variant="danger"
                                    onClick={() => void handleDeleteR2(openRow.folder)}
                                    disabled={openRow.r2.files === 0 || isRunning}
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    Vider sur R2
                                </AdminButton>
                                <AdminButton
                                    variant="danger"
                                    onClick={() => void handleDeleteLocal(openRow.folder)}
                                    disabled={openRow.local.files === 0 || isRunning}
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    Supprimer en local
                                </AdminButton>
                            </div>
                            <EffectHint effects={['irréversible', 'R2 de production ou disque local']} />
                        </section>
                    </div>
                )}
            </Drawer>
        </div>
    );
}

/** Nombre de fichiers et poids d'un dossier, d'un côté. */
function SizeCell({ stats }: { stats: CategoryStats }) {
    if (stats.files === 0) return <span className="text-mp-text-muted">—</span>;
    return (
        <span className="font-mono text-xs whitespace-nowrap text-mp-text-body">
            {stats.files.toLocaleString('fr-FR')} · {formatBytes(stats.size)}
        </span>
    );
}

/** Case à cocher avec son libellé, cible de 48 px au tactile. */
function Checkbox({
    checked,
    onChange,
    disabled = false,
    children,
}: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    children: ReactNode;
}) {
    return (
        <label
            className={`flex min-h-touch items-center gap-2 text-sm lg:min-h-0 ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
        >
            <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked)}
                className="h-4 w-4 accent-mp-accent"
            />
            <span className="text-mp-text-body">{children}</span>
        </label>
    );
}
