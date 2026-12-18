/**
 * Stock, commandes et précommandes de la boutique.
 *
 * Responsabilité : tenir dans Turso le registre des mouvements de stock (`shop_stock_movements` : arrivées, ventes,
 * dons, retours, corrections), les commandes payées et leur suivi (`shop_orders` : à envoyer → envoyé, à remettre →
 * remis) et les réglages de précommande (`shop_settings`), puis en déduire ce que la page du livre et le paiement
 * peuvent proposer (`decideAvailability`).
 *
 * POURQUOI un registre plutôt qu'un compteur : le stock est la somme des mouvements ; chaque variation garde sa
 * raison, et une erreur se corrige par un mouvement de plus, sans réécrire l'historique. Une précommande fait passer
 * le stock sous zéro : la valeur négative est le nombre d'exemplaires à servir à la prochaine arrivée.
 *
 * POURQUOI un `mode` sur chaque ligne : la Preview (clés Stripe de test) et la production (clés live) partagent la
 * même base Turso. Les paiements de test ne doivent pas toucher au stock réel.
 *
 * WARNING: les ventes ne s'enregistrent qu'une fois (`recordPaidOrder` : clé primaire sur la session Stripe, contrainte
 * UNIQUE sur le mouvement de vente). Le webhook et la page de confirmation peuvent l'appeler tous les deux.
 */
import { resolveShopDatabase, type ShopDatabase } from './shop-database';

export { LOW_STOCK_THRESHOLD } from '../../config/shop';

import type { ShopMode } from './shop-mode';

/** Jeu de données : paiements de test (Preview) ou réels (production), défini dans `shop-mode.ts`. */
export type { ShopMode } from './shop-mode';
export { getShopMode, isStripeConfigured, parseShopMode } from './shop-mode';

export type StockMovementKind = 'restock' | 'sale' | 'gift' | 'return' | 'adjustment' | 'cancel';
/** Mouvements saisis à la main dans l'admin (les ventes et annulations sont automatiques). */
export const MANUAL_MOVEMENT_KINDS = ['restock', 'gift', 'return', 'adjustment'] as const;
export type ManualMovementKind = (typeof MANUAL_MOVEMENT_KINDS)[number];

export type OrderStatus = 'to_ship' | 'shipped' | 'to_hand' | 'handed' | 'cancelled';
export type OrderAction = 'ship' | 'hand' | 'cancel';

export interface StockMovement {
    id: number;
    createdAt: string;
    kind: StockMovementKind;
    /** Variation signée : positive pour une entrée, négative pour une sortie. */
    quantity: number;
    note: string;
    recipient: string;
    orderId: string | null;
    /** Nom du client de la commande liée (vente, annulation), vide s'il n'est pas connu. */
    customerName: string;
}

export interface PreorderSettings {
    enabled: boolean;
    /** Mois de livraison estimé (`AAAA-MM`), affiché sur la page et dans Stripe. */
    estimatedMonth: string | null;
    /**
     * Nombre maximal d'exemplaires en précommande : le tirage commandé à l'imprimeur. Les précommandes en cours
     * (stock négatif) s'y imputent ; `null` si la précommande n'a jamais été réglée.
     */
    limit: number | null;
}

/** Plafond accepté pour le maximum de précommandes. */
export const MAX_PREORDER_LIMIT = 10_000;

export interface StockSummary {
    /** Somme des mouvements ; négative = précommandes à servir. */
    stock: number;
    restocked: number;
    soldShipped: number;
    soldPickup: number;
    gifted: number;
    /** Précommandes payées pas encore envoyées ni remises. */
    pendingPreorders: number;
}

export interface ShopOrder {
    id: string;
    createdAt: string;
    carrierId: string;
    carrierType: 'relay' | 'pickup';
    quantity: number;
    amountTotal: number;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    /** Adresse postale de l'acheteur (adresse de facturation Stripe), exigée par l'étiquette Mondial Relay. */
    customerAddress: string;
    relay: string;
    pickupRequestId: string | null;
    isPreorder: boolean;
    preorderMonth: string | null;
    status: OrderStatus;
    trackingNumber: string;
    statusChangedAt: string | null;
    /** Première demande de rétractation rattachée à la commande (`src/lib/shop/withdrawals.ts`), ou `null`. */
    withdrawalRequestedAt: string | null;
}

