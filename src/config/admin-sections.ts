/**
 * Registre des pages de l'administration
 *
 * Responsabilité : source unique de la structure de `/admin`. Il alimente la barre latérale, le fil d'Ariane et
 * les onglets d'`AdminLayout.astro`, la palette de commandes (⌘K), la disponibilité de chaque page selon le mode
 * (local ou distant) et les redirections des anciennes URL (`src/pages/admin/[...legacy].astro`).
 *
 * WARNING: le site public ne lie jamais `/admin` (plus de menu « Admin » dans sa barre de navigation) : on y
 * accède par l'URL de la Preview de `dev` ou par `npm run dev`.
 *
 * POURQUOI un registre : la liste des pages était recopiée dans quatre endroits (menu, titres, pages prêtes
 * à distance, tableau de bord distant), qui avaient fini par diverger.
 *
 * WARNING: ce fichier ne protège rien. Les pages restent gardées par `isAdminGranted()` et les routes API
 * par `requireAdmin()` et `remote-capabilities.ts`. `availability` ne sert qu'à l'affichage.
 */
import type { ShopMode } from '@/lib/shop/shop-mode';

/** Où une page fonctionne : partout, seulement en `npm run dev`, ou seulement sur l'admin distant. */
export type AdminPageAvailability = 'both' | 'local' | 'remote';

/** Mode d'affichage de l'admin (les modes `disabled` n'ont pas d'admin). */
export type AdminDisplayMode = 'local' | 'remote';

export interface AdminPage {
    /** Identifiant passé à `AdminLayout` (`active`). */
    id: AdminPageId;
    /** Libellé du menu et du fil d'Ariane. */
    label: string;
    /**
     * Groupe de pages sœurs (« Blog » dans « Publications ») : la barre latérale n'en montre qu'une entrée, qui mène
     * à la première page du groupe, et l'en-tête de page affiche le groupe en onglets.
     */
    group?: string;
    /** URL de la page. */
    href: string;
    /** Une phrase : à quoi sert la page. */
    description: string;
    availability: AdminPageAvailability;
    /** Anciennes URL, redirigées vers `href`. */
    legacyHrefs?: string[];
}

/** Lien vers un service extérieur (Stripe…), listé dans la navigation sous les pages de sa section. */
export interface AdminExternalLink {
    id: string;
    label: string;
    /** Une phrase : ce qu'on y trouve. */
    description: string;
    /**
     * URL selon le jeu de données de la boutique affiché par l'admin (sélecteur « Réel / Test » de la barre du haut).
     */
    href: (shopMode: ShopMode) => string;
}

export interface AdminSection {
    id: string;
    label: string;
    pages: AdminPage[];
    /** Liens extérieurs de la section, ouverts dans un nouvel onglet. */
    externalLinks?: AdminExternalLink[];
}

/**
 * Page des paiements du tableau de bord Stripe, en mode réel ou test.
 *
 * POURQUOI pas d'identifiant de compte dans l'URL : Stripe ouvre le compte connecté, et le dépôt public ne doit pas
 * exposer l'identifiant `acct_…`.
 *
 * @param shopMode - `live` pour les ventes réelles, `test` pour les paiements de test.
 * @returns L'URL du tableau de bord Stripe.
 */
export function getStripeDashboardUrl(shopMode: ShopMode): string {
    return shopMode === 'test' ? 'https://dashboard.stripe.com/test/payments' : 'https://dashboard.stripe.com/payments';
}

/** Lien vers le tableau de bord Stripe (paiements, remboursements, virements). */
export const STRIPE_DASHBOARD_LINK: AdminExternalLink = {
    id: 'stripe',
    label: 'Stripe',
    description: 'Tableau de bord Stripe : paiements, remboursements et virements.',
    href: getStripeDashboardUrl,
};

export type AdminPageId =
    | 'dashboard'
    | 'audience'
    | 'astrophotos'
    | 'astro-import'
    | 'astro-textes'
    | 'pages'
    | 'blog'
    | 'blog-images'
    | 'voyages'
    | 'voyages-images'
    | 'videos'
    | 'database'
    | 'db-exoplanets'
    | 'db-variable-stars'
    | 'db-comets'
    | 'db-asteroids'
    | 'db-catalogues'
    | 'upstream'
    | 'seo'
    | 'lighthouse'
    | 'r2'
    | 'cache'
    | 'backups'
    | 'scripts'
    | 'shop-pickup'
    | 'shop-orders'
    | 'shop-stock'
    | 'shop-alerts'
    | 'shop-accounting'
    | 'publication'
    | 'newsletter'
    | 'journal'
    | 'diagnostic';

