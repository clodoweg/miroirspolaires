/**
 * Mode de la boutique (paiements de test ou ventes réelles), d'après la clé Stripe du déploiement.
 *
 * Responsabilité : module sans dépendance (ni Turso ni Stripe), lisible par la coque de l'admin pour afficher le mode
 * dans sa barre du haut. `inventory.ts` le réexporte.
 */

/** Jeu de données : chaque ligne du stock, des commandes et des demandes porte le sien. */
export type ShopMode = 'test' | 'live';

function readStripeSecretKey(): string {
    return (
        (typeof process !== 'undefined' ? process.env.STRIPE_SECRET_KEY : undefined) ||
        import.meta.env?.STRIPE_SECRET_KEY ||
        ''
    );
}

/**
 * Jeu de données de l'environnement courant, d'après la clé Stripe.
 *
 * @param secretKey - Clé secrète Stripe (par défaut `STRIPE_SECRET_KEY`).
 * @returns `live` pour une clé `sk_live_…` ou `rk_live_…`, `test` sinon.
 */
export function getShopMode(secretKey?: string): ShopMode {
    const key = secretKey ?? readStripeSecretKey();
    return /^(sk|rk)_live_/.test(key) ? 'live' : 'test';
}

/**
 * Lit un mode envoyé par l'admin.
 *
 * @param value - Valeur brute.
 * @returns Le mode, ou `null` s'il est inconnu.
 */
export function parseShopMode(value: unknown): ShopMode | null {
    return value === 'test' || value === 'live' ? value : null;
}

/**
 * Indique si une clé Stripe est définie sur ce déploiement.
 *
 * @returns `true` si `STRIPE_SECRET_KEY` est renseignée.
 */
export function isStripeConfigured(): boolean {
    return readStripeSecretKey() !== '';
}