/** Commande payée, telle qu'extraite d'une session Stripe Checkout. */
export interface PaidOrderInput {
    id: string;
    mode: ShopMode;
    createdAt: string;
    carrierId: string;
    carrierType: 'relay' | 'pickup';
    quantity: number;
    amountTotal: number;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    customerAddress: string;
    relay: string;
    pickupRequestId: string | null;
    isPreorder: boolean;
    preorderMonth: string | null;
    /** Case « être informé(e) des nouvelles publications » cochée sur la page du livre. Non enregistrée en base. */
    newsletterOptIn?: boolean;
}

export type Availability =
    | { status: 'available'; stock: number }
    | { status: 'preorder'; stock: number; estimatedMonth: string | null }
    /** `remaining` : exemplaires encore commandables (stock, plus les places de précommande s'il y en a). */
    | { status: 'insufficient'; stock: number; remaining: number }
    | { status: 'sold_out'; stock: number };

const MOVEMENTS = 'shop_stock_movements';
const ORDERS = 'shop_orders';
const SETTINGS = 'shop_settings';
const MONTH_PATTERN = /^(\d{4})-(\d{2})(?:-\d{2})?$/;
const FIELD_LIMITS = { note: 300, recipient: 120, tracking: 60 } as const;
const MAX_MOVEMENT_QUANTITY = 10_000;

const preparedDatabases = new WeakSet<ShopDatabase>();

async function ensureTables(database: ShopDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    // POURQUOI `preorder_date` (colonne et réglage) : nom d'origine, gardé ; la valeur est désormais un mois `AAAA-MM`.
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${SETTINGS} (
            mode TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (mode, key)
        )`,
    );
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${MOVEMENTS} (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mode TEXT NOT NULL,
            created_at TEXT NOT NULL,
            kind TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            recipient TEXT NOT NULL DEFAULT '',
            order_id TEXT,
            UNIQUE (order_id, kind)
        )`,
    );
    await database.execute(`CREATE INDEX IF NOT EXISTS ${MOVEMENTS}_mode ON ${MOVEMENTS} (mode, created_at)`);
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${ORDERS} (
            id TEXT PRIMARY KEY,
            mode TEXT NOT NULL,
            created_at TEXT NOT NULL,
            carrier_id TEXT NOT NULL,
            carrier_type TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            amount_total INTEGER NOT NULL,
            customer_name TEXT NOT NULL DEFAULT '',
            customer_email TEXT NOT NULL DEFAULT '',
            customer_phone TEXT NOT NULL DEFAULT '',
            relay TEXT NOT NULL DEFAULT '',
            pickup_request_id TEXT,
            is_preorder INTEGER NOT NULL DEFAULT 0,
            preorder_date TEXT,
            status TEXT NOT NULL,
            tracking_number TEXT NOT NULL DEFAULT '',
            status_changed_at TEXT
        )`,
    );
    await database.execute(`CREATE INDEX IF NOT EXISTS ${ORDERS}_mode ON ${ORDERS} (mode, created_at)`);
    // POURQUOI : la colonne est arrivée après la création de la table en production.
    const orderColumns = await database.execute(`PRAGMA table_info(${ORDERS})`);
    const orderColumnNames = new Set(Array.from(orderColumns.rows, (column) => column.name));
    if (!orderColumnNames.has('withdrawal_requested_at')) {
        await database.execute(`ALTER TABLE ${ORDERS} ADD COLUMN withdrawal_requested_at TEXT`);
    }
    if (!orderColumnNames.has('customer_address')) {
        await database.execute(`ALTER TABLE ${ORDERS} ADD COLUMN customer_address TEXT NOT NULL DEFAULT ''`);
    }
    preparedDatabases.add(database);
}

async function requireDatabase(database?: ShopDatabase): Promise<ShopDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    await ensureTables(target);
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

/**
 * Lit un mois de livraison estimé.
 *
 * @param value - Valeur brute : `AAAA-MM` (champ « mois » de l'admin), ou `AAAA-MM-JJ` enregistré par une version
 *   précédente, dont seul le mois est gardé.
 * @returns Le mois `AAAA-MM`, ou `null` s'il est absent ou invalide.
 */
export function normalizeEstimatedMonth(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const match = MONTH_PATTERN.exec(value);
    if (!match) return null;
    const month = Number(match[2]);
    return month >= 1 && month <= 12 ? `${match[1]}-${match[2]}` : null;
}

/**
 * Met en forme un mois estimé pour l'affichage (« janvier 2027 »).
 *
 * @param value - Mois `AAAA-MM` (ou date `AAAA-MM-JJ`).
 * @returns Le mois en toutes lettres, ou `null` s'il est absent ou invalide.
 */
export function formatEstimatedMonth(value: string | null | undefined): string | null {
    const month = normalizeEstimatedMonth(value);
    if (!month) return null;
    return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${month}-01T00:00:00Z`),
    );
}

