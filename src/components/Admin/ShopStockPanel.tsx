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
import ShopModeToggle from './ShopModeToggle';
import { useToast } from './Toast';
import type { ManualMovementKind, PreorderSettings, ShopMode, StockMovement, StockSummary } from '@/lib/shop/inventory';

interface StockResponse {
    mode: ShopMode;
    environmentMode: ShopMode;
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

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});
// POURQUOI local : importer `formatEstimatedMonth` d'`inventory.ts` tirerait le client Turso dans le bundle du navigateur.
const formatMonth = (month: string) =>
    new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${month.slice(0, 7)}-01T00:00:00Z`),
    );
const INPUT_CLASSES =
    'min-h-touch rounded-md border border-mp-glass-border bg-transparent px-3 text-sm text-mp-text-primary';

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
 * @param props.children - Mode d'emploi de la page, rendu sous le titre.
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

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title="Stock & précommande"
                actions={
                    <button
                        type="button"
                        onClick={reload}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        Actualiser
                    </button>
                }
            />
            {children}

            {mode && <ShopModeToggle value={mode} environmentMode={data?.environmentMode ?? null} onChange={setMode} />}

            {loadError && <p className="text-mp-astro-red">{loadError}</p>}

            {summary && (
                <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    <Stat
                        label="En stock"
                        value={Math.max(summary.stock, 0)}
                        hint={summary.stock < 0 ? `${-summary.stock} précommande(s) à servir` : undefined}
                        highlight
                    />
                    <Stat label="Vendus avec envoi" value={summary.soldShipped} />
                    <Stat label="Remis en main propre" value={summary.soldPickup} />
                    <Stat label="Offerts" value={summary.gifted} />
                    <Stat label="Reçus au total" value={summary.restocked} />
                </section>
            )}

            {data && data.pendingAlerts > 0 && (
                <p className="text-sm text-mp-text-secondary">
                    {data.pendingAlerts} personne{data.pendingAlerts > 1 ? 's' : ''} attend
                    {data.pendingAlerts > 1 ? 'ent' : ''} le retour en stock.{' '}
                    <a href="/admin/boutique/alertes" className="text-mp-accent hover:underline">
                        Les prévenir après l’arrivée des livres
                    </a>
                </p>
            )}

            {data && (
                <section className="flex flex-col gap-3 rounded-xl border border-mp-glass-border p-4">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">Précommande</h2>
                    <p className="text-sm text-mp-text-secondary">
                        Active : quand le stock est épuisé, le site prend toujours les commandes et les présente comme
                        des précommandes, avec le mois de livraison estimé, jusqu’au maximum indiqué. Inactive : sans
                        stock, le livre est « Épuisé ».
                    </p>
                    <div className="flex flex-wrap items-center gap-4">
                        <label className="flex min-h-touch items-center gap-2 text-sm text-mp-text-primary">
                            <input
                                type="checkbox"
                                checked={preorderDraft.enabled}
                                onChange={(event) =>
                                    setPreorderDraft((current) => ({ ...current, enabled: event.target.checked }))
                                }
                            />
                            Précommande active
                        </label>
                        <label className="flex items-center gap-2 text-sm text-mp-text-secondary">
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
                        <label className="flex items-center gap-2 text-sm text-mp-text-secondary">
                            Maximum en précommande
                            <input
                                type="number"
                                min={0}
                                step={1}
                                value={preorderDraft.limit}
                                onChange={(event) =>
                                    setPreorderDraft((current) => ({ ...current, limit: event.target.value }))
                                }
                                className={`${INPUT_CLASSES} w-24`}
                            />
                        </label>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void savePreorder()}
                            className="min-h-touch rounded-md border border-mp-border-accent px-4 text-sm font-semibold text-mp-accent disabled:opacity-50"
                        >
                            Enregistrer
                        </button>
                    </div>
                    <p className="text-xs text-mp-text-muted">
                        Actuellement : {data.preorder.enabled ? 'active' : 'inactive'}
                        {data.preorder.estimatedMonth
                            ? `, livraison estimée en ${formatMonth(data.preorder.estimatedMonth)}`
                            : ''}
                        {data.preorder.limit !== null
                            ? `, ${data.summary.pendingPreorders} précommande(s) en cours sur ${data.preorder.limit} maximum`
                            : ''}
                        .
                    </p>
                    <p className="text-xs text-mp-text-muted">
                        Le maximum correspond au tirage commandé à l’imprimeur. À l’arrivée des livres, enregistrez-les
                        comme une arrivée : les précommandes sont servies en premier. Pour le tirage suivant, mettez à
                        jour le maximum (ou désactivez la précommande). Avec un maximum de 0 et sans stock, la page
                        annonce l’ouverture prochaine des précommandes : paiement fermé, inscription à l’alerte ouverte.
                    </p>
                </section>
            )}

            {data && (
                <form
                    onSubmit={(event) => void submitMovement(event)}
                    className="flex flex-col gap-3 rounded-xl border border-mp-glass-border p-4"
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
                                onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
                                className={INPUT_CLASSES}
                            />
                        </label>
                        <button
                            type="submit"
                            disabled={busy}
                            className="min-h-touch rounded-md border border-mp-border-accent bg-mp-accent/15 px-4 text-sm font-semibold text-mp-accent disabled:opacity-50"
                        >
                            Enregistrer
                        </button>
                    </div>
                    {selectedKind && <p className="text-xs text-mp-text-muted">{selectedKind.help}</p>}
                </form>
            )}

            {data && (
                <section className="flex flex-col gap-2">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">Registre</h2>
                    {data.movements.length === 0 ? (
                        <p className="text-sm text-mp-text-muted">
                            Aucun mouvement. Commencez par enregistrer une arrivée de livres.
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="text-mp-text-muted">
                                    <tr>
                                        <th className="py-2 pr-4 font-normal">Date</th>
                                        <th className="py-2 pr-4 font-normal">Mouvement</th>
                                        <th className="py-2 pr-4 text-right font-normal">Exemplaires</th>
                                        <th className="py-2 font-normal">Détail</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-mp-border">
                                    {data.movements.map((movement) => (
                                        <tr key={movement.id}>
                                            <td className="py-2 pr-4 whitespace-nowrap text-mp-text-body">
                                                {dateFormat.format(new Date(movement.createdAt))}
                                            </td>
                                            <td className="py-2 pr-4 text-mp-text-body">
                                                {KIND_LABELS[movement.kind]}
                                            </td>
                                            <td
                                                className={`py-2 pr-4 text-right font-mono ${movement.quantity < 0 ? 'text-mp-astro-red' : 'text-mp-text-body'}`}
                                            >
                                                {movement.quantity > 0 ? '+' : ''}
                                                {movement.quantity}
                                            </td>
                                            <td className="py-2 text-mp-text-secondary">
                                                {[movement.recipient && `Pour ${movement.recipient}`, movement.note]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

function Stat({
    label,
    value,
    hint,
    highlight = false,
}: {
    label: string;
    value: number;
    hint?: string;
    highlight?: boolean;
}) {
    return (
        <div
            className={`rounded-xl border p-3 ${highlight ? 'border-mp-border-accent bg-mp-accent/10' : 'border-mp-glass-border'}`}
        >
            <p className="text-xs text-mp-text-muted">{label}</p>
            <p className={`font-mono text-2xl ${highlight ? 'text-mp-accent' : 'text-mp-text-heading'}`}>{value}</p>
            {hint && <p className="text-xs text-mp-text-secondary">{hint}</p>}
        </div>
    );
}