/** Page d'accueil de l'admin, hors section. */
export const ADMIN_DASHBOARD: AdminPage = {
    id: 'dashboard',
    label: 'Tableau de bord',
    href: '/admin',
    description: "Vue d'ensemble et actions en attente.",
    availability: 'both',
};

/**
 * Mise en production, hors section, juste sous le tableau de bord.
 *
 * POURQUOI en tête : c'est l'action la plus lourde de l'admin ; rangée en premier dans « Système », dernière section,
 * elle passait sous le pli d'un écran de 900 px.
 */
export const ADMIN_RELEASE: AdminPage = {
    id: 'publication',
    label: 'Mise en production',
    href: '/admin/publication',
    description: 'Publier sur le site public les modifications validées sur dev.',
    availability: 'remote',
};

/** Pages hors section, en tête de la barre latérale. */
export const ADMIN_TOP_PAGES: AdminPage[] = [ADMIN_DASHBOARD, ADMIN_RELEASE];

/** Sections de la barre latérale, dans l'ordre d'usage (publier, vendre, contrôler, données, système). */
export const ADMIN_SECTIONS: AdminSection[] = [
    {
        id: 'publications',
        label: 'Publications',
        pages: [
            {
                id: 'astrophotos',
                label: 'Catalogue',
                group: 'Astrophotos',
                href: '/admin/astrophotos',
                description: 'Catalogue des astrophotos, complétude et fiches.',
                availability: 'both',
            },
            {
                id: 'astro-import',
                label: 'Importer',
                group: 'Astrophotos',
                href: '/admin/astrophotos/importer',
                description: 'Mise à jour depuis AstroBin : scrape, traitement, envoi sur R2.',
                availability: 'both',
            },
            {
                id: 'astro-textes',
                label: 'Fiches & textes',
                group: 'Astrophotos',
                href: '/admin/astrophotos/textes',
                description: 'Descriptions SEO et alts des astrophotos, photo par photo.',
                availability: 'both',
            },
            {
                id: 'blog',
                label: 'Articles',
                group: 'Blog',
                href: '/admin/blog',
                description: 'Articles : liste, édition et images.',
                availability: 'both',
            },
            {
                id: 'blog-images',
                label: 'Images & textes',
                group: 'Blog',
                href: '/admin/blog/images',
                description: 'Images sur R2, dimensions, versions web, alts et SEO manquants.',
                availability: 'both',
            },
            {
                id: 'voyages',
                label: 'Récits',
                group: 'Voyages',
                href: '/admin/voyages',
                description: 'Récits de voyage : liste, édition et galeries.',
                availability: 'both',
            },
            {
                id: 'voyages-images',
                label: 'Images & textes',
                group: 'Voyages',
                href: '/admin/voyages/images',
                description: 'Images sur R2, dimensions, versions web, alts et SEO manquants.',
                availability: 'both',
            },
            {
                id: 'videos',
                label: 'Vidéos',
                href: '/admin/videos',
                description: 'Vidéos YouTube : fiche, texte et vignette.',
                availability: 'both',
            },
            {
                id: 'pages',
                label: 'Pages du site',
                href: '/admin/pages',
                description:
                    'Titre et description SEO des pages fixes (accueil, sections, outils, boutique…), modifiables.',
                availability: 'both',
            },
            {
                id: 'newsletter',
                label: 'Newsletter',
                href: '/admin/newsletter',
                description: 'Annoncer une nouvelle publication aux abonnés par e-mail (test en local).',
                availability: 'both',
                legacyHrefs: ['/admin/publication/diffusion'],
            },
        ],
    },
    {
        id: 'boutique',
        label: 'Boutique',
        pages: [
            {
                id: 'shop-orders',
                label: 'Commandes',
                href: '/admin/boutique/commandes',
                description: 'Commandes payées : envois Mondial Relay, remises en main propre, précommandes.',
                availability: 'both',
            },
            {
                id: 'shop-pickup',
                label: 'Remises en main propre',
                href: '/admin/boutique',
                description: 'Demandes de remise en main propre : accepter, refuser, codes envoyés.',
                availability: 'both',
            },
            {
                id: 'shop-stock',
                label: 'Stock & précommande',
                href: '/admin/boutique/stock',
                description: 'Stock, arrivées de livres, dons, corrections et mode précommande.',
                availability: 'both',
            },
            {
                id: 'shop-alerts',
                label: 'Alertes de retour',
                href: '/admin/boutique/alertes',
                description: 'Personnes à prévenir quand le livre revient en stock, et envoi de l’e-mail.',
                availability: 'both',
            },
            {
                id: 'shop-accounting',
                label: 'Compta',
                href: '/admin/boutique/compta',
                description: 'Recettes, dépenses, tirages et ce qu’il faut mettre de côté pour l’URSSAF.',
                availability: 'both',
            },
        ],
        externalLinks: [STRIPE_DASHBOARD_LINK],
    },
    {
        id: 'qualite',
        label: 'Qualité',
        pages: [
            {
                id: 'seo',
                label: 'Audit SEO',
                href: '/admin/qualite/seo',
                description: 'Couverture des descriptions, des alts et des données structurées.',
                availability: 'both',
                legacyHrefs: ['/admin/seo'],
            },
            {
                id: 'lighthouse',
                label: 'Performance',
                href: '/admin/qualite/performance',
                description: 'Dernier rapport Lighthouse et Core Web Vitals.',
                availability: 'both',
                legacyHrefs: ['/admin/lighthouse'],
            },
            {
                id: 'audience',
                label: 'Statistiques',
                href: '/admin/audience',
                description:
                    'Mesure d’audience Umami : visiteurs, pages, sources, pays, appareils et événements, par période.',
                availability: 'both',
            },
        ],
    },
    {
        id: 'donnees',
        label: 'Données astro',
        pages: [
            {
                id: 'database',
                label: 'État des données',
                href: '/admin/donnees',
                description: 'Tables Turso et instantanés de catalogues : volumes et dernières mises à jour.',
                availability: 'both',
                legacyHrefs: ['/admin/database'],
            },
            {
                id: 'db-exoplanets',
                label: 'Exoplanètes',
                group: "Tables d'objets",
                href: '/admin/donnees/exoplanetes',
                description: 'Table Turso des exoplanètes (NASA, VarAstro) : statistiques et mise à jour.',
                availability: 'both',
            },
            {
                id: 'db-variable-stars',
                label: 'Étoiles variables',
                group: "Tables d'objets",
                href: '/admin/donnees/etoiles-variables',
                description:
                    'Table Turso des étoiles variables (AAVSO VSX, Gaia) : statistiques, contrôle, cross-match.',
                availability: 'both',
            },
            {
                id: 'db-comets',
                label: 'Comètes',
                group: "Tables d'objets",
                href: '/admin/donnees/cometes',
                description: 'Table Turso des comètes : statistiques et mise à jour.',
                availability: 'both',
            },
            {
                id: 'db-asteroids',
                label: 'Astéroïdes',
                group: "Tables d'objets",
                href: '/admin/donnees/asteroides',
                description: 'Table Turso des astéroïdes : statistiques et mise à jour.',
                availability: 'both',
            },
            {
                id: 'db-catalogues',
                label: 'Catalogues',
                href: '/admin/donnees/catalogues',
                description: 'Instantanés versionnés des catalogues du ciel profond (src/data/catalogues/).',
                availability: 'both',
            },
            {
                id: 'upstream',
                label: 'Routes CDS',
                href: '/admin/donnees/routes-cds',
                description: 'Ordre de priorité des miroirs SIMBAD, VizieR et Sesame.',
                availability: 'both',
                legacyHrefs: ['/admin/upstream'],
            },
        ],
    },
    {
        id: 'systeme',
        label: 'Système',
        pages: [
            {
                id: 'r2',
                label: 'Stockage R2',
                href: '/admin/infra/r2',
                description: 'Inventaire du bucket R2, fichiers orphelins et synchronisation (en local).',
                availability: 'both',
                legacyHrefs: ['/admin/r2'],
            },
            {
                id: 'cache',
                label: 'Cache CDN & Worker',
                href: '/admin/infra/cache',
                description: "État du worker d'images, préchauffage et purge du cache.",
                availability: 'both',
                legacyHrefs: ['/admin/cache'],
            },
            {
                id: 'backups',
                label: 'Sauvegardes',
                href: '/admin/infra/sauvegardes',
                description: 'Sauvegardes de la base Turso : état, liste et lancement.',
                availability: 'both',
            },
            {
                id: 'scripts',
                label: 'Scripts',
                href: '/admin/infra/scripts',
                description: 'Tous les scripts, avec leurs options.',
                availability: 'both',
                legacyHrefs: ['/admin/scripts'],
            },
            {
                id: 'journal',
                label: 'Journal',
                href: '/admin/infra/journal',
                description: 'Qui a modifié quoi, et quand.',
                availability: 'remote',
                legacyHrefs: ['/admin/journal', '/admin/publication/journal'],
            },
            {
                id: 'diagnostic',
                label: 'Diagnostic',
                href: '/admin/infra/diagnostic',
                description: 'Variables de configuration, et accès de l’admin distant au dépôt et à R2.',
                availability: 'both',
                legacyHrefs: ['/admin/diagnostic', '/admin/publication/diagnostic'],
            },
        ],
    },
];