/**
 * Décide ce qu'une commande peut devenir, d'après le stock et la précommande.
 *
 * @param input.stock - Stock courant (peut être négatif).
 * @param input.quantity - Quantité demandée.
 * @param input.preorder - Réglages de précommande.
 * @returns `available` si le stock suffit ; sinon `preorder` si elle est active et que la commande tient dans le
 *   maximum de précommandes (stock + maximum, le stock négatif comptant les précommandes déjà prises) ;
 *   sinon `insufficient` s'il reste des exemplaires commandables mais pas assez, `sold_out` s'il n'en reste aucun.
 */
export function decideAvailability(input: {
    stock: number;
    quantity: number;
    preorder: PreorderSettings;
}): Availability {
    const { stock, quantity, preorder } = input;
    if (quantity <= stock) return { status: 'available', stock };
    const remaining = getOrderableQuantity(stock, preorder);
    if (preorder.enabled && quantity <= remaining) {
        return { status: 'preorder', stock, estimatedMonth: preorder.estimatedMonth };
    }
    return remaining > 0 ? { status: 'insufficient', stock, remaining } : { status: 'sold_out', stock };
}

/**
 * Nombre d'exemplaires qu'on peut encore commander : le stock, plus les places de précommande restantes.
 *
 * @param stock - Stock courant (négatif = précommandes déjà prises).
 * @param preorder - Réglages de précommande.
 * @returns Le nombre, jamais négatif.
 */
export function getOrderableQuantity(stock: number, preorder: PreorderSettings): number {
    const preorderPlaces = preorder.enabled ? (preorder.limit ?? 0) : 0;
    return Math.max(0, stock + preorderPlaces);
}

/**
 * Réglages de précommande d'un jeu de données.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Les réglages (désactivée par défaut).
 */
