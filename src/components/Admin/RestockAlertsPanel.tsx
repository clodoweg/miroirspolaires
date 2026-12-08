/**
 * Alertes de retour en stock (`/admin/boutique/alertes`).
 *
 * Responsabilité : lister les personnes inscrites via « Me prévenir du retour en stock »
 * (`GET /api/admin/shop/restock-alerts`), leur envoyer l'e-mail de retour en une fois, ce qui efface leurs adresses,
 * ou supprimer une inscription à la demande de la personne (`POST`).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import ShopModeToggle from './ShopModeToggle';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import EffectHint from './ui/EffectHint';
import StatTile from './ui/StatTile';
import { formatDateTime, formatInteger, formatRelative, pluralize } from '@/lib/admin/formats';
import type { ShopMode } from '@/lib/shop/shop-mode';
import type { RestockAlert } from '@/lib/shop/restock-alerts';

interface AlertsResponse {
    mode: ShopMode;
    alerts: RestockAlert[];
}

async function fetchAlerts(mode: ShopMode | null): Promise<AlertsResponse | { error: string }> {
    try {
        const response = await fetch(`/api/admin/shop/restock-alerts${mode ? `?mode=${mode}` : ''}`);
        const body = (await response.json()) as AlertsResponse & { error?: string };
        if (!response.ok) return { error: body.error ?? `HTTP ${response.status}` };
        return body;
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau des alertes, avec ses propres fournisseurs (îlot autonome).
 *
 * @param props.children - Mode d'emploi de la page, ouvert dans un tiroir depuis l'en-tête.
 * @returns Le panneau.
 */
export default function RestockAlertsPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <RestockAlertsInner>{children}</RestockAlertsInner>
        </AdminProviders>
    );
}

function RestockAlertsInner({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [mode, setMode] = useState<ShopMode | null>(null);
    const [data, setData] = useState<AlertsResponse | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const apply = useCallback((result: AlertsResponse | { error: string }) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setData(result);
        setMode(result.mode);
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchAlerts(mode).then((result) => {
            if (!cancelled) apply(result);
        });
        return () => {
            cancelled = true;
        };
    }, [mode, apply]);

    const post = async (payload: Record<string, unknown>) => {
        setBusy(true);
        try {
            const response = await fetch('/api/admin/shop/restock-alerts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode, ...payload }),
            });
            const body = (await response.json().catch(() => ({}))) as {
                sent?: number;
                failed?: number;
                error?: string;
            };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            void fetchAlerts(mode).then(apply);
            return body;
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Action impossible' });
            return null;
        } finally {
            setBusy(false);
        }
    };

    const notifyAll = async () => {
        const count = data?.alerts.length ?? 0;
        const accepted = await confirm({
            title: `Prévenir ${pluralize(count, 'personne')} ?`,
            message:
                'Chacune reçoit un e-mail avec le lien vers la page du livre, puis son adresse est effacée. L’e-mail annonce « de retour » si le livre est en stock, « précommandes ouvertes » s’il n’y a pas de stock mais que la précommande accepte des commandes. Enregistre d’abord l’arrivée des livres ou ouvre la précommande dans Stock & précommande.',
            confirmLabel: 'Envoyer',
        });
        if (!accepted) return;
        const result = await post({ action: 'notify' });
        if (!result) return;
        if (result.failed) {
            toast.error(
                `${formatInteger(result.sent ?? 0)} prévenue(s), ${formatInteger(result.failed)} en échec (adresses gardées).`,
                {
                    title: 'Envoi partiel',
                },
            );
        } else {
            toast.success(`${result.sent ?? 0} personne(s) prévenue(s).`);
        }
    };

    const remove = async (alert: RestockAlert) => {
        const accepted = await confirm({
            title: 'Supprimer cette inscription ?',
            message: `${alert.email} ne sera pas prévenu du retour en stock.`,
            tone: 'danger',
            confirmLabel: 'Supprimer',
        });
        if (accepted && (await post({ action: 'delete', id: alert.id }))) toast.success('Inscription supprimée.');
    };

    const alerts = data?.alerts ?? [];

    const columns: DataTableColumn<RestockAlert>[] = [
        {
            id: 'email',
            header: 'E-mail',
            cell: (alert) => <span className="break-all">{alert.email}</span>,
            sortValue: (alert) => alert.email,
        },
        {
            id: 'date',
            header: 'Inscrite',
            cell: (alert) => <span title={formatDateTime(alert.createdAt)}>{formatRelative(alert.createdAt)}</span>,
            sortValue: (alert) => alert.createdAt,
            className: 'w-40 whitespace-nowrap',
        },
        {
            id: 'actions',
            header: 'Actions',
            cell: (alert) => (
                <AdminButton variant="ghost" disabled={busy} onClick={() => void remove(alert)}>
                    Supprimer…
                </AdminButton>
            ),
            align: 'right',
            className: 'w-32',
        },
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="shop-alerts"
                help={children}
                meta={mode && <ShopModeToggle value={mode} onChange={setMode} />}
                actions={
                    <>
                        <AdminButton onClick={() => void fetchAlerts(mode).then(apply)}>Actualiser</AdminButton>
                        <AdminButton
                            variant="primary"
                            disabled={busy || alerts.length === 0}
                            onClick={() => void notifyAll()}
                        >
                            Prévenir tout le monde
                        </AdminButton>
                    </>
                }
            />

            {loadError && (
                <Callout tone="danger" title="Alertes illisibles">
                    {loadError}
                </Callout>
            )}

            {data && (
                <>
                    <section aria-label="Chiffres" className="flex flex-wrap items-end gap-4">
                        <div className="w-56">
                            <StatTile
                                label="Personnes à prévenir"
                                value={formatInteger(alerts.length)}
                                highlight={alerts.length > 0}
                            />
                        </div>
                        <EffectHint
                            effects={[
                                '« Prévenir tout le monde » : un e-mail chacun (Resend)',
                                'puis adresses effacées',
                            ]}
                        />
                    </section>
                    <DataTable
                        caption="Personnes inscrites à l’alerte de retour en stock"
                        columns={columns}
                        rows={alerts}
                        getRowId={(alert) => String(alert.id)}
                        empty={<p className="text-sm text-mp-text-muted">Personne n’attend le retour en stock.</p>}
                    />
                </>
            )}
            {!data && !loadError && <p className="text-sm text-mp-text-muted">Chargement…</p>}
        </div>
    );
}
