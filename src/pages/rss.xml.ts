/**
 * @file src/pages/rss.xml.ts
 * @description Flux RSS du site (`/rss.xml`) : articles de blog, voyages, astrophotos et vidéos, prérendu au build.
 * Il se met à jour tout seul à chaque mise en production, sans action dans l'admin.
 *
 * OPTIONS ET EXEMPLES :
 * - `GET /rss.xml` : les `RSS_ITEM_LIMIT` publications les plus récentes (`loadPublications()`).
 */
import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { loadPublications, PUBLICATION_KIND_LABELS } from '@/lib/newsletter/publications';

/** Nombre de publications gardées dans le flux. */
const RSS_ITEM_LIMIT = 50;

export const GET: APIRoute = async (context) => {
    const site = context.site ?? new URL('https://www.miroirspolaires.fr');
    const publications = (await loadPublications()).slice(0, RSS_ITEM_LIMIT);
    return rss({
        title: 'Miroirs Polaires',
        description: 'Astrophotographies, galeries de photos de voyage, articles et vidéos de Miroirs Polaires.',
        site,
        items: publications.map((publication) => ({
            title: publication.title,
            link: publication.path,
            pubDate: new Date(`${publication.date}T12:00:00Z`),
            description: publication.description || undefined,
            categories: [PUBLICATION_KIND_LABELS[publication.kind]],
        })),
        customData: '<language>fr-FR</language>',
        // POURQUOI : les liens du site n'ont pas de barre finale ; le flux garde les mêmes URL canoniques.
        trailingSlash: false,
    });
};