export async function getPreorderSettings(mode: ShopMode, database?: ShopDatabase): Promise<PreorderSettings> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT key, value FROM ${SETTINGS}
              WHERE mode = ? AND key IN ('preorder_enabled', 'preorder_date', 'preorder_limit')`,
        args: [mode],
    });
    const values = new Map(Array.from(result.rows, (row) => [String(row.key), String(row.value)]));
    return {
        enabled: values.get('preorder_enabled') === 'true',
        estimatedMonth: normalizeEstimatedMonth(values.get('preorder_date')),
        limit: parsePreorderLimit(values.get('preorder_limit')),
    };
}

/**
 * Lit un maximum de précommandes.
 *
 * @param value - Valeur brute (nombre ou texte).
 * @returns Un entier entre 0 et `MAX_PREORDER_LIMIT`, ou `null` s'il est absent ou invalide. 0 annonce une
 *   précommande à venir (`isPreorderOpeningSoon`).
 */
export function parsePreorderLimit(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const limit = Number(value);
    return Number.isInteger(limit) && limit >= 0 && limit <= MAX_PREORDER_LIMIT ? limit : null;
}

/**
 * Précommande annoncée mais pas encore ouverte : active, avec un maximum de 0, et plus aucun exemplaire en stock.
 *
 * POURQUOI : l'auteur active la précommande avant d'avoir commandé le tirage ; la page reste fermée au paiement mais
 * propose l'alerte e-mail, sans afficher « Épuisé ».
 *
 * @param stock - Stock courant.
 * @param preorder - Réglages de précommande.
 * @returns `true` si la page doit annoncer l'ouverture prochaine des précommandes.
 */
export function isPreorderOpeningSoon(stock: number, preorder: PreorderSettings): boolean {
    return preorder.enabled && preorder.limit === 0 && stock <= 0;
}

/**
 * Enregistre les réglages de précommande.
 *
 * @param mode - Jeu de données.
 * @param settings - Nouveaux réglages ; le mois et le maximum sont obligatoires pour activer la précommande.
 * @param now - Instant de la modification.
 * @param database - Base (par défaut, Turso).
 * @returns Les réglages enregistrés.
 * @throws Error si le mois ou le maximum est invalide, ou absent alors que la précommande est activée.
 */
export async function savePreorderSettings(
    mode: ShopMode,
    settings: PreorderSettings,
    now: Date,
    database?: ShopDatabase,
): Promise<PreorderSettings> {
    const estimatedMonth = settings.estimatedMonth === null ? null : normalizeEstimatedMonth(settings.estimatedMonth);
    if (settings.estimatedMonth !== null && !estimatedMonth) {
        throw new Error('Mois de livraison estimé invalide');
    }
    if (settings.enabled && !estimatedMonth) {
        throw new Error('Indiquez un mois de livraison estimé pour activer la précommande');
    }
    const limit = settings.limit === null ? null : parsePreorderLimit(settings.limit);
    if (settings.limit !== null && limit === null) {
        throw new Error('Maximum de précommandes invalide');
    }
    if (settings.enabled && limit === null) {
        throw new Error('Indiquez un maximum de précommandes pour activer la précommande');
    }
    const target = await requireDatabase(database);
    const entries: [string, string][] = [
        ['preorder_enabled', String(settings.enabled)],
        ['preorder_date', estimatedMonth ?? ''],
        ['preorder_limit', limit === null ? '' : String(limit)],
    ];
    for (const [key, value] of entries) {
        await target.execute({
            sql: `INSERT INTO ${SETTINGS} (mode, key, value, updated_at) VALUES (?, ?, ?, ?)
                  ON CONFLICT (mode, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            args: [mode, key, value, now.toISOString()],
        });
    }
    return getPreorderSettings(mode, target);
}

/**
 * Stock courant : somme des mouvements.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Le stock (négatif s'il reste des précommandes à servir).
 */
export async function getStockLevel(mode: ShopMode, database?: ShopDatabase): Promise<number> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT COALESCE(SUM(quantity), 0) AS stock FROM ${MOVEMENTS} WHERE mode = ?`,
        args: [mode],
    });
    return Number(result.rows[0]?.stock ?? 0);
}

/**
 * Stock et ce que la page du livre peut annoncer.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Le stock et les réglages de précommande.
 */
export async function getShopAvailability(
    mode: ShopMode,
    database?: ShopDatabase,
): Promise<{ stock: number; preorder: PreorderSettings }> {
    const target = await requireDatabase(database);
    const [stock, preorder] = await Promise.all([getStockLevel(mode, target), getPreorderSettings(mode, target)]);
    return { stock, preorder };
}

/**
 * Chiffres du tableau de bord du stock.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Le stock, les entrées, les ventes par mode de livraison, les dons et les précommandes à servir.
 */
export async function getStockSummary(mode: ShopMode, database?: ShopDatabase): Promise<StockSummary> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT
                COALESCE(SUM(m.quantity), 0) AS stock,
                COALESCE(SUM(CASE WHEN m.kind = 'restock' THEN m.quantity END), 0) AS restocked,
                COALESCE(SUM(CASE WHEN m.kind = 'gift' THEN -m.quantity END), 0) AS gifted,
                COALESCE(SUM(CASE WHEN m.kind IN ('sale', 'cancel') AND o.carrier_type = 'relay' THEN -m.quantity END), 0)
                    AS sold_shipped,
                COALESCE(SUM(CASE WHEN m.kind IN ('sale', 'cancel') AND o.carrier_type = 'pickup' THEN -m.quantity END), 0)
                    AS sold_pickup
              FROM ${MOVEMENTS} m LEFT JOIN ${ORDERS} o ON o.id = m.order_id
              WHERE m.mode = ?`,
        args: [mode],
    });
    const pending = await target.execute({
        sql: `SELECT COALESCE(SUM(quantity), 0) AS pending FROM ${ORDERS}
              WHERE mode = ? AND is_preorder = 1 AND status IN ('to_ship', 'to_hand')`,
        args: [mode],
    });
    const row = result.rows[0] ?? {};
    return {
        stock: Number(row.stock ?? 0),
        restocked: Number(row.restocked ?? 0),
        soldShipped: Number(row.sold_shipped ?? 0),
        soldPickup: Number(row.sold_pickup ?? 0),
        gifted: Number(row.gifted ?? 0),
        pendingPreorders: Number(pending.rows[0]?.pending ?? 0),
    };
}

