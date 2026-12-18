/**
 * Compta de la boutique : saisies manuelles et réglages, dans Turso.
 *
 * Responsabilité : tenir la table `shop_accounting_entries` (dépenses, tirages, ventes hors Stripe, par `mode`) et
 * `shop_accounting_settings` (catégories de dépenses, tarifs des étiquettes Mondial Relay), et réunir tout ce que la
 * page `/admin/boutique/compta` calcule (`buildLedger` d'`accounting-ledger.ts`).
 *
 * POURQUOI des réglages sans `mode` : les catégories et le prix des étiquettes décrivent l'activité de l'auteur, pas
 * un jeu de données ; les ventes de test les partagent.
 *
 * WARNING: les saisies du mode `live` forment le registre des achats et une partie du livre des recettes que l'auteur
 * remet à l'administration. Une suppression est définitive.
 */
import {
    DEFAULT_EXPENSE_CATEGORIES,
    DEFAULT_LABEL_COST,
    type AccountingEntry,
    type AccountingEntryKind,
    type AccountingSettings,
    type AccountingSources,
    type LabelTariff,
} from './accounting-ledger';
import { getStockLevel, listAccountingSources } from './inventory';
import { resolveShopDatabase, type ShopDatabase } from './shop-database';
import type { ShopMode } from './shop-mode';

const ENTRIES = 'shop_accounting_entries';
const SETTINGS = 'shop_accounting_settings';
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const LIMITS = { category: 60, counterpart: 120, paymentMethod: 30, note: 300, categories: 40 } as const;
/** 100 000 € : au-delà, c'est une faute de frappe. */
const MAX_AMOUNT = 100_000_00;
const MAX_QUANTITY = 10_000;

const preparedDatabases = new WeakSet<ShopDatabase>();

async function requireDatabase(database?: ShopDatabase): Promise<ShopDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    if (!preparedDatabases.has(target)) {
        await target.execute(
            `CREATE TABLE IF NOT EXISTS ${ENTRIES} (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mode TEXT NOT NULL,
                kind TEXT NOT NULL,
                date TEXT NOT NULL,
                amount INTEGER NOT NULL,
                category TEXT NOT NULL DEFAULT '',
                counterpart TEXT NOT NULL DEFAULT '',
                payment_method TEXT NOT NULL DEFAULT '',
                quantity INTEGER NOT NULL DEFAULT 0,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            )`,
        );
        await target.execute(`CREATE INDEX IF NOT EXISTS ${ENTRIES}_mode_date ON ${ENTRIES} (mode, date)`);
        await target.execute(
            `CREATE TABLE IF NOT EXISTS ${SETTINGS} (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
        );
        preparedDatabases.add(target);
    }
    return target;
}

function cleanText(value: unknown, maxLength: number): string {
    if (typeof value !== 'string') return '';
    return Array.from(value, (character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127 ? ' ' : character;
    })
        .join('')
        .trim()
        .slice(0, maxLength);
}

function isValidDate(value: unknown): value is string {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
    return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function rowToEntry(row: Record<string, unknown>): AccountingEntry {
    return {
        id: Number(row.id),
        kind: String(row.kind) === 'sale' ? 'sale' : 'expense',
        date: String(row.date),
        amount: Number(row.amount),
        category: String(row.category ?? ''),
        counterpart: String(row.counterpart ?? ''),
        paymentMethod: String(row.payment_method ?? ''),
        quantity: Number(row.quantity ?? 0),
        note: String(row.note ?? ''),
        createdAt: String(row.created_at),
    };
}

/** Saisie à valider, telle que reçue de l'admin. */
export interface AccountingEntryInput {
    kind: unknown;
    date: unknown;
    amount: unknown;
    category?: unknown;
    counterpart?: unknown;
    paymentMethod?: unknown;
    quantity?: unknown;
    note?: unknown;
}

function validateEntry(input: AccountingEntryInput) {
    if (input.kind !== 'expense' && input.kind !== 'sale') throw new Error('Type de saisie inconnu');
    const kind: AccountingEntryKind = input.kind;
    if (!isValidDate(input.date)) throw new Error('Date invalide');
    const amount = Number(input.amount);
    if (!Number.isInteger(amount) || amount < 0 || amount > MAX_AMOUNT || (kind === 'expense' && amount === 0)) {
        throw new Error('Montant invalide');
    }
    const quantity = input.quantity === undefined || input.quantity === '' ? 0 : Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY)
        throw new Error('Nombre d’exemplaires invalide');
    if (kind === 'sale' && quantity === 0) throw new Error('Nombre d’exemplaires invalide');
    const category = kind === 'expense' ? cleanText(input.category, LIMITS.category) : '';
    if (kind === 'expense' && !category) throw new Error('Indiquez une catégorie');
    return {
        kind,
        date: input.date,
        amount,
        category,
        counterpart: cleanText(input.counterpart, LIMITS.counterpart),
        paymentMethod: cleanText(input.paymentMethod, LIMITS.paymentMethod),
        quantity,
        note: cleanText(input.note, LIMITS.note),
    };
}

/**
 * Valide puis enregistre une dépense, un tirage ou une vente hors Stripe.
 *
 * @param mode - Jeu de données.
 * @param input - Saisie : `kind` `expense` ou `sale`, `date` `AAAA-MM-JJ`, `amount` en centimes (positif pour une
 *   dépense, positif ou nul pour une vente), `quantity` exemplaires (livres vendus, ou imprimés pour un tirage).
 * @param now - Instant de la saisie.
 * @param database - Base (par défaut, Turso).
 * @returns La saisie enregistrée.
 * @throws Error si la saisie est invalide (message destiné à l'admin).
 */
export async function addAccountingEntry(
    mode: ShopMode,
    input: AccountingEntryInput,
    now: Date,
    database?: ShopDatabase,
): Promise<AccountingEntry> {
    const entry = validateEntry(input);
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `INSERT INTO ${ENTRIES} (mode, kind, date, amount, category, counterpart, payment_method, quantity, note, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        args: [
            mode,
            entry.kind,
            entry.date,
            entry.amount,
            entry.category,
            entry.counterpart,
            entry.paymentMethod,
            entry.quantity,
            entry.note,
            now.toISOString(),
        ],
    });
    return rowToEntry(result.rows[0]);
}

