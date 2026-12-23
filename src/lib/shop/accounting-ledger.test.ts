import { describe, expect, it } from 'vitest';
import {
    buildLedger,
    estimateStripeFee,
    expensesByCategory,
    cashFlowOf,
    forecastAccounting,
    lastMonths,
    expensesToCsv,
    labelCostAt,
    parseEuroInput,
    periodContaining,
    quarterDeclaration,
    receiptsToCsv,
    shiftPeriod,
    summarizePeriod,
    toParisDate,
    unitProfitability,
    yearRevenue,
    type AccountingEntry,
    type AccountingOrder,
    type AccountingSources,
} from './accounting-ledger';

function order(overrides: Partial<AccountingOrder> = {}): AccountingOrder {
    return {
        id: 'cs_live_1',
        createdAt: '2026-11-10T10:00:00Z',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 3901,
        customerName: 'Camille',
        status: 'shipped',
        trackingNumber: '123',
        statusChangedAt: null,
        ...overrides,
    };
}

function entry(overrides: Partial<AccountingEntry> = {}): AccountingEntry {
    return {
        id: 1,
        kind: 'expense',
        date: '2026-11-05',
        amount: 2390,
        category: 'Emballages et fournitures',
        counterpart: 'Papeterie',
        paymentMethod: 'Carte',
        quantity: 0,
        note: '',
        createdAt: '2026-11-05T10:00:00Z',
        ...overrides,
    };
}

function sources(overrides: Partial<AccountingSources> = {}): AccountingSources {
    return {
        orders: [],
        gifts: [],
        entries: [],
        settings: { categories: ['Autres'], labelTariffs: [{ from: '2000-01-01', amount: 451 }] },
        stock: 0,
        ...overrides,
    };
}

describe('outils', () => {
    it('date les commandes à l’heure de Paris', () => {
        expect(toParisDate('2026-12-31T23:30:00Z')).toBe('2027-01-01');
        expect(toParisDate('2026-07-01T21:59:00Z')).toBe('2026-07-01');
    });

    it('estime les frais Stripe des cartes européennes', () => {
        expect(estimateStripeFee(3901)).toBe(84);
        expect(estimateStripeFee(0)).toBe(0);
    });

    it('prend le tarif d’étiquette en vigueur à la date', () => {
        const tariffs = [
            { from: '2027-01-01', amount: 499 },
            { from: '2000-01-01', amount: 451 },
        ];
        expect(labelCostAt(tariffs, '2026-12-31')).toBe(451);
        expect(labelCostAt(tariffs, '2027-01-01')).toBe(499);
        expect(labelCostAt([], '2027-01-01')).toBe(451);
    });

    it('lit un montant en euros', () => {
        expect(parseEuroInput('39')).toBe(3900);
        expect(parseEuroInput('12,5')).toBe(1250);
        expect(parseEuroInput('1 250,00 €')).toBe(125000);
        expect(parseEuroInput('4.51')).toBe(451);
        expect(parseEuroInput('0')).toBe(0);
        expect(parseEuroInput('-3')).toBeNull();
        expect(parseEuroInput('1,234')).toBeNull();
        expect(parseEuroInput('abc')).toBeNull();
    });

    it('découpe les périodes et leurs voisines', () => {
        const quarter = periodContaining('quarter', '2026-12-18');
        expect(quarter).toMatchObject({ from: '2026-10-01', to: '2026-12-31', label: 'T4 2026' });
        expect(quarter.months).toEqual(['2026-10', '2026-11', '2026-12']);
        expect(shiftPeriod(quarter, 1)).toMatchObject({ from: '2027-01-01', to: '2027-03-31', label: 'T1 2027' });
        expect(periodContaining('month', '2028-02-10')).toMatchObject({ to: '2028-02-29', label: 'février 2028' });
        expect(shiftPeriod(periodContaining('month', '2026-01-15'), -1).label).toBe('décembre 2025');
        expect(periodContaining('year', '2026-05-01')).toMatchObject({ from: '2026-01-01', to: '2026-12-31' });
    });

    it('donne la date limite de la déclaration trimestrielle', () => {
        expect(quarterDeclaration('2026-12-18').deadline).toBe('2027-01-31');
        expect(quarterDeclaration('2026-02-01').deadline).toBe('2026-04-30');
        expect(quarterDeclaration('2026-05-01').deadline).toBe('2026-07-31');
        expect(quarterDeclaration('2026-09-30').deadline).toBe('2026-10-31');
    });
});

