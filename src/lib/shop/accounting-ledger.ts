/**
 * Compta de la boutique : calculs purs (sans Turso), partagés par l'API et la page `/admin/boutique/compta`.
 *
 * Responsabilité : réunir les commandes Stripe, les dons du registre de stock et les saisies manuelles (ventes hors
 * Stripe, dépenses, tirages) en un livre des recettes et un registre des achats, puis en tirer, par mois, le chiffre
 * d'affaires, les frais, le coût des livres, ce qu'il faut mettre de côté pour l'URSSAF et ce qu'il reste. Produit
 * aussi les exports CSV.
 *
 * POURQUOI côté client aussi : la page change de période sans rappeler le serveur ; les volumes (un livre, quelques
 * centaines de lignes par an) le permettent.
 *
 * Montants en centimes, dates `AAAA-MM-JJ` à l'heure de Paris.
 */

/**
 * Prélèvements du micro-entrepreneur en vente de marchandises, en part du chiffre d'affaires encaissé (2026).
 *
 * POURQUOI ces trois taux : cotisations sociales 12,3 %, contribution à la formation professionnelle des commerçants
 * 0,1 %, versement libératoire de l'impôt sur le revenu 1 % (option choisie par l'auteur). Sources : economie.gouv.fr
 * et weblex.fr, consultés en décembre 2026. À revoir chaque janvier.
 */
export const MICRO_RATES = { socialContributions: 0.123, trainingContribution: 0.001, incomeTax: 0.01 } as const;

/** Part totale du CA à mettre de côté. */
export const MICRO_TOTAL_RATE =
    MICRO_RATES.socialContributions + MICRO_RATES.trainingContribution + MICRO_RATES.incomeTax;

/** Plafond de CA du régime micro en vente de marchandises (2026), en centimes. */
export const MICRO_TURNOVER_CEILING = 203_100_00;

/** Seuil de franchise en base de TVA pour la vente de marchandises (2026), en centimes. */
export const VAT_FRANCHISE_THRESHOLD = 85_000_00;

/** Prix d'une étiquette Mondial Relay achetée à l'unité (décembre 2026), en centimes. */
export const DEFAULT_LABEL_COST = 451;

/** Catégories de dépenses proposées tant que l'auteur n'a pas réglé les siennes. */
export const DEFAULT_EXPENSE_CATEGORIES = [
    'Impression',
    'Illustrations et droits',
    'Expédition',
    'Emballages et fournitures',
    'Cartons d’envoi',
    'Site et abonnements',
    'Matériel',
    'Déplacements',
    'Frais bancaires',
    'Autres',
];

/**
 * Catégorie des achats de cartons d'envoi : avec un nombre de cartons, la dépense alimente le stock de cartons et
 * le coût moyen d'un carton, compté à chaque envoi Mondial Relay.
 */
export const SHIPPING_BOX_CATEGORY = 'Cartons d’envoi';

/** Moyens de paiement proposés dans les formulaires. */
export const PAYMENT_METHODS = ['Carte', 'Espèces', 'Virement', 'Chèque', 'PayPal', 'Autre'];

export type AccountingEntryKind = 'expense' | 'sale';

/** Saisie manuelle : dépense, tirage (dépense avec `quantity` exemplaires) ou vente hors Stripe. */
export interface AccountingEntry {
    id: number;
    kind: AccountingEntryKind;
    date: string;
    amount: number;
    category: string;
    /** Fournisseur d'une dépense, client d'une vente. */
    counterpart: string;
    paymentMethod: string;
    /** Livres vendus (vente), exemplaires imprimés (tirage) ou cartons achetés ; 0 pour une dépense ordinaire. */
    quantity: number;
    note: string;
    createdAt: string;
}

/** Tarif d'étiquette en vigueur à partir d'une date. */
export interface LabelTariff {
    from: string;
    amount: number;
}

export interface AccountingSettings {
    categories: string[];
    labelTariffs: LabelTariff[];
}

/** Commande Stripe, réduite à ce que la compta lit (`ShopOrder`). */
export interface AccountingOrder {
    id: string;
    createdAt: string;
    carrierType: 'relay' | 'pickup';
    quantity: number;
    amountTotal: number;
    customerName: string;
    status: string;
    trackingNumber: string;
    /** Dernier changement de statut (envoi, remise, annulation), ou `null`. */
    statusChangedAt: string | null;
}

