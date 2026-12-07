/**
 * Commandes de la boutique (`/admin/boutique/commandes`).
 *
 * Responsabilité : lister les commandes payées (`GET /api/admin/shop/orders`), enregistrées automatiquement au
 * paiement, les filtrer (à traiter, précommandes, terminées) et les faire avancer : point relais envoyé avec son
 * numéro de suivi, remise en main propre faite, annulation (`POST /api/admin/shop/orders/:id`). Une commande visée par
 * une demande de rétractation (`/boutique/retractation`) porte un badge daté.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import SegmentedTabs from './SegmentedTabs';
import ShopModeToggle from './ShopModeToggle';
import { useToast } from './Toast';
import type { OrderAction, OrderStatus, ShopMode, ShopOrder } from '@/lib/shop/inventory';

type Filter = 'todo' | 'preorders' | 'done' | 'all';

interface OrdersResponse {
    mode: ShopMode;
    environmentMode: ShopMode;
    orders: ShopOrder[];
}

const STATUS_LABELS: Record<OrderStatus, string> = {
    to_ship: 'À envoyer',
    shipped: 'Envoyé',
    to_hand: 'À remettre',
    handed: 'Remis',
    cancelled: 'Annulée',
};

const FILTERS: Record<Filter, (order: ShopOrder) => boolean> = {
    todo: (order) => order.status === 'to_ship' || order.status === 'to_hand',
    preorders: (order) => order.isPreorder && (order.status === 'to_ship' || order.status === 'to_hand'),
    done: (order) => order.status === 'shipped' || order.status === 'handed' || order.status === 'cancelled',
    all: () => true,
};

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});
const euros = (cents: number) => `${(cents / 100).toFixed(2)} €`;
// POURQUOI local : importer `formatEstimatedMonth` d'`inventory.ts` tirerait le client Turso dans le bundle du navigateur.
const formatMonth = (month: string) =>
    new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${month.slice(0, 7)}-01T00:00:00Z`),
    );

async function fetchOrders(mode: ShopMode | null): Promise<OrdersResponse | { error: string }> {
    try {
        const response = await fetch(`/api/admin/shop/orders${mode ? `?mode=${mode}` : ''}`);
        const body = (await response.json()) as OrdersResponse & { error?: string };
        if (!response.ok) return { error: body.error ?? `HTTP ${response.status}` };
        return body;
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau des commandes, avec ses propres fournisseurs (îlot autonome).
 *
 * @param props.children - Mode d'emploi de la page, rendu sous le titre.
 * @returns Le panneau.
 */
export default function ShopOrdersPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <ShopOrdersInner>{children}</ShopOrdersInner>
        </AdminProviders>
    );
}

