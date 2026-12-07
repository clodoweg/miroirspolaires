/**
 * Demandes de rétractation envoyées depuis `/boutique/retractation` (fonction de rétractation en ligne, directive
 * (UE) 2023/2673, article 11 bis de la directive 2011/83/UE).
 *
 * Responsabilité : ranger chaque demande dans Turso (table `shop_withdrawals`, créée au premier usage), limiter le
 * débit, et rattacher la demande à la commande de la même adresse e-mail quand elle existe
 * (`markOrderWithdrawalRequested`, badge de `/admin/boutique/commandes`).
 *
 * POURQUOI toute demande est gardée, même sans commande retrouvée : la déclaration de rétractation vaut par
 * elle-même (adresse différente, commande passée sous un autre nom) ; l'auteur la traite alors à la main.
 *
 * WARNING: données personnelles. Nom, e-mail, date et motif sont conservés comme les données de commande (garanties
 * légales, comptabilité, voir l'article 7 des CGV) ; l'adresse IP n'est jamais stockée, seulement son empreinte.
 */

import type { ValidatedWithdrawalInput } from './checkout-validation';
import { listOrders, markOrderWithdrawalRequested, type ShopMode, type ShopOrder } from './inventory';
import { resolveShopDatabase, type ShopDatabase } from './shop-database';

export interface Withdrawal {
    id: string;
    /** Référence lisible donnée à l'acheteur (`RT-XXXXXXXX`). */
    reference: string;
    mode: ShopMode;
    createdAt: string;
    name: string;
    email: string;
    orderDate: string | null;
    reason: string;
    /** Commande rattachée, ou `null` si aucune commande de cette adresse n'a été retrouvée. */
    orderId: string | null;
}

export interface NewWithdrawal extends ValidatedWithdrawalInput {
    /** Mode du site qui reçoit la demande (`getShopMode()`). */
    mode: ShopMode;
    /** Empreinte de l'adresse IP (jamais l'adresse elle-même), pour limiter le débit. */
    clientHash: string;
}

/** Plafonds de demandes : par e-mail sur 24 h, par client (IP) sur une heure. */
export const WITHDRAWAL_LIMITS = { perEmailPerDay: 3, perClientPerHour: 5 } as const;
/**
 * Ancienneté maximale d'une commande rattachable.
 *
 * POURQUOI 120 jours : livraison jusqu'à 30 jours, 14 jours de rétractation après réception, et une précommande peut
 * précéder la livraison de plusieurs semaines. Au-delà, la demande reste enregistrée mais n'est rattachée à rien.
 */
export const WITHDRAWAL_ORDER_WINDOW_DAYS = 120;

const TABLE = 'shop_withdrawals';
const DAY_MS = 24 * 60 * 60 * 1000;
const preparedDatabases = new WeakSet<ShopDatabase>();

async function ensureTable(database: ShopDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (
            id TEXT PRIMARY KEY,
            reference TEXT NOT NULL UNIQUE,
            mode TEXT NOT NULL,
            created_at TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            order_date TEXT,
            reason TEXT NOT NULL DEFAULT '',
            order_id TEXT,
            client_hash TEXT NOT NULL
        )`,
    );
    await database.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_email_created ON ${TABLE} (email, created_at)`);
    await database.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_client_created ON ${TABLE} (client_hash, created_at)`);
    preparedDatabases.add(database);
}

async function requireDatabase(database?: ShopDatabase): Promise<ShopDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    await ensureTable(target);
    return target;
}

/**
 * Base Turso par défaut, ou `null` si elle n'est pas configurée.
 *
 * @param database - Base injectée (tests).
 * @returns La base à utiliser.
 */
export async function resolveWithdrawalDatabase(database?: ShopDatabase): Promise<ShopDatabase | null> {
    return resolveShopDatabase(database);
}

/**
 * Construit la référence lisible d'une demande à partir de son identifiant.
 *
 * @param id - Identifiant (UUID).
 * @returns `RT-` suivi des 8 premiers caractères hexadécimaux, en majuscules.
 */
export function buildWithdrawalReference(id: string): string {
    return `RT-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/**
 * Indique si une nouvelle demande dépasse les plafonds (`WITHDRAWAL_LIMITS`).
 *
 * @param email - E-mail de la demande (minuscules).
 * @param clientHash - Empreinte du client.
 * @param now - Instant de la demande.
 * @param database - Base (par défaut, Turso).
 * @returns `true` s'il faut refuser la demande.
 */