/**
 * Valide puis remplace une saisie existante (mêmes règles qu'`addAccountingEntry`).
 *
 * @param mode - Jeu de données (une saisie d'un autre mode n'est jamais touchée).
 * @param id - Identifiant de la saisie.
 * @param input - Nouvelle saisie complète.
 * @param database - Base (par défaut, Turso).
 * @returns La saisie modifiée, ou `null` si elle n'existe pas.
 * @throws Error si la saisie est invalide (message destiné à l'admin).
 */
export async function updateAccountingEntry(
    mode: ShopMode,
    id: number,
    input: AccountingEntryInput,
    database?: ShopDatabase,
): Promise<AccountingEntry | null> {
    const entry = validateEntry(input);
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `UPDATE ${ENTRIES} SET kind = ?, date = ?, amount = ?, category = ?, counterpart = ?, payment_method = ?,
                quantity = ?, note = ? WHERE id = ? AND mode = ? RETURNING *`,
        args: [
            entry.kind,
            entry.date,
            entry.amount,
            entry.category,
            entry.counterpart,
            entry.paymentMethod,
            entry.quantity,
            entry.note,
            id,
            mode,
        ],
    });
    return result.rows[0] ? rowToEntry(result.rows[0]) : null;
}

/**
 * Supprime une saisie.
 *
 * @param mode - Jeu de données (une saisie d'un autre mode n'est jamais touchée).
 * @param id - Identifiant de la saisie.
 * @param database - Base (par défaut, Turso).
 * @returns `true` si une saisie a été supprimée.
 */
export async function deleteAccountingEntry(mode: ShopMode, id: number, database?: ShopDatabase): Promise<boolean> {
    const target = await requireDatabase(database);
    const result = await target.execute({ sql: `DELETE FROM ${ENTRIES} WHERE id = ? AND mode = ?`, args: [id, mode] });
    return Number(result.rowsAffected ?? 0) > 0;
}

async function readSetting<T>(target: ShopDatabase, key: string, fallback: T): Promise<T> {
    const result = await target.execute({ sql: `SELECT value FROM ${SETTINGS} WHERE key = ?`, args: [key] });
    const raw = result.rows[0]?.value;
    if (raw == null) return fallback;
    try {
        return JSON.parse(String(raw)) as T;
    } catch {
        return fallback;
    }
}

