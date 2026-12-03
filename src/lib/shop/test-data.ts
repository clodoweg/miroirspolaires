/**
 * Données de test de la boutique : aperçu et suppression.
 *
 * Responsabilité : compter puis supprimer, en une seule transaction Turso, ce que les paiements de test ont laissé
 * dans les tables de la boutique (commandes, mouvements de stock, alertes de retour en stock, demandes de remise en
 * main propre payées en test et, sur demande, réglages de précommande de test). Utilisé par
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
    /** Condition SQL qui désigne les lignes de test, sans paramètre fourni par l'appelant. */
    where: (existingTables: Set<string>) => string;
}

const ORDERS_TABLE = 'shop_orders';
const PICKUP_TABLE = 'shop_pickup_requests';

/**
 * POURQUOI cette condition : les demandes de remise en main propre n'ont pas de colonne `mode`. Seule la session
 * Stripe payée (`cs_test_…`) les rattache aux tests ; une demande en attente, acceptée, refusée ou révoquée peut
 * venir d'un vrai client et n'est jamais supprimée. Par prudence, une demande rattachée à une commande hors test est
 * gardée même si sa session porte le préfixe de test.
 */
function testPickupCondition(existingTables: Set<string>): string {
    const paidInTest = `stripe_session_id LIKE 'cs\\_test\\_%' ESCAPE '\\'`;
    if (!existingTables.has(ORDERS_TABLE)) return paidInTest;
    return `${paidInTest} AND NOT EXISTS (
        SELECT 1 FROM ${ORDERS_TABLE} WHERE ${ORDERS_TABLE}.pickup_request_id = ${PICKUP_TABLE}.id
            AND ${ORDERS_TABLE}.mode <> 'test'
    )`;
}

const TEST_ONLY = () => `mode = 'test'`;

// POURQUOI cet ordre : les demandes de remise en main propre sont lues avant que les commandes de test ne
// disparaissent, la condition qui les protège s'appuyant sur `shop_orders`.
const TARGETS: Target[] = [
    { key: 'pickupRequests', table: PICKUP_TABLE, where: testPickupCondition },
    { key: 'orders', table: ORDERS_TABLE, where: TEST_ONLY },
    { key: 'stockMovements', table: 'shop_stock_movements', where: TEST_ONLY },
    { key: 'restockAlerts', table: 'shop_restock_alerts', where: TEST_ONLY },
    { key: 'settings', table: 'shop_settings', where: TEST_ONLY },
];

const EMPTY_COUNTS: ShopTestDataCounts = {
    orders: 0,
    stockMovements: 0,
    pickupRequests: 0,
    restockAlerts: 0,
    settings: 0,
};

async function requireDatabase(database?: ShopTestDataDatabase): Promise<ShopTestDataDatabase> {
    const target = await resolveShopDatabase(database);
    if (!target) throw new Error('Turso non configuré');
    return target as ShopTestDataDatabase;
}

async function listExistingTables(database: ShopDatabase): Promise<Set<string>> {
    const names = TARGETS.map((target) => `'${target.table}'`).join(', ');
    const result = await database.execute(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${names})`);
    return new Set(Array.from(result.rows, (row) => String(row.name)));
}

/**
 * Compte les lignes que `purgeShopTestData` supprimerait.
 *
 * @param database - Base injectée (tests).
 * @returns Les nombres de lignes, par nature ; 0 pour une table absente.
 * @throws Error si Turso n'est pas configuré.
 */
export async function previewShopTestData(database?: ShopTestDataDatabase): Promise<ShopTestDataCounts> {
    const target = await requireDatabase(database);
    const existingTables = await listExistingTables(target);
    const counts = { ...EMPTY_COUNTS };
    for (const { key, table, where } of TARGETS) {
        if (!existingTables.has(table)) continue;
        const result = await target.execute(`SELECT COUNT(*) AS total FROM ${table} WHERE ${where(existingTables)}`);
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
    const existingTables = await listExistingTables(target);
    const selected = TARGETS.filter(
        ({ key, table }) => existingTables.has(table) && (key !== 'settings' || options.resetSettings),
    );
    const results = await target.batch(
        selected.map(({ table, where }) => ({ sql: `DELETE FROM ${table} WHERE ${where(existingTables)}` })),
        'write',
    );
    const counts = { ...EMPTY_COUNTS };
    selected.forEach(({ key }, index) => {
        const result = results[index] as { rowsAffected?: number } | undefined;
        counts[key] = Number(result?.rowsAffected ?? 0);
    });
    return counts;
}
