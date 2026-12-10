/**
 * Stock et précommande du livre (`/admin/boutique/stock`).
 *
 * Responsabilité : afficher le stock et ses chiffres (`GET /api/admin/shop/stock`), saisir les mouvements manuels
 * (arrivée de livres, don, retour, correction : `POST`), activer ou couper la précommande avec son mois de livraison
 * estimée (`PUT`), et montrer le registre des mouvements. Les ventes s'y ajoutent seules au paiement.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import { useToast } from './Toast';
import AdminButton, { adminButtonClasses } from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import EffectHint from './ui/EffectHint';
import StatTile from './ui/StatTile';
import { formatDateTime, formatInteger, formatMonth, pluralize } from '@/lib/admin/formats';
import type { ManualMovementKind, PreorderSettings, StockMovement, StockSummary } from '@/lib/shop/inventory';
import type { ShopMode } from '@/lib/shop/shop-mode';

interface StockResponse {
    mode: ShopMode;
    summary: StockSummary;
    movements: StockMovement[];
    preorder: PreorderSettings;
    pendingAlerts: number;
}

const KIND_LABELS: Record<StockMovement['kind'], string> = {
    restock: 'Arrivée de livres',
    sale: 'Vente',
    gift: 'Don',
    return: 'Retour',
    adjustment: 'Correction',
    cancel: 'Commande annulée',
};

const FORM_KINDS: { value: ManualMovementKind; label: string; help: string }[] = [
    { value: 'restock', label: 'Arrivée de livres', help: 'Exemplaires reçus de l’imprimeur.' },
    { value: 'gift', label: 'Don', help: 'Exemplaire offert : il sort du stock.' },
    { value: 'return', label: 'Retour', help: 'Exemplaire revenu (rétractation, colis non retiré).' },
    {
        value: 'adjustment',
        label: 'Correction',
        help: 'Écart d’inventaire, livre abîmé ou perdu : nombre positif ou négatif, raison obligatoire.',
    },
];

const INPUT_CLASSES = 'admin-input min-h-touch lg:min-h-9';

async function fetchStock(mode: ShopMode | null): Promise<StockResponse | { error: string }> {
    try {
        const response = await fetch(`/api/admin/shop/stock${mode ? `?mode=${mode}` : ''}`);
        const body = (await response.json()) as StockResponse & { error?: string };
        if (!response.ok) return { error: body.error ?? `HTTP ${response.status}` };
        return body;
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau du stock, avec ses propres fournisseurs (îlot autonome).
 *
 * @param props.children - Mode d'emploi de la page, ouvert dans un tiroir depuis l'en-tête.
 * @returns Le panneau.
 */
export default function ShopStockPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <ShopStockInner>{children}</ShopStockInner>
        </AdminProviders>
    );
}