/** Don du registre de stock (`kind = 'gift'`), quantité positive. */
export interface AccountingGift {
    createdAt: string;
    quantity: number;
    recipient: string;
}

/** Remboursement Stripe d'une commande, en centimes positifs. */
export interface StripeRefund {
    sessionId: string;
    date: string;
    amount: number;
}

/** Virement Stripe vers le compte bancaire (date d'arrivée prévue ou effective). */
export interface StripePayout {
    id: string;
    date: string;
    amount: number;
    /** `paid`, `pending`, `in_transit`, `canceled` ou `failed`. */
    status: string;
}

/** Ce que Stripe a réellement prélevé, remboursé et versé (`accounting-stripe.ts`). */
export interface StripeFacts {
    /** Frais réels par session Checkout (identifiant de la commande), remboursements compris. */
    fees: Record<string, number>;
    refunds: StripeRefund[];
    payouts: StripePayout[];
}

export interface AccountingSources {
    orders: AccountingOrder[];
    gifts: AccountingGift[];
    entries: AccountingEntry[];
    settings: AccountingSettings;
    /** Stock actuel (somme du registre) ; négatif = précommandes à servir. */
    stock: number;
    /** Faits lus chez Stripe ; absents, les frais sont estimés et les commandes annulées ignorées. */
    stripe?: StripeFacts | null;
}

export interface LedgerReceipt {
    key: string;
    date: string;
    source: 'stripe' | 'refund' | 'manual' | 'gift';
    /** Session Stripe, ou identifiant de la saisie. */
    reference: string;
    customer: string;
    books: number;
    amount: number;
    /** Frais Stripe (0 hors Stripe). */
    stripeFee: number;
    /** Frais estimés (`estimateStripeFee`) faute de les avoir lus chez Stripe. */
    feeIsEstimate: boolean;
    paymentMethod: string;
    note: string;
    /** Saisie supprimable (vente manuelle). */
    entryId: number | null;
}

export interface LedgerExpense {
    key: string;
    date: string;
    source: 'manual' | 'label';
    category: string;
    supplier: string;
    amount: number;
    paymentMethod: string;
    /** Exemplaires imprimés si la dépense est un tirage. */
    copies: number;
    /** Cartons achetés si la dépense est un achat de cartons d'envoi. */
    boxes: number;
    note: string;
    entryId: number | null;
    /** Étiquette prévue d'un colis pas encore envoyé : comptée pour anticiper, absente du registre des achats. */
    isEstimate: boolean;
}

export interface Ledger {
    receipts: LedgerReceipt[];
    expenses: LedgerExpense[];
    /** Coût moyen d'un exemplaire sur tous les tirages saisis, en centimes ; `null` sans tirage. */
    averageBookCost: number | null;
    printedCopies: number;
    printCost: number;
    /** Coût moyen d'un carton d'envoi sur tous les achats saisis, en centimes ; `null` sans achat. */
    averageBoxCost: number | null;
    boxesBought: number;
    /** Cartons pris par les envois Mondial Relay (un par étiquette, prévue ou actée). */
    boxesUsed: number;
}

export interface MonthTotals {
    /** `AAAA-MM`, ou libellé de la période pour la ligne de total. */
    month: string;
    booksSold: number;
    booksGiven: number;
    revenue: number;
    stripeFees: number;
    bookCost: number;
    labels: number;
    /** Cartons des envois Mondial Relay de la période, au coût moyen. */
    boxCost: number;
    otherExpenses: number;
    setAside: number;
    remaining: number;
}

export type PeriodKind = 'month' | 'quarter' | 'year';

export interface Period {
    kind: PeriodKind;
    /** Premier et dernier jour inclus (`AAAA-MM-JJ`). */
    from: string;
    to: string;
    /** Mois couverts (`AAAA-MM`). */
    months: string[];
    label: string;
}

const PARIS_DATE = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

const MONTH_NAMES = [
    'janvier',
    'février',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'août',
    'septembre',
    'octobre',
    'novembre',
    'décembre',
];

