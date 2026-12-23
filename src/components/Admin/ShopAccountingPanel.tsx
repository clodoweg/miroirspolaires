/**
 * Compta de la boutique (`/admin/boutique/compta`).
 *
 * Responsabilité : lire commandes, dons, saisies et réglages (`GET /api/admin/shop/accounting`), puis afficher par
 * période la déclaration URSSAF du trimestre, le tableau mois par mois et les plafonds (onglet Synthèse), le livre des
 * recettes avec la saisie des ventes hors Stripe (Recettes), le registre des achats avec la saisie des dépenses et des
 * tirages, et les réglages (Dépenses). Les calculs sont ceux d'`accounting-ledger.ts` ; frais réels, remboursements et
 * virements viennent de Stripe quand une clé de lecture est posée (`accounting-stripe.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import ConfigurationNotice from './ConfigurationNotice';
import { copyToClipboard } from './clipboard';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import FilterTabs from './ui/FilterTabs';
import StatTile from './ui/StatTile';
import { RankingBars, TimeBarChart } from './dashboard/charts';
import { formatEuros, formatInteger, formatMonth, pluralize } from '@/lib/admin/formats';
import {
    buildLedger,
    expensesToCsv,
    MICRO_TOTAL_RATE,
    MICRO_TURNOVER_CEILING,
    PAYMENT_METHODS,
    parseEuroInput,
    periodContaining,
    quarterDeclaration,
    receiptsToCsv,
    shiftPeriod,
    SHIPPING_BOX_CATEGORY,
    summarizePeriod,
    cashFlowOf,
    toParisDate,
    unitProfitability,
    labelCostAt,
    VAT_FRANCHISE_THRESHOLD,
    yearRevenue,
    expensesByCategory,
    forecastAccounting,
    lastMonths,
    type AccountingSources,
    type LabelTariff,
    type LedgerExpense,
    type LedgerReceipt,
    type CashFlow,
    type MonthTotals,
    type PeriodKind,
    type StripePayout,
} from '@/lib/shop/accounting-ledger';
import type { StripeFactsStatus } from '@/lib/shop/accounting-stripe';
import type { ShopMode } from '@/lib/shop/shop-mode';
import { SHOP_CONFIG } from '@/config/shop';

type AccountingResponse = AccountingSources & {
    mode: ShopMode;
    stripeStatus: StripeFactsStatus;
    stripeTruncated: boolean;
};
type Tab = 'summary' | 'receipts' | 'expenses' | 'stats';

const INPUT_CLASSES = 'admin-input min-h-touch lg:min-h-9';
const LABEL_CLASSES = 'flex flex-col gap-1 text-xs text-mp-text-muted';
const PERIOD_KINDS: { value: PeriodKind; label: string }[] = [
    { value: 'month', label: 'Mois' },
    { value: 'quarter', label: 'Trimestre' },
    { value: 'year', label: 'Année' },
];
const RECEIPT_SOURCES: Record<LedgerReceipt['source'], string> = {
    stripe: 'En ligne',
    refund: 'Remboursement',
    manual: 'Vente directe',
    gift: 'Don',
};

function today(): string {
    return toParisDate(new Date().toISOString());
}

/** « 2026-12-18 » → « 18/12/2026 ». */
function formatDay(date: string): string {
    return date.split('-').reverse().join('/');
}

