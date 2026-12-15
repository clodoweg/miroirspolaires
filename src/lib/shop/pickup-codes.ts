/**
 * Demandes de remise en main propre et codes d'accès associés.
 *
 * Responsabilité : ranger dans Turso (table `shop_pickup_requests`, créée au premier usage) les demandes
 * envoyées depuis la page du livre, les décisions prises dans `/admin/boutique` et le cycle de vie du code
 * délivré à l'acheteur : `pending` → `approved` (code émis) → `used` (paiement Stripe terminé), ou
 * `rejected` / `revoked`.
 *
 * POURQUOI Turso : la production (`/api/shop/**`) et l'admin (local ou Preview de `dev`) partagent la même
 * base ; un code accepté dans l'admin est aussitôt valable sur le site public, sans redéploiement.
 *
 * Chaque demande porte le mode (`test` / `live`) du site qui l'a reçue, d'après sa clé Stripe : la Preview de `dev`
 * et la production partagent la table, et l'admin les affiche séparément, comme le stock et les commandes.
 *
 * WARNING: sécurité. Le code est la seule preuve de l'accord de l'auteur : il est tiré au hasard
 * (`crypto.getRandomValues`), lié à l'e-mail de la demande (imposé dans Stripe Checkout), expire, ne
 * sert qu'à une commande payée et seulement dans le mode de sa demande (un code de test est refusé en production).
 */

import type { ShopMode } from './inventory';
import { resolveShopDatabase, type ShopDatabase } from './shop-database';

/** Base de la boutique (alias conservé pour les appelants existants). */
export type PickupDatabase = ShopDatabase;

export type PickupRequestStatus = 'pending' | 'approved' | 'rejected' | 'revoked' | 'used';

export interface PickupRequest {
    id: string;
    /** Site qui a reçu la demande : `live` (production) ou `test` (Preview, admin local). */
    mode: ShopMode;
    createdAt: string;
    name: string;
    email: string;
    message: string;
    status: PickupRequestStatus;
    code: string | null;
    decidedAt: string | null;
    expiresAt: string | null;
    stripeSessionId: string | null;
    usedAt: string | null;
    /**
     * Origine du site où la demande a été faite, enregistrée seulement hors production (Preview, `npm run dev`).
     * `null` pour une demande du site public : le code renvoie alors vers la production.
     */
    siteUrl: string | null;
    /** Message libre de l'auteur joint à l'e-mail du code (`null` sans message). */
    authorNote: string | null;
}

export interface NewPickupRequest {
    /** Mode du site qui reçoit la demande (`getShopMode()`). */
    mode: ShopMode;
    name: string;
    email: string;
    message: string;
    /** Empreinte de l'adresse IP (jamais l'adresse elle-même), pour limiter le débit. */
    clientHash: string;
    /** Origine du site de test d'où vient la demande (voir `PickupRequest.siteUrl`). */
    siteUrl?: string | null;
}

/** Durée de validité d'un code après acceptation. */
export const PICKUP_CODE_VALIDITY_DAYS = 30;
/** Plafonds de demandes : par e-mail sur 24 h, par client (IP) sur une heure. */
export const PICKUP_REQUEST_LIMITS = { perEmailPerDay: 3, perClientPerHour: 5 } as const;

const TABLE = 'shop_pickup_requests';
// POURQUOI sans 0/O, 1/I/L : le code se recopie à la main depuis un e-mail ou se dicte.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_GROUP_LENGTH = 4;
const CODE_PREFIX = 'MP';

const preparedDatabases = new WeakSet<PickupDatabase>();

/**
 * Origine à retenir pour une demande faite hors production, afin que le code renvoie vers le site où l'on teste.
 *
 * POURQUOI : la Preview de `dev` et la production partagent Turso. Sans cela, un test sur la Preview recevait un
 * lien vers www, où le paiement est réel.
 *
 * WARNING: sécurité. En production, toujours `null` : un vrai acheteur est toujours renvoyé vers l'URL publique,
 * quel que soit l'en-tête `Host` de sa requête.
 *
 * @param requestUrl - URL de la requête reçue par `/api/shop/pickup-request`.
 * @param isDev - `true` sous `npm run dev`.
 * @param vercelEnv - Valeur de `VERCEL_ENV` (`production`, `preview`…).
 * @returns L'origine (`https://….vercel.app`, `http://localhost:4321`) ou `null`.
 */
export function resolveTestSiteUrl(requestUrl: string, isDev: boolean, vercelEnv: string | undefined): string | null {
    if (!isDev && vercelEnv !== 'preview') return null;
    try {
        const { origin, protocol } = new URL(requestUrl);
        return protocol === 'http:' || protocol === 'https:' ? origin : null;
    } catch {
        return null;
    }
}