/**
 * Jour à Paris d'un instant ISO (une commande payée à 23 h 30 UTC le 31 décembre compte pour janvier).
 *
 * @param iso - Instant ISO 8601.
 * @returns La date `AAAA-MM-JJ`.
 */
export function toParisDate(iso: string): string {
    return PARIS_DATE.format(new Date(iso));
}

/**
 * Frais Stripe estimés d'un paiement par carte européenne standard (1,5 % + 0,25 €), quand Stripe n'a pas été lu.
 *
 * @param amount - Montant payé, en centimes.
 * @returns Les frais, en centimes.
 */
export function estimateStripeFee(amount: number): number {
    return amount > 0 ? Math.round(amount * 0.015) + 25 : 0;
}

/**
 * Tarif d'étiquette en vigueur à une date : le dernier dont la date de début la précède.
 *
 * @param tariffs - Tarifs, dans n'importe quel ordre.
 * @param date - Jour `AAAA-MM-JJ`.
 * @returns Le prix, en centimes ; `DEFAULT_LABEL_COST` si aucun tarif ne s'applique.
 */
export function labelCostAt(tariffs: LabelTariff[], date: string): number {
    let best: LabelTariff | null = null;
    for (const tariff of tariffs) {
        if (tariff.from <= date && (!best || tariff.from >= best.from)) best = tariff;
    }
    return best ? best.amount : DEFAULT_LABEL_COST;
}

/**
 * Livre des recettes et registre des achats, des plus récents aux plus anciens.
 *
 * POURQUOI une étiquette par commande Mondial Relay, même pas encore envoyée : le coût est connu dès la commande
 * (le client ne paie que 0,01 €). Elle reste prévue (`isEstimate`, à la date de la commande) tant que le colis n'a
 * pas de numéro de suivi, puis est actée à la date d'envoi. Une commande annulée sans numéro de suivi n'en coûte pas.
 *
 * POURQUOI une commande remboursée reste en recette, suivie du remboursement à sa date : c'est ainsi que le CA
 * encaissé se déclare, trimestre par trimestre, et Stripe garde ses frais. Sans lecture de Stripe, une commande
 * annulée est simplement ignorée.
 *
 * @param sources - Commandes, dons, saisies et réglages.
 * @returns Le livre, avec le coût moyen d'un exemplaire.
 */
