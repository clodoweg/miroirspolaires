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
import type { ShopMode } from '@/lib/shop/inventory';
import type { RestockAlert } from '@/lib/shop/restock-alerts';

interface AlertsResponse {
    mode: ShopMode;
    environmentMode: ShopMode;
    alerts: RestockAlert[];
}

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});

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
 * @param props.children - Mode d'emploi de la page, rendu sous le titre.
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
            title: `Prévenir ${count} personne${count > 1 ? 's' : ''} ?`,
            message:
                'Chacune reçoit un e-mail avec le lien vers la page du livre, puis son adresse est effacée. L’e-mail annonce « de retour » si le livre est en stock, « précommandes ouvertes » s’il n’y a pas de stock mais que la précommande accepte des commandes. Enregistrez d’abord l’arrivée des livres ou ouvrez la précommande dans Stock & précommande.',
            confirmLabel: 'Envoyer',
        });
        if (!accepted) return;
        const result = await post({ action: 'notify' });
        if (!result) return;
        if (result.failed) {
            toast.error(`${result.sent ?? 0} prévenue(s), ${result.failed} en échec (adresses gardées).`, {
                title: 'Envoi partiel',
            });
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

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title="Alertes de retour en stock"
                actions={
                    <button
                        type="button"
                        onClick={() => void fetchAlerts(mode).then(apply)}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        Actualiser
                    </button>
                }
            />
            {children}
            {mode && <ShopModeToggle value={mode} environmentMode={data?.environmentMode ?? null} onChange={setMode} />}

            {loadError ? (
                <p className="text-mp-astro-red">{loadError}</p>
            ) : !data ? (
                <p className="text-mp-text-muted">Chargement…</p>
            ) : (
                <>
                    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-mp-border-accent bg-mp-accent/10 p-4">
                        <div>
                            <p className="font-mono text-3xl text-mp-accent">{alerts.length}</p>
                            <p className="text-sm text-mp-text-secondary">
                                personne{alerts.length > 1 ? 's' : ''} attend{alerts.length > 1 ? 'ent' : ''} le retour
                                en stock
                            </p>
                        </div>
                        <button
                            type="button"
                            disabled={busy || alerts.length === 0}
                            onClick={() => void notifyAll()}
                            className="min-h-touch rounded-md border border-mp-border-accent bg-mp-accent/15 px-4 text-sm font-semibold text-mp-accent disabled:opacity-50"
                        >
                            Prévenir tout le monde
                        </button>
                    </section>
                    {alerts.length === 0 ? (
                        <p className="text-sm text-mp-text-muted">Personne n’attend le retour en stock.</p>
                    ) : (
                        <ul className="divide-y divide-mp-border">
                            {alerts.map((alert) => (
                                <li key={alert.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                                    <span className="min-w-0 break-all text-mp-text-body">{alert.email}</span>
                                    <span className="flex shrink-0 items-center gap-3">
                                        <span className="text-xs text-mp-text-muted">
                                            {dateFormat.format(new Date(alert.createdAt))}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void remove(alert)}
                                            className="min-h-touch rounded-md border border-mp-glass-border px-3 text-xs text-mp-text-secondary hover:text-mp-text-primary disabled:opacity-50"
                                        >
                                            Supprimer
                                        </button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
        </div>
    );
}