/**
 * Réglages de la compta, ou ceux par défaut tant qu'ils n'ont jamais été enregistrés.
 *
 * @param database - Base (par défaut, Turso).
 * @returns Les catégories et les tarifs d'étiquettes.
 */
export async function getAccountingSettings(database?: ShopDatabase): Promise<AccountingSettings> {
    const target = await requireDatabase(database);
    const [categories, labelTariffs] = await Promise.all([
        readSetting(target, 'categories', DEFAULT_EXPENSE_CATEGORIES),
        readSetting<LabelTariff[]>(target, 'label_tariffs', [{ from: '2000-01-01', amount: DEFAULT_LABEL_COST }]),
    ]);
    return { categories, labelTariffs };
}

/**
 * Valide puis enregistre les réglages.
 *
 * @param input.categories - Catégories de dépenses (au moins une, sans doublon).
 * @param input.labelTariffs - Tarifs d'étiquettes `{ from: 'AAAA-MM-JJ', amount: centimes }` (au moins un).
 * @param now - Instant de l'enregistrement.
 * @param database - Base (par défaut, Turso).
 * @returns Les réglages enregistrés.
 * @throws Error si un réglage est invalide.
 */
export async function saveAccountingSettings(
    input: { categories: unknown; labelTariffs: unknown },
    now: Date,
    database?: ShopDatabase,
): Promise<AccountingSettings> {
    if (!Array.isArray(input.categories) || !Array.isArray(input.labelTariffs)) throw new Error('Réglages invalides');
    const categories = [...new Set(input.categories.map((value) => cleanText(value, LIMITS.category)).filter(Boolean))];
    if (categories.length === 0 || categories.length > LIMITS.categories) throw new Error('Catégories invalides');
    const labelTariffs = input.labelTariffs.map((raw) => {
        const tariff = raw as Partial<LabelTariff> | null;
        const amount = Number(tariff?.amount);
        if (!tariff || !isValidDate(tariff.from) || !Number.isInteger(amount) || amount < 0 || amount > 100_00) {
            throw new Error('Tarif d’étiquette invalide');
        }
        return { from: tariff.from, amount };
    });
    if (labelTariffs.length === 0 || labelTariffs.length > 50) throw new Error('Tarif d’étiquette invalide');
    labelTariffs.sort((a, b) => a.from.localeCompare(b.from));

    const target = await requireDatabase(database);
    const updatedAt = now.toISOString();
    for (const [key, value] of [
        ['categories', categories],
        ['label_tariffs', labelTariffs],
    ] as const) {
        await target.execute({
            sql: `INSERT INTO ${SETTINGS} (key, value, updated_at) VALUES (?, ?, ?)
                  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            args: [key, JSON.stringify(value), updatedAt],
        });
    }
    return { categories, labelTariffs };
}

/**
 * Tout ce que la page de compta calcule : commandes, dons, saisies et réglages d'un jeu de données.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Les sources du livre (`buildLedger`) et le stock actuel (prévisions).
 */
export async function loadAccountingSources(mode: ShopMode, database?: ShopDatabase): Promise<AccountingSources> {
    const target = await requireDatabase(database);
    // POURQUOI d'abord seul : sur une base neuve, deux appels simultanés d'`inventory.ts` y créeraient deux fois ses tables.
    const shop = await listAccountingSources(mode, target);
    const [entries, settings, stock] = await Promise.all([
        target.execute({ sql: `SELECT * FROM ${ENTRIES} WHERE mode = ? ORDER BY date, id`, args: [mode] }),
        getAccountingSettings(target),
        getStockLevel(mode, target),
    ]);
    return {
        orders: shop.orders.map((order) => ({
            id: order.id,
            createdAt: order.createdAt,
            carrierType: order.carrierType,
            quantity: order.quantity,
            amountTotal: order.amountTotal,
            customerName: order.customerName,
            status: order.status,
            trackingNumber: order.trackingNumber,
            statusChangedAt: order.statusChangedAt,
        })),
        gifts: shop.gifts,
        entries: Array.from(entries.rows, rowToEntry),
        settings,
        stock,
    };
}
