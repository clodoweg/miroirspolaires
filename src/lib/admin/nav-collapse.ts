/**
 * Sections repliées de la barre latérale de l'admin.
 *
 * Responsabilité : lire et écrire la liste des sections repliées (Publications, Boutique…) dans un cookie, que
 * `AdminSidebar.astro` lit au rendu et que le script d'`AdminLayout.astro` met à jour à chaque pliage.
 *
 * POURQUOI un cookie plutôt que `localStorage` : la barre est rendue côté serveur à chaque navigation ; lue au rendu,
 * elle arrive déjà dans le bon état, sans section qui se replie après coup.
 */

/** Nom du cookie (identifiants de sections séparés par des virgules). */
export const ADMIN_NAV_COLLAPSED_COOKIE = 'admin_nav_collapsed';

/** Durée de conservation du choix : un an. */
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * Sections repliées d'après la valeur du cookie.
 *
 * @param value - Valeur brute du cookie, absente si le cookie n'existe pas.
 * @param knownIds - Identifiants des sections du registre ; les autres valeurs sont ignorées.
 * @returns Les identifiants repliés, sans doublon.
 */
export function parseCollapsedSections(value: string | undefined | null, knownIds: readonly string[]): Set<string> {
    if (!value) return new Set();
    const known = new Set(knownIds);
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        // POURQUOI : un cookie modifié à la main ne doit pas casser le rendu de la barre.
    }
    return new Set(
        decoded
            .split(',')
            .map((id) => id.trim())
            .filter((id) => known.has(id)),
    );
}

/**
 * Cookie à écrire après un pliage ou un dépliage.
 *
 * @param collapsed - Sections repliées.
 * @returns La chaîne pour `document.cookie`, limitée à `/admin`.
 */
export function buildCollapsedSectionsCookie(collapsed: Iterable<string>): string {
    const value = encodeURIComponent([...new Set(collapsed)].sort().join(','));
    return `${ADMIN_NAV_COLLAPSED_COOKIE}=${value}; Path=/admin; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

/**
 * Valeur du cookie dans `document.cookie`.
 *
 * @param cookieHeader - Contenu de `document.cookie`.
 * @returns La valeur brute, ou `undefined`.
 */
export function readCollapsedSectionsCookie(cookieHeader: string): string | undefined {
    const prefix = `${ADMIN_NAV_COLLAPSED_COOKIE}=`;
    return cookieHeader
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(prefix))
        ?.slice(prefix.length);
}