describe('livre et synthèse', () => {
    const ledger = buildLedger(
        sources({
            orders: [
                order(),
                order({
                    id: 'cs_live_2',
                    carrierType: 'pickup',
                    amountTotal: 3900,
                    trackingNumber: '',
                    customerName: 'Léa',
                }),
                order({ id: 'cs_live_3', status: 'cancelled', trackingNumber: '' }),
                order({
                    id: 'cs_live_4',
                    status: 'cancelled',
                    trackingNumber: '999',
                    createdAt: '2026-12-02T10:00:00Z',
                }),
            ],
            gifts: [{ createdAt: '2026-12-01T10:00:00Z', quantity: 2, recipient: 'Ness' }],
            entries: [
                entry(),
                entry({ id: 2, date: '2026-10-01', amount: 142000, category: 'Impression', quantity: 100 }),
                entry({
                    id: 3,
                    kind: 'sale',
                    date: '2026-12-10',
                    amount: 3900,
                    quantity: 1,
                    paymentMethod: 'Espèces',
                    category: '',
                }),
            ],
        }),
    );

    it('réunit ventes, dons, étiquettes et saisies', () => {
        expect(ledger.receipts.map((row) => row.source)).toEqual(['manual', 'gift', 'stripe', 'stripe']);
        // Étiquette de la commande annulée après envoi, pas de celle annulée avant.
        expect(ledger.expenses.filter((row) => row.source === 'label').map((row) => row.key)).toEqual([
            'label-cs_live_4',
            'label-cs_live_1',
        ]);
        expect(ledger.averageBookCost).toBe(1420);
        expect(ledger.printedCopies).toBe(100);
    });

    it('calcule le trimestre mois par mois', () => {
        const { months, total } = summarizePeriod(ledger, periodContaining('quarter', '2026-11-01'));
        expect(months.map((row) => row.month)).toEqual(['2026-10', '2026-11', '2026-12']);
        expect(total).toMatchObject({
            booksSold: 3,
            booksGiven: 2,
            revenue: 3901 + 3900 + 3900,
            stripeFees: 84 + 84,
            bookCost: 5 * 1420,
            labels: 451 * 2,
            otherExpenses: 2390,
            setAside: Math.round(11701 * 0.134),
        });
        expect(total.remaining).toBe(
            total.revenue - total.stripeFees - total.bookCost - total.labels - total.otherExpenses - total.setAside,
        );
        expect(months[0].otherExpenses).toBe(0);
        expect(yearRevenue(ledger, 2026)).toBe(11701);
        expect(yearRevenue(ledger, 2027)).toBe(0);
    });

    it('exporte le livre des recettes sans les dons, et le registre des achats', () => {
        const receipts = receiptsToCsv(ledger.receipts);
        expect(receipts.startsWith('\ufeffDate;Référence;Client')).toBe(true);
        expect(receipts).not.toContain('Ness');
        expect(receipts.split('\r\n')[1]).toBe('2026-11-10;cs_live_1;Camille;Vente en ligne;1;Carte (Stripe);39,01');
        const expenses = expensesToCsv([{ ...ledger.expenses[0], note: 'Colis "fragile"; urgent' }]);
        expect(expenses).toContain('"Colis ""fragile""; urgent"');
    });
});

describe('étiquettes Mondial Relay', () => {
    it('prévoit l’étiquette d’un colis non envoyé, puis l’acte à la date d’envoi', () => {
        const ledger = buildLedger(
            sources({
                orders: [
                    order({ id: 'cs_live_1', status: 'to_ship', trackingNumber: '' }),
                    order({ id: 'cs_live_2', trackingNumber: 'MR1', statusChangedAt: '2026-11-14T09:00:00Z' }),
                ],
            }),
        );
        const labels = Object.fromEntries(ledger.expenses.map((row) => [row.key, row]));
        expect(labels['label-cs_live_1']).toMatchObject({ date: '2026-11-10', isEstimate: true, amount: 451 });
        expect(labels['label-cs_live_2']).toMatchObject({ date: '2026-11-14', isEstimate: false });
        expect(summarizePeriod(ledger, periodContaining('month', '2026-11-01')).total.labels).toBe(902);
        const csv = expensesToCsv(ledger.expenses);
        expect(csv).toContain('2026-11-14;Mondial Relay');
        expect(csv).not.toContain('2026-11-10');
    });
});