export function buildLedger(sources: AccountingSources): Ledger {
    const receipts: LedgerReceipt[] = [];
    const expenses: LedgerExpense[] = [];

    const refundsBySession = new Map<string, StripeRefund[]>();
    for (const refund of sources.stripe?.refunds ?? []) {
        refundsBySession.set(refund.sessionId, [...(refundsBySession.get(refund.sessionId) ?? []), refund]);
    }

    for (const order of sources.orders) {
        const date = toParisDate(order.createdAt);
        const cancelled = order.status === 'cancelled';
        const refunds = refundsBySession.get(order.id) ?? [];
        const actualFee = sources.stripe?.fees[order.id];
        if (!cancelled || refunds.length > 0) {
            receipts.push({
                key: `stripe-${order.id}`,
                date,
                source: 'stripe',
                reference: order.id,
                customer: order.customerName,
                books: order.quantity,
                amount: order.amountTotal,
                stripeFee: actualFee ?? estimateStripeFee(order.amountTotal),
                feeIsEstimate: actualFee === undefined,
                paymentMethod: 'Carte (Stripe)',
                note: '',
                entryId: null,
            });
        }
        refunds.forEach((refund, index) => {
            receipts.push({
                key: `refund-${order.id}-${index}`,
                date: refund.date,
                source: 'refund',
                reference: order.id,
                customer: order.customerName,
                // POURQUOI au premier remboursement seulement : les livres reviennent une fois, même en deux virements.
                books: cancelled && index === 0 ? -order.quantity : 0,
                amount: -refund.amount,
                stripeFee: 0,
                feeIsEstimate: false,
                paymentMethod: 'Carte (Stripe)',
                note: 'Remboursement',
                entryId: null,
            });
        });
        if (order.carrierType === 'relay' && (!cancelled || order.trackingNumber)) {
            const isEstimate = !order.trackingNumber;
            const labelDate =
                order.status === 'shipped' && order.statusChangedAt ? toParisDate(order.statusChangedAt) : date;
            expenses.push({
                key: `label-${order.id}`,
                date: labelDate,
                source: 'label',
                category: 'Expédition',
                supplier: 'Mondial Relay',
                amount: labelCostAt(sources.settings.labelTariffs, labelDate),
                paymentMethod: 'Carte',
                copies: 0,
                boxes: 0,
                note: `Étiquette ${isEstimate ? 'prévue pour' : 'de'} la commande de ${order.customerName || 'client inconnu'}`,
                entryId: null,
                isEstimate,
            });
        }
    }

    sources.gifts.forEach((gift, index) => {
        receipts.push({
            key: `gift-${gift.createdAt}-${index}`,
            date: toParisDate(gift.createdAt),
            source: 'gift',
            reference: '',
            customer: gift.recipient,
            books: gift.quantity,
            amount: 0,
            stripeFee: 0,
            feeIsEstimate: false,
            paymentMethod: '',
            note: 'Don',
            entryId: null,
        });
    });

    let printedCopies = 0;
    let printCost = 0;
    let boxesBought = 0;
    let boxCost = 0;
    for (const entry of sources.entries) {
        if (entry.kind === 'sale') {
            receipts.push({
                key: `entry-${entry.id}`,
                date: entry.date,
                source: 'manual',
                reference: `V${entry.id}`,
                customer: entry.counterpart,
                books: entry.quantity,
                amount: entry.amount,
                stripeFee: 0,
                feeIsEstimate: false,
                paymentMethod: entry.paymentMethod,
                note: entry.note,
                entryId: entry.id,
            });
            continue;
        }
        const isBoxPurchase = entry.category === SHIPPING_BOX_CATEGORY && entry.quantity > 0;
        if (isBoxPurchase) {
            boxesBought += entry.quantity;
            boxCost += entry.amount;
        } else if (entry.quantity > 0) {
            printedCopies += entry.quantity;
            printCost += entry.amount;
        }
        expenses.push({
            key: `entry-${entry.id}`,
            date: entry.date,
            source: 'manual',
            category: entry.category,
            supplier: entry.counterpart,
            amount: entry.amount,
            paymentMethod: entry.paymentMethod,
            copies: isBoxPurchase ? 0 : entry.quantity,
            boxes: isBoxPurchase ? entry.quantity : 0,
            note: entry.note,
            entryId: entry.id,
            isEstimate: false,
        });
    }

    const byDateDesc = (a: { date: string; key: string }, b: { date: string; key: string }) =>
        b.date.localeCompare(a.date) || b.key.localeCompare(a.key);
    receipts.sort(byDateDesc);
    expenses.sort(byDateDesc);
    return {
        receipts,
        expenses,
        // shortcut: coût moyen pondéré de tous les tirages, sans suivre quel tirage chaque livre vendu vient ; passer
        // au premier entré, premier sorti si deux tirages ont des coûts très différents.
        averageBookCost: printedCopies > 0 ? Math.round(printCost / printedCopies) : null,
        printedCopies,
        printCost,
        averageBoxCost: boxesBought > 0 ? Math.round(boxCost / boxesBought) : null,
        boxesBought,
        boxesUsed: expenses.filter((row) => row.source === 'label').length,
    };
}

/**
 * Totaux d'un ensemble de lignes du livre.
 *
 * POURQUOI les tirages et les achats de cartons hors « autres dépenses » : ils entrent dans le coût des livres vendus
 * ou donnés et dans celui des envois, au coût moyen ; les compter aussi comme dépense les retirerait deux fois.
 *
 * @param label - Mois `AAAA-MM` ou libellé de la ligne.
 * @param receipts - Recettes de la période.
 * @param expenses - Dépenses de la période.
 * @param ledger - Coûts moyens d'un exemplaire et d'un carton.
 * @returns Les totaux.
 */
