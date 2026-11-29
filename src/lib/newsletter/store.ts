/**
 * Données de la lettre d'information gardées dans Turso.
 *
 * Responsabilité :
 * - `newsletter_signups` : demandes d'inscription récentes, réduites à des empreintes (e-mail, client), pour
 *   plafonner les e-mails de confirmation. Les abonnés eux-mêmes sont dans Resend, pas ici.
 * - `newsletter_dispatches` : historique des envois depuis l'admin (tests et diffusions). Un index unique
 *   partiel interdit de diffuser deux fois la même publication.
 *
 * POURQUOI Turso : la production (inscription) et l'admin (local ou Preview de `dev`) partagent la même base ;
 * une diffusion faite depuis la Preview est visible partout. Tables créées au premier usage.
 *
 * WARNING: sécurité. Aucune adresse e-mail ni IP en clair : seulement des empreintes SHA-256 salées.
 */
import { createHash, randomUUID } from 'node:crypto';

/** Sous-ensemble du client libSQL utilisé ici (injectable dans les tests). */
export interface NewsletterDatabase {
    execute(statement: { sql: string; args?: (string | number | null)[] } | string): Promise<{
        rows: ArrayLike<Record<string, unknown>>;
        rowsAffected?: number;
    }>;
}

/** Plafonds des demandes d'inscription : par adresse sur 24 h, par client (IP) sur une heure. */
export const NEWSLETTER_SIGNUP_LIMITS = { perEmailPerDay: 3, perClientPerHour: 10 } as const;

const SIGNUPS_TABLE = 'newsletter_signups';
const DISPATCHES_TABLE = 'newsletter_dispatches';
const SIGNUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type DispatchMode = 'test' | 'broadcast';
export type DispatchStatus = 'sending' | 'sent' | 'failed';

export interface Dispatch {
    id: string;
    publicationKey: string;
    mode: DispatchMode;
    status: DispatchStatus;
    title: string;
    createdAt: string;
    broadcastId: string | null;
}

let defaultDatabase: Promise<NewsletterDatabase | null> | null = null;
const preparedDatabases = new WeakSet<NewsletterDatabase>();

/**
 * Base Turso par défaut, ou `null` si elle n'est pas configurée.
 *
 * @param database - Base injectée (tests).
 * @returns La base à utiliser.
 */
export async function resolveNewsletterDatabase(database?: NewsletterDatabase): Promise<NewsletterDatabase | null> {
    if (database) return database;
    // POURQUOI import dynamique : `@/lib/db` lève une exception sans TURSO_DATABASE_URL ; la route doit alors
    // répondre proprement au lieu d'échouer au chargement.
    defaultDatabase ??= import('@/lib/db').then(
        (module) => module.db as unknown as NewsletterDatabase,
        () => null,
    );
    return defaultDatabase;
}