/**
 * Base Turso par défaut, ou `null` si elle n'est pas configurée.
 *
 * @param database - Base injectée (tests).
 * @returns La base à utiliser.
 */
export async function resolvePickupDatabase(database?: PickupDatabase): Promise<PickupDatabase | null> {
    return resolveShopDatabase(database);
}

async function ensureTable(database: PickupDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            place TEXT NOT NULL DEFAULT '',
            message TEXT NOT NULL,
            client_hash TEXT NOT NULL,
            status TEXT NOT NULL,
            code TEXT UNIQUE,
            decided_at TEXT,
            expires_at TEXT,
            stripe_session_id TEXT,
            used_at TEXT,
            mode TEXT NOT NULL DEFAULT 'live',
            site_url TEXT,
            author_note TEXT
        )`,
    );
    await addModeColumn(database);
    // POURQUOI : les colonnes `site_url` et `author_note` sont arrivées après la création de la table en production.
    const columns = Array.from((await database.execute(`PRAGMA table_info(${TABLE})`)).rows);
    for (const name of ['site_url', 'author_note']) {
        if (!columns.some((column) => column.name === name)) {
            await database.execute(`ALTER TABLE ${TABLE} ADD COLUMN ${name} TEXT`);
        }
    }
    await database.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_email_created ON ${TABLE} (email, created_at)`);
    await database.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_client_created ON ${TABLE} (client_hash, created_at)`);
    await database.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_mode_created ON ${TABLE} (mode, created_at)`);
    preparedDatabases.add(database);
}

/**
 * Ajoute la colonne `mode` à une table créée avant elle, et classe les demandes existantes.
 *
 * POURQUOI `live` par défaut : une demande ancienne dont on ignore l'origine est traitée comme réelle, donc jamais
 * effacée avec les données de test ; seule une demande payée par une session `cs_test_…` est reclassée en test.
 */
async function addModeColumn(database: PickupDatabase): Promise<void> {
    const columns = await database.execute(`PRAGMA table_info(${TABLE})`);
    if (Array.from(columns.rows).some((column) => column.name === 'mode')) return;
    await database.execute(`ALTER TABLE ${TABLE} ADD COLUMN mode TEXT NOT NULL DEFAULT 'live'`);
    await database.execute(
        `UPDATE ${TABLE} SET mode = 'test' WHERE stripe_session_id LIKE 'cs\\_test\\_%' ESCAPE '\\'`,
    );
}

async function requireDatabase(database?: PickupDatabase): Promise<PickupDatabase> {
    const target = await resolvePickupDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    await ensureTable(target);
    return target;
}

function toNullableString(value: unknown): string | null {
    return value == null ? null : String(value);
}

function rowToRequest(row: Record<string, unknown>): PickupRequest {
    return {
        id: String(row.id),
        mode: row.mode === 'test' ? 'test' : 'live',
        createdAt: String(row.created_at),
        name: String(row.name),
        email: String(row.email),
        message: String(row.message),
        status: String(row.status) as PickupRequestStatus,
        code: toNullableString(row.code),
        decidedAt: toNullableString(row.decided_at),
        expiresAt: toNullableString(row.expires_at),
        stripeSessionId: toNullableString(row.stripe_session_id),
        usedAt: toNullableString(row.used_at),
        siteUrl: toNullableString(row.site_url),
        authorNote: toNullableString(row.author_note),
    };
}

/**
 * Tire un code d'accès lisible (`MP-XXXX-XXXX`, environ 40 bits d'aléa).
 *
 * @returns Le code, en majuscules.
 */
export function generatePickupCode(): string {
    const groups: string[] = [];
    // POURQUOI le rejet des octets ≥ 248 : 248 est le plus grand multiple de 31 sous 256 ; sans cela, les
    // premières lettres de l'alphabet sortiraient plus souvent.
    const limit = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;
    for (let group = 0; group < 2; group++) {
        let chunk = '';
        while (chunk.length < CODE_GROUP_LENGTH) {
            const [byte] = crypto.getRandomValues(new Uint8Array(1));
            if (byte < limit) chunk += CODE_ALPHABET[byte % CODE_ALPHABET.length];
        }
        groups.push(chunk);
    }
    return [CODE_PREFIX, ...groups].join('-');
}

/**
 * Remet en forme un code saisi par l'acheteur (casse, espaces, tirets oubliés).
 *
 * @param raw - Saisie brute.
 * @returns Le code au format `MP-XXXX-XXXX`, ou `null` s'il ne peut pas en être un.
 */