function totalsOf(
    label: string,
    receipts: LedgerReceipt[],
    expenses: LedgerExpense[],
    ledger: Pick<Ledger, 'averageBookCost' | 'averageBoxCost'>,
): MonthTotals {
    let booksSold = 0;
    let booksGiven = 0;
    let revenue = 0;
    let stripeFees = 0;
    for (const receipt of receipts) {
        if (receipt.source === 'gift') booksGiven += receipt.books;
        else booksSold += receipt.books;
        revenue += receipt.amount;
        stripeFees += receipt.stripeFee;
    }
    let labels = 0;
    let shipments = 0;
    let otherExpenses = 0;
    for (const expense of expenses) {
        if (expense.source === 'label') {
            labels += expense.amount;
            shipments += 1;
        } else if (expense.copies === 0 && expense.boxes === 0) otherExpenses += expense.amount;
    }
    const bookCost = (booksSold + booksGiven) * (ledger.averageBookCost ?? 0);
    const boxCost = shipments * (ledger.averageBoxCost ?? 0);
    const setAside = Math.round(revenue * MICRO_TOTAL_RATE);
    return {
        month: label,
        booksSold,
        booksGiven,
        revenue,
        stripeFees,
        bookCost,
        labels,
        boxCost,
        otherExpenses,
        setAside,
        remaining: revenue - stripeFees - bookCost - labels - boxCost - otherExpenses - setAside,
    };
}

/**
 * Totaux mois par mois d'une période, et leur somme.
 *
 * @param ledger - Livre complet.
 * @param period - Période affichée.
 * @returns Une ligne par mois et la ligne de total.
 */
export function summarizePeriod(ledger: Ledger, period: Period): { months: MonthTotals[]; total: MonthTotals } {
    const inPeriod = <T extends { date: string }>(rows: T[]) =>
        rows.filter((row) => row.date >= period.from && row.date <= period.to);
    const receipts = inPeriod(ledger.receipts);
    const expenses = inPeriod(ledger.expenses);
    const months = period.months.map((month) =>
        totalsOf(
            month,
            receipts.filter((row) => row.date.startsWith(month)),
            expenses.filter((row) => row.date.startsWith(month)),
            ledger,
        ),
    );
    return { months, total: totalsOf(period.label, receipts, expenses, ledger) };
}

/** Argent réellement entré et sorti sur une période, en centimes. */
export interface CashFlow {
    received: number;
    stripeFees: number;
    /** Dépenses du registre des achats à leur date de paiement, tirages et cartons compris. */
    spent: number;
    /** Part de `spent` payée à l'imprimeur pour les tirages. */
    printRuns: number;
    /** `received − stripeFees − spent`, avant URSSAF. */
    balance: number;
}

/**
 * Trésorerie d'une période : ce qui est entré et sorti du compte, sans répartir les tirages ni les cartons.
 *
 * POURQUOI à côté de `summarizePeriod` : le tableau mesure la rentabilité (coût des livres au fil des ventes) ;
 * l'auteur veut aussi savoir ce que le livre lui a coûté en argent, tirages comptés le jour où il les a payés.
 * Les étiquettes prévues (colis pas encore envoyé) n'en font pas partie.
 *
 * @param ledger - Livre complet.
 * @param period - Période affichée.
 * @returns L'encaissé, les frais Stripe, les dépenses payées (dont tirages) et le solde.
 */
export function cashFlowOf(ledger: Ledger, period: Pick<Period, 'from' | 'to'>): CashFlow {
    const inPeriod = (row: { date: string }) => row.date >= period.from && row.date <= period.to;
    let received = 0;
    let stripeFees = 0;
    for (const receipt of ledger.receipts.filter(inPeriod)) {
        received += receipt.amount;
        stripeFees += receipt.stripeFee;
    }
    let spent = 0;
    let printRuns = 0;
    for (const expense of ledger.expenses) {
        if (!inPeriod(expense) || expense.isEstimate) continue;
        spent += expense.amount;
        if (expense.copies > 0) printRuns += expense.amount;
    }
    return { received, stripeFees, spent, printRuns, balance: received - stripeFees - spent };
}

/**
 * Chiffre d'affaires encaissé d'une année civile (plafond micro, seuil de TVA).
 *
 * @param ledger - Livre complet.
 * @param year - Année.
 * @returns Le CA, en centimes.
 */
export function yearRevenue(ledger: Ledger, year: number): number {
    const prefix = `${year}-`;
    return ledger.receipts.reduce((sum, row) => (row.date.startsWith(prefix) ? sum + row.amount : sum), 0);
}