/** Toutes les pages, tableau de bord compris. */
export const ADMIN_PAGES: AdminPage[] = [...ADMIN_TOP_PAGES, ...ADMIN_SECTIONS.flatMap((section) => section.pages)];

/**
 * Nom complet d'une page, groupe compris (« Blog › Images & textes »).
 *
 * @param page - Page du registre.
 * @returns Le libellé, préfixé du groupe s'il y en a un.
 */
export function getAdminPageTitle(page: AdminPage): string {
    return page.group ? `${page.group} › ${page.label}` : page.label;
}

/**
 * Retrouve une page du registre.
 *
 * @param id - Identifiant de la page.
 * @returns La page.
 * @throws Error si l'identifiant est inconnu (erreur de programmation).
 */
export function getAdminPage(id: AdminPageId): AdminPage {
    const page = ADMIN_PAGES.find((candidate) => candidate.id === id);
    if (!page) throw new Error(`Page d'admin inconnue : ${id}`);
    return page;
}

/**
 * Retrouve la section d'une page.
 *
 * @param id - Identifiant de la page.
 * @returns La section, ou `undefined` pour une page hors section (tableau de bord, mise en production).
 */
export function getAdminSectionOf(id: AdminPageId): AdminSection | undefined {
    return ADMIN_SECTIONS.find((section) => section.pages.some((page) => page.id === id));
}

