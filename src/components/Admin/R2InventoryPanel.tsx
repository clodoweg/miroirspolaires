/**
 * Page Stockage R2 (`/admin/infra/r2`), en local comme à distance : un seul en-tête, rechargé seul (`useAutoRefresh`).
 *
 * Responsabilité : chiffres du bucket, dossiers (bucket seul à distance ; comparaison avec `src/assets` en local,
 * par `R2Panel`), orphelins groupés par raison (`src/lib/admin/r2-inventory.ts`) et suppression de ceux que l'on
 * coche, après confirmation.
 *
 * WARNING: destructif. La suppression touche le bucket de production ; le serveur refuse toute clé qui n'est pas
 * un orphelin au moment de la demande.
 */
import { pluralize } from '@/lib/admin/formats';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { formatBytes } from '@/lib/admin/format-bytes';
import type { R2Inventory } from '@/lib/admin/r2-inventory';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import R2Panel from './R2Panel';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable from './ui/DataTable';
import StatTile from './ui/StatTile';
import StatusBadge from './ui/StatusBadge';

/**
 * Page Stockage R2.
 *
 * @param props.local - Admin local : ajoute la comparaison avec `src/assets` et la synchronisation.
 * @param props.notices - Bandeaux affichés sous l'en-tête (rappel des versions web).
 * @returns La page.
 */
export default function R2InventoryPanel({ local = false, notices }: { local?: boolean; notices?: ReactNode }) {
    return (
        <AdminProviders>
            <R2InventoryPanelInner local={local} notices={notices} />
        </AdminProviders>
    );
}