function lastDayOfMonth(year: number, month: number): string {
    const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Période (mois, trimestre ou année) qui contient un jour.
 *
 * @param kind - Granularité.
 * @param date - Jour `AAAA-MM-JJ` contenu dans la période.
 * @returns La période, ses bornes et ses mois.
 */
export function periodContaining(kind: PeriodKind, date: string): Period {
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    const firstMonth = kind === 'month' ? month : kind === 'quarter' ? Math.floor((month - 1) / 3) * 3 + 1 : 1;
    const count = kind === 'month' ? 1 : kind === 'quarter' ? 3 : 12;
    const months = Array.from(
        { length: count },
        (_, index) => `${year}-${String(firstMonth + index).padStart(2, '0')}`,
    );
    const label =
        kind === 'month'
            ? `${MONTH_NAMES[month - 1]} ${year}`
            : kind === 'quarter'
              ? `T${(firstMonth + 2) / 3} ${year}`
              : String(year);
    return { kind, from: `${months[0]}-01`, to: lastDayOfMonth(year, firstMonth + count - 1), months, label };
}

/**
 * Période voisine (précédente ou suivante).
 *
 * @param period - Période actuelle.
 * @param step - `-1` ou `1`.
 * @returns La période voisine, de même granularité.
 */
export function shiftPeriod(period: Period, step: -1 | 1): Period {
    const year = Number(period.from.slice(0, 4));
    const month = Number(period.from.slice(5, 7));
    const span = period.kind === 'month' ? 1 : period.kind === 'quarter' ? 3 : 12;
    const target = new Date(Date.UTC(year, month - 1 + step * span, 1));
    return periodContaining(period.kind, target.toISOString().slice(0, 10));
}

/**
 * Déclaration trimestrielle URSSAF du trimestre qui contient un jour : CA du trimestre, à déclarer avant le dernier
 * jour du mois qui suit (30 avril, 31 juillet, 31 octobre, 31 janvier).
 *
 * @param date - Jour `AAAA-MM-JJ` du trimestre.
 * @returns Le trimestre et sa date limite.
 */
export function quarterDeclaration(date: string): { quarter: Period; deadline: string } {
    const quarter = periodContaining('quarter', date);
    const endYear = Number(quarter.to.slice(0, 4));
    const endMonth = Number(quarter.to.slice(5, 7));
    const deadline = endMonth === 12 ? lastDayOfMonth(endYear + 1, 1) : lastDayOfMonth(endYear, endMonth + 1);
    return { quarter, deadline };
}

/**
 * Montant saisi en euros (« 12,50 », « 12.5 », « 1 200 ») converti en centimes.
 *
 * @param raw - Saisie.
 * @returns Les centimes, ou `null` si la saisie n'est pas un montant positif ou nul à deux décimales au plus.
 */
export function parseEuroInput(raw: string): number | null {
    const normalized = raw.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    return Math.round(Number(normalized) * 100);
}

/** Ce que rapporte un livre vendu par un mode de livraison, en centimes. */
export interface UnitProfit {
    /** Prix payé par l'acheteur, port compris. */
    price: number;
    stripeFee: number;
    setAside: number;
    bookCost: number;
    label: number;
    box: number;
    margin: number;
}

/**
 * Rentabilité d'un livre en remise en main propre et en Mondial Relay, et port qui ferait payer à l'acheteur
 * l'étiquette et le carton.
 *
 * POURQUOI diviser par (1 − 1,5 % − 13,4 %) : chaque euro de port ajouté paie aussi la part variable de Stripe et
 * les prélèvements URSSAF ; la part fixe de Stripe (0,25 €) est déjà payée par le livre.
 *
 * @param input.bookPrice - Prix du livre.
 * @param input.relayShippingPrice - Port Mondial Relay facturé aujourd'hui.
 * @param input.averageBookCost - Coût moyen d'un exemplaire (0 sans tirage saisi).
 * @param input.averageBoxCost - Coût moyen d'un carton (0 sans achat saisi).
 * @param input.labelCost - Prix actuel d'une étiquette.
 * @returns La marge par mode et le port qui couvrirait étiquette et carton.
 */
export function unitProfitability(input: {
    bookPrice: number;
    relayShippingPrice: number;
    averageBookCost: number;
    averageBoxCost: number;
    labelCost: number;
}): { pickup: UnitProfit; relay: UnitProfit; coveringShippingPrice: number } {
    const profit = (price: number, label: number, box: number): UnitProfit => {
        const stripeFee = estimateStripeFee(price);
        const setAside = Math.round(price * MICRO_TOTAL_RATE);
        const bookCost = input.averageBookCost;
        return {
            price,
            stripeFee,
            setAside,
            bookCost,
            label,
            box,
            margin: price - stripeFee - setAside - bookCost - label - box,
        };
    };
    return {
        pickup: profit(input.bookPrice, 0, 0),
        relay: profit(input.bookPrice + input.relayShippingPrice, input.labelCost, input.averageBoxCost),
        coveringShippingPrice: Math.ceil((input.labelCost + input.averageBoxCost) / (1 - 0.015 - MICRO_TOTAL_RATE)),
    };
}

/** Fenêtre du rythme de vente qui sert aux prévisions. */
export const FORECAST_WINDOW_DAYS = 90;

export interface AccountingForecast {
    /** Jours qui servent au rythme : `FORECAST_WINDOW_DAYS`, ou moins si la première vente est plus récente. */
    windowDays: number;
    /** Livres vendus par jour sur les `windowDays` derniers jours. */
    booksPerDay: number;
    /** CA encaissé par jour sur la même fenêtre, en centimes. */
    revenuePerDay: number;
    /** CA attendu à la fin du trimestre et de l'année en cours : déjà encaissé, plus le rythme jusqu'à la fin. */
    quarter: { label: string; revenue: number; setAside: number };
    year: { label: string; revenue: number; setAside: number };
    /** Jour estimé où le stock tombe à zéro ; `null` sans stock ou sans ventes récentes. */
    stockOutDate: string | null;
    /** Remboursement des tirages par les ventes ; `null` sans tirage saisi. */
    printRun: { cost: number; recovered: number; booksToGo: number | null } | null;
}

function addDays(date: string, days: number): string {
    return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function daysUntil(from: string, to: string): number {
    return Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));
}