/**
 * Derniers mouvements, les plus récents en premier.
 *
 * @param mode - Jeu de données.
 * @param limit - Nombre maximal (1 à 1000).
 * @param database - Base (par défaut, Turso).
 * @returns Les mouvements.
 */
export async function listStockMovements(
    mode: ShopMode,
    limit = 300,
    database?: ShopDatabase,
): Promise<StockMovement[]> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT m.*, o.customer_name FROM ${MOVEMENTS} m LEFT JOIN ${ORDERS} o ON o.id = m.order_id
              WHERE m.mode = ? ORDER BY m.id DESC LIMIT ?`,
        args: [mode, Math.min(Math.max(Math.trunc(limit), 1), 1000)],
    });
    return Array.from(result.rows, (row) => ({
        id: Number(row.id),
        createdAt: String(row.created_at),
        kind: String(row.kind) as StockMovementKind,
        quantity: Number(row.quantity),
        note: String(row.note ?? ''),
        recipient: String(row.recipient ?? ''),
        orderId: row.order_id == null ? null : String(row.order_id),
        customerName: String(row.customer_name ?? ''),
    }));
}

/**
 * Valide puis enregistre un mouvement saisi dans l'admin.
 *
 * @param mode - Jeu de données.
 * @param input.kind - `restock` et `return` ajoutent, `gift` retire, `adjustment` applique la valeur signée.
 * @param input.quantity - Nombre d'exemplaires (positif, sauf pour une correction).
 * @param input.note - Commentaire libre.
 * @param input.recipient - Destinataire d'un don.
 * @param now - Instant du mouvement.
 * @param database - Base (par défaut, Turso).
 * @returns Le mouvement enregistré.
 * @throws Error si le type ou la quantité est invalide.
 */
export async function addStockMovement(
    mode: ShopMode,
    input: { kind: unknown; quantity: unknown; note?: unknown; recipient?: unknown },
    now: Date,
    database?: ShopDatabase,
): Promise<StockMovement> {
    const kind = input.kind as ManualMovementKind;
    if (!MANUAL_MOVEMENT_KINDS.includes(kind)) throw new Error('Type de mouvement inconnu');
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > MAX_MOVEMENT_QUANTITY) {
        throw new Error('Quantité invalide');
    }
    if (kind !== 'adjustment' && quantity < 0) throw new Error('Quantité invalide');
    const note = cleanText(input.note, FIELD_LIMITS.note);
    const recipient = kind === 'gift' ? cleanText(input.recipient, FIELD_LIMITS.recipient) : '';
    if (kind === 'adjustment' && !note) throw new Error('Indiquez la raison de la correction');
    const signed = kind === 'gift' ? -quantity : quantity;

    const target = await requireDatabase(database);
    const createdAt = now.toISOString();
    await target.execute({
        sql: `INSERT INTO ${MOVEMENTS} (mode, created_at, kind, quantity, note, recipient) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [mode, createdAt, kind, signed, note, recipient],
    });
    const [movement] = await listStockMovements(mode, 1, target);
    return movement;
}

