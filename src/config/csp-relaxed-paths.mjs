/**
 * @file src/config/csp-relaxed-paths.mjs
 * @description Pages qui gardent `'unsafe-inline'` dans `script-src`. Module sans dépendance, partagé par
 * l'intégration CSP (`src/integrations/security-headers.mjs`, en-têtes Vercel) et par `BaseLayout.astro`
 * (navigation complète vers et depuis ces pages).
 *
 * WARNING: sécurité. N'y ajouter qu'une page sans contenu saisi par un tiers, et pour un code tiers qu'on ne
 * peut pas adapter. `/boutique/parmi-les-etoiles` (page du livre, `BOOK_PAGE_PATH`) : le widget Mondial Relay
 * (jQuery, `MondialRelayModal.tsx`) insère ses propres scripts inline et attributs `onclick`, dont le contenu
 * ne nous appartient pas. Ces pages reçoivent aussi `MONDIAL_RELAY_SCRIPT_HOSTS` (`security-headers.mjs`), autorisés
 * nulle part ailleurs.
 */
export const RELAXED_SCRIPT_SRC_PATHS = ['/boutique/parmi-les-etoiles'];

/**
 * Indique si un chemin relève d'une page à `script-src` assoupli (avec ou sans barre finale).
 * @param {string} pathname - Chemin de l'URL (`location.pathname`).
 * @returns {boolean} `true` pour une page de `RELAXED_SCRIPT_SRC_PATHS`.
 */
export function isRelaxedScriptSrcPath(pathname) {
    const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    return RELAXED_SCRIPT_SRC_PATHS.includes(normalizedPath);
}
