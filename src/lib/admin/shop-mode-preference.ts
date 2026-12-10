/**
 * Jeu de données de la boutique affiché par l'admin (ventes réelles ou paiements de test).
 *
 * Responsabilité : lire et écrire le choix fait dans le sélecteur de la barre du haut (`AdminShopModeSwitch.tsx`),
 * gardé dans un cookie pour que la coque (`AdminLayout.astro`) et les routes `/api/admin/**` voient le même mode.
 *
 * POURQUOI un choix de l'admin et pas la clé Stripe du déploiement : l'admin tourne sur la Preview de `dev`, toujours
 * en clé de test ; s'y fier ferait afficher par défaut les paiements de test, et jamais les vraies commandes, alors que
 * la Preview et la production partagent la même base Turso.
 */
import { parseShopMode, type ShopMode } from '@/lib/shop/shop-mode';

/** Cookie qui garde le choix (`test` ou `live`). Lisible en JS : il ne contient aucun secret. */
export const ADMIN_SHOP_MODE_COOKIE = 'admin-shop-mode';

/** Mode affiché tant que l'admin n'a rien choisi : les ventes réelles, celles qui comptent. */
export const DEFAULT_ADMIN_SHOP_MODE: ShopMode = 'live';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Mode de la boutique choisi dans l'admin.
 *
 * @param cookieValue - Valeur brute du cookie `admin-shop-mode` (absente au premier passage).
 * @returns Le mode choisi, ou les ventes réelles par défaut ou pour une valeur inconnue.
 */
export function resolveAdminShopMode(cookieValue: string | undefined | null): ShopMode {
    return parseShopMode(cookieValue) ?? DEFAULT_ADMIN_SHOP_MODE;
}

/**
 * Mode d'une requête de l'admin : celui qu'elle précise, sinon celui du sélecteur.
 *
 * @param explicit - Mode passé en query ou dans le corps JSON (`?mode=`, `body.mode`).
 * @param cookies - Cookies de la requête (`Astro.cookies` ou `context.cookies`).
 * @returns Le mode à lire ou à écrire.
 */
export function readAdminShopMode(
    explicit: unknown,
    cookies: { get(name: string): { value: string } | undefined },
): ShopMode {
    return parseShopMode(explicit) ?? resolveAdminShopMode(cookies.get(ADMIN_SHOP_MODE_COOKIE)?.value);
}

/**
 * Chaîne `document.cookie` qui enregistre le choix pour un an.
 *
 * @param mode - Mode choisi.
 * @param isSecure - `true` en HTTPS (Preview), `false` en `npm run dev` sur http://localhost.
 * @returns La chaîne à affecter à `document.cookie`.
 */
export function serializeAdminShopModeCookie(mode: ShopMode, isSecure: boolean): string {
    return `${ADMIN_SHOP_MODE_COOKIE}=${mode}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${isSecure ? '; Secure' : ''}`;
}

/**
 * Enregistre le choix dans le navigateur ; la page doit ensuite être rechargée pour relire ses données.
 *
 * @param mode - Mode choisi.
 */
export function saveAdminShopModeChoice(mode: ShopMode): void {
    document.cookie = serializeAdminShopModeCookie(mode, window.location.protocol === 'https:');
}
