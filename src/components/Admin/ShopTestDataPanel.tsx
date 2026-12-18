/**
 * Panneau « Données de test » de `/admin/boutique/commandes`, affiché seulement en mode « Test ».
 *
 * Responsabilité : afficher ce que les paiements de test ont laissé dans Turso (`GET /api/admin/shop/test-data`),
 * le supprimer après confirmation (`DELETE`), puis, sur l'admin distant, lancer le job
 * `notion-archive-shop-orphans` qui archive dans Notion les fiches correspondantes. En local, la commande à lancer
 * est affichée.
 *
 * WARNING: action destructive. Le périmètre (lignes du mode `test` seulement, dans toutes les tables) est
 * fixé côté serveur par `src/lib/shop/test-data.ts`.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import type { ShopTestDataCounts } from '@/lib/shop/test-data';
import AdminButton from './ui/AdminButton';
import EffectHint from './ui/EffectHint';
import { notifyJobsChanged } from '@/lib/admin/activity-log';

const NOTION_SCRIPT_ID = 'notion-archive-shop-orphans';
const NOTION_LOCAL_COMMAND = 'npm run sync-notion -- --only=orders,pickups,stock --archive-orphans';

const LABELS: { key: keyof ShopTestDataCounts; label: string }[] = [
    { key: 'orders', label: 'commande(s) de test' },
    { key: 'stockMovements', label: 'mouvement(s) de stock de test' },
    { key: 'pickupRequests', label: 'demande(s) de remise en main propre de test' },
    { key: 'restockAlerts', label: 'alerte(s) de retour en stock de test' },
    { key: 'accountingEntries', label: 'saisie(s) de compta de test' },
];

function describeCounts(counts: ShopTestDataCounts, includeSettings: boolean): string[] {
    const lines = LABELS.map(({ key, label }) => `${counts[key]} ${label}`);
    if (includeSettings) lines.push(`${counts.settings} réglage(s) de précommande de test`);
    return lines;
}

/** Un job Notion n'a d'intérêt que si une ligne synchronisée dans Notion a disparu. */
function touchesNotion(counts: ShopTestDataCounts): boolean {
    return counts.orders + counts.stockMovements + counts.pickupRequests > 0;
}

type LoadResult = { counts: ShopTestDataCounts } | { error: string };

async function fetchTestDataCounts(): Promise<LoadResult> {
    try {
        const response = await fetch('/api/admin/shop/test-data');
        const body = (await response.json()) as { counts?: ShopTestDataCounts; error?: string };
        if (!response.ok || !body.counts) return { error: body.error ?? `HTTP ${response.status}` };
        return { counts: body.counts };
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

interface Props {
    /** Admin distant : le job Notion part dans GitHub Actions. */
    remote: boolean;
}

export default function ShopTestDataPanel(props: Props) {
    return (
        <AdminProviders>
            <ShopTestDataContent {...props} />
        </AdminProviders>
    );
}

function ShopTestDataContent({ remote }: Props) {
    const confirm = useConfirm();
    const toast = useToast();
    const [counts, setCounts] = useState<ShopTestDataCounts | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [resetSettings, setResetSettings] = useState(false);
    const [busy, setBusy] = useState(false);
    const [localNotionReminder, setLocalNotionReminder] = useState(false);

    const applyResult = useCallback((result: LoadResult) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setCounts(result.counts);
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchTestDataCounts().then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [applyResult]);

    const load = async () => applyResult(await fetchTestDataCounts());

    const launchNotionJob = async () => {
        try {
            const response = await fetch('/api/admin/jobs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scriptId: NOTION_SCRIPT_ID }),
            });
            const payload = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
            notifyJobsChanged();
            toast.success('Archivage des fiches Notion lancé : suis-le dans le centre d’activité.');
        } catch (error) {
            toast.error(String((error as Error).message ?? error), {
                title: 'Données supprimées, mais archivage Notion non lancé',
            });
        }
    };

    const purge = async () => {
        if (!counts) return;
        const accepted = await confirm({
            title: 'Supprimer les données de test de la boutique ?',
            message: (
                <div className="space-y-2">
                    <ul className="list-disc pl-5">
                        {describeCounts(counts, resetSettings).map((line) => (
                            <li key={line}>{line}</li>
                        ))}
                    </ul>
                    <p>Les ventes réelles et les demandes reçues par le site en production ne sont pas touchées.</p>
                    <p>Suppression définitive : seule une sauvegarde de la base permet de revenir en arrière.</p>
                </div>
            ),
            tone: 'danger',
            confirmLabel: 'Supprimer',
        });
        if (!accepted) return;
        setBusy(true);
        try {
            const response = await fetch('/api/admin/shop/test-data', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ resetSettings }),
            });
            const payload = (await response.json().catch(() => ({}))) as {
                deleted?: ShopTestDataCounts;
                error?: string;
            };
            if (!response.ok || !payload.deleted) throw new Error(payload.error ?? `HTTP ${response.status}`);
            toast.success(describeCounts(payload.deleted, resetSettings).join(', ') + ' supprimé(s).');
            if (touchesNotion(payload.deleted)) {
                if (remote) await launchNotionJob();
                else setLocalNotionReminder(true);
            }
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Suppression impossible' });
        } finally {
            setBusy(false);
            await load();
        }
    };

    const total = counts
        ? LABELS.reduce((sum, { key }) => sum + counts[key], 0) + (resetSettings ? counts.settings : 0)
        : 0;

    return (
        <section className="flex flex-col gap-3 rounded-lg border border-mp-border bg-mp-bg-secondary p-4">
            <h2 className="font-sans text-base font-semibold text-mp-text-heading">Données de test</h2>
            <p className="text-sm text-mp-text-secondary">
                Efface ce que les tests ont laissé dans la base : commandes, mouvements de stock, alertes et demandes de
                remise en main propre du mode test. Les ventes réelles et leurs demandes sont conservées.
                {remote
                    ? ' Les fiches correspondantes sont ensuite archivées dans Notion (corbeille, restaurable 30 jours).'
                    : ''}
            </p>

            {loadError ? (
                <p className="text-sm text-mp-astro-red">{loadError}</p>
            ) : counts === null ? (
                <p className="text-sm text-mp-text-muted">Chargement…</p>
            ) : (
                <ul className="list-disc pl-5 text-sm text-mp-text-body">
                    {describeCounts(counts, true).map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </ul>
            )}

            <label className="flex min-h-touch items-center gap-2 text-sm text-mp-text-heading">
                <input
                    type="checkbox"
                    checked={resetSettings}
                    onChange={(event) => setResetSettings(event.target.checked)}
                />
                Réinitialiser aussi les réglages de précommande de test
            </label>

            <div className="flex flex-col items-start gap-2">
                <AdminButton
                    variant="danger"
                    disabled={busy || counts === null || total === 0}
                    onClick={() => void purge()}
                >
                    {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    Supprimer les données de test…
                </AdminButton>
                <EffectHint effects={['Turso', 'mode test seulement', 'irréversible sans sauvegarde']} />
            </div>

            <p className="text-xs text-mp-text-muted">
                Conseil : sauvegarde la base avant (
                <a href="/admin/infra/sauvegardes" className="text-mp-accent-strong underline underline-offset-2">
                    Sauvegardes
                </a>
                ).
            </p>

            {localNotionReminder && (
                <p className="text-xs text-mp-text-muted">
                    Pour archiver les fiches correspondantes dans Notion :{' '}
                    <code className="font-mono text-mp-text-body">{NOTION_LOCAL_COMMAND}</code>
                </p>
            )}
        </section>
    );
}