describe('rentabilité d’un livre', () => {
    it('compare main propre et Mondial Relay et calcule le port qui couvre étiquette et carton', () => {
        const result = unitProfitability({
            bookPrice: 3900,
            relayShippingPrice: 1,
            averageBookCost: 1420,
            averageBoxCost: 120,
            labelCost: 451,
        });
        expect(result.pickup).toEqual({
            price: 3900,
            stripeFee: 84,
            setAside: 523,
            bookCost: 1420,
            label: 0,
            box: 0,
            margin: 1873,
        });
        expect(result.relay.margin).toBe(3901 - 84 - 523 - 1420 - 451 - 120);
        expect(result.coveringShippingPrice).toBe(671);
    });
});

describe('cartons d’envoi', () => {
    it('compte un carton par envoi Mondial Relay au coût moyen des achats', () => {
        const ledger = buildLedger(
            sources({
                orders: [
                    order({ id: 'cs_live_1', status: 'to_ship', trackingNumber: '' }),
                    order({ id: 'cs_live_2' }),
                    order({ id: 'cs_live_3', carrierType: 'pickup', trackingNumber: '' }),
                    order({ id: 'cs_live_4', status: 'cancelled', trackingNumber: '' }),
                ],
                entries: [
                    entry({ id: 1, category: 'Cartons d’envoi', amount: 1000, quantity: 10 }),
                    entry({ id: 2, category: 'Cartons d’envoi', amount: 2000, quantity: 10 }),
                    entry({ id: 3, category: 'Cartons d’envoi', amount: 500, quantity: 0 }),
                ],
            }),
        );
        expect(ledger).toMatchObject({ averageBoxCost: 150, boxesBought: 20, boxesUsed: 2, printedCopies: 0 });
        const november = summarizePeriod(ledger, periodContaining('month', '2026-11-01')).total;
        expect(november).toMatchObject({ boxCost: 300, otherExpenses: 500, bookCost: 0 });
        expect(november.remaining).toBe(november.revenue - november.stripeFees - 902 - 300 - 500 - november.setAside);
        expect(ledger.expenses.find((row) => row.key === 'entry-1')).toMatchObject({ boxes: 10, copies: 0 });
    });
});

describe('faits lus chez Stripe', () => {
    it('remplace les frais estimés par les frais réels', () => {
        const ledger = buildLedger(
            sources({
                orders: [order(), order({ id: 'cs_live_2' })],
                stripe: { fees: { cs_live_1: 84 }, refunds: [], payouts: [] },
            }),
        );
        const byId = Object.fromEntries(ledger.receipts.map((row) => [row.reference, row]));
        expect(byId.cs_live_1).toMatchObject({ stripeFee: 84, feeIsEstimate: false });
        expect(byId.cs_live_2).toMatchObject({ stripeFee: estimateStripeFee(3901), feeIsEstimate: true });
    });

    it('garde une commande remboursée en recette et retire le remboursement à sa date', () => {
        const ledger = buildLedger(
            sources({
                orders: [order({ status: 'cancelled', trackingNumber: '' }), order({ id: 'cs_live_2' })],
                stripe: {
                    fees: { cs_live_1: 84 },
                    refunds: [
                        { sessionId: 'cs_live_1', date: '2027-01-05', amount: 2000 },
                        { sessionId: 'cs_live_1', date: '2027-01-06', amount: 1901 },
                        { sessionId: 'cs_live_2', date: '2026-11-20', amount: 500 },
                    ],
                    payouts: [],
                },
            }),
        );
        const november = summarizePeriod(ledger, periodContaining('month', '2026-11-01')).total;
        expect(november).toMatchObject({ revenue: 3901 * 2 - 500, booksSold: 2 });
        const january = summarizePeriod(ledger, periodContaining('month', '2027-01-01')).total;
        expect(january).toMatchObject({ revenue: -3901, booksSold: -1, stripeFees: 0 });
        expect(ledger.expenses.filter((row) => row.source === 'label')).toHaveLength(1);
        expect(receiptsToCsv(ledger.receipts)).toContain(
            '2027-01-05;cs_live_1;Camille;Remboursement;-1;Carte (Stripe);-20,00',
        );
    });

    it('ignore une commande annulée sans remboursement', () => {
        const ledger = buildLedger(
            sources({
                orders: [order({ status: 'cancelled', trackingNumber: '' })],
                stripe: { fees: {}, refunds: [], payouts: [] },
            }),
        );
        expect(ledger.receipts).toEqual([]);
    });
});

