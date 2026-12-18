/**
 * Commandes de la boutique (`/admin/boutique/commandes`).
 *
 * Responsabilité : lister les commandes payées (`GET /api/admin/shop/orders`), enregistrées automatiquement au
 * paiement, les filtrer (à traiter, précommandes, terminées, puis par livraison et par statut) et les trier dans un tableau, et les faire avancer depuis le tiroir de
 * détail : point relais envoyé avec son numéro de suivi, remise en main propre faite, annulation
 * (`POST /api/admin/shop/orders/:id`). Une commande visée par une demande de rétractation (`/boutique/retractation`)
 * porte un badge daté.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import EffectHint from './ui/EffectHint';
import FilterBar, { FilterSelect } from './ui/FilterBar';
import StatTile from './ui/StatTile';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import {
    formatDateTime,
    formatEuros,
    formatInteger,
    formatMonth,
    formatRelative,
    pluralize,
} from '@/lib/admin/formats';
import type { OrderAction, OrderStatus, ShopOrder } from '@/lib/shop/inventory';
import type { ShopMode } from '@/lib/shop/shop-mode';

type Filter = 'todo' | 'preorders' | 'done' | 'all';
type CarrierFilter = ShopOrder['carrierType'] | 'all';
type StatusFilter = OrderStatus | 'all';

interface OrdersResponse {
    mode: ShopMode;
    orders: ShopOrder[];
}

const STATUS: Record<OrderStatus, { label: string; tone: StatusTone }> = {
    to_ship: { label: 'À envoyer', tone: 'pending' },
    shipped: { label: 'Envoyée', tone: 'success' },
    to_hand: { label: 'À remettre', tone: 'pending' },
    handed: { label: 'Remise', tone: 'success' },
    cancelled: { label: 'Annulée', tone: 'muted' },
};

// POURQUOI cet ordre de tri : celui du travail (à faire d'abord, puis fait, puis annulé), pas l'alphabet des libellés.
const STATUS_ORDER: OrderStatus[] = ['to_ship', 'to_hand', 'shipped', 'handed', 'cancelled'];

const isOpen = (order: ShopOrder) => order.status === 'to_ship' || order.status === 'to_hand';

const FILTERS: Record<Filter, (order: ShopOrder) => boolean> = {
    todo: isOpen,
    preorders: (order) => order.isPreorder && isOpen(order),
    done: (order) => !isOpen(order),
    all: () => true,
};

const carrierLabel = (order: ShopOrder) => (order.carrierType === 'relay' ? 'Point relais' : 'Main propre');
const customerLabel = (order: ShopOrder) => order.customerName || order.customerEmail || 'Client';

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
 * @param props.children - Mode d'emploi de la page, ouvert dans un tiroir depuis l'en-tête.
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
    const [carrierFilter, setCarrierFilter] = useState<CarrierFilter>('all');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const [tracking, setTracking] = useState('');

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
    useAutoRefresh(() => fetchOrders(mode).then(apply));

    const orders = useMemo(() => data?.orders ?? [], [data]);
    const narrowed = orders.filter(
        (order) =>
            (carrierFilter === 'all' || order.carrierType === carrierFilter) &&
            (statusFilter === 'all' || order.status === statusFilter),
    );
    const visible = narrowed.filter(FILTERS[filter]);
    const count = (key: Filter) => orders.filter(FILTERS[key]).length;
    const tabCount = (key: Filter) => narrowed.filter(FILTERS[key]).length;
    const selected = orders.find((order) => order.id === selectedId) ?? null;
    const revenue = orders
        .filter((order) => order.status !== 'cancelled')
        .reduce((total, order) => total + order.amountTotal, 0);

    const openOrder = (order: ShopOrder) => {
        setTracking(order.trackingNumber);
        setSelectedId(order.id);
    };

    const run = async (order: ShopOrder, action: OrderAction) => {
        if (action === 'cancel') {
            const accepted = await confirm({
                title: 'Annuler cette commande ?',
                message: `${pluralize(order.quantity, 'exemplaire')} reviennent en stock. Le remboursement se fait à part, dans Stripe.`,
                tone: 'danger',
                confirmLabel: 'Annuler la commande',
            });
            if (!accepted) return;
        }
        setIsBusy(true);
        try {
            const response = await fetch(`/api/admin/shop/orders/${order.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode, action, trackingNumber: tracking }),
            });
            const body = (await response.json().catch(() => ({}))) as {
                order?: ShopOrder;
                emailSent?: boolean;
                error?: string;
            };
            if (!response.ok || !body.order) throw new Error(body.error ?? `HTTP ${response.status}`);
            const updated = body.order;
            setData((current) =>
                current
                    ? { ...current, orders: current.orders.map((item) => (item.id === updated.id ? updated : item)) }
                    : current,
            );
            toast.success(
                body.emailSent
                    ? `${STATUS[updated.status].label} · numéro de suivi envoyé à ${updated.customerEmail}`
                    : STATUS[updated.status].label,
            );
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Action impossible' });
        } finally {
            setIsBusy(false);
        }
    };

    const columns: DataTableColumn<ShopOrder>[] = [
        {
            id: 'customer',
            header: 'Client',
            cell: (order) => <span className="font-medium text-mp-text-heading">{customerLabel(order)}</span>,
            sortValue: customerLabel,
            className: 'max-w-56 truncate',
        },
        { id: 'carrier', header: 'Livraison', cell: carrierLabel, sortValue: carrierLabel },
        {
            id: 'status',
            header: 'Statut',
            sortValue: (order) => STATUS_ORDER.indexOf(order.status),
            cell: (order) => (
                <span className="flex flex-wrap gap-1.5">
                    <StatusBadge tone={STATUS[order.status].tone}>{STATUS[order.status].label}</StatusBadge>
                    {order.isPreorder && isOpen(order) && (
                        <StatusBadge tone="neutral">
                            Précommande{order.preorderMonth ? ` · ${formatMonth(order.preorderMonth)}` : ''}
                        </StatusBadge>
                    )}
                    {order.withdrawalRequestedAt && <StatusBadge tone="danger">Rétractation</StatusBadge>}
                </span>
            ),
        },
        { id: 'quantity', header: 'Ex.', cell: (order) => order.quantity, align: 'right', className: 'w-16' },
        {
            id: 'amount',
            header: 'Montant',
            cell: (order) => formatEuros(order.amountTotal),
            sortValue: (order) => order.amountTotal,
            align: 'right',
            className: 'w-28',
        },
        {
            id: 'date',
            header: 'Date',
            cell: (order) => <span title={formatDateTime(order.createdAt)}>{formatRelative(order.createdAt)}</span>,
            sortValue: (order) => order.createdAt,
            className: 'w-36 whitespace-nowrap',
        },
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader page="shop-orders" help={children} />

            {loadError && (
                <Callout tone="danger" title="Commandes illisibles">
                    {loadError}
                </Callout>
            )}

            {data && (
                <section aria-label="Chiffres" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatTile label="À traiter" value={formatInteger(count('todo'))} highlight={count('todo') > 0} />
                    <StatTile label="Dont précommandes" value={formatInteger(count('preorders'))} />
                    <StatTile label="Terminées" value={formatInteger(count('done'))} />
                    <StatTile label="Encaissé" value={formatEuros(revenue)} hint="Hors commandes annulées" />
                </section>
            )}

            {/* POURQUOI seulement avec des données : sans elles, les onglets affichaient « À traiter 0 », lu comme
                « aucune commande » alors que la liste est illisible. */}
            {data && (
                <FilterBar<Filter>
                    tabs={{
                        label: 'Filtrer les commandes',
                        value: filter,
                        onChange: setFilter,
                        tabs: [
                            { value: 'todo', label: 'À traiter', count: tabCount('todo') },
                            { value: 'preorders', label: 'Précommandes', count: tabCount('preorders') },
                            { value: 'done', label: 'Terminées', count: tabCount('done') },
                            { value: 'all', label: 'Toutes', count: tabCount('all') },
                        ],
                    }}
                >
                    <FilterSelect
                        label="Livraison"
                        value={carrierFilter}
                        onChange={(value) => setCarrierFilter(value as CarrierFilter)}
                        options={[
                            { value: 'all', label: 'Toutes les livraisons' },
                            { value: 'relay', label: 'Point relais' },
                            { value: 'pickup', label: 'Main propre' },
                        ]}
                    />
                    <FilterSelect
                        label="Statut"
                        value={statusFilter}
                        onChange={(value) => {
                            setStatusFilter(value as StatusFilter);
                            // POURQUOI : un statut précis (« Envoyée ») croise mal l'onglet « À traiter » et viderait la liste.
                            if (value !== 'all') setFilter('all');
                        }}
                        options={[
                            { value: 'all', label: 'Tous les statuts' },
                            ...STATUS_ORDER.map((status) => ({ value: status, label: STATUS[status].label })),
                        ]}
                    />
                </FilterBar>
            )}

            {!data && !loadError ? (
                <p className="text-sm text-mp-text-muted">Chargement…</p>
            ) : (
                data && (
                    <DataTable
                        caption="Commandes"
                        columns={columns}
                        rows={visible}
                        getRowId={(order) => order.id}
                        onRowSelect={openOrder}
                        selectedId={selectedId}
                        rowLabel={(order) => `Ouvrir la commande de ${customerLabel(order)}`}
                        empty="Aucune commande pour ces filtres."
                    />
                )
            )}

            <Drawer
                open={selected !== null}
                onClose={() => setSelectedId(null)}
                title={selected ? customerLabel(selected) : ''}
                subtitle={
                    selected && (
                        <span className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone={STATUS[selected.status].tone}>
                                {STATUS[selected.status].label}
                            </StatusBadge>
                            {carrierLabel(selected)} · {formatEuros(selected.amountTotal)}
                        </span>
                    )
                }
                footer={selected && isOpen(selected) && renderOrderActions(selected)}
            >
                {selected && <OrderDetails order={selected} />}
            </Drawer>
        </div>
    );

    // POURQUOI une fonction de rendu et non un composant : déclaré ici, un composant serait recréé à chaque rendu et
    // le champ du numéro de suivi perdrait le focus à chaque frappe.
    function renderOrderActions(order: ShopOrder) {
        return (
            <div className="flex flex-col gap-4">
                {order.carrierType === 'relay' ? (
                    <div className="flex flex-col gap-2">
                        <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                            N° de suivi Mondial Relay
                            <input
                                value={tracking}
                                maxLength={60}
                                onChange={(event) => setTracking(event.target.value)}
                                className="admin-input font-mono"
                            />
                        </label>
                        <AdminButton variant="primary" disabled={isBusy} onClick={() => void run(order, 'ship')}>
                            Marquer envoyée
                        </AdminButton>
                        <EffectHint
                            effects={[
                                'Turso',
                                order.trackingNumber
                                    ? 'correction du numéro : aucun e-mail'
                                    : 'e-mail à l’acheteur avec le numéro et le lien de suivi',
                            ]}
                        />
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        <AdminButton variant="primary" disabled={isBusy} onClick={() => void run(order, 'hand')}>
                            Marquer remise
                        </AdminButton>
                        <EffectHint effects={['Turso', 'aucun e-mail']} />
                    </div>
                )}
                <div className="flex flex-col gap-2 border-t border-mp-border pt-4">
                    <AdminButton variant="danger" disabled={isBusy} onClick={() => void run(order, 'cancel')}>
                        Annuler la commande…
                    </AdminButton>
                    <EffectHint
                        effects={[
                            'Turso',
                            `remet ${pluralize(order.quantity, 'exemplaire')} en stock`,
                            'ne rembourse pas : à faire dans Stripe',
                        ]}
                    />
                </div>
            </div>
        );
    }
}

