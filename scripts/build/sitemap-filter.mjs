/**
 * Choix des pages du sitemap (`filter` de `@astrojs/sitemap`, dans `astro.config.mjs`).
 *
 * Responsabilité : n'y laisser que des pages indexables. Une page `noindex` ou qui redirige n'y a pas sa place.
 */
const EXCLUDED_PATHS = [
    // POURQUOI : /admin et /api n'existent qu'en dev (404 en production) et ne doivent pas être indexés.
    /^\/(admin|api)(\/|$)/,
    // POURQUOI : fragments des tiroirs de la vue liste des astrophotos, sans <head>, chargés par GalleryGrid.
    /^\/astrophotographies\/[^/]+\/tiroir\/?$/,
    // POURQUOI : pages de résultat du formulaire d'abonnement, sans intérêt pour la recherche.
    /^\/newsletter\/(envoye|confirme|confirmer|erreur|desinscription)\/?$/,
    // POURQUOI : anciennes adresses, simples redirections vers /carte-du-ciel?mode=catalogue.
    /^\/carte-du-ciel\/[^/]+\/?$/,
    // POURQUOI : /boutique redirige vers la page du livre ; les deux autres sont en noindex.
    /^\/boutique(\/(confirmation|alerte-stock))?\/?$/,
];

/**
 * @param {string} pageUrl - URL absolue de la page.
 * @param {boolean} isShopEnabled - Boutique activée (`isBoutiqueEnabled`) ; sinon ses pages et les CGV sont exclues.
 * @returns {boolean} `true` si la page doit figurer dans le sitemap.
 */
export function isSitemapPage(pageUrl, isShopEnabled) {
    const { pathname } = new URL(pageUrl);
    if (EXCLUDED_PATHS.some((pattern) => pattern.test(pathname))) return false;
    return isShopEnabled || !/^\/(boutique|cgv)(\/|$)/.test(pathname);
}