function ShopStockInner({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [mode, setMode] = useState<ShopMode | null>(null);
    const [data, setData] = useState<StockResponse | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState({ kind: 'restock' as ManualMovementKind, quantity: '', note: '', recipient: '' });
    const [preorderDraft, setPreorderDraft] = useState<{ enabled: boolean; date: string; limit: string }>({
        enabled: false,
        date: '',
        limit: '',
    });

    const apply = useCallback((result: StockResponse | { error: string }) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setData(result);
        setMode(result.mode);
        setPreorderDraft({
            enabled: result.preorder.enabled,
            date: result.preorder.estimatedMonth ?? '',
            limit: result.preorder.limit === null ? '' : String(result.preorder.limit),
        });
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchStock(mode).then((result) => {
            if (!cancelled) apply(result);
        });
        return () => {
            cancelled = true;
        };
    }, [mode, apply]);

    const reload = () => {
        void fetchStock(mode).then(apply);
    };
    const isPreorderDirty =
        data !== null &&
        (preorderDraft.enabled !== data.preorder.enabled ||
            preorderDraft.date !== (data.preorder.estimatedMonth ?? '') ||
            preorderDraft.limit !== (data.preorder.limit === null ? '' : String(data.preorder.limit)));
    // POURQUOI : le rechargement réécrit le brouillon de précommande ; on l'arrête tant qu'il est modifié.
    useAutoRefresh(reload, { enabled: !isPreorderDirty });

    const send = async (method: 'POST' | 'PUT', payload: Record<string, unknown>): Promise<boolean> => {
        setBusy(true);
        try {
            const response = await fetch('/api/admin/shop/stock', {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode, ...payload }),
            });
            const body = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            reload();
            return true;
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Enregistrement impossible' });
            return false;
        } finally {
            setBusy(false);
        }
    };

    const submitMovement = async (event: React.FormEvent) => {
        event.preventDefault();
        const quantity = Number(form.quantity);
        const label = FORM_KINDS.find((kind) => kind.value === form.kind)?.label ?? form.kind;
        const accepted = await confirm({
            title: `${label} : ${quantity > 0 && form.kind === 'adjustment' ? '+' : ''}${quantity} exemplaire(s) ?`,
            message:
                mode === 'live'
                    ? 'Le stock réel change aussitôt sur le site public.'
                    : 'Le mouvement porte sur les données de test.',
            confirmLabel: 'Enregistrer',
        });
        if (!accepted) return;
        if (await send('POST', form)) {
            toast.success('Mouvement enregistré.');
            setForm((current) => ({ ...current, quantity: '', note: '', recipient: '' }));
        }
    };

    const savePreorder = async () => {
        const accepted = await confirm({
            title: preorderDraft.enabled ? 'Activer la précommande ?' : 'Désactiver la précommande ?',
            message: preorderDraft.enabled
                ? 'Sans stock, le site continuera de prendre les commandes, présentées comme des précommandes avec la date indiquée.'
                : 'Sans stock, le site affichera « Épuisé » et refusera les commandes.',
            confirmLabel: 'Enregistrer',
        });
        if (!accepted) return;
        if (
            await send('PUT', {
                preorderEnabled: preorderDraft.enabled,
                preorderMonth: preorderDraft.date || null,
                preorderLimit: preorderDraft.limit === '' ? null : Number(preorderDraft.limit),
            })
        ) {
            toast.success('Précommande enregistrée.');
        }
    };

    const summary = data?.summary;
    const selectedKind = FORM_KINDS.find((kind) => kind.value === form.kind);

    const movementColumns: DataTableColumn<StockMovement>[] = [
        {
            id: 'date',
            header: 'Date',
            cell: (movement) => formatDateTime(movement.createdAt),
            sortValue: (movement) => movement.createdAt,
            className: 'w-40 whitespace-nowrap',
        },
        { id: 'kind', header: 'Mouvement', cell: (movement) => KIND_LABELS[movement.kind], className: 'w-44' },
        {
            id: 'quantity',
            header: 'Exemplaires',
            cell: (movement) => (
                <span className={movement.quantity < 0 ? 'text-mp-astro-red' : undefined}>
                    {movement.quantity > 0 ? '+' : ''}
                    {formatInteger(movement.quantity)}
                </span>
            ),
            align: 'right',
            className: 'w-28',
        },
        {
            id: 'detail',
            header: 'Détail',
            mobileBlock: true,
            cell: (movement) =>
                [movement.recipient && `Pour ${movement.recipient}`, movement.note].filter(Boolean).join(' · '),
            className: 'text-mp-text-muted',
        },
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader page="shop-stock" help={children} />

            {loadError && (
                <Callout tone="danger" title="Stock illisible">
                    {loadError}
                </Callout>
            )}

            {summary && (
                <section aria-label="Chiffres" className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    <StatTile
                        label="En stock"
                        value={formatInteger(Math.max(summary.stock, 0))}
                        hint={summary.stock < 0 ? `${pluralize(-summary.stock, 'précommande')} à servir` : undefined}
                        highlight
                    />
                    <StatTile label="Vendus avec envoi" value={formatInteger(summary.soldShipped)} />
                    <StatTile label="Remis en main propre" value={formatInteger(summary.soldPickup)} />
                    <StatTile label="Offerts" value={formatInteger(summary.gifted)} />
                    <StatTile label="Reçus au total" value={formatInteger(summary.restocked)} />
                </section>
            )}

            {data && data.pendingAlerts > 0 && (
                <Callout
                    title={`${pluralize(data.pendingAlerts, 'personne')} ${data.pendingAlerts > 1 ? 'attendent' : 'attend'} le retour en stock`}
                    action={
                        <a href="/admin/boutique/alertes" className={adminButtonClasses('secondary')}>
                            Alertes de retour
                        </a>
                    }
                >
                    Préviens-les après avoir enregistré l’arrivée des livres.
                </Callout>
            )}

            {data && (
                <div className="grid gap-4 xl:grid-cols-2">
                    <section className="flex flex-col gap-3 rounded-lg border border-mp-border bg-mp-bg-secondary p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h2 className="font-sans text-base font-semibold text-mp-text-heading">Précommande</h2>
                            <span className="text-xs text-mp-text-muted">
                                Actuellement {data.preorder.enabled ? 'active' : 'inactive'}
                                {data.preorder.estimatedMonth
                                    ? `, livraison estimée en ${formatMonth(data.preorder.estimatedMonth)}`
                                    : ''}
                                {data.preorder.limit !== null
                                    ? `, ${formatInteger(data.summary.pendingPreorders)} sur ${formatInteger(data.preorder.limit)} maximum`
                                    : ''}
                            </span>
                        </div>
                        <label className="flex min-h-touch items-center gap-2 text-sm text-mp-text-heading lg:min-h-9">
                            <input
                                type="checkbox"
                                checked={preorderDraft.enabled}
                                onChange={(event) =>
                                    setPreorderDraft((current) => ({ ...current, enabled: event.target.checked }))
                                }
                            />
                            Prendre des commandes quand le stock est épuisé
                        </label>
                        <div className="flex flex-wrap items-end gap-3">
                            <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                                Mois de livraison estimé
                                {/* POURQUOI placeholder : Safari et Firefox desktop affichent un champ texte à la place du sélecteur de mois. */}
                                <input
                                    type="month"
                                    placeholder="AAAA-MM"
                                    pattern="\d{4}-\d{2}"
                                    value={preorderDraft.date}
                                    onChange={(event) =>
                                        setPreorderDraft((current) => ({ ...current, date: event.target.value }))
                                    }
                                    className={INPUT_CLASSES}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                                Maximum (tirage commandé)
                                <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    value={preorderDraft.limit}
                                    onChange={(event) =>
                                        setPreorderDraft((current) => ({ ...current, limit: event.target.value }))
                                    }
                                    className={`${INPUT_CLASSES} w-32`}
                                />
                            </label>
                            <AdminButton variant="primary" disabled={busy} onClick={() => void savePreorder()}>
                                Enregistrer
                            </AdminButton>
                        </div>
                        <EffectHint
                            effects={[
                                'Turso',
                                mode === 'live' ? 'page du livre en production' : 'données de test',
                                'détails dans le mode d’emploi',
                            ]}
                        />
                    </section>

                    <form
                        onSubmit={(event) => void submitMovement(event)}
                        className="flex flex-col gap-3 rounded-lg border border-mp-border bg-mp-bg-secondary p-4"
                    >
                        <h2 className="font-sans text-base font-semibold text-mp-text-heading">Ajouter un mouvement</h2>
                        <div className="flex flex-wrap items-end gap-3">
                            <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                                Type
                                <select
                                    value={form.kind}
                                    onChange={(event) =>
                                        setForm((current) => ({
                                            ...current,
                                            kind: event.target.value as ManualMovementKind,
                                        }))
                                    }
                                    className={INPUT_CLASSES}
                                >
                                    {FORM_KINDS.map((kind) => (
                                        <option key={kind.value} value={kind.value}>
                                            {kind.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                                Exemplaires
                                <input
                                    required
                                    type="number"
                                    step={1}
                                    min={form.kind === 'adjustment' ? undefined : 1}
                                    value={form.quantity}
                                    onChange={(event) =>
                                        setForm((current) => ({ ...current, quantity: event.target.value }))
                                    }
                                    className={`${INPUT_CLASSES} w-28`}
                                />
                            </label>
                            {form.kind === 'gift' && (
                                <label className="flex flex-col gap-1 text-xs text-mp-text-muted">
                                    Destinataire
                                    <input
                                        value={form.recipient}
                                        maxLength={120}
                                        onChange={(event) =>
                                            setForm((current) => ({ ...current, recipient: event.target.value }))
                                        }
                                        className={INPUT_CLASSES}
                                    />
                                </label>
                            )}
                            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-mp-text-muted">
                                {form.kind === 'adjustment' ? 'Raison (obligatoire)' : 'Note'}
                                <input
                                    required={form.kind === 'adjustment'}
                                    value={form.note}
                                    maxLength={300}
                                    onChange={(event) =>
                                        setForm((current) => ({ ...current, note: event.target.value }))
                                    }
                                    className={INPUT_CLASSES}
                                />
                            </label>
                            <AdminButton type="submit" variant="primary" disabled={busy}>
                                Enregistrer
                            </AdminButton>
                        </div>
                        {selectedKind && <p className="text-xs text-mp-text-muted">{selectedKind.help}</p>}
                        <EffectHint
                            effects={[
                                'Turso',
                                mode === 'live' ? 'stock affiché en production' : 'données de test',
                                'se corrige par une correction, jamais en effaçant',
                            ]}
                        />
                    </form>
                </div>
            )}

            {data && (
                <section className="flex flex-col gap-3">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">Registre</h2>
                    <DataTable
                        caption="Registre des mouvements de stock"
                        columns={movementColumns}
                        rows={data.movements}
                        getRowId={(movement) => String(movement.id)}
                        empty="Aucun mouvement. Commence par enregistrer une arrivée de livres."
                    />
                </section>
            )}
        </div>
    );
}