describe('trésorerie', () => {
    it('compte les tirages et les cartons le jour où ils sont payés, sans les étiquettes prévues', () => {
        const ledger = buildLedger(
            sources({
                orders: [
                    order({
                        id: 'cs_a',
                        createdAt: '2026-12-05T10:00:00Z',
                        status: 'to_ship',
                        trackingNumber: '',
                    }),
                ],
                entries: [
                    entry({ id: 1, date: '2026-12-01', amount: 42292, category: 'Impression', quantity: 25 }),
                    entry({ id: 2, date: '2026-12-02', amount: 2275, category: 'Cartons d’envoi', quantity: 20 }),
                    entry({ id: 3, date: '2026-11-18', amount: 7434, category: 'Autres', quantity: 0 }),
                ],
            }),
        );
        const [receipt] = ledger.receipts;
        const flow = cashFlowOf(ledger, { from: '2026-12-01', to: '2026-12-31' });
        expect(flow).toEqual({
            received: receipt.amount,
            stripeFees: receipt.stripeFee,
            spent: 42292 + 2275,
            printRuns: 42292,
            balance: receipt.amount - receipt.stripeFee - 42292 - 2275,
        });
    });
});

describe('statistiques et prévisions', () => {
    const ledger = buildLedger(
        sources({
            orders: [
                // 9 livres sur les 90 derniers jours : 0,1 livre et 3,90 € par jour.
                order({ createdAt: '2026-10-01T10:00:00Z', quantity: 4, amountTotal: 15600, carrierType: 'pickup' }),
                order({
                    id: 'cs_2',
                    createdAt: '2026-12-01T10:00:00Z',
                    quantity: 5,
                    amountTotal: 19500,
                    carrierType: 'pickup',
                }),
                order({
                    id: 'cs_old',
                    createdAt: '2026-01-15T10:00:00Z',
                    quantity: 1,
                    amountTotal: 3900,
                    carrierType: 'pickup',
                }),
            ],
            entries: [entry({ id: 9, date: '2026-01-01', amount: 100000, category: 'Impression', quantity: 100 })],
        }),
    );

    it('projette le trimestre et l’année au rythme des 90 derniers jours', () => {
        const forecast = forecastAccounting(ledger, '2026-12-18', 20);
        expect(forecast.booksPerDay).toBeCloseTo(0.1);
        expect(forecast.revenuePerDay).toBeCloseTo(390);
        expect(forecast.quarter).toMatchObject({ label: 'T4 2026', revenue: 35100 + Math.round(390 * 13) });
        expect(forecast.year.revenue).toBe(39000 + Math.round(390 * 13));
        expect(forecast.stockOutDate).toBe('2027-07-06');
        expect(forecastAccounting(ledger, '2026-12-18', 0).stockOutDate).toBeNull();
    });

    it('prend le rythme depuis la première vente quand la boutique a moins de 90 jours', () => {
        const young = buildLedger(
            sources({
                orders: [
                    order({
                        createdAt: '2026-12-09T10:00:00Z',
                        quantity: 3,
                        amountTotal: 11700,
                        carrierType: 'pickup',
                    }),
                ],
            }),
        );
        const forecast = forecastAccounting(young, '2026-12-18', 30);
        expect(forecast.windowDays).toBe(10);
        expect(forecast.booksPerDay).toBeCloseTo(0.3);
        expect(forecast.stockOutDate).toBe('2027-03-28');
    });

    it('dit combien de livres il reste à vendre pour rembourser le tirage', () => {
        const { printRun } = forecastAccounting(ledger, '2026-12-18', 20);
        const recovered =
            39000 -
            3 * 25 -
            Math.round(15600 * 0.015) -
            Math.round(19500 * 0.015) -
            Math.round(3900 * 0.015) -
            Math.round(39000 * 0.134);
        expect(printRun).toMatchObject({ cost: 100000, recovered });
        expect(printRun?.booksToGo).toBe(Math.ceil((100000 - recovered) / (recovered / 10)));
        expect(forecastAccounting(buildLedger(sources()), '2026-12-18', 0).printRun).toBeNull();
    });

    it('liste les 12 derniers mois et les dépenses par catégorie', () => {
        const period = lastMonths('2026-03-10', 12);
        expect(period.months[0]).toBe('2025-04');
        expect(period.months.at(-1)).toBe('2026-03');
        expect(period.to).toBe('2026-03-31');
        expect(
            expensesByCategory([
                { ...ledger.expenses[0], category: 'A', amount: 5 },
                { ...ledger.expenses[0], category: 'B', amount: 7 },
                { ...ledger.expenses[0], category: 'A', amount: 4 },
            ]),
        ).toEqual([
            { label: 'A', value: 9 },
            { label: 'B', value: 7 },
        ]);
    });
});
