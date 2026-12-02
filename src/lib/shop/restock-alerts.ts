/**
 * Alertes « Me prévenir du retour en stock ».
 *
 * Responsabilité : ranger dans Turso (table `shop_restock_alerts`, créée au premier usage) les e-mails laissés sur la
 * page du livre quand il est épuisé, les lister pour l'admin, puis prévenir tout le monde d'un coup
 * (`notifyRestockAlerts`) et effacer les adresses une fois l'e-mail parti.
 *
 * POURQUOI effacer après l'envoi : l'adresse ne sert qu'à cette alerte (mentions légales) ; on ne la garde pas au-delà.
 * Comme le stock, chaque ligne porte son `mode` (`test` / `live`) : la Preview et la production partagent Turso.
 *
 * WARNING: double opt-in. Une adresse n'entre ici qu'à l'ouverture du lien de confirmation
 * (`saveConfirmedRestockAlert`, appelé par `/boutique/alerte-stock`, jeton de `restock-confirmation.ts`) : personne ne
 * peut inscrire l'adresse d'un tiers. Le plafond des demandes est appliqué en amont, avant l'envoi de l'e-mail de
 * confirmation (`/api/shop/restock-alert`). Une seule alerte par adresse et par mode.
 */
import { resolveShopDatabase, type ShopDatabase } from './shop-database';
import type { ShopMode } from './inventory';

export interface RestockAlert {
    id: number;
    createdAt: string;
    email: string;
}

const TABLE = 'shop_restock_alerts';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LENGTH = 254;

const preparedDatabases = new WeakSet<ShopDatabase>();

async function requireDatabase(database?: ShopDatabase): Promise<ShopDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    if (!preparedDatabases.has(target)) {
        await target.execute(
            `CREATE TABLE IF NOT EXISTS ${TABLE} (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mode TEXT NOT NULL,
                created_at TEXT NOT NULL,
                email TEXT NOT NULL,
                client_hash TEXT NOT NULL,
                UNIQUE (mode, email)
            )`,
        );
        await target.execute(`CREATE INDEX IF NOT EXISTS ${TABLE}_client ON ${TABLE} (client_hash, created_at)`);
        preparedDatabases.add(target);
    }
    return target;
}

/**
 * Nettoie et valide une adresse e-mail saisie sur la page du livre.
 *
 * @param raw - Valeur brute.
 * @returns L'adresse en minuscules, ou `null` si elle ne peut pas en être une.
 */
export function normalizeAlertEmail(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const email = raw.trim().toLowerCase();
    if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return null;
    return email;
}

/**
 * Enregistre une alerte confirmée par son lien, une seule fois par adresse et par mode.
 *
 * @param mode - Jeu de données (lu dans le jeton de confirmation).
 * @param email - Adresse normalisée, prouvée par le jeton.
 * @param now - Instant de la confirmation.
 * @param database - Base (par défaut, Turso).
 * @returns `created` (nouvelle alerte) ou `duplicate` (déjà confirmée).
 */
export async function saveConfirmedRestockAlert(
    mode: ShopMode,
    email: string,
    now: Date,
    database?: ShopDatabase,
): Promise<'created' | 'duplicate'> {
    const target = await requireDatabase(database);
    // POURQUOI `client_hash` vide : la colonne servait au plafond, désormais appliqué avant l'e-mail de confirmation.
    const inserted = await target.execute({
        sql: `INSERT INTO ${TABLE} (mode, created_at, email, client_hash) VALUES (?, ?, ?, '')
              ON CONFLICT (mode, email) DO NOTHING`,
        args: [mode, now.toISOString(), email],
    });
    return (inserted.rowsAffected ?? 0) > 0 ? 'created' : 'duplicate';
}

/**
 * Alertes en attente, les plus anciennes en premier.
 *
 * @param mode - Jeu de données.
 * @param database - Base (par défaut, Turso).
 * @returns Les alertes.
 */
export async function listRestockAlerts(mode: ShopMode, database?: ShopDatabase): Promise<RestockAlert[]> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT id, created_at, email FROM ${TABLE} WHERE mode = ? ORDER BY id ASC LIMIT 5000`,
        args: [mode],
    });
    return Array.from(result.rows, (row) => ({
        id: Number(row.id),
        createdAt: String(row.created_at),
        email: String(row.email),
    }));
}

/**
 * Supprime une alerte (désinscription demandée par la personne).
 *
 * @param mode - Jeu de données.
 * @param id - Identifiant de l'alerte.
 * @param database - Base (par défaut, Turso).
 * @returns `true` si une alerte a été supprimée.
 */
export async function deleteRestockAlert(mode: ShopMode, id: number, database?: ShopDatabase): Promise<boolean> {
    const target = await requireDatabase(database);
    const result = await target.execute({ sql: `DELETE FROM ${TABLE} WHERE mode = ? AND id = ?`, args: [mode, id] });
    return (result.rowsAffected ?? 0) > 0;
}

/**
 * Prévient toutes les personnes en attente, puis efface les adresses prévenues.
 *
 * @param mode - Jeu de données.
 * @param send - Envoi d'un lot d'adresses (`sendRestockEmails`) ; renvoie `true` si le lot est parti.
 * @param database - Base (par défaut, Turso).
 * @returns Le nombre de personnes prévenues et le nombre d'échecs (adresses gardées pour un nouvel essai).
 */
export async function notifyRestockAlerts(
    mode: ShopMode,
    send: (emails: string[]) => Promise<boolean>,
    database?: ShopDatabase,
): Promise<{ sent: number; failed: number }> {
    const target = await requireDatabase(database);
    const alerts = await listRestockAlerts(mode, target);
    let sent = 0;
    let failed = 0;
    // POURQUOI des lots de 100 : limite d'un envoi groupé chez Resend.
    for (let index = 0; index < alerts.length; index += 100) {
        const batch = alerts.slice(index, index + 100);
        if (await send(batch.map((alert) => alert.email))) {
            const ids = batch.map((alert) => alert.id);
            await target.execute({
                sql: `DELETE FROM ${TABLE} WHERE mode = ? AND id IN (${ids.map(() => '?').join(', ')})`,
                args: [mode, ...ids],
            });
            sent += batch.length;
        } else {
            failed += batch.length;
        }
    }
    return { sent, failed };
}