async function ensureTables(database: NewsletterDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${SIGNUPS_TABLE} (
            email_hash TEXT NOT NULL,
            client_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        )`,
    );
    await database.execute(
        `CREATE INDEX IF NOT EXISTS ${SIGNUPS_TABLE}_email_created ON ${SIGNUPS_TABLE} (email_hash, created_at)`,
    );
    await database.execute(
        `CREATE INDEX IF NOT EXISTS ${SIGNUPS_TABLE}_client_created ON ${SIGNUPS_TABLE} (client_hash, created_at)`,
    );
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${DISPATCHES_TABLE} (
            id TEXT PRIMARY KEY,
            publication_key TEXT NOT NULL,
            mode TEXT NOT NULL,
            status TEXT NOT NULL,
            title TEXT NOT NULL,
            created_at TEXT NOT NULL,
            broadcast_id TEXT
        )`,
    );
    // WARNING: garde-fou contre la double diffusion ; ne pas retirer.
    await database.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${DISPATCHES_TABLE}_one_broadcast ON ${DISPATCHES_TABLE} (publication_key) WHERE mode = 'broadcast'`,
    );
    preparedDatabases.add(database);
}

async function requireDatabase(database?: NewsletterDatabase): Promise<NewsletterDatabase> {
    const target = await resolveNewsletterDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    await ensureTables(target);
    return target;
}

/**
 * Empreinte salée d'une valeur (e-mail, adresse IP) pour le plafonnement.
 *
 * @param kind - Nature de la valeur, mêlée au calcul pour séparer les espaces d'empreintes.
 * @param value - Valeur en clair.
 * @returns L'empreinte hexadécimale.
 */
export function hashForRateLimit(kind: 'email' | 'client', value: string): string {
    return createHash('sha256').update(`newsletter:${kind}:${value}`).digest('hex');
}

/**
 * Indique si une demande d'inscription dépasse les plafonds, et l'enregistre sinon.
 *
 * @param emailHash - Empreinte de l'adresse.
 * @param clientHash - Empreinte du client.
 * @param now - Instant courant.
 * @param database - Base injectée (tests).
 * @returns `true` si la demande doit être ignorée.
 */
export async function registerSignupAttempt(
    emailHash: string,
    clientHash: string,
    now: Date,
    database?: NewsletterDatabase,
): Promise<boolean> {
    const target = await requireDatabase(database);
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const [byEmail, byClient] = await Promise.all([
        target.execute({
            sql: `SELECT COUNT(*) AS count FROM ${SIGNUPS_TABLE} WHERE email_hash = ? AND created_at >= ?`,
            args: [emailHash, dayAgo],
        }),
        target.execute({
            sql: `SELECT COUNT(*) AS count FROM ${SIGNUPS_TABLE} WHERE client_hash = ? AND created_at >= ?`,
            args: [clientHash, hourAgo],
        }),
    ]);
    const emailCount = Number(byEmail.rows[0]?.count ?? 0);
    const clientCount = Number(byClient.rows[0]?.count ?? 0);
    if (
        emailCount >= NEWSLETTER_SIGNUP_LIMITS.perEmailPerDay ||
        clientCount >= NEWSLETTER_SIGNUP_LIMITS.perClientPerHour
    ) {
        return true;
    }
    await target.execute({
        sql: `INSERT INTO ${SIGNUPS_TABLE} (email_hash, client_hash, created_at) VALUES (?, ?, ?)`,
        args: [emailHash, clientHash, now.toISOString()],
    });
    // POURQUOI : les empreintes ne servent qu'au plafonnement ; on ne les garde pas au-delà d'une semaine.
    await target.execute({
        sql: `DELETE FROM ${SIGNUPS_TABLE} WHERE created_at < ?`,
        args: [new Date(now.getTime() - SIGNUP_RETENTION_MS).toISOString()],
    });
    return false;
}

function rowToDispatch(row: Record<string, unknown>): Dispatch {
    return {
        id: String(row.id),
        publicationKey: String(row.publication_key),
        mode: row.mode === 'broadcast' ? 'broadcast' : 'test',
        status: row.status === 'sent' ? 'sent' : row.status === 'failed' ? 'failed' : 'sending',
        title: String(row.title),
        createdAt: String(row.created_at),
        broadcastId: row.broadcast_id == null ? null : String(row.broadcast_id),
    };
}

/**
 * Derniers envois (tests et diffusions), les plus récents d'abord.
 *
 * @param limit - Nombre maximal d'envois.
 * @param database - Base injectée (tests).
 * @returns Les envois.
 */
export async function listDispatches(limit = 200, database?: NewsletterDatabase): Promise<Dispatch[]> {
    const target = await requireDatabase(database);
    const result = await target.execute({
        sql: `SELECT * FROM ${DISPATCHES_TABLE} ORDER BY created_at DESC LIMIT ?`,
        args: [Math.max(1, Math.min(limit, 500))],
    });
    return Array.from(result.rows, rowToDispatch);
}

function isUniqueViolation(error: unknown): boolean {
    return /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(String((error as Error)?.message ?? error));
}

/**
 * Réserve la diffusion d'une publication avant l'appel à Resend.
 *
 * POURQUOI réserver avant d'envoyer : deux clics rapprochés (ou deux onglets) ne doivent pas produire deux
 * diffusions. L'index unique partiel fait échouer la seconde insertion.
 *
 * @param publicationKey - Clé de la publication.
 * @param title - Titre, pour l'historique.
 * @param now - Instant courant.
 * @param database - Base injectée (tests).
 * @returns L'envoi réservé, ou `null` si la publication a déjà été diffusée (ou est en cours de diffusion).
 */
export async function claimBroadcast(
    publicationKey: string,
    title: string,
    now: Date,
    database?: NewsletterDatabase,
): Promise<Dispatch | null> {
    const target = await requireDatabase(database);
    const dispatch: Dispatch = {
        id: randomUUID(),
        publicationKey,
        mode: 'broadcast',
        status: 'sending',
        title,
        createdAt: now.toISOString(),
        broadcastId: null,
    };
    try {
        await target.execute({
            sql: `INSERT INTO ${DISPATCHES_TABLE} (id, publication_key, mode, status, title, created_at, broadcast_id) VALUES (?, ?, 'broadcast', 'sending', ?, ?, NULL)`,
            args: [dispatch.id, publicationKey, title, dispatch.createdAt],
        });
    } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
    }
    return dispatch;
}

/**
 * Termine une diffusion réservée : succès (identifiant Resend) ou échec (la réservation est libérée).
 *
 * @param dispatchId - Envoi réservé par `claimBroadcast`.
 * @param broadcastId - Identifiant Resend, ou `null` si Resend a refusé.
 * @param database - Base injectée (tests).
 */
export async function completeBroadcast(
    dispatchId: string,
    broadcastId: string | null,
    database?: NewsletterDatabase,
): Promise<void> {
    const target = await requireDatabase(database);
    if (broadcastId) {
        await target.execute({
            sql: `UPDATE ${DISPATCHES_TABLE} SET status = 'sent', broadcast_id = ? WHERE id = ?`,
            args: [broadcastId, dispatchId],
        });
        return;
    }
    // POURQUOI suppression : sans diffusion côté Resend, la publication doit pouvoir être rediffusée.
    await target.execute({ sql: `DELETE FROM ${DISPATCHES_TABLE} WHERE id = ?`, args: [dispatchId] });
}

/**
 * Enregistre un envoi de test.
 *
 * @param publicationKey - Clé de la publication.
 * @param title - Titre.
 * @param succeeded - `true` si Resend a accepté l'e-mail.
 * @param now - Instant courant.
 * @param database - Base injectée (tests).
 * @returns L'envoi enregistré.
 */
export async function recordTestDispatch(
    publicationKey: string,
    title: string,
    succeeded: boolean,
    now: Date,
    database?: NewsletterDatabase,
): Promise<Dispatch> {
    const target = await requireDatabase(database);
    const dispatch: Dispatch = {
        id: randomUUID(),
        publicationKey,
        mode: 'test',
        status: succeeded ? 'sent' : 'failed',
        title,
        createdAt: now.toISOString(),
        broadcastId: null,
    };
    await target.execute({
        sql: `INSERT INTO ${DISPATCHES_TABLE} (id, publication_key, mode, status, title, created_at, broadcast_id) VALUES (?, ?, 'test', ?, ?, ?, NULL)`,
        args: [dispatch.id, publicationKey, dispatch.status, title, dispatch.createdAt],
    });
    return dispatch;
}