function ShopOrdersInner({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [mode, setMode] = useState<ShopMode | null>(null);
    const [data, setData] = useState<OrdersResponse | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>('todo');
    const [busyId, setBusyId] = useState<string | null>(null);
    const [tracking, setTracking] = useState<Record<string, string>>({});

    const apply = useCallback((result: OrdersResponse | { error: string }) => {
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
        fetchOrders(mode).then((result) => {
            if (!cancelled) apply(result);
        });
        return () => {
            cancelled = true;
        };
    }, [mode, apply]);

    const run = async (order: ShopOrder, action: OrderAction) => {
        if (action === 'cancel') {
            const accepted = await confirm({
                title: 'Annuler cette commande ?',
                message: `${order.quantity} exemplaire(s) reviennent en stock. Le remboursement se fait à part, dans Stripe.`,
                tone: 'danger',
                confirmLabel: 'Annuler la commande',
            });
            if (!accepted) return;
        }
        setBusyId(order.id);
        try {
            const response = await fetch(`/api/admin/shop/orders/${order.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode, action, trackingNumber: tracking[order.id] ?? order.trackingNumber }),
            });
            const body = (await response.json().catch(() => ({}))) as { order?: ShopOrder; error?: string };
            if (!response.ok || !body.order) throw new Error(body.error ?? `HTTP ${response.status}`);
            const updated = body.order;
            setData((current) =>
                current
                    ? { ...current, orders: current.orders.map((item) => (item.id === updated.id ? updated : item)) }
                    : current,
            );
            toast.success(STATUS_LABELS[updated.status]);
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Action impossible' });
        } finally {
            setBusyId(null);
        }
    };

    const orders = data?.orders ?? [];
    const visible = orders.filter(FILTERS[filter]);
    const count = (key: Filter) => orders.filter(FILTERS[key]).length;

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title="Commandes"
                actions={
                    <button
                        type="button"
                        onClick={() => void fetchOrders(mode).then(apply)}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        Actualiser
                    </button>
                }
            />
            {children}
            {mode && <ShopModeToggle value={mode} environmentMode={data?.environmentMode ?? null} onChange={setMode} />}
            <SegmentedTabs<Filter>
                value={filter}
                onChange={setFilter}
                options={[
                    { value: 'todo', label: 'À traiter', count: count('todo') },
                    { value: 'preorders', label: 'Précommandes', count: count('preorders') },
                    { value: 'done', label: 'Terminées', count: count('done') },
                    { value: 'all', label: 'Toutes', count: count('all') },
                ]}
            />

            {loadError ? (
                <p className="text-mp-astro-red">{loadError}</p>
            ) : !data ? (
                <p className="text-mp-text-muted">Chargement…</p>
            ) : visible.length === 0 ? (
                <p className="text-mp-text-muted">Aucune commande dans cette catégorie.</p>
            ) : (
                <ul className="flex flex-col gap-3">
                    {visible.map((order) => (
                        <li
                            key={order.id}
                            className="flex flex-col gap-3 rounded-xl border border-mp-glass-border p-4 lg:flex-row lg:items-start lg:justify-between"
                        >
                            <div className="space-y-1 min-w-0 flex-1 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-mp-text-heading">
                                        {order.customerName || order.customerEmail || 'Client'}
                                    </span>
                                    <span className="rounded-full border border-mp-glass-border px-2 py-0.5 text-[11px] text-mp-text-body">
                                        {STATUS_LABELS[order.status]}
                                    </span>
                                    {order.isPreorder && (
                                        <span className="rounded-full border border-mp-accent/40 bg-mp-accent/15 px-2 py-0.5 text-[11px] text-mp-accent">
                                            Précommande
                                            {order.preorderMonth ? ` · ${formatMonth(order.preorderMonth)}` : ''}
                                        </span>
                                    )}
                                    {order.withdrawalRequestedAt && (
                                        <span
                                            className="rounded-full border border-mp-astro-red/40 bg-mp-astro-red/10 px-2 py-0.5 text-[11px] text-mp-astro-red"
                                            title="Demande reçue par /boutique/retractation : remboursement au plus tard 14 jours après."
                                        >
                                            Rétractation demandée le{' '}
                                            {dateFormat.format(new Date(order.withdrawalRequestedAt))}
                                        </span>
                                    )}
                                    <span className="text-xs text-mp-text-muted">
                                        {dateFormat.format(new Date(order.createdAt))}
                                    </span>
                                </div>
                                <p className="text-mp-text-body">
                                    {order.quantity} exemplaire{order.quantity > 1 ? 's' : ''} ·{' '}
                                    {order.carrierType === 'relay' ? 'Mondial Relay' : 'Remise en main propre'} ·{' '}
                                    {euros(order.amountTotal)}
                                </p>
                                {order.relay && <p className="text-mp-text-secondary">Point relais : {order.relay}</p>}
                                <p className="break-all text-mp-text-secondary">
                                    {order.customerEmail && (
                                        <a
                                            href={`mailto:${order.customerEmail}`}
                                            className="text-mp-accent hover:underline"
                                        >
                                            {order.customerEmail}
                                        </a>
                                    )}
                                    {order.customerPhone && ` · ${order.customerPhone}`}
                                </p>
                                {order.trackingNumber && (
                                    <p className="text-xs text-mp-text-muted">
                                        Suivi : <span className="font-mono">{order.trackingNumber}</span>
                                    </p>
                                )}
                            </div>
                            {order.status !== 'cancelled' && (
                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                    {order.carrierType === 'relay' && (
                                        <>
                                            <input
                                                value={tracking[order.id] ?? order.trackingNumber}
                                                placeholder="N° de suivi"
                                                aria-label="Numéro de suivi Mondial Relay"
                                                maxLength={60}
                                                onChange={(event) =>
                                                    setTracking((current) => ({
                                                        ...current,
                                                        [order.id]: event.target.value,
                                                    }))
                                                }
                                                className="min-h-touch w-40 rounded-md border border-mp-glass-border bg-transparent px-3 font-mono text-sm text-mp-text-primary"
                                            />
                                            <ActionButton
                                                label={order.status === 'shipped' ? 'Mettre à jour' : 'Marquer envoyé'}
                                                primary={order.status === 'to_ship'}
                                                disabled={busyId !== null}
                                                onClick={() => void run(order, 'ship')}
                                            />
                                        </>
                                    )}
                                    {order.status === 'to_hand' && (
                                        <ActionButton
                                            label="Marquer remis"
                                            primary
                                            disabled={busyId !== null}
                                            onClick={() => void run(order, 'hand')}
                                        />
                                    )}
                                    {(order.status === 'to_ship' || order.status === 'to_hand') && (
                                        <ActionButton
                                            label="Annuler"
                                            disabled={busyId !== null}
                                            onClick={() => void run(order, 'cancel')}
                                        />
                                    )}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function ActionButton({
    label,
    onClick,
    disabled,
    primary = false,
}: {
    label: string;
    onClick: () => void;
    disabled: boolean;
    primary?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={`min-h-touch rounded-md border px-4 text-sm font-semibold disabled:opacity-50 ${
                primary
                    ? 'border-mp-border-accent bg-mp-accent/15 text-mp-accent'
                    : 'border-mp-glass-border text-mp-text-secondary hover:text-mp-text-primary'
            }`}
        >
            {label}
        </button>
    );
}