function OrderDetails({ order }: { order: ShopOrder }) {
    const rows: [string, ReactNode][] = [
        ['Commandée', formatDateTime(order.createdAt)],
        ['Exemplaires', formatInteger(order.quantity)],
        ['Livraison', order.carrierType === 'relay' ? 'Mondial Relay' : 'Remise en main propre'],
        ...(order.relay ? ([['Point relais', order.relay]] as [string, ReactNode][]) : []),
        ...(order.customerEmail
            ? ([
                  [
                      'E-mail',
                      <a key="email" href={`mailto:${order.customerEmail}`} className="break-all text-mp-accent-strong">
                          {order.customerEmail}
                      </a>,
                  ],
              ] as [string, ReactNode][])
            : []),
        ...(order.customerPhone ? ([['Téléphone', order.customerPhone]] as [string, ReactNode][]) : []),
        ...(order.customerAddress ? ([['Adresse', order.customerAddress]] as [string, ReactNode][]) : []),
        ...(order.isPreorder
            ? ([
                  [
                      'Précommande',
                      order.preorderMonth ? `livraison estimée en ${formatMonth(order.preorderMonth)}` : 'oui',
                  ],
              ] as [string, ReactNode][])
            : []),
        ...(order.trackingNumber
            ? ([
                  [
                      'Suivi',
                      <span key="tracking" className="font-mono">
                          {order.trackingNumber}
                      </span>,
                  ],
              ] as [string, ReactNode][])
            : []),
        ...(order.statusChangedAt
            ? ([['Dernier changement', formatDateTime(order.statusChangedAt)]] as [string, ReactNode][])
            : []),
    ];
    return (
        <div className="flex flex-col gap-4">
            {order.withdrawalRequestedAt && (
                <Callout
                    tone="danger"
                    title={`Rétractation demandée le ${formatDateTime(order.withdrawalRequestedAt)}`}
                >
                    Rembourse au plus tard 14 jours après, dans Stripe, puis annule la commande ici.
                </Callout>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                {rows.map(([label, value]) => (
                    <div key={label} className="contents">
                        <dt className="text-mp-text-muted">{label}</dt>
                        <dd className="min-w-0 text-mp-text-body">{value}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
