/**
 * SEO des pages génériques (accueil, index des sections, outils, boutique, pages légales).
 *
 * Responsabilité : source unique du titre et de la description `<meta>` de ces pages. Les valeurs par défaut sont
 * écrites ici ; celles modifiées depuis `/admin/pages` sont rangées dans `src/data/page-seo.json` et
 * l'emportent. Les pages de contenu (articles, voyages, astrophotos, vidéos) gardent leur propre SEO.
 *
 * Ordre de résolution de la description : `page-seo.json`, puis `src/data/seo.json` pour les pages qui la lisaient
 * déjà (`seoJsonKey`), puis la valeur par défaut.
 *
 * WARNING: une modification de `page-seo.json` n'atteint le site qu'une fois committée et déployée (pages prérendues).
 */
import pageSeoOverrides from '../data/page-seo.json';
import seoData from '../data/seo.json';
import {
    PAGE_SEO_LIMITS,
    PAGE_SEO_MAX_LENGTH,
    SITE_NAME,
    formatDocumentTitle,
    type PageSeoSource,
} from './page-seo-format';
import { SHOP_CONFIG } from './shop';

export interface PageSeoDefinition {
    /** Chemin public de la page, qui sert de clé dans `page-seo.json`. */
    path: string;
    /** Nom affiché dans l'admin. */
    label: string;
    title: string;
    description: string;
    /** Clé de `src/data/seo.json` lue avant la description par défaut (pages qui la lisaient déjà). */
    seoJsonKey?: string;
}

/** Valeurs modifiées depuis l'admin, par chemin. Un champ absent garde la valeur par défaut. */
export type PageSeoOverrides = Record<string, { title?: string; description?: string }>;

export { PAGE_SEO_LIMITS, PAGE_SEO_MAX_LENGTH, SITE_NAME, formatDocumentTitle, type PageSeoSource };

export interface ResolvedPageSeo {
    title: string;
    description: string;
    titleSource: PageSeoSource;
    descriptionSource: PageSeoSource;
}

const book = SHOP_CONFIG.book;
const bookPageCount = parseInt(book.specs.find((spec) => spec.label === 'Pagination')?.value ?? '', 10);