export function normalizePickupCode(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const compact = raw.toUpperCase().replace(/[\s-]/g, '');
    const body = compact.startsWith(CODE_PREFIX) ? compact.slice(CODE_PREFIX.length) : compact;
    const expectedLength = CODE_GROUP_LENGTH * 2;
    if (body.length !== expectedLength) return null;
    if (![...body].every((character) => CODE_ALPHABET.includes(character))) return null;
    return `${CODE_PREFIX}-${body.slice(0, CODE_GROUP_LENGTH)}-${body.slice(CODE_GROUP_LENGTH)}`;
}

/**
 * Compte les demandes récentes d'un e-mail et d'un client, pour plafonner le débit.
 *
 * @param email - E-mail normalisé.
 * @param clientHash - Empreinte du client.
 * @param now - Instant courant.
 * @param database - Base (par défaut, Turso).
 * @returns `true` si une nouvelle demande dépasserait un plafond.
 */
export async function isPickupRequestRateLimited(
    email: string,
    clientHash: string,
    now: Date,
    database?: PickupDatabase,
): Promise<boolean> {
    const target = await requireDatabase(database);
    const dayAgo = new Date(now.getTime() - 24 * 3_600_000).toISOString();
    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    const result = await target.execute({
        sql: `SELECT
                (SELECT COUNT(*) FROM ${TABLE} WHERE email = ? AND created_at >= ?) AS by_email,
                (SELECT COUNT(*) FROM ${TABLE} WHERE client_hash = ? AND created_at >= ?) AS by_client`,
        args: [email, dayAgo, clientHash, hourAgo],
    });
    const row = result.rows[0] ?? {};
    return (
        Number(row.by_email ?? 0) >= PICKUP_REQUEST_LIMITS.perEmailPerDay ||
        Number(row.by_client ?? 0) >= PICKUP_REQUEST_LIMITS.perClientPerHour
    );
}

/**
 * Enregistre une nouvelle demande (statut `pending`).
 *
 * @param request - Champs déjà validés.
 * @param now - Instant courant.
 * @param database - Base (par défaut, Turso).
 * @returns La demande créée.
 */
export async function createPickupRequest(
    request: NewPickupRequest,
    now: Date,
    database?: PickupDatabase,
): Promise<PickupRequest> {
    const target = await requireDatabase(database);
    const id = crypto.randomUUID();
    const createdAt = now.toISOString();
    const siteUrl = request.siteUrl ?? null;
    await target.execute({
        // POURQUOI `place` vide : colonne du premier formulaire (lieu souhaité), retirée depuis ; une table déjà
        // créée l'exige encore (NOT NULL sans valeur par défaut).
        sql: `INSERT INTO ${TABLE} (id, created_at, name, email, place, message, client_hash, status, mode, site_url)
              VALUES (?, ?, ?, ?, '', ?, ?, 'pending', ?, ?)`,
        args: [id, createdAt, request.name, request.email, request.message, request.clientHash, request.mode, siteUrl],
    });
    return {
        id,
        mode: request.mode,
        createdAt,
        name: request.name,
        email: request.email,
        message: request.message,
        status: 'pending',
        code: null,
        decidedAt: null,
        expiresAt: null,
        stripeSessionId: null,
        usedAt: null,
        siteUrl,
        authorNote: null,
    };
}

/**
 * Dernières demandes d'un mode, les plus récentes en premier.
 *
 * @param mode - `live` (production) ou `test`.
 * @param limit - Nombre maximal (1 à 500).
 * @param database - Base (par défaut, Turso).
 * @returns Les demandes.
 */
export async function listPickupRequests(
    mode: ShopMode,
    limit = 200,
    database?: PickupDatabase,
): Promise<PickupRequest[]> {
    const target = await requireDatabase(database);
    const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
    const result = await target.execute({
        sql: `SELECT * FROM ${TABLE} WHERE mode = ? ORDER BY created_at DESC LIMIT ?`,
        args: [mode, boundedLimit],
    });
    return Array.from(result.rows, rowToRequest);
}

/**
 * Relit une demande.
 *
 * @param id - Identifiant de la demande.
 * @param database - Base (par défaut, Turso).
 * @returns La demande, ou `null` si elle n'existe pas.
 */
export async function getPickupRequest(id: string, database?: PickupDatabase): Promise<PickupRequest | null> {
    const target = await requireDatabase(database);
    const result = await target.execute({ sql: `SELECT * FROM ${TABLE} WHERE id = ?`, args: [id] });
    const row = result.rows[0];
    return row ? rowToRequest(row) : null;
}