function R2InventoryPanelInner({ local, notices }: { local: boolean; notices?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [inventory, setInventory] = useState<R2Inventory | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);

    const [version, setVersion] = useState(0);
    const reload = useCallback(() => setVersion((current) => current + 1), []);
    // POURQUOI 5 minutes : lister le bucket coûte des requêtes R2 ; pas de rechargement pendant une sélection.
    useAutoRefresh(reload, { enabled: selected.size === 0 && !busy, minIntervalMs: 5 * 60_000 });

    useEffect(() => {
        let cancelled = false;
        fetch('/api/admin/r2/inventory')
            .then(async (response) => {
                const body = (await response.json().catch(() => ({}))) as R2Inventory & { error?: string };
                if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
                return body;
            })
            .then((body) => {
                if (cancelled) return;
                setError(null);
                setInventory(body);
                setSelected(new Set());
            })
            .catch((loadError: unknown) => {
                if (!cancelled) setError(String((loadError as Error).message ?? loadError));
            });
        return () => {
            cancelled = true;
        };
    }, [version]);

    const groups = useMemo(() => {
        const byReason = new Map<string, R2Inventory['orphans']>();
        for (const orphan of inventory?.orphans ?? []) {
            byReason.set(orphan.reason, [...(byReason.get(orphan.reason) ?? []), orphan]);
        }
        return [...byReason.entries()];
    }, [inventory]);

    const toggle = (keys: string[], checked: boolean) => {
        setSelected((current) => {
            const next = new Set(current);
            for (const key of keys) {
                if (checked) next.add(key);
                else next.delete(key);
            }
            return next;
        });
    };

    const deleteSelected = async () => {
        const keys = [...selected];
        const accepted = await confirm({
            title: `Supprimer ${pluralize(keys.length, 'fichier')} de R2 ?`,
            message:
                'Suppression définitive dans le bucket de production. Le serveur vérifie de nouveau que ce sont bien des orphelins.',
            tone: 'danger',
            confirmLabel: 'Supprimer',
        });
        if (!accepted) return;
        setBusy(true);
        try {
            const response = await fetch('/api/admin/r2/orphans', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ keys }),
            });
            const body = (await response.json().catch(() => ({}))) as { deleted?: string[]; error?: string };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            toast.success(`${pluralize(body.deleted?.length ?? 0, 'fichier supprimé', 'fichiers supprimés')}.`, {
                title: 'Orphelins supprimés',
            });
            reload();
        } catch (deleteError) {
            toast.error(String((deleteError as Error).message ?? deleteError), { title: 'Suppression impossible' });
        } finally {
            setBusy(false);
        }
    };

    const orphanBytes = (inventory?.orphans ?? []).reduce((total, orphan) => total + orphan.size, 0);

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader page="r2" />
            {notices}

            {error ? (
                <Callout
                    tone="danger"
                    title="Inventaire R2 indisponible"
                    action={<AdminButton onClick={reload}>Réessayer</AdminButton>}
                >
                    {error}
                </Callout>
            ) : !inventory ? (
                <p className="text-sm text-mp-text-muted">Lecture du bucket…</p>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <StatTile
                            label="Fichiers dans le bucket"
                            value={inventory.totalCount.toLocaleString('fr-FR')}
                        />
                        <StatTile label="Poids du bucket" value={formatBytes(inventory.totalBytes)} />
                        <StatTile
                            label="Fichiers orphelins"
                            value={inventory.orphans.length.toLocaleString('fr-FR')}
                            hint={inventory.orphans.length > 0 ? formatBytes(orphanBytes) : 'aucun'}
                            highlight={inventory.orphans.length > 0}
                        />
                    </div>

                    {!local && (
                        <Card title="Dossiers du bucket">
                            <DataTable
                                caption="Dossiers du bucket R2"
                                columns={[
                                    {
                                        id: 'prefix',
                                        header: 'Dossier',
                                        cell: (prefix) => <span className="font-mono text-xs">{prefix.prefix}</span>,
                                    },
                                    {
                                        id: 'count',
                                        header: 'Fichiers',
                                        align: 'right',
                                        sortValue: (prefix) => prefix.count,
                                        cell: (prefix) => prefix.count.toLocaleString('fr-FR'),
                                    },
                                    {
                                        id: 'size',
                                        header: 'Poids',
                                        align: 'right',
                                        sortValue: (prefix) => prefix.sizeBytes,
                                        cell: (prefix) => formatBytes(prefix.sizeBytes),
                                    },
                                ]}
                                rows={inventory.prefixes}
                                getRowId={(prefix) => prefix.prefix}
                            />
                        </Card>
                    )}
                </>
            )}

            {
                // POURQUOI : la comparaison lit src/assets ; à distance, il n'y a pas de disque.
                local && <R2Panel refreshKey={version} />
            }

            {inventory && (
                <Card
                    title={`Fichiers orphelins (${inventory.orphans.length})`}
                    action={
                        inventory.orphans.length > 0 && (
                            <AdminButton
                                variant="danger"
                                disabled={busy || selected.size === 0}
                                onClick={() => void deleteSelected()}
                            >
                                <Trash2 className="h-4 w-4" aria-hidden />
                                Supprimer la sélection ({selected.size})
                            </AdminButton>
                        )
                    }
                >
                    <p className="text-sm text-mp-text-muted">
                        Fichiers de R2 que plus rien ne référence : photo absente du CSV ou restée sous son ancienne
                        année, article ou voyage supprimé, version web sans source, envoi temporaire abandonné.
                    </p>
                    {inventory.orphans.length === 0 ? (
                        <p role="status" className="flex items-center gap-2 text-sm text-mp-text-body">
                            <StatusBadge tone="success">propre</StatusBadge> Aucun fichier orphelin.
                        </p>
                    ) : (
                        groups.map(([reason, orphans]) => {
                            const keys = orphans.map((orphan) => orphan.key);
                            const allChecked = keys.every((key) => selected.has(key));
                            return (
                                <fieldset key={reason} className="flex flex-col rounded-lg border border-mp-border p-3">
                                    <legend className="px-1 text-sm font-medium text-mp-text-heading">
                                        {reason} ({orphans.length})
                                    </legend>
                                    <label className="flex min-h-touch cursor-pointer items-center gap-3 text-sm text-mp-text-muted lg:min-h-9">
                                        <input
                                            type="checkbox"
                                            checked={allChecked}
                                            onChange={(event) => toggle(keys, event.target.checked)}
                                            className="h-4 w-4 accent-mp-accent"
                                        />
                                        Tout cocher
                                    </label>
                                    <ul className="flex flex-col">
                                        {orphans.map((orphan) => (
                                            <li key={orphan.key} className="block">
                                                <label className="flex min-h-touch cursor-pointer items-center gap-3 lg:min-h-9">
                                                    <input
                                                        type="checkbox"
                                                        checked={selected.has(orphan.key)}
                                                        onChange={(event) => toggle([orphan.key], event.target.checked)}
                                                        className="h-4 w-4 accent-mp-accent"
                                                    />
                                                    <span className="flex-1 font-mono text-xs break-all text-mp-text-body">
                                                        {orphan.key}
                                                    </span>
                                                    <span className="text-xs text-mp-text-muted">
                                                        {formatBytes(orphan.size)}
                                                    </span>
                                                </label>
                                            </li>
                                        ))}
                                    </ul>
                                </fieldset>
                            );
                        })
                    )}
                </Card>
            )}
        </div>
    );
}
