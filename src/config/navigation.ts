/**
 * Navigation Configuration
 *
 * Defines the main site navigation items with labels, paths, and dropdowns.
 */

import type { AdminAccessMode } from '../lib/admin/auth/config';
import { BOOK_PAGE_PATH, isBoutiqueEnabled } from './shop';
import { ADMIN_PAGES, isAdminPageAvailable } from './admin-sections';

/** Icônes des menus (`src/components/navbar/NavIcon.astro`). */
export type NavIconName = 'portfolio' | 'contenus' | 'boutique' | 'outils' | 'infos' | 'admin';

export interface NavItem {
    label: string;
    href?: string;
    children?: { label: string; href: string }[];
    /** Icône de la carte du menu mobile. */
    icon?: NavIconName;
}

/**
 * Liste de base de tous les éléments de navigation du site.
 */
const baseNavItems: NavItem[] = [
    {
        label: 'Portfolio',
        icon: 'portfolio',
        children: [
            { label: 'Astrophotographies', href: '/astrophotographies' },
            { label: 'Voyages', href: '/voyages' },
        ],
    },
    {
        label: 'Contenus',
        icon: 'contenus',
        children: [
            { label: 'Blog', href: '/blog' },
            { label: 'Vidéos', href: '/videos' },
        ],
    },
    {
        label: 'Boutique',
        icon: 'boutique',
        children: [{ label: 'Parmi les étoiles', href: BOOK_PAGE_PATH }],
    },
    {
        label: 'Outils',
        icon: 'outils',
        children: [
            { label: 'Carte du Ciel', href: '/carte-du-ciel' },
            { label: 'Objets du ciel', href: '/objets' },
            { label: 'Catalogues', href: '/catalogues' },
            { label: 'Recommandations', href: '/recommandations' },
            { label: 'Exoplanètes', href: '/outils/exoplanetes' },
            { label: 'Étoiles Variables', href: '/outils/etoiles-variables' },
            { label: 'Comètes', href: '/outils/cometes' },
            { label: 'Astéroïdes', href: '/outils/asteroides' },
        ],
    },
    {
        label: 'En savoir plus',
        icon: 'infos',
        children: [
            { label: 'À propos', href: '/a-propos' },
            { label: 'Observatoires', href: '/observatoires' },
            { label: 'Statistiques', href: '/statistiques' },
            { label: "S'abonner", href: '/newsletter' },
        ],
    },
];

/**
 * Retourne la liste des éléments de navigation principale, filtrée dynamiquement.
 *
 * POURQUOI :
 * L'entrée "Boutique" ne doit être visible dans les menus (Desktop, Mobile, Footer)
 * que si la variable d'environnement ENABLE_BOUTIQUE est explicitement à 'true'.
 *
 * OPTIONS ET EXEMPLES :
 * - `const items = getNavItems();`
 * - Si `ENABLE_BOUTIQUE=true` : inclut "Boutique".
 * - Si `ENABLE_BOUTIQUE` est absent ou false : "Boutique" est masqué.
 *
 * @returns Tableau d'éléments de navigation conformes à `NavItem[]`.
 */
export function getNavItems(): NavItem[] {
    const boutiqueActive = isBoutiqueEnabled();
    return baseNavItems.filter((item) => item.label !== 'Boutique' || boutiqueActive);
}

/**
 * Menu déroulant « Admin » de la barre de navigation.
 *
 * WARNING: ne jamais lier `/admin` depuis le site public. Le menu n'existe qu'en `npm run dev` (mode
 * `local`) et dans le build de la Preview de la branche de contenu (mode `remote`) ; la production et
 * les autres Previews (`disabled`) n'en ont pas.
 *
 * @param mode - Mode d'accès à l'admin (`getAdminAccessMode()`), évalué au build pour les pages prérendues.
 * @returns L'entrée de menu, ou `null` quand l'admin n'existe pas dans cet environnement.
 */
export function getAdminNavItem(mode: AdminAccessMode): NavItem | null {
    if (mode === 'disabled') return null;
    // POURQUOI : quelques raccourcis seulement ; la navigation complète est la barre latérale de l'admin.
    const entries = ADMIN_PAGES.filter((page) => page.inNavbar && isAdminPageAvailable(page, mode));
    return {
        label: 'Admin',
        icon: 'admin',
        children: entries.map((page) => ({ label: page.navbarLabel ?? page.group ?? page.label, href: page.href })),
    };
}

/**
 * Indique si un lien de menu correspond à la page affichée.
 *
 * @param href - Lien du menu.
 * @param currentPath - Chemin de la page (`Astro.url.pathname`).
 * @returns `true` pour la page elle-même ou l'une de ses sous-pages ; l'accueil seulement sur `/`.
 */
export function isNavHrefActive(href: string, currentPath: string): boolean {
    if (href === '/') return currentPath === '/';
    return currentPath === href || currentPath.startsWith(href.endsWith('/') ? href : `${href}/`);
}

/**
 * Aperçu des pages d'un menu, affiché sous son titre dans le menu mobile.
 *
 * @param children - Pages du menu.
 * @returns Les noms séparés par « · » jusqu'à trois pages ; au-delà, le nombre et les deux premières.
 */
export function describeNavChildren(children: { label: string }[]): string {
    if (children.length <= 3) return children.map((child) => child.label).join(' · ');
    return `${children.length} pages · ${children[0].label}, ${children[1].label}…`;
}