/**
 * Accepte une demande en attente et lui attribue un code.
 *
 * @param id - Identifiant de la demande.
 * @param now - Instant de la décision.
 * @param database - Base (par défaut, Turso).
 * @param authorNote - Message libre de l'auteur pour l'e-mail du code, gardé pour la fiche de la demande.
 * @returns La demande acceptée, ou `null` si elle n'existe pas ou n'est plus en attente.
 */
export async function approvePickupRequest(
    id: string,
    now: Date,
    database?: PickupDatabase,
    authorNote = '',
): Promise<PickupRequest | null> {
    const target = await requireDatabase(database);
    const expiresAt = new Date(now.getTime() + PICKUP_CODE_VALIDITY_DAYS * 86_400_000).toISOString();
    // POURQUOI la boucle : la contrainte UNIQUE sur `code` refuse une collision (improbable) ; on retire.
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            const result = await target.execute({
                sql: `UPDATE ${TABLE} SET status = 'approved', code = ?, decided_at = ?, expires_at = ?, author_note = ?
                      WHERE id = ? AND status = 'pending'`,
                args: [generatePickupCode(), now.toISOString(), expiresAt, authorNote.trim() || null, id],
            });
            if (result.rowsAffected === 0) return null;
            return getPickupRequest(id, target);
        } catch (error) {
            if (!/UNIQUE/i.test(String(error))) throw error;
        }
    }
    throw new Error('Impossible de tirer un code unique');
}

/**
 * Refuse une demande en attente, ou révoque un code accepté et pas encore utilisé.
 *
 * @param id - Identifiant de la demande.
 * @param now - Instant de la décision.
 * @param database - Base (par défaut, Turso).
 * @returns La demande mise à jour, ou `null` si son statut ne le permet pas.
 */
export async function closePickupRequest(
    id: string,
    now: Date,
    database?: PickupDatabase,
): Promise<PickupRequest | null> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `UPDATE ${TABLE}
              SET status = CASE status WHEN 'pending' THEN 'rejected' ELSE 'revoked' END, decided_at = ?
              WHERE id = ? AND status IN ('pending', 'approved')`,
        args: [now.toISOString(), id],
    });
    if (result.rowsAffected === 0) return null;
    return getPickupRequest(id, target);
}

/**
 * Retrouve la demande acceptée correspondant à un code encore valable dans ce mode.
 *
 * @param code - Code normalisé (`normalizePickupCode`).
 * @param mode - Mode du site qui encaisse (`getShopMode()`) : un code de test ne vaut pas en production.
 * @param now - Instant courant.
 * @param database - Base (par défaut, Turso).
 * @returns La demande, ou `null` si le code est inconnu, d'un autre mode, expiré, révoqué ou déjà utilisé.
 */
export async function findUsablePickupCode(
    code: string,
    mode: ShopMode,
    now: Date,
    database?: PickupDatabase,
): Promise<PickupRequest | null> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT * FROM ${TABLE} WHERE code = ? AND mode = ? AND status = 'approved' AND expires_at > ?`,
        args: [code, mode, now.toISOString()],
    });
    const row = result.rows[0];
    return row ? rowToRequest(row) : null;
}

/**
 * Rattache au code la session Stripe qui vient d'être créée (la précédente, s'il y en avait une, a été
 * expirée par l'appelant).
 *
 * @param id - Identifiant de la demande.
 * @param stripeSessionId - Identifiant de la session Checkout.
 * @param database - Base (par défaut, Turso).
 */
export async function attachCheckoutSession(
    id: string,
    stripeSessionId: string,
    database?: PickupDatabase,
): Promise<void> {
    const target = await requireDatabase(database);
    await target.execute({
        sql: `UPDATE ${TABLE} SET stripe_session_id = ? WHERE id = ? AND status = 'approved'`,
        args: [stripeSessionId, id],
    });
}

/**
 * Marque le code comme utilisé une fois la commande payée.
 *
 * @param id - Identifiant de la demande.
 * @param stripeSessionId - Session Checkout payée.
 * @param now - Instant du paiement.
 * @param database - Base (par défaut, Turso).
 * @returns `true` si la demande est passée à `used` (ou l'était déjà avec cette session).
 */
export async function markPickupCodeUsed(
    id: string,
    stripeSessionId: string,
    now: Date,
    database?: PickupDatabase,
): Promise<boolean> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `UPDATE ${TABLE} SET status = 'used', used_at = ?, stripe_session_id = ?
              WHERE id = ? AND status IN ('approved', 'revoked')`,
        args: [now.toISOString(), stripeSessionId, id],
    });
    if ((result.rowsAffected ?? 0) > 0) return true;
    const current = await getPickupRequest(id, target);
    return current?.status === 'used' && current.stripeSessionId === stripeSessionId;
}
