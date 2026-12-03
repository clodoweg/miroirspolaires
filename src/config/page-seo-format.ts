/**
 * Règles de forme du SEO des pages génériques, sans dépendance aux données : partagées par `page-seo.ts` et le
 * panneau de l'admin (`PageSeoPanel.tsx`), qui ne doit pas embarquer `seo.json` dans le navigateur.
 */

export type PageSeoSource = 'admin' | 'seo-json' | 'default';

/** Longueurs conseillées (Google tronque au-delà) ; l'admin les signale sans les imposer. */
export const PAGE_SEO_LIMITS = { title: 60, descriptionMin: 70, descriptionMax: 160 } as const;
/** Longueurs maximales acceptées à l'enregistrement. */
export const PAGE_SEO_MAX_LENGTH = { title: 120, description: 320 } as const;
/** Suffixe ajouté par `BaseLayout.astro` aux titres qui ne contiennent pas déjà le nom du site. */
export const SITE_NAME = 'Miroirs Polaires';

/**
 * Titre tel que l'affichent l'onglet et Google (`BaseLayout.astro` ajoute le nom du site).
 *
 * @param title - Titre de la page.
 * @returns Le titre complet.
 */
export function formatDocumentTitle(title: string): string {
    return title.includes(SITE_NAME) ? title : `${title} | ${SITE_NAME}`;
}
