/**
 * Redirections permanentes des adresses de l'ancien site, encore présentes dans les moteurs de recherche.
 *
 * Responsabilité : table lue par `redirects` dans `astro.config.mjs` (l'adaptateur Vercel en fait des 301).
 * POURQUOI : sans elles, les liens acquis par l'ancien site menaient à une 404. Ajouter ici toute adresse
 * en 404 signalée par la Search Console qui a un équivalent sur le site actuel.
 */
const OLD_BLOG = '/blog-et-publications-en-tout-genre';

/** @type {Record<string, string>} Ancien chemin → chemin actuel. */
export const LEGACY_REDIRECTS = {
    '/a-propos-de-julien-bourdette': '/a-propos',
    [OLD_BLOG]: '/blog',
    [`${OLD_BLOG}/la-nebuleuse-du-crabe-m1`]: '/astrophotographies/nebuleuse-du-crabe-m1-1176455',
    [`${OLD_BLOG}/les-dragons-combattants-ngc-6188`]:
        '/astrophotographies/dragons-combattants-de-l-autel-ngc-6188-1092164',
    [`${OLD_BLOG}/la-nebuleuse-running-chicken-ic-2944`]:
        '/astrophotographies/nebuleuse-running-chicken-ic-2948-1038945',
};