function rowToOrder(row: Record<string, unknown>): ShopOrder {
    return {
        id: String(row.id),
        createdAt: String(row.created_at),
        carrierId: String(row.carrier_id),
        carrierType: String(row.carrier_type) === 'pickup' ? 'pickup' : 'relay',
        quantity: Number(row.quantity),
        amountTotal: Number(row.amount_total),
        customerName: String(row.customer_name ?? ''),
        customerEmail: String(row.customer_email ?? ''),
        customerPhone: String(row.customer_phone ?? ''),
        customerAddress: String(row.customer_address ?? ''),
        relay: String(row.relay ?? ''),
        pickupRequestId: row.pickup_request_id == null ? null : String(row.pickup_request_id),
        isPreorder: Number(row.is_preorder) === 1,
        preorderMonth: normalizeEstimatedMonth(row.preorder_date),
        status: String(row.status) as OrderStatus,
        trackingNumber: String(row.tracking_number ?? ''),
        statusChangedAt: row.status_changed_at == null ? null : String(row.status_changed_at),
        withdrawalRequestedAt: row.withdrawal_requested_at == null ? null : String(row.withdrawal_requested_at),
    };
}

/**
 * Enregistre une commande payée et sa sortie de stock, une seule fois par session Stripe.
 *
 * @param order - Commande extraite de la session (`orderFromCheckoutSession`).
 * @param database - Base (par défaut, Turso).
 * @returns `true` si la commande vient d'être créée, `false` si elle l'était déjà.
 */
export async function recordPaidOrder(order: PaidOrderInput, database?: ShopDatabase): Promise<boolean> {
    const target = await requireDatabase(database);
    const status: OrderStatus = order.carrierType === 'pickup' ? 'to_hand' : 'to_ship';
    const inserted = await target.execute({
        sql: `INSERT INTO ${ORDERS} (id, mode, created_at, carrier_id, carrier_type, quantity, amount_total, customer_name,
                customer_email, customer_phone, customer_address, relay, pickup_request_id, is_preorder, preorder_date, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (id) DO NOTHING`,
        args: [
            order.id,
            order.mode,
            order.createdAt,
            order.carrierId,
            order.carrierType,
            order.quantity,
            order.amountTotal,
            order.customerName,
            order.customerEmail,
            order.customerPhone,
            order.customerAddress,
            order.relay,
            order.pickupRequestId,
            order.isPreorder ? 1 : 0,
            order.preorderMonth,
            status,
        ],
    });
    // POURQUOI le mouvement même si la commande existait : une écriture interrompue entre les deux requêtes se
    // rattrape au prochain appel ; la contrainte UNIQUE (order_id, kind) empêche tout doublon.
    await target.execute({
        sql: `INSERT INTO ${MOVEMENTS} (mode, created_at, kind, quantity, order_id) VALUES (?, ?, 'sale', ?, ?)
              ON CONFLICT (order_id, kind) DO NOTHING`,
        args: [order.mode, order.createdAt, -order.quantity, order.id],
    });
    return (inserted.rowsAffected ?? 0) > 0;
}

/**
 * Dernières commandes, les plus récentes en premier.
 *
 * @param mode - Jeu de données.
 * @param limit - Nombre maximal (1 à 1000).
 * @param database - Base (par défaut, Turso).
 * @returns Les commandes.
 */