/**
 * Prévisions au rythme des 90 derniers jours, ou depuis la première vente si elle est plus récente.
 *
 * POURQUOI depuis la première vente : diviser par 90 les ventes d'une boutique ouverte depuis deux semaines
 * sous-estimait le rythme d'autant (et repoussait la rupture de stock de plusieurs années).
 *
 * POURQUOI ce qui « rembourse » un tirage : le CA moins les frais Stripe, les étiquettes, les cartons et ce qu'il
 * faut mettre de côté. Les autres dépenses (site, matériel) ne sont pas imputées au livre.
 *
 * shortcut: rythme linéaire, sans saisonnalité (Noël) ; affiner avec l'année précédente quand il y en aura une.
 *
 * @param ledger - Livre complet.
 * @param today - Jour `AAAA-MM-JJ` (Paris).
 * @param stock - Stock actuel.
 * @returns Les projections.
 */
export function forecastAccounting(ledger: Ledger, today: string, stock: number): AccountingForecast {
    const firstSale = ledger.receipts.reduce<string | null>(
        (first, row) =>
            (row.source === 'stripe' || row.source === 'manual') && (!first || row.date < first) ? row.date : first,
        null,
    );
    const defaultStart = addDays(today, 1 - FORECAST_WINDOW_DAYS);
    const windowStart = firstSale && firstSale > defaultStart && firstSale <= today ? firstSale : defaultStart;
    const windowDays = daysUntil(windowStart, today) + 1;
    const recent = summarizePeriod(ledger, {
        kind: 'year',
        from: windowStart,
        to: today,
        months: [],
        label: '',
    }).total;
    const booksPerDay = recent.booksSold / windowDays;
    const revenuePerDay = recent.revenue / windowDays;
    const project = (period: Period) => {
        const sofar = summarizePeriod(ledger, { ...period, to: today }).total.revenue;
        const revenue = sofar + Math.round(revenuePerDay * daysUntil(today, period.to));
        return { label: period.label, revenue, setAside: Math.round(revenue * MICRO_TOTAL_RATE) };
    };

    let printRun: AccountingForecast['printRun'] = null;
    if (ledger.printCost > 0) {
        const allTime = summarizePeriod(ledger, {
            kind: 'year',
            from: '0000-01-01',
            to: '9999-12-31',
            months: [],
            label: '',
        }).total;
        const recovered = allTime.revenue - allTime.stripeFees - allTime.labels - allTime.boxCost - allTime.setAside;
        const netPerBook = allTime.booksSold > 0 ? recovered / allTime.booksSold : 0;
        const missing = ledger.printCost - recovered;
        printRun = {
            cost: ledger.printCost,
            recovered,
            booksToGo: missing <= 0 ? 0 : netPerBook > 0 ? Math.ceil(missing / netPerBook) : null,
        };
    }

    return {
        windowDays,
        booksPerDay,
        revenuePerDay,
        quarter: project(periodContaining('quarter', today)),
        year: project(periodContaining('year', today)),
        stockOutDate: stock > 0 && booksPerDay > 0 ? addDays(today, Math.ceil(stock / booksPerDay)) : null,
        printRun,
    };
}

