/**
 * Disposition du tableau de bord de l'admin, rangée dans Turso.
 *
 * Responsabilité : lire et écrire la disposition (`dashboard-layout.ts`) dans la table `admin_preferences`
 * (clé → JSON), créée à la première écriture.
 *
 * POURQUOI Turso : la même base sert l'admin local et la Preview de `dev` ; la disposition suit donc Julien d'un
 * navigateur, d'un appareil et d'un mode à l'autre. Le `localStorage` n'en garde qu'une copie pour l'affichage
 * immédiat.
 */
import { isDefaultDashboardLayout, normalizeDashboardLayout, type DashboardLayout } from './dashboard-layout';

/** Sous-ensemble du client libSQL utilisé ici (injectable dans les tests). */
export interface PreferencesDatabase {
    execute(statement: { sql: string; args?: string[] } | string): Promise<{
        rows: ArrayLike<Record<string, unknown>>;
    }>;
}

const TABLE = 'admin_preferences';
const LAYOUT_KEY = 'dashboard-layout';

const preparedDatabases = new WeakSet<PreferencesDatabase>();

/**
 * Base Turso de l'admin, `null` sans `TURSO_DATABASE_URL`.
 *
 * @returns Le client, ou `null`.
 */
export async function resolvePreferencesDatabase(): Promise<PreferencesDatabase | null> {
    // POURQUOI import dynamique : `@/lib/db` lève une exception sans TURSO_DATABASE_URL.
    return import('@/lib/db').then(
        (module) => module.db as unknown as PreferencesDatabase,
        () => null,
    );
}

async function ensureTable(database: PreferencesDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    );
    preparedDatabases.add(database);
}

/**
 * Lit la disposition enregistrée.
 *
 * @param database - Base Turso.
 * @returns La disposition, `null` si aucune n'est enregistrée (table absente comprise).
 */
export async function loadDashboardLayout(database: PreferencesDatabase): Promise<DashboardLayout | null> {
    await ensureTable(database);
    const result = await database.execute({ sql: `SELECT value FROM ${TABLE} WHERE key = ?`, args: [LAYOUT_KEY] });
    const stored = result.rows[0]?.value;
    if (typeof stored !== 'string') return null;
    try {
        return normalizeDashboardLayout(JSON.parse(stored));
    } catch {
        return null;
    }
}

/**
 * Enregistre la disposition, une fois remise d'aplomb ; la disposition par défaut efface la ligne.
 *
 * @param database - Base Turso.
 * @param value - Disposition reçue du navigateur (non vérifiée).
 * @returns La disposition enregistrée.
 */
export async function saveDashboardLayout(database: PreferencesDatabase, value: unknown): Promise<DashboardLayout> {
    const layout = normalizeDashboardLayout(value);
    await ensureTable(database);
    if (isDefaultDashboardLayout(layout)) {
        await database.execute({ sql: `DELETE FROM ${TABLE} WHERE key = ?`, args: [LAYOUT_KEY] });
    } else {
        await database.execute({
            sql: `INSERT INTO ${TABLE} (key, value, updated_at) VALUES (?, ?, ?)
                  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            args: [LAYOUT_KEY, JSON.stringify(layout), new Date().toISOString()],
        });
    }
    return layout;
}