export async function listOrders(mode: ShopMode, limit = 300, database?: ShopDatabase): Promise<ShopOrder[]> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT * FROM ${ORDERS} WHERE mode = ? ORDER BY created_at DESC LIMIT ?`,
        args: [mode, Math.min(Math.max(Math.trunc(limit), 1), 1000)],
    });
    return Array.from(result.rows, rowToOrder);
}

/**
 * Ce que la compta lit du registre : toutes les commandes et tous les dons d'un jeu de données.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Les commandes (toutes, sans limite) et les dons, quantité positive.
 */
export async function listAccountingSources(
    mode: ShopMode,
    database?: ShopDatabase,
): Promise<{ orders: ShopOrder[]; gifts: { createdAt: string; quantity: number; recipient: string }[] }> {
    const target = await requireDatabase(database);
    const [orders, gifts] = await Promise.all([
        target.execute({ sql: `SELECT * FROM ${ORDERS} WHERE mode = ? ORDER BY created_at`, args: [mode] }),
        target.execute({
            sql: `SELECT created_at, quantity, recipient FROM ${MOVEMENTS} WHERE mode = ? AND kind = 'gift' ORDER BY id`,
            args: [mode],
        }),
    ]);
    return {
        orders: Array.from(orders.rows, rowToOrder),
        gifts: Array.from(gifts.rows, (row) => ({
            createdAt: String(row.created_at),
            quantity: -Number(row.quantity),
            recipient: String(row.recipient ?? ''),
        })),
    };
}

/**
 * Une commande par son identifiant.
 *
 * @param mode - Jeu de données.
 * @param id - Identifiant de la commande (session Stripe).
 * @param database - Base (par défaut, Turso).
 * @returns La commande, ou `null` si elle n'existe pas dans ce jeu de données.
 */
export async function getOrder(mode: ShopMode, id: string, database?: ShopDatabase): Promise<ShopOrder | null> {
    const target = await requireDatabase(database);
    const result = await target.execute({ sql: `SELECT * FROM ${ORDERS} WHERE id = ? AND mode = ?`, args: [id, mode] });
    const row = result.rows[0];
    return row ? rowToOrder(row) : null;
}

/**
 * Signale sur une commande qu'une rétractation a été demandée (badge de `/admin/boutique/commandes`).
 *
 * POURQUOI la première date seulement : le délai de remboursement court à partir de la première demande.
 *
 * @param mode - Jeu de données.
 * @param id - Identifiant de la commande (session Stripe).
 * @param requestedAt - Instant de la demande (ISO).
 * @param database - Base (par défaut, Turso).
 * @returns `true` si la commande existait et n'avait pas encore de demande.
 */
export async function markOrderWithdrawalRequested(
    mode: ShopMode,
    id: string,
    requestedAt: string,
    database?: ShopDatabase,
): Promise<boolean> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `UPDATE ${ORDERS} SET withdrawal_requested_at = ? WHERE mode = ? AND id = ? AND withdrawal_requested_at IS NULL`,
        args: [requestedAt, mode, id],
    });
    return (result.rowsAffected ?? 0) > 0;
}

/**
 * Fait avancer une commande : envoi (avec numéro de suivi), remise en main propre, ou annulation.
 *
 * @param mode - Jeu de données.
 * @param id - Identifiant de la commande (session Stripe).
 * @param action - `ship` (point relais, aussi pour corriger le numéro de suivi), `hand` (remise en main propre),
 *   `cancel` (remet les exemplaires en stock).
 * @param options.trackingNumber - Numéro de suivi Mondial Relay.
 * @param now - Instant de l'action.
 * @param database - Base (par défaut, Turso).
 * @returns La commande mise à jour, ou `null` si elle n'existe pas ou que son état ne permet pas l'action.
 */
export async function updateOrder(
    mode: ShopMode,
    id: string,
    action: OrderAction,
    options: { trackingNumber?: unknown },
    now: Date,
    database?: ShopDatabase,
): Promise<ShopOrder | null> {
    const target = await requireDatabase(database);
    const order = await getOrder(mode, id, target);
    if (!order) return null;
    const at = now.toISOString();

    if (action === 'ship') {
        if (order.carrierType !== 'relay' || order.status === 'cancelled') return null;
        await target.execute({
            sql: `UPDATE ${ORDERS} SET status = 'shipped', tracking_number = ?, status_changed_at = ? WHERE id = ?`,
            args: [cleanText(options.trackingNumber, FIELD_LIMITS.tracking), at, id],
        });
    } else if (action === 'hand') {
        if (order.carrierType !== 'pickup' || order.status !== 'to_hand') return null;
        await target.execute({
            sql: `UPDATE ${ORDERS} SET status = 'handed', status_changed_at = ? WHERE id = ?`,
            args: [at, id],
        });
    } else {
        if (order.status === 'cancelled') return null;
        await target.execute({
            sql: `UPDATE ${ORDERS} SET status = 'cancelled', status_changed_at = ? WHERE id = ?`,
            args: [at, id],
        });
        await target.execute({
            sql: `INSERT INTO ${MOVEMENTS} (mode, created_at, kind, quantity, note, order_id)
                  VALUES (?, ?, 'cancel', ?, 'Commande annulée', ?) ON CONFLICT (order_id, kind) DO NOTHING`,
            args: [mode, at, order.quantity, id],
        });
    }
    const updated = await target.execute({ sql: `SELECT * FROM ${ORDERS} WHERE id = ?`, args: [id] });
    return rowToOrder(updated.rows[0]);
}

/** Sous-ensemble d'une session Stripe Checkout lu par `orderFromCheckoutSession`. */
export interface CheckoutSessionLike {
    id: string;
    livemode: boolean;
    created: number;
    status?: string | null;
    payment_status?: string | null;
    amount_total?: number | null;
    customer_details?: {
        email?: string | null;
        name?: string | null;
        phone?: string | null;
        address?: {
            line1?: string | null;
            line2?: string | null;
            postal_code?: string | null;
            city?: string | null;
            country?: string | null;
        } | null;
    } | null;
    metadata?: Record<string, string> | null;
}

/**
 * Extrait la commande d'une session Stripe Checkout terminée et payée.
 *
 * WARNING: une session `complete` n'est pas forcément payée : avec un moyen de paiement différé (prélèvement SEPA…),
 * Stripe la termine avec `payment_status: 'unpaid'` puis envoie `checkout.session.async_payment_succeeded` ou
 * `…_failed`. Seul `paid` (ou `no_payment_required`) compte une vente et sort le livre du stock.
 *
 * @param session - Session reçue par le webhook ou relue par la page de confirmation.
 * @returns La commande, ou `null` si la session n'est pas terminée, pas encore payée ou ne vient pas de la boutique.
 */
export function orderFromCheckoutSession(session: CheckoutSessionLike): PaidOrderInput | null {
    if (session.status !== 'complete') return null;
    if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return null;
    const metadata = session.metadata ?? {};
    const carrierType =
        metadata.carrier_type === 'pickup' ? 'pickup' : metadata.carrier_type === 'relay' ? 'relay' : null;
    const quantity = Number(metadata.quantity);
    if (!carrierType || !metadata.carrier_id || !Number.isInteger(quantity) || quantity < 1) return null;
    const relay =
        carrierType === 'relay'
            ? [metadata.relay_name, metadata.relay_address, [metadata.relay_zipcode, metadata.relay_city].join(' ')]
                  .map((part) => (part ?? '').trim())
                  .filter(Boolean)
                  .join(', ')
            : '';
    const details = session.customer_details ?? {};
    const address = details.address ?? {};
    const customerAddress = [
        address.line1,
        address.line2,
        [address.postal_code, address.city].join(' '),
        address.country,
    ]
        .map((part) => (part ?? '').trim())
        .filter(Boolean)
        .join(', ');
    return {
        id: session.id,
        mode: session.livemode ? 'live' : 'test',
        createdAt: new Date(session.created * 1000).toISOString(),
        carrierId: metadata.carrier_id,
        carrierType,
        quantity,
        amountTotal: session.amount_total ?? 0,
        customerName: details.name ?? '',
        customerEmail: details.email ?? '',
        customerPhone: details.phone ?? '',
        customerAddress,
        relay,
        pickupRequestId: metadata.pickup_request_id || null,
        isPreorder: metadata.is_preorder === 'true',
        preorderMonth: normalizeEstimatedMonth(metadata.preorder_month ?? metadata.preorder_date),
        newsletterOptIn: metadata.newsletter_opt_in === 'true',
    };
}
