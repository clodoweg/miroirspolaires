/**
 * Accès à Turso pour la boutique.
 *
 * Responsabilité : fournir le client libSQL partagé par les modules de la boutique (demandes de remise en main
 * propre, stock, commandes), ou `null` quand Turso n'est pas configuré, et le type minimal injectable dans les tests.
 *
 * POURQUOI Turso : la production (`/api/shop/**`, page du livre) et l'admin (local ou Preview de `dev`) partagent
 * la même base ; une décision prise dans l'admin vaut aussitôt sur le site, sans redéploiement.
 */

/** Sous-ensemble du client libSQL utilisé par la boutique (injectable dans les tests). */
export interface ShopDatabase {
    execute(statement: { sql: string; args?: (string | number | null)[] } | string): Promise<{
        rows: ArrayLike<Record<string, unknown>>;
        rowsAffected?: number;
    }>;
}

let defaultDatabase: Promise<ShopDatabase | null> | null = null;

/**
 * Base Turso par défaut, ou `null` si elle n'est pas configurée.
 *
 * @param database - Base injectée (tests).
 * @returns La base à utiliser.
 */
export async function resolveShopDatabase(database?: ShopDatabase): Promise<ShopDatabase | null> {
    if (database) return database;
    // POURQUOI import dynamique : `@/lib/db` lève une exception sans TURSO_DATABASE_URL ; la boutique doit
    // alors refuser proprement ce qui dépend de Turso au lieu de faire échouer toute la route.
    defaultDatabase ??= import('@/lib/db').then(
        (module) => module.db as unknown as ShopDatabase,
        () => null,
    );
    return defaultDatabase;
}