/**
 * Les `count` derniers mois jusqu'à celui d'un jour, du plus ancien au plus récent.
 *
 * @param today - Jour `AAAA-MM-JJ`.
 * @param count - Nombre de mois.
 * @returns La période qui les couvre.
 */
export function lastMonths(today: string, count: number): Period {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const months = Array.from({ length: count }, (_, index) => {
        const date = new Date(Date.UTC(year, month - count + index, 1));
        return date.toISOString().slice(0, 7);
    });
    return {
        kind: 'year',
        from: `${months[0]}-01`,
        to: lastDayOfMonth(year, month),
        months,
        label: `${count} derniers mois`,
    };
}

/**
 * Dépenses d'une période par catégorie, la plus lourde en premier (étiquettes et tirages compris).
 *
 * @param expenses - Dépenses de la période.
 * @returns Les catégories et leur total, en centimes.
 */
export function expensesByCategory(expenses: LedgerExpense[]): { label: string; value: number }[] {
    const totals = new Map<string, number>();
    for (const expense of expenses) totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.amount);
    return [...totals].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function csvCell(value: string | number): string {
    const text = String(value);
    return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvAmount(cents: number): string {
    return (cents / 100).toFixed(2).replace('.', ',');
}

/** POURQUOI le BOM et le point-virgule : Excel en français ouvre ainsi le fichier sans assistant d'import. */
function toCsv(header: string[], rows: (string | number)[][]): string {
    return `\ufeff${[header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

const RECEIPT_NATURES: Record<LedgerReceipt['source'], string> = {
    stripe: 'Vente en ligne',
    refund: 'Remboursement',
    manual: 'Vente directe',
    gift: 'Don',
};

/**
 * Livre des recettes au format CSV (date, référence, client, nature, exemplaires, règlement, montant), du plus ancien
 * au plus récent. Les dons n'y figurent pas : rien n'est encaissé.
 *
 * @param receipts - Recettes de la période.
 * @returns Le fichier CSV.
 */
export function receiptsToCsv(receipts: LedgerReceipt[]): string {
    const rows = receipts
        .filter((row) => row.source !== 'gift')
        .slice()
        .reverse()
        .map((row) => [
            row.date,
            row.reference,
            row.customer,
            RECEIPT_NATURES[row.source],
            row.books,
            row.paymentMethod,
            csvAmount(row.amount),
        ]);
    return toCsv(['Date', 'Référence', 'Client', 'Nature', 'Exemplaires', 'Règlement', 'Montant (€)'], rows);
}

/**
 * Registre des achats au format CSV (date, fournisseur, catégorie, exemplaires, règlement, montant, note), du plus
 * ancien au plus récent.
 *
 * @param expenses - Dépenses de la période.
 * @returns Le fichier CSV.
 */
export function expensesToCsv(expenses: LedgerExpense[]): string {
    const rows = expenses
        .filter((row) => !row.isEstimate)
        .reverse()
        .map((row) => [
            row.date,
            row.supplier,
            row.category,
            row.copies || '',
            row.paymentMethod,
            csvAmount(row.amount),
            row.note,
        ]);
    return toCsv(['Date', 'Fournisseur', 'Catégorie', 'Exemplaires', 'Règlement', 'Montant (€)', 'Note'], rows);
}