export async function isWithdrawalRateLimited(
    email: string,
    clientHash: string,
    now: Date,
    database?: ShopDatabase,
): Promise<boolean> {
    const target = await requireDatabase(database);
    const [byEmail, byClient] = await Promise.all([
        target.execute({
            sql: `SELECT COUNT(*) AS count FROM ${TABLE} WHERE email = ? AND created_at >= ?`,
            args: [email, new Date(now.getTime() - DAY_MS).toISOString()],
        }),
        target.execute({
            sql: `SELECT COUNT(*) AS count FROM ${TABLE} WHERE client_hash = ? AND created_at >= ?`,
            args: [clientHash, new Date(now.getTime() - 60 * 60 * 1000).toISOString()],
        }),
    ]);
    return (
        Number(byEmail.rows[0]?.count ?? 0) >= WITHDRAWAL_LIMITS.perEmailPerDay ||
        Number(byClient.rows[0]?.count ?? 0) >= WITHDRAWAL_LIMITS.perClientPerHour
    );
}

/**
 * Choisit la commande que vise une demande : même adresse e-mail, non annulée, de moins de
 * `WITHDRAWAL_ORDER_WINDOW_DAYS` jours, la plus proche de la date indiquée (la plus récente sans date).
 *
 * @param orders - Commandes du mode concerné.
 * @param email - E-mail de la demande (minuscules).
 * @param orderDate - Date approximative indiquée par l'acheteur (`AAAA-MM-JJ`) ou `null`.
 * @param now - Instant de la demande.
 * @returns La commande retenue, ou `null`.
 */
export function pickWithdrawableOrder(
    orders: readonly ShopOrder[],
    email: string,
    orderDate: string | null,
    now: Date,
): ShopOrder | null {
    const oldest = now.getTime() - WITHDRAWAL_ORDER_WINDOW_DAYS * DAY_MS;
    const candidates = orders.filter(
        (order) =>
            order.status !== 'cancelled' &&
            order.customerEmail.trim().toLowerCase() === email &&
            new Date(order.createdAt).getTime() >= oldest,
    );
    if (candidates.length === 0) return null;
    const target = orderDate ? new Date(`${orderDate}T12:00:00Z`).getTime() : now.getTime();
    return candidates.reduce((best, order) =>
        Math.abs(new Date(order.createdAt).getTime() - target) < Math.abs(new Date(best.createdAt).getTime() - target)
            ? order
            : best,
    );
}

/**
 * Enregistre une demande de rétractation et la rattache à la commande correspondante s'il y en a une.
 *
 * @param input - Demande validée, mode et empreinte du client.
 * @param now - Instant de la demande (celui de l'accusé de réception).
 * @param database - Base (par défaut, Turso).
 * @returns La demande enregistrée.
 */
export async function createWithdrawal(input: NewWithdrawal, now: Date, database?: ShopDatabase): Promise<Withdrawal> {
    const target = await requireDatabase(database);
    const createdAt = now.toISOString();
    const orders = await listOrders(input.mode, 1000, target);
    const order = pickWithdrawableOrder(orders, input.email, input.orderDate, now);
    const id = crypto.randomUUID();
    const withdrawal: Withdrawal = {
        id,
        reference: buildWithdrawalReference(id),
        mode: input.mode,
        createdAt,
        name: input.name,
        email: input.email,
        orderDate: input.orderDate,
        reason: input.reason,
        orderId: order?.id ?? null,
    };
    await target.execute({
        sql: `INSERT INTO ${TABLE} (id, reference, mode, created_at, name, email, order_date, reason, order_id, client_hash)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
            withdrawal.id,
            withdrawal.reference,
            withdrawal.mode,
            createdAt,
            withdrawal.name,
            withdrawal.email,
            withdrawal.orderDate,
            withdrawal.reason,
            withdrawal.orderId,
            input.clientHash,
        ],
    });
    if (order) await markOrderWithdrawalRequested(input.mode, order.id, createdAt, target);
    return withdrawal;
}