export const PAGE_SEO_DEFINITIONS: readonly PageSeoDefinition[] = [
    {
        path: '/',
        label: 'Accueil',
        title: 'Miroirs Polaires - Julien Bourdette',
        description:
            "Des aurores boréales sous les cieux polaires aux galaxies lointaines, en passant par l'Himalaya, ce site est une porte ouverte les univers de Julien Bourdette.",
    },
    {
        path: '/astrophotographies',
        label: 'Astrophotographies',
        title: 'Astrophotographies',
        description:
            'Astrophotographies réalisées à partir de mon télescope dans les Yvelines mais aussi de Provence, d’Espagne ou du Chili.',
        seoJsonKey: 'astrophotographies/index',
    },
    {
        path: '/blog',
        label: 'Blog',
        title: 'Blog et publications',
        description:
            'Mes récits de voyages, comptes rendus de mes observations astronomiques, dernières astrophotographies ou simplement l’envie de vous parler de mes aventures.',
        seoJsonKey: 'blog/index',
    },
    {
        path: '/voyages',
        label: 'Voyages',
        title: 'Photos de voyage',
        description:
            'Photographies de mes expéditions, entre paysages polaires et des hauteurs himalayennes, entre glaciers, banquise, toundra, et montagnes défiants les cieux.',
        seoJsonKey: 'voyages/index',
    },
    {
        path: '/videos',
        label: 'Vidéos',
        title: 'Ma chaîne YouTube',
        description:
            "Cette série de vidéos est un projet né de ma passion pour l'astronomie et l'histoire et suit un fil conducteur : expliquer comment notre vision du monde et de notre place dans l'univers a évolué au fil des observations et découvertes scientifiques.",
    },
    {
        path: '/carte-du-ciel',
        label: 'Carte du ciel',
        title: 'Carte du Ciel',
        description:
            "Exploration interactive du ciel avec mes astrophotographies et les grands catalogues d'objets du ciel profond.",
    },
    {
        path: '/catalogues',
        label: 'Catalogues',
        title: 'Catalogues du ciel',
        description:
            "Les grands catalogues d'objets du ciel profond — Messier, Caldwell, NGC, IC, Sharpless, Lynds, Barnard, ...",
        seoJsonKey: 'catalogues/index',
    },
    {
        path: '/objets',
        label: 'Objets du ciel',
        title: 'Objets du ciel',
        description: 'Exploration des objets du ciel profonds au travers des principaux catalogues',
        seoJsonKey: 'objets/index',
    },
    {
        path: '/recommandations',
        label: 'Recommandations',
        title: "Recommandations d'observation",
        description: "Recommandations d'observation du ciel profond ce mois ci",
        seoJsonKey: 'recommandations/index',
    },
    {
        path: '/outils',
        label: 'Outils',
        title: "Outils d'observation",
        description:
            "Accédez aux différents outils d'astronomie pour planifier et optimiser vos observations : carte du ciel, transits d'exoplanètes, suivi de comètes, variabilité stellaire et calculs d'observabilité locale.",
        seoJsonKey: 'outils/index',
    },
    {
        path: '/outils/asteroides',
        label: 'Outils · Astéroïdes',
        title: "Planificateur d'Astéroïdes",
        description:
            "Simulez et planifiez l'observation d'astéroïdes potentiellement dangereux (PHAs) visibles ce soir depuis votre observatoire d'après leurs éléments orbitaux officiels du Minor Planet Center.",
    },
    {
        path: '/outils/cometes',
        label: 'Outils · Comètes',
        title: 'Planificateur de Comètes',
        description:
            "Simulez et planifiez l'observation de comètes visibles ce soir depuis votre observatoire d'après leurs éléments orbitaux officiels du Minor Planet Center.",
    },
    {
        path: '/outils/etoiles-variables',
        label: 'Outils · Étoiles variables',
        title: "Études d'Étoiles Variables",
        description:
            "Planifiez et simulez l'observation d'étoiles variables célèbres (binaires à éclipses, céphéides, mirides, cataclysmiques) selon votre équipement.",
    },
    {
        path: '/outils/exoplanetes',
        label: 'Outils · Exoplanètes',
        title: "Transit d'exoplanètes",
        description:
            "Planifiez et simulez l'observation de transits d'exoplanètes depuis votre propre observatoire en fonction de votre équipement.",
    },
    {
        path: '/observatoires',
        label: 'Observatoires',
        title: 'Observatoires et matériel',
        description:
            "Découvrez les observatoires où je capture le ciel depuis 2014, de mon télescope dans les Yvelines au CDK17’’ de l’Atria Observatory dans le désert d'Atacama.",
    },
    {
        path: '/statistiques',
        label: 'Statistiques',
        title: 'Statistiques',
        description:
            "Statistiques détaillées sur mes astrophotographies : temps d'exposition, matériel utilisé, et production par année.",
    },
    {
        path: '/a-propos',
        label: 'À propos',
        title: 'À propos de Julien Bourdette',
        description:
            "Je m'appelle Julien Bourdette, astronome, photographe et baroudeur. Je publie depuis de nombreuses années mes clichés du ciel profond et des paysages polaires.",
    },
    {
        path: '/boutique/parmi-les-etoiles',
        label: 'Boutique · Parmi les étoiles',
        title: `${book.title} · Livre d'art Miroirs Polaires`,
        description: `Commandez ${book.title}, le livre d'art de Miroirs Polaires. ${bookPageCount} pages de photographies astronomiques d'exception, reliure rigide et dorure or à chaud.`,
    },
    {
        path: '/newsletter',
        label: 'Lettre d’information',
        title: "S'abonner",
        description:
            'Recevez un e-mail à chaque nouvel article, galerie de photos de voyage, astrophotographie ou vidéo de Miroirs Polaires, ou suivez le flux RSS.',
    },
    {
        path: '/cgv',
        label: 'CGV',
        title: 'Conditions Générales de Vente',
        description:
            "Conditions Générales de Vente (CGV) du site Miroirs Polaires applicables à l'achat du livre d'art et aux livraisons.",
    },
    {
        path: '/boutique/retractation',
        label: 'Rétractation',
        title: 'Se rétracter d’un achat',
        description:
            'Exercez en ligne votre droit de rétractation de 14 jours sur un achat de la boutique Miroirs Polaires et recevez aussitôt un accusé de réception daté.',
    },
    {
        path: '/confidentialite',
        label: 'Confidentialité',
        title: 'Politique de confidentialité',
        description:
            'Données personnelles sur Miroirs Polaires : mesure d’audience sans cookie, formulaire de contact, lettre d’information, commandes, vidéos YouTube, stockage local et vos droits.',
    },
    {
        path: '/mentions-legales',
        label: 'Mentions légales',
        title: 'Mentions légales',
        description:
            'Mentions légales du site Miroirs Polaires : éditeur, hébergement, propriété intellectuelle des astrophotographies et photos de voyage, médiation et contact.',
    },
];

/**
 * Cherche la définition d'une page générique.
 *
 * @param path - Chemin public.
 * @returns La définition, ou `undefined` si la page n'est pas gérée ici.
 */
export function findPageSeoDefinition(path: string): PageSeoDefinition | undefined {
    return PAGE_SEO_DEFINITIONS.find((definition) => definition.path === path);
}

/**
 * Titre et description d'une page, avec la provenance de chaque valeur.
 *
 * @param definition - Page générique.
 * @param overrides - Valeurs modifiées depuis l'admin (`page-seo.json`).
 * @param seoJson - Descriptions de `src/data/seo.json`.
 * @returns Les valeurs effectives.
 */
export function resolvePageSeo(
    definition: PageSeoDefinition,
    overrides: PageSeoOverrides,
    seoJson: Record<string, string>,
): ResolvedPageSeo {
    const override = overrides[definition.path] ?? {};
    const fromSeoJson = definition.seoJsonKey ? seoJson[definition.seoJsonKey] : undefined;
    const title = override.title?.trim();
    const description = override.description?.trim();
    return {
        title: title || definition.title,
        titleSource: title ? 'admin' : 'default',
        description: description || fromSeoJson || definition.description,
        descriptionSource: description ? 'admin' : fromSeoJson ? 'seo-json' : 'default',
    };
}

/**
 * Titre et description `<meta>` d'une page générique, pour `BaseLayout`.
 *
 * @param path - Chemin public, déclaré dans `PAGE_SEO_DEFINITIONS`.
 * @returns Le titre et la description effectifs.
 * @throws Error si la page n'est pas déclarée (erreur de programmation, visible au build).
 */
export function getPageSeo(path: string): { title: string; description: string } {
    const definition = findPageSeoDefinition(path);
    if (!definition) throw new Error(`Page sans SEO déclaré : ${path}`);
    const { title, description } = resolvePageSeo(
        definition,
        pageSeoOverrides as PageSeoOverrides,
        seoData as Record<string, string>,
    );
    return { title, description };
}
