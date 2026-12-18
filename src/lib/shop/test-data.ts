/**
 * Données de test de la boutique : aperçu et suppression.
 *
 * Responsabilité : compter puis supprimer, en une seule transaction Turso, ce que les paiements de test ont laissé
 * dans les tables de la boutique (commandes, mouvements de stock, alertes de retour en stock, demandes de remise en
 * main propre, saisies de compta et, sur demande, réglages de précommande de test). Utilisé par
 * `/api/admin/shop/test-data` et le panneau « Données de test » de `/admin/boutique`.
 *
 * WARNING: effet destructif, sans retour arrière (hors restauration d'une sauvegarde, `npm run restore-db`).
 * Le mode `test` est écrit en dur dans chaque requête et ne vient jamais de l'appelant : ce module ne peut pas
 * viser les ventes réelles.
 */
import { resolveShopDatabase, type ShopDatabase } from './shop-database';

/** Base Turso capable d'exécuter plusieurs requêtes dans une même transaction (`@libsql/client`). */
export interface ShopTestDataDatabase extends ShopDatabase {
    batch(statements: { sql: string; args?: (string | number | null)[] }[], mode: 'write'): Promise<unknown[]>;
}

/** Nombre de lignes de test, par nature. */
export interface ShopTestDataCounts {
    orders: number;
    stockMovements: number;
    pickupRequests: number;
    restockAlerts: number;
    accountingEntries: number;
    settings: number;
}

export interface PurgeShopTestDataOptions {
    /** Supprime aussi les réglages de précommande de test (sinon conservés). */
    resetSettings: boolean;
}

type CountKey = keyof ShopTestDataCounts;

interface Target {
    key: CountKey;
    table: string;
}

const TEST_ONLY = `mode = 'test'`;

const TARGETS: Target[] = [
    { key: 'pickupRequests', table: 'shop_pickup_requests' },
    { key: 'orders', table: 'shop_orders' },
    { key: 'stockMovements', table: 'shop_stock_movements' },
    { key: 'restockAlerts', table: 'shop_restock_alerts' },
    { key: 'accountingEntries', table: 'shop_accounting_entries' },
    { key: 'settings', table: 'shop_settings' },
];

const EMPTY_COUNTS: ShopTestDataCounts = {
    orders: 0,
    stockMovements: 0,
    pickupRequests: 0,
    restockAlerts: 0,
    accountingEntries: 0,
    settings: 0,
};

async function requireDatabase(database?: ShopTestDataDatabase): Promise<ShopTestDataDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    return target as ShopTestDataDatabase;
}

/**
 * Tables de la boutique présentes et pourvues d'une colonne `mode`.
 *
 * POURQUOI la colonne : `shop_pickup_requests` ne la reçoit qu'au premier usage du module des remises en main propre
 * (`pickup-codes.ts`) ; sans elle, la table est ignorée plutôt que vidée.
 */
async function listTablesWithMode(database: ShopDatabase): Promise<Set<string>> {
    const ready = new Set<string>();
    for (const { table } of TARGETS) {
        const columns = await database.execute(`PRAGMA table_info(${table})`);
        if (Array.from(columns.rows).some((column) => column.name === 'mode')) ready.add(table);
    }
    return ready;
}

/**
 * Compte les lignes que `purgeShopTestData` supprimerait.
 *
 * @param database - Base injectée (tests).
 * @returns Les nombres de lignes, par nature ; 0 pour une table absente ou sans colonne `mode`.
 * @throws Error si Turso n'est pas configuré.
 */
export async function previewShopTestData(database?: ShopTestDataDatabase): Promise<ShopTestDataCounts> {
    const target = await requireDatabase(database);
    const readyTables = await listTablesWithMode(target);
    const counts = { ...EMPTY_COUNTS };
    for (const { key, table } of TARGETS) {
        if (!readyTables.has(table)) continue;
        const result = await target.execute(`SELECT COUNT(*) AS total FROM ${table} WHERE ${TEST_ONLY}`);
        counts[key] = Number(result.rows[0]?.total ?? 0);
    }
    return counts;
}

/**
 * Supprime les données de test de la boutique, en une seule transaction : tout ou rien.
 *
 * @param options - `resetSettings` : supprime aussi les réglages de précommande de test.
 * @param database - Base injectée (tests).
 * @returns Le nombre de lignes supprimées, par nature (`settings` vaut 0 sans `resetSettings`).
 * @throws Error si Turso n'est pas configuré ou si la transaction échoue (rien n'est alors supprimé).
 */
export async function purgeShopTestData(
    options: PurgeShopTestDataOptions,
    database?: ShopTestDataDatabase,
): Promise<ShopTestDataCounts> {
    const target = await requireDatabase(database);
    const readyTables = await listTablesWithMode(target);
    const selected = TARGETS.filter(
        ({ key, table }) => readyTables.has(table) && (key !== 'settings' || options.resetSettings),
    );
    const results = await target.batch(
        selected.map(({ table }) => ({ sql: `DELETE FROM ${table} WHERE ${TEST_ONLY}` })),
        'write',
    );
    const counts = { ...EMPTY_COUNTS };
    selected.forEach(({ key }, index) => {
        const result = results[index] as { rowsAffected?: number } | undefined;
        counts[key] = Number(result?.rowsAffected ?? 0);
    });
    return counts;
}