function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function downloadCsv(filename: string, content: string): void {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

async function fetchAccounting(mode: ShopMode | null): Promise<AccountingResponse | { error: string }> {
    try {
        const response = await fetch(`/api/admin/shop/accounting${mode ? `?mode=${mode}` : ''}`);
        const body = (await response.json()) as AccountingResponse & { error?: string };
        if (!response.ok) return { error: body.error ?? `HTTP ${response.status}` };
        return body;
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau de la compta, avec ses propres fournisseurs (îlot autonome).
 *
 * @param props.children - Mode d'emploi de la page, ouvert dans un tiroir depuis l'en-tête.
 * @returns Le panneau.
 */
export default function ShopAccountingPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <ShopAccountingInner>{children}</ShopAccountingInner>
        </AdminProviders>
    );
}

function ShopAccountingInner({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [mode, setMode] = useState<ShopMode | null>(null);
    const [data, setData] = useState<AccountingResponse | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [tab, setTab] = useState<Tab>('summary');
    const [period, setPeriod] = useState(() => periodContaining('quarter', today()));

    const apply = useCallback((result: AccountingResponse | { error: string }) => {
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
        fetchAccounting(mode).then((result) => {
            if (!cancelled) apply(result);
        });
        return () => {
            cancelled = true;
        };
    }, [mode, apply]);

    const reload = () => {
        void fetchAccounting(mode).then(apply);
    };
    // POURQUOI : pas de rechargement pendant une saisie, il viderait les listes déroulantes ouvertes.
    useAutoRefresh(reload, { enabled: !busy });

    const ledger = useMemo(() => (data ? buildLedger(data) : null), [data]);

    const send = async (method: 'POST' | 'PUT' | 'DELETE', payload: Record<string, unknown>, query = '') => {
        setBusy(true);
        try {
            const response = await fetch(`/api/admin/shop/accounting${query}`, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: method === 'DELETE' ? undefined : JSON.stringify({ mode, ...payload }),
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

    const deleteEntry = async (entryId: number, label: string) => {
        const accepted = await confirm({
            title: `Supprimer ${label} ?`,
            message: 'La saisie disparaît de la compta et des exports. Ce n’est pas réversible.',
            confirmLabel: 'Supprimer',
            tone: 'danger',
        });
        if (accepted && (await send('DELETE', {}, `?id=${entryId}${mode ? `&mode=${mode}` : ''}`))) {
            toast.success('Saisie supprimée.');
        }
    };

    const inPeriod = <T extends { date: string }>(rows: T[]) =>
        rows.filter((row) => row.date >= period.from && row.date <= period.to);

    return (
        <div className="flex flex-col gap-6">
            <PageHeader page="shop-accounting" help={children} />

            {loadError && (
                <Callout tone="danger" title="Compta illisible">
                    {loadError}
                </Callout>
            )}
            {data?.stripeStatus === 'no-key' && (
                <ConfigurationNotice
                    missingVariables={[data.mode === 'live' ? 'STRIPE_ACCOUNTING_KEY' : 'STRIPE_SECRET_KEY']}
                    effect="frais Stripe estimés, sans remboursements ni virements"
                />
            )}
            {(data?.stripeStatus === 'denied' || data?.stripeStatus === 'unavailable') && (
                <Callout tone="warning" title="Stripe n’a pas pu être lu">
                    {data.stripeStatus === 'denied'
                        ? 'La clé est refusée ou n’a pas tous ses droits de lecture (voir le mode d’emploi).'
                        : 'Stripe ne répond pas.'}{' '}
                    Les frais affichés sont estimés pour cette fois.
                </Callout>
            )}
            {data?.stripeTruncated && (
                <Callout tone="warning" title="Lecture de Stripe incomplète">
                    Trop de mouvements à relire : les plus anciens ne sont pas rattachés à leurs commandes.
                </Callout>
            )}

            <FilterTabs
                label="Vues de la compta"
                value={tab}
                onChange={setTab}
                tabs={[
                    { value: 'summary', label: 'Synthèse' },
                    { value: 'receipts', label: 'Recettes' },
                    { value: 'expenses', label: 'Dépenses' },
                    { value: 'stats', label: 'Statistiques' },
                ]}
            />

            <div className="flex flex-wrap items-center gap-2">
                {PERIOD_KINDS.map((kind) => (
                    <AdminButton
                        key={kind.value}
                        variant={period.kind === kind.value ? 'secondary' : 'ghost'}
                        aria-pressed={period.kind === kind.value}
                        onClick={() => setPeriod(periodContaining(kind.value, period.from))}
                    >
                        {kind.label}
                    </AdminButton>
                ))}
                <span className="ml-2 flex items-center gap-1">
                    <AdminButton
                        variant="ghost"
                        aria-label="Période précédente"
                        onClick={() => setPeriod(shiftPeriod(period, -1))}
                    >
                        ‹
                    </AdminButton>
                    <span className="min-w-32 text-center font-mono text-sm text-mp-text-heading">{period.label}</span>
                    <AdminButton
                        variant="ghost"
                        aria-label="Période suivante"
                        onClick={() => setPeriod(shiftPeriod(period, 1))}
                    >
                        ›
                    </AdminButton>
                </span>
                {mode === 'test' && <span className="ml-auto text-xs text-mp-text-muted">Données de test</span>}
            </div>

            {data && ledger && tab === 'summary' && <SummaryView ledger={ledger} period={period} />}
            {data && ledger && tab === 'receipts' && (
                <ReceiptsView
                    receipts={inPeriod(ledger.receipts)}
                    payouts={inPeriod(data.stripe?.payouts ?? [])}
                    periodLabel={period.label}
                    busy={busy}
                    onAdd={(payload) => send('POST', { kind: 'sale', ...payload })}
                    onDelete={(row) => void deleteEntry(row.entryId as number, `la vente du ${formatDay(row.date)}`)}
                />
            )}
            {data && ledger && tab === 'expenses' && (
                <ExpensesView
                    expenses={inPeriod(ledger.expenses)}
                    periodLabel={period.label}
                    categories={data.settings.categories}
                    labelTariffs={data.settings.labelTariffs}
                    busy={busy}
                    onSave={(payload, id) => send('POST', { kind: 'expense', ...payload, ...(id ? { id } : {}) })}
                    onDelete={(row) => void deleteEntry(row.entryId as number, `la dépense du ${formatDay(row.date)}`)}
                    onSaveSettings={(settings) => send('PUT', settings)}
                />
            )}
            {data && ledger && tab === 'stats' && (
                <StatsView
                    ledger={ledger}
                    period={period}
                    stock={data.stock}
                    labelCost={labelCostAt(data.settings.labelTariffs, today())}
                />
            )}
        </div>
    );
}

const RELAY_SHIPPING_PRICE = Math.round(
    (SHOP_CONFIG.shippingCarriers.find((carrier) => carrier.type === 'relay')?.price ?? 0) * 100,
);

function StatsView({
    ledger,
    period,
    stock,
    labelCost,
}: {
    ledger: ReturnType<typeof buildLedger>;
    period: ReturnType<typeof periodContaining>;
    stock: number;
    labelCost: number;
}) {
    const unit = unitProfitability({
        bookPrice: Math.round(SHOP_CONFIG.book.price * 100),
        relayShippingPrice: RELAY_SHIPPING_PRICE,
        averageBookCost: ledger.averageBookCost ?? 0,
        averageBoxCost: ledger.averageBoxCost ?? 0,
        labelCost,
    });
    const unitRows: { label: string; key: keyof typeof unit.pickup; negative: boolean }[] = [
        { label: 'Payé par l’acheteur', key: 'price', negative: false },
        { label: 'Frais Stripe (estimés)', key: 'stripeFee', negative: true },
        { label: 'URSSAF et impôt (13,4 %)', key: 'setAside', negative: true },
        { label: 'Coût du livre', key: 'bookCost', negative: true },
        { label: 'Étiquette Mondial Relay', key: 'label', negative: true },
        { label: 'Carton', key: 'box', negative: true },
    ];
    const now = today();
    const { total } = summarizePeriod(ledger, period);
    const forecast = forecastAccounting(ledger, now, stock);
    const history = summarizePeriod(ledger, lastMonths(now, 12)).months;
    const categories = expensesByCategory(
        ledger.expenses.filter((row) => row.date >= period.from && row.date <= period.to),
    );
    const marginPerBook =
        total.booksSold > 0
            ? Math.round(
                  (total.revenue -
                      total.stripeFees -
                      total.labels -
                      total.boxCost -
                      total.booksSold * (ledger.averageBookCost ?? 0)) /
                      total.booksSold,
              )
            : null;
    const booksPerMonth = forecast.booksPerDay * 30;
    const printRun = forecast.printRun;

    return (
        <div className="flex flex-col gap-4">
            <section aria-label="Chiffres de la période" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatTile label={`Livres vendus, ${period.label}`} value={formatInteger(total.booksSold)} />
                <StatTile
                    label="Prix moyen encaissé"
                    value={total.booksSold > 0 ? formatEuros(Math.round(total.revenue / total.booksSold)) : '–'}
                />
                <StatTile
                    label="Marge par livre vendu"
                    value={marginPerBook === null ? '–' : formatEuros(marginPerBook)}
                    hint="avant URSSAF et autres dépenses"
                    highlight
                />
                <StatTile
                    label="Rythme actuel"
                    value={`${booksPerMonth.toFixed(1).replace('.', ',')} / mois`}
                    hint={`livres vendus, sur ${pluralize(forecast.windowDays, 'jour')}`}
                />
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Prévisions au rythme actuel">
                    <dl className="flex flex-col divide-y divide-mp-border text-sm">
                        <div className="flex justify-between gap-3 py-2">
                            <dt className="text-mp-text-muted">CA attendu fin {forecast.quarter.label}</dt>
                            <dd className="font-mono">
                                {formatEuros(forecast.quarter.revenue)} · URSSAF{' '}
                                {formatEuros(forecast.quarter.setAside)}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3 py-2">
                            <dt className="text-mp-text-muted">CA attendu fin {forecast.year.label}</dt>
                            <dd className="font-mono">
                                {formatEuros(forecast.year.revenue)} · URSSAF {formatEuros(forecast.year.setAside)}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3 py-2">
                            <dt className="text-mp-text-muted">Stock épuisé vers le</dt>
                            <dd className="font-mono">
                                {forecast.stockOutDate
                                    ? formatDay(forecast.stockOutDate)
                                    : stock > 0
                                      ? 'pas de vente récente'
                                      : 'déjà épuisé'}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3 py-2">
                            <dt className="text-mp-text-muted">Tirages remboursés</dt>
                            <dd className="text-right font-mono">
                                {printRun === null
                                    ? 'aucun tirage saisi'
                                    : `${formatEuros(Math.max(0, printRun.recovered))} sur ${formatEuros(printRun.cost)}`}
                            </dd>
                        </div>
                        {printRun && printRun.booksToGo !== null && (
                            <div className="flex justify-between gap-3 py-2">
                                <dt className="text-mp-text-muted">Encore à vendre pour les rembourser</dt>
                                <dd className="font-mono">
                                    {printRun.booksToGo === 0 ? 'remboursés' : pluralize(printRun.booksToGo, 'livre')}
                                </dd>
                            </div>
                        )}
                    </dl>
                </Card>
                <Card title="Rentabilité d’un livre">
                    <table className="w-full text-sm">
                        <caption className="sr-only">Ce que rapporte un livre selon le mode de livraison</caption>
                        <thead>
                            <tr className="text-xs text-mp-text-muted">
                                <th scope="col" className="py-2 text-left font-normal">
                                    Par livre
                                </th>
                                <th scope="col" className="py-2 text-right font-normal">
                                    Main propre
                                </th>
                                <th scope="col" className="py-2 text-right font-normal">
                                    Mondial Relay
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-mp-border">
                            {unitRows.map((row) => (
                                <tr key={row.key}>
                                    <th scope="row" className="py-2 text-left font-normal text-mp-text-muted">
                                        {row.label}
                                    </th>
                                    {[unit.pickup, unit.relay].map((channel, index) => (
                                        <td key={index} className="py-2 text-right font-mono">
                                            {row.negative && channel[row.key] === 0
                                                ? '–'
                                                : `${row.negative ? '− ' : ''}${formatEuros(channel[row.key])}`}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                            <tr className="font-semibold text-mp-text-heading">
                                <th scope="row" className="py-2 text-left">
                                    Il te reste
                                </th>
                                <td className="py-2 text-right font-mono">{formatEuros(unit.pickup.margin)}</td>
                                <td className="py-2 text-right font-mono">{formatEuros(unit.relay.margin)}</td>
                            </tr>
                        </tbody>
                    </table>
                    <p className="mt-3 text-xs text-mp-text-muted">
                        {ledger.averageBookCost === null || ledger.averageBoxCost === null
                            ? 'Saisis un tirage et un achat de cartons pour des chiffres complets. '
                            : ''}
                        Pour que l’acheteur paie l’étiquette et le carton, le port Mondial Relay serait de{' '}
                        {formatEuros(unit.coveringShippingPrice)} au lieu de {formatEuros(RELAY_SHIPPING_PRICE)}.
                    </p>
                </Card>
                <Card title={`Dépenses par catégorie, ${period.label}`}>
                    <RankingBars
                        title="Montant"
                        items={categories}
                        domain="shop"
                        format={formatEuros}
                        empty="Aucune dépense sur la période."
                    />
                </Card>
            </div>

            <Card title="Les 12 derniers mois">
                <div className="grid gap-6 lg:grid-cols-2">
                    <TimeBarChart
                        title="CA encaissé"
                        unit="month"
                        format={formatEuros}
                        axisFormat={(cents) => `${formatInteger(Math.round(cents / 100))} €`}
                        series={[
                            {
                                id: 'revenue',
                                label: 'CA encaissé',
                                domain: 'shop',
                                points: history.map((row) => ({ key: row.month, value: row.revenue })),
                            },
                        ]}
                    />
                    <TimeBarChart
                        title="Livres vendus"
                        unit="month"
                        series={[
                            {
                                id: 'books',
                                label: 'Livres vendus',
                                domain: 'shop',
                                points: history.map((row) => ({ key: row.month, value: row.booksSold })),
                            },
                        ]}
                    />
                </div>
            </Card>
        </div>
    );
}

const TABLE_COLUMNS: { key: keyof MonthTotals; label: string; tone?: string }[] = [
    { key: 'booksSold', label: 'Ventes' },
    { key: 'booksGiven', label: 'Dons' },
    { key: 'revenue', label: 'CA encaissé' },
    { key: 'stripeFees', label: 'Frais Stripe' },
    { key: 'bookCost', label: 'Coût des livres' },
    { key: 'labels', label: 'Étiquettes' },
    { key: 'boxCost', label: 'Cartons' },
    { key: 'otherExpenses', label: 'Autres dépenses' },
    { key: 'setAside', label: 'À mettre de côté' },
    { key: 'remaining', label: 'Il te reste' },
];

interface CashRow {
    flow: CashFlow;
    cumulative: number;
}

const CASH_COLUMNS: { label: string; value: (row: CashRow) => number }[] = [
    { label: 'Encaissé', value: (row) => row.flow.received },
    { label: 'Frais Stripe', value: (row) => -row.flow.stripeFees },
    { label: 'Tirages', value: (row) => -row.flow.printRuns },
    { label: 'Autres dépenses payées', value: (row) => -(row.flow.spent - row.flow.printRuns) },
    { label: 'Solde', value: (row) => row.flow.balance },
    { label: 'Solde cumulé', value: (row) => row.cumulative },
];

function formatCell(totals: MonthTotals, key: keyof MonthTotals): string {
    const value = totals[key] as number;
    if (key === 'booksSold' || key === 'booksGiven') return formatInteger(value);
    return formatEuros(value);
}

function Gauge({ label, value, limit }: { label: string; value: number; limit: number }) {
    const percent = Math.min(100, (value / limit) * 100);
    return (
        <div className="flex flex-col gap-1">
            <div className="flex justify-between gap-2 text-xs text-mp-text-muted">
                <span>{label}</span>
                <span className="font-mono">
                    {formatEuros(value)} / {formatEuros(limit)}
                </span>
            </div>
            <div
                role="meter"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={value}
                className="h-1.5 overflow-hidden rounded-full bg-mp-border-light"
            >
                <div className="h-full rounded-full bg-mp-accent-strong" style={{ width: `${percent}%` }} />
            </div>
        </div>
    );
}

function SummaryView({
    ledger,
    period,
}: {
    ledger: ReturnType<typeof buildLedger>;
    period: ReturnType<typeof periodContaining>;
}) {
    const toast = useToast();
    const now = today();
    const anchor = period.to < now ? period.to : period.from > now ? period.from : now;
    const declaration = quarterDeclaration(anchor);
    const quarterRevenue = summarizePeriod(ledger, declaration.quarter).total.revenue;
    const daysLeft = daysBetween(now, declaration.deadline);
    const { months, total } = summarizePeriod(ledger, period);
    const year = Number(anchor.slice(0, 4));
    const revenueOfYear = yearRevenue(ledger, year);
    const cashMonths = period.months.map((month) => {
        const to = `${month}-31`;
        return {
            month,
            flow: cashFlowOf(ledger, { from: `${month}-01`, to }),
            // POURQUOI depuis le début : le solde cumulé dit ce que le livre a coûté ou rapporté jusqu'à ce mois.
            cumulative: cashFlowOf(ledger, { from: '0000-01-01', to }).balance,
        };
    });
    const cashTotal = {
        month: period.label,
        flow: cashFlowOf(ledger, period),
        cumulative: cashFlowOf(ledger, { from: '0000-01-01', to: period.to }).balance,
    };
    const latestExpenses = ledger.expenses.filter((row) => row.date <= period.to).slice(0, 5);

    return (
        <div className="flex flex-col gap-4">
            <section
                aria-label="Déclaration URSSAF"
                className="grid items-center gap-4 rounded-lg border border-mp-border-accent bg-mp-bg-secondary p-4 md:grid-cols-[1.3fr_1fr_1fr_auto]"
            >
                <div>
                    <p className="text-xs text-mp-text-muted">Déclaration URSSAF du {declaration.quarter.label}</p>
                    <p className="font-serif text-xl text-mp-text-heading">
                        avant le {formatDay(declaration.deadline)}
                    </p>
                    <p className="text-xs text-mp-text-muted">
                        {daysLeft >= 0 ? `dans ${pluralize(daysLeft, 'jour')}` : 'échéance passée'}
                        {now >= declaration.quarter.from && now <= declaration.quarter.to
                            ? ' · trimestre en cours'
                            : ''}
                    </p>
                </div>
                <div>
                    <p className="text-xs text-mp-text-muted">CA à déclarer</p>
                    <p className="font-mono text-2xl text-mp-accent-strong">{formatEuros(quarterRevenue)}</p>
                </div>
                <div>
                    <p className="text-xs text-mp-text-muted">À payer ({formatPercent(MICRO_TOTAL_RATE)})</p>
                    <p className="font-mono text-2xl text-mp-accent-strong">
                        {formatEuros(Math.round(quarterRevenue * MICRO_TOTAL_RATE))}
                    </p>
                </div>
                <AdminButton
                    onClick={() =>
                        void copyToClipboard((quarterRevenue / 100).toFixed(2).replace('.', ',')).then((copied) =>
                            copied ? toast.success('CA copié.') : toast.error('Copie impossible.'),
                        )
                    }
                >
                    Copier le CA
                </AdminButton>
            </section>

            <div className="overflow-x-auto rounded-lg border border-mp-border bg-mp-bg-secondary">
                <table className="w-full min-w-[56rem] text-sm">
                    <caption className="sr-only">Compta mois par mois, {period.label}</caption>
                    <thead>
                        <tr className="border-b border-mp-border-light text-xs text-mp-text-muted">
                            <th scope="col" className="px-3 py-2 text-left font-normal">
                                Mois
                            </th>
                            {TABLE_COLUMNS.map((column) => (
                                <th key={column.key} scope="col" className="px-3 py-2 text-right font-normal">
                                    {column.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {months.map((row) => (
                            <tr key={row.month} className="border-b border-mp-border">
                                <th scope="row" className="px-3 py-2 text-left font-normal text-mp-text-body">
                                    {formatMonth(row.month)}
                                    {now.startsWith(row.month) && (
                                        <span className="ml-2 text-xs text-mp-text-muted">(en cours)</span>
                                    )}
                                </th>
                                {TABLE_COLUMNS.map((column) => (
                                    <td key={column.key} className="px-3 py-2 text-right font-mono text-mp-text-body">
                                        {formatCell(row, column.key)}
                                    </td>
                                ))}
                            </tr>
                        ))}
                        {months.length > 1 && (
                            <tr className="font-semibold">
                                <th scope="row" className="px-3 py-2 text-left text-mp-text-heading">
                                    {period.label}
                                </th>
                                {TABLE_COLUMNS.map((column) => (
                                    <td
                                        key={column.key}
                                        className="px-3 py-2 text-right font-mono text-mp-text-heading"
                                    >
                                        {formatCell(total, column.key)}
                                    </td>
                                ))}
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="overflow-x-auto rounded-lg border border-mp-border bg-mp-bg-secondary">
                <table className="w-full min-w-[48rem] text-sm">
                    <caption className="px-3 pt-3 text-left text-sm font-semibold text-mp-text-heading">
                        Trésorerie, {period.label}
                        <span className="ml-2 text-xs font-normal text-mp-text-muted">
                            argent réellement entré et sorti, tirages comptés le jour du paiement, avant URSSAF (
                            {formatEuros(total.setAside)} à mettre de côté)
                        </span>
                    </caption>
                    <thead>
                        <tr className="border-b border-mp-border-light text-xs text-mp-text-muted">
                            <th scope="col" className="px-3 py-2 text-left font-normal">
                                Mois
                            </th>
                            {CASH_COLUMNS.map((column) => (
                                <th key={column.label} scope="col" className="px-3 py-2 text-right font-normal">
                                    {column.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {cashMonths.map((row) => (
                            <tr key={row.month} className="border-b border-mp-border">
                                <th scope="row" className="px-3 py-2 text-left font-normal text-mp-text-body">
                                    {formatMonth(row.month)}
                                </th>
                                {CASH_COLUMNS.map((column) => (
                                    <td key={column.label} className="px-3 py-2 text-right font-mono text-mp-text-body">
                                        {formatEuros(column.value(row))}
                                    </td>
                                ))}
                            </tr>
                        ))}
                        {cashMonths.length > 1 && (
                            <tr className="font-semibold">
                                <th scope="row" className="px-3 py-2 text-left text-mp-text-heading">
                                    {period.label}
                                </th>
                                {CASH_COLUMNS.map((column) => (
                                    <td
                                        key={column.label}
                                        className="px-3 py-2 text-right font-mono text-mp-text-heading"
                                    >
                                        {formatEuros(column.value(cashTotal))}
                                    </td>
                                ))}
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
                <Card title="Dernières dépenses">
                    {latestExpenses.length === 0 ? (
                        <p className="text-sm text-mp-text-muted">Aucune dépense.</p>
                    ) : (
                        <ul className="flex flex-col divide-y divide-mp-border text-sm">
                            {latestExpenses.map((row) => (
                                <li key={row.key} className="flex justify-between gap-3 py-2">
                                    <span className="min-w-0 truncate">
                                        {formatDay(row.date)} · {row.supplier || row.category}{' '}
                                        <span className="text-xs text-mp-text-muted">
                                            {row.isEstimate ? 'prévue, colis pas encore envoyé' : row.category}
                                        </span>
                                    </span>
                                    <span className="font-mono whitespace-nowrap">
                                        {row.isEstimate ? '≈ ' : ''}
                                        {formatEuros(row.amount)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
                <Card title="Tirages">
                    {ledger.averageBookCost === null ? (
                        <p className="text-sm text-mp-text-muted">
                            Aucun tirage saisi : le coût des livres vaut 0. Ajoute le coût à la prochaine arrivée de
                            livres (page Stock), ou une dépense avec un nombre d’exemplaires.
                        </p>
                    ) : (
                        <dl className="flex flex-col divide-y divide-mp-border text-sm">
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">Coût moyen par livre</dt>
                                <dd className="font-mono">{formatEuros(ledger.averageBookCost)}</dd>
                            </div>
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">Exemplaires imprimés</dt>
                                <dd className="font-mono">{formatInteger(ledger.printedCopies)}</dd>
                            </div>
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">Coût total des tirages</dt>
                                <dd className="font-mono">{formatEuros(ledger.printCost)}</dd>
                            </div>
                        </dl>
                    )}
                </Card>
                <Card title="Cartons d’envoi">
                    {ledger.averageBoxCost === null ? (
                        <p className="text-sm text-mp-text-muted">
                            Aucun achat de cartons saisi : ajoute une dépense « {SHIPPING_BOX_CATEGORY} » avec le nombre
                            de cartons. Chaque envoi Mondial Relay en prend un.
                        </p>
                    ) : (
                        <dl className="flex flex-col divide-y divide-mp-border text-sm">
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">En stock</dt>
                                <dd className="font-mono">
                                    {ledger.boxesBought - ledger.boxesUsed < 0
                                        ? `${formatInteger(ledger.boxesBought - ledger.boxesUsed)} (à racheter)`
                                        : formatInteger(ledger.boxesBought - ledger.boxesUsed)}
                                </dd>
                            </div>
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">Coût moyen par carton</dt>
                                <dd className="font-mono">{formatEuros(ledger.averageBoxCost)}</dd>
                            </div>
                            <div className="flex justify-between py-2">
                                <dt className="text-mp-text-muted">Achetés / utilisés</dt>
                                <dd className="font-mono">
                                    {formatInteger(ledger.boxesBought)} / {formatInteger(ledger.boxesUsed)}
                                </dd>
                            </div>
                        </dl>
                    )}
                </Card>
                <Card title={`Plafonds ${year}`}>
                    <div className="flex flex-col gap-4">
                        <Gauge label="Micro-entreprise (vente)" value={revenueOfYear} limit={MICRO_TURNOVER_CEILING} />
                        <Gauge label="Franchise de TVA" value={revenueOfYear} limit={VAT_FRANCHISE_THRESHOLD} />
                    </div>
                </Card>
            </div>
        </div>
    );
}

function formatPercent(rate: number): string {
    return `${(rate * 100).toFixed(1).replace('.', ',')} %`;
}

interface EntryPayload {
    date: string;
    amount: number;
    counterpart: string;
    paymentMethod: string;
    quantity: number;
    note: string;
    category?: string;
}

const PAYOUT_STATUSES: Record<string, string> = {
    paid: 'Versé',
    pending: 'En attente',
    in_transit: 'En route',
    canceled: 'Annulé',
    failed: 'Échoué',
};

function ReceiptsView({
    receipts,
    payouts,
    periodLabel,
    busy,
    onAdd,
    onDelete,
}: {
    receipts: LedgerReceipt[];
    payouts: StripePayout[];
    periodLabel: string;
    busy: boolean;
    onAdd: (payload: EntryPayload) => Promise<boolean>;
    onDelete: (row: LedgerReceipt) => void;
}) {
    const toast = useToast();
    const [form, setForm] = useState({
        date: today(),
        amount: '',
        quantity: '1',
        counterpart: '',
        paymentMethod: 'Espèces',
        note: '',
    });

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const amount = parseEuroInput(form.amount);
        if (amount === null) {
            toast.error('Écris le montant en euros, par exemple 39,00 (0 pour un livre offert).', {
                title: 'Montant invalide',
            });
            return;
        }
        if (await onAdd({ ...form, amount, quantity: Number(form.quantity) })) {
            toast.success('Vente enregistrée.');
            setForm((current) => ({ ...current, amount: '', counterpart: '', note: '' }));
        }
    };

    const columns: DataTableColumn<LedgerReceipt>[] = [
        {
            id: 'date',
            header: 'Date',
            cell: (row) => formatDay(row.date),
            sortValue: (row) => row.date,
            className: 'w-28',
        },
        { id: 'source', header: 'Nature', cell: (row) => RECEIPT_SOURCES[row.source], className: 'w-32' },
        { id: 'customer', header: 'Client', cell: (row) => row.customer || '–', className: 'max-w-48 truncate' },
        { id: 'books', header: 'Livres', cell: (row) => formatInteger(row.books), align: 'right', className: 'w-20' },
        { id: 'payment', header: 'Règlement', cell: (row) => row.paymentMethod || '–', className: 'w-36' },
        {
            id: 'amount',
            header: 'Montant',
            cell: (row) => formatEuros(row.amount),
            sortValue: (row) => row.amount,
            align: 'right',
            className: 'w-28 font-mono',
        },
        {
            id: 'fee',
            header: 'Frais Stripe',
            cell: (row) => (row.stripeFee ? `${row.feeIsEstimate ? '≈ ' : ''}${formatEuros(row.stripeFee)}` : '–'),
            align: 'right',
            className: 'w-32 font-mono',
        },
        {
            id: 'actions',
            header: 'Actions',
            cell: (row) =>
                row.entryId !== null ? (
                    <AdminButton variant="ghost" disabled={busy} onClick={() => onDelete(row)}>
                        Supprimer
                    </AdminButton>
                ) : null,
            className: 'w-28',
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <form
                onSubmit={(event) => void submit(event)}
                className="flex flex-col gap-3 rounded-lg border border-mp-border bg-mp-bg-secondary p-4"
            >
                <h2 className="font-sans text-base font-semibold text-mp-text-heading">Saisir une vente hors Stripe</h2>
                <div className="flex flex-wrap items-end gap-3">
                    <label className={LABEL_CLASSES}>
                        Date
                        <input
                            required
                            type="date"
                            value={form.date}
                            onChange={(event) => setForm({ ...form, date: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Montant encaissé (€)
                        <input
                            required
                            inputMode="decimal"
                            placeholder="39,00"
                            value={form.amount}
                            onChange={(event) => setForm({ ...form, amount: event.target.value })}
                            className={`${INPUT_CLASSES} w-32`}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Livres
                        <input
                            required
                            type="number"
                            min={1}
                            step={1}
                            value={form.quantity}
                            onChange={(event) => setForm({ ...form, quantity: event.target.value })}
                            className={`${INPUT_CLASSES} w-20`}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Règlement
                        <select
                            value={form.paymentMethod}
                            onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}
                            className={INPUT_CLASSES}
                        >
                            {PAYMENT_METHODS.map((method) => (
                                <option key={method}>{method}</option>
                            ))}
                        </select>
                    </label>
                    <label className={`${LABEL_CLASSES} min-w-40 flex-1`}>
                        Client
                        <input
                            maxLength={120}
                            value={form.counterpart}
                            onChange={(event) => setForm({ ...form, counterpart: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <label className={`${LABEL_CLASSES} min-w-40 flex-1`}>
                        Note
                        <input
                            maxLength={300}
                            placeholder="Salon, dédicace…"
                            value={form.note}
                            onChange={(event) => setForm({ ...form, note: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <AdminButton type="submit" variant="primary" disabled={busy}>
                        Enregistrer
                    </AdminButton>
                </div>
                <p className="text-xs text-mp-text-muted">
                    Les ventes Stripe arrivent seules. Un livre offert se saisit comme « Don » dans la page Stock.
                </p>
            </form>

            <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">
                        Livre des recettes, {periodLabel}
                    </h2>
                    <AdminButton
                        onClick={() =>
                            downloadCsv(
                                `livre-des-recettes-${periodLabel.replace(/\s+/g, '-')}.csv`,
                                receiptsToCsv(receipts),
                            )
                        }
                    >
                        Exporter en CSV
                    </AdminButton>
                </div>
                <DataTable
                    caption={`Livre des recettes, ${periodLabel}`}
                    columns={columns}
                    rows={receipts}
                    getRowId={(row) => row.key}
                    empty="Aucune recette sur la période."
                />
                {receipts.some((row) => row.feeIsEstimate) && (
                    <p className="text-xs text-mp-text-muted">
                        ≈ : frais estimés (1,5 % + 0,25 €), Stripe n’a pas été lu.
                    </p>
                )}
            </section>

            {payouts.length > 0 && (
                <section className="flex flex-col gap-3">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">
                        Virements Stripe vers ta banque, {periodLabel}
                    </h2>
                    <DataTable
                        caption={`Virements Stripe, ${periodLabel}`}
                        columns={[
                            {
                                id: 'date',
                                header: 'Arrivée',
                                cell: (row) => formatDay(row.date),
                                sortValue: (row) => row.date,
                                className: 'w-28',
                            },
                            {
                                id: 'status',
                                header: 'État',
                                cell: (row) => PAYOUT_STATUSES[row.status] ?? row.status,
                                className: 'w-32',
                            },
                            {
                                id: 'amount',
                                header: 'Montant',
                                cell: (row) => formatEuros(row.amount),
                                sortValue: (row) => row.amount,
                                align: 'right',
                                className: 'w-28 font-mono',
                            },
                        ]}
                        rows={payouts}
                        getRowId={(row) => row.id}
                        empty="Aucun virement sur la période."
                    />
                </section>
            )}
        </div>
    );
}

function ExpensesView({
    expenses,
    periodLabel,
    categories,
    labelTariffs,
    busy,
    onSave,
    onDelete,
    onSaveSettings,
}: {
    expenses: LedgerExpense[];
    periodLabel: string;
    categories: string[];
    labelTariffs: LabelTariff[];
    busy: boolean;
    onSave: (payload: EntryPayload, id: number | null) => Promise<boolean>;
    onDelete: (row: LedgerExpense) => void;
    onSaveSettings: (settings: { categories: string[]; labelTariffs: LabelTariff[] }) => Promise<boolean>;
}) {
    const toast = useToast();
    const emptyForm = {
        date: today(),
        amount: '',
        category: categories[0] ?? '',
        counterpart: '',
        paymentMethod: 'Carte',
        quantity: '',
        note: '',
    };
    const [form, setForm] = useState(emptyForm);
    const [editingId, setEditingId] = useState<number | null>(null);
    const formRef = useRef<HTMLFormElement>(null);
    // POURQUOI : des réglages enregistrés avant l'arrivée des cartons n'ont pas cette catégorie.
    const categoryOptions = categories.includes(SHIPPING_BOX_CATEGORY)
        ? categories
        : [...categories, SHIPPING_BOX_CATEGORY];
    const isBoxPurchase = form.category === SHIPPING_BOX_CATEGORY;

    const startEditing = (row: LedgerExpense) => {
        setEditingId(row.entryId);
        setForm({
            date: row.date,
            amount: (row.amount / 100).toFixed(2).replace('.', ','),
            category: row.category,
            counterpart: row.supplier,
            paymentMethod: row.paymentMethod,
            quantity: row.copies || row.boxes ? String(row.copies || row.boxes) : '',
            note: row.note,
        });
        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const stopEditing = () => {
        setEditingId(null);
        setForm(emptyForm);
    };
    const [categoriesDraft, setCategoriesDraft] = useState(categories.join('\n'));
    const [tariffDraft, setTariffDraft] = useState({ amount: '', from: today() });

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const amount = parseEuroInput(form.amount);
        if (!amount) {
            toast.error('Écris le montant en euros, par exemple 23,90.', { title: 'Montant invalide' });
            return;
        }
        if (await onSave({ ...form, amount, quantity: form.quantity ? Number(form.quantity) : 0 }, editingId)) {
            toast.success(editingId ? 'Dépense modifiée.' : 'Dépense enregistrée.');
            if (editingId) stopEditing();
            else setForm((current) => ({ ...current, amount: '', counterpart: '', quantity: '', note: '' }));
        }
    };

    const saveCategories = async () => {
        const list = categoriesDraft
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
        if (await onSaveSettings({ categories: list, labelTariffs })) toast.success('Catégories enregistrées.');
    };

    const addTariff = async () => {
        const amount = parseEuroInput(tariffDraft.amount);
        if (amount === null || !tariffDraft.from) {
            toast.error('Indique le prix et la date du nouveau tarif.', { title: 'Tarif invalide' });
            return;
        }
        const next = [
            ...labelTariffs.filter((tariff) => tariff.from !== tariffDraft.from),
            { from: tariffDraft.from, amount },
        ];
        if (await onSaveSettings({ categories, labelTariffs: next })) {
            toast.success('Tarif d’étiquette enregistré.');
            setTariffDraft({ amount: '', from: today() });
        }
    };

    const columns: DataTableColumn<LedgerExpense>[] = [
        {
            id: 'date',
            header: 'Date',
            cell: (row) => formatDay(row.date),
            sortValue: (row) => row.date,
            className: 'w-28',
        },
        {
            id: 'category',
            header: 'Catégorie',
            cell: (row) => row.category,
            sortValue: (row) => row.category,
            className: 'w-44',
        },
        { id: 'supplier', header: 'Fournisseur', cell: (row) => row.supplier || '–', className: 'max-w-48 truncate' },
        {
            id: 'amount',
            header: 'Montant',
            cell: (row) => `${row.isEstimate ? '≈ ' : ''}${formatEuros(row.amount)}`,
            sortValue: (row) => row.amount,
            align: 'right',
            className: 'w-28 font-mono',
        },
        { id: 'payment', header: 'Règlement', cell: (row) => row.paymentMethod || '–', className: 'w-28' },
        {
            id: 'note',
            header: 'Détail',
            mobileBlock: true,
            cell: (row) =>
                [
                    row.copies ? `Tirage de ${pluralize(row.copies, 'exemplaire')}` : '',
                    row.boxes ? pluralize(row.boxes, 'carton') : '',
                    row.source === 'label' ? (row.isEstimate ? 'Prévue : colis pas encore envoyé' : 'Automatique') : '',
                    row.note,
                ]
                    .filter(Boolean)
                    .join(' · '),
            className: 'text-mp-text-muted',
        },
        {
            id: 'actions',
            header: 'Actions',
            cell: (row) =>
                row.entryId !== null ? (
                    <span className="flex gap-1">
                        <AdminButton variant="ghost" disabled={busy} onClick={() => startEditing(row)}>
                            Modifier
                        </AdminButton>
                        <AdminButton variant="ghost" disabled={busy} onClick={() => onDelete(row)}>
                            Supprimer
                        </AdminButton>
                    </span>
                ) : null,
            className: 'w-48',
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <form
                ref={formRef}
                onSubmit={(event) => void submit(event)}
                className={`flex scroll-mt-4 flex-col gap-3 rounded-lg border bg-mp-bg-secondary p-4 ${
                    editingId ? 'border-mp-border-accent' : 'border-mp-border'
                }`}
            >
                <h2 className="font-sans text-base font-semibold text-mp-text-heading">
                    {editingId ? 'Modifier la dépense' : 'Ajouter une dépense'}
                </h2>
                <div className="flex flex-wrap items-end gap-3">
                    <label className={LABEL_CLASSES}>
                        Date
                        <input
                            required
                            type="date"
                            value={form.date}
                            onChange={(event) => setForm({ ...form, date: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Montant (€)
                        <input
                            required
                            inputMode="decimal"
                            placeholder="0,00"
                            value={form.amount}
                            onChange={(event) => setForm({ ...form, amount: event.target.value })}
                            className={`${INPUT_CLASSES} w-32`}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Catégorie
                        <select
                            required
                            value={form.category}
                            onChange={(event) => setForm({ ...form, category: event.target.value })}
                            className={INPUT_CLASSES}
                        >
                            {categoryOptions.map((category) => (
                                <option key={category}>{category}</option>
                            ))}
                        </select>
                    </label>
                    <label className={`${LABEL_CLASSES} min-w-40 flex-1`}>
                        Fournisseur
                        <input
                            maxLength={120}
                            value={form.counterpart}
                            onChange={(event) => setForm({ ...form, counterpart: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <label className={LABEL_CLASSES}>
                        Règlement
                        <select
                            value={form.paymentMethod}
                            onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}
                            className={INPUT_CLASSES}
                        >
                            <option value="">–</option>
                            {PAYMENT_METHODS.map((method) => (
                                <option key={method}>{method}</option>
                            ))}
                        </select>
                    </label>
                    <label className={LABEL_CLASSES}>
                        {isBoxPurchase ? 'Nombre de cartons' : 'Exemplaires (tirage)'}
                        <input
                            type="number"
                            min={1}
                            step={1}
                            value={form.quantity}
                            onChange={(event) => setForm({ ...form, quantity: event.target.value })}
                            className={`${INPUT_CLASSES} w-28`}
                        />
                    </label>
                    <label className={`${LABEL_CLASSES} min-w-40 flex-1`}>
                        Note
                        <input
                            maxLength={300}
                            value={form.note}
                            onChange={(event) => setForm({ ...form, note: event.target.value })}
                            className={INPUT_CLASSES}
                        />
                    </label>
                    <AdminButton type="submit" variant="primary" disabled={busy}>
                        {editingId ? 'Enregistrer les modifications' : 'Enregistrer'}
                    </AdminButton>
                    {editingId && (
                        <AdminButton variant="ghost" disabled={busy} onClick={stopEditing}>
                            Annuler
                        </AdminButton>
                    )}
                </div>
                <p className="text-xs text-mp-text-muted">
                    Remplis « Exemplaires » seulement pour un tirage : son coût entre alors dans le coût par livre, pas
                    dans les autres dépenses. Pour des cartons d’envoi, choisis « {SHIPPING_BOX_CATEGORY} » et indique
                    leur nombre : chaque envoi Mondial Relay en compte un, au coût moyen. Les étiquettes Mondial Relay
                    s’ajoutent seules à chaque commande.
                </p>
            </form>

            <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-sans text-base font-semibold text-mp-text-heading">
                        Registre des achats, {periodLabel}
                    </h2>
                    <AdminButton
                        onClick={() =>
                            downloadCsv(
                                `registre-des-achats-${periodLabel.replace(/\s+/g, '-')}.csv`,
                                expensesToCsv(expenses),
                            )
                        }
                    >
                        Exporter en CSV
                    </AdminButton>
                </div>
                <DataTable
                    caption={`Registre des achats, ${periodLabel}`}
                    columns={columns}
                    rows={expenses}
                    getRowId={(row) => row.key}
                    empty="Aucune dépense sur la période."
                />
            </section>

            <div className="grid gap-4 xl:grid-cols-2">
                <Card title="Catégories de dépenses">
                    <div className="flex flex-col gap-3">
                        <label className={LABEL_CLASSES}>
                            Une catégorie par ligne (les dépenses déjà saisies gardent la leur)
                            <textarea
                                rows={6}
                                value={categoriesDraft}
                                onChange={(event) => setCategoriesDraft(event.target.value)}
                                className="admin-input field-sizing-content"
                            />
                        </label>
                        <AdminButton
                            variant="primary"
                            disabled={busy}
                            onClick={() => void saveCategories()}
                            className="self-start"
                        >
                            Enregistrer les catégories
                        </AdminButton>
                    </div>
                </Card>
                <Card title="Prix des étiquettes Mondial Relay">
                    <div className="flex flex-col gap-3">
                        <ul className="flex flex-col divide-y divide-mp-border text-sm">
                            {[...labelTariffs].reverse().map((tariff) => (
                                <li key={tariff.from} className="flex justify-between py-2">
                                    <span className="text-mp-text-muted">
                                        {tariff.from <= '2000-01-01'
                                            ? 'Depuis le début'
                                            : `À partir du ${formatDay(tariff.from)}`}
                                    </span>
                                    <span className="font-mono">{formatEuros(tariff.amount)}</span>
                                </li>
                            ))}
                        </ul>
                        <div className="flex flex-wrap items-end gap-3">
                            <label className={LABEL_CLASSES}>
                                Nouveau prix (€)
                                <input
                                    inputMode="decimal"
                                    placeholder="4,51"
                                    value={tariffDraft.amount}
                                    onChange={(event) => setTariffDraft({ ...tariffDraft, amount: event.target.value })}
                                    className={`${INPUT_CLASSES} w-28`}
                                />
                            </label>
                            <label className={LABEL_CLASSES}>
                                À partir du
                                <input
                                    type="date"
                                    value={tariffDraft.from}
                                    onChange={(event) => setTariffDraft({ ...tariffDraft, from: event.target.value })}
                                    className={INPUT_CLASSES}
                                />
                            </label>
                            <AdminButton disabled={busy} onClick={() => void addTariff()}>
                                Ajouter le tarif
                            </AdminButton>
                        </div>
                        <p className="text-xs text-mp-text-muted">
                            Les commandes passées gardent le prix en vigueur à leur date.
                        </p>
                    </div>
                </Card>
            </div>
        </div>
    );
}