/** Entrée de la barre latérale : une page seule, ou un groupe de pages sœurs. */
export interface AdminNavEntry {
    /** Libellé : celui du groupe, ou celui de la page seule. */
    label: string;
    /** Première page du groupe, ou la page seule. */
    href: string;
    /** Pages couvertes par l'entrée (une seule hors groupe). */
    pages: AdminPage[];
}

/**
 * Entrées de la barre latérale d'une section : chaque groupe n'y prend qu'une ligne.
 *
 * POURQUOI : une barre à un seul niveau se lit d'un coup d'œil ; les pages d'un groupe sont des onglets de
 * l'en-tête (`getAdminGroupTabs`).
 *
 * @param section - Section du registre.
 * @returns Les entrées, dans l'ordre des pages.
 */
export function getAdminNavEntries(section: AdminSection): AdminNavEntry[] {
    const entries: AdminNavEntry[] = [];
    for (const page of section.pages) {
        const existing = page.group ? entries.find((entry) => entry.pages[0].group === page.group) : undefined;
        if (existing) existing.pages.push(page);
        else entries.push({ label: page.group ?? page.label, href: page.href, pages: [page] });
    }
    return entries;
}

/**
 * Onglets d'une page qui appartient à un groupe.
 *
 * @param id - Identifiant de la page affichée.
 * @returns Les pages sœurs, page affichée comprise, ou une liste vide hors groupe.
 */
export function getAdminGroupTabs(id: AdminPageId): AdminPage[] {
    const page = getAdminPage(id);
    if (!page.group) return [];
    const section = getAdminSectionOf(id);
    return section?.pages.filter((candidate) => candidate.group === page.group) ?? [];
}

/**
 * Indique si une page fonctionne dans un mode donné.
 *
 * @param page - Page du registre.
 * @param mode - Mode de l'admin.
 * @returns `true` si la page est utilisable dans ce mode.
 */
export function isAdminPageAvailable(page: AdminPage, mode: AdminDisplayMode): boolean {
    return page.availability === 'both' || page.availability === mode;
}

/**
 * Nouvelle URL d'une ancienne URL de l'admin.
 *
 * @param pathname - Chemin demandé, sans query (`/admin/seo`, avec ou sans `/` final).
 * @returns L'URL actuelle de la page, ou `null` si le chemin n'est pas une ancienne URL connue.
 */
export function resolveLegacyAdminHref(pathname: string): string | null {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    const page = ADMIN_PAGES.find((candidate) => candidate.legacyHrefs?.includes(normalized));
    return page ? page.href : null;
}
