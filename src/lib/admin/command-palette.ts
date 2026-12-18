/**
 * Palette de commandes de l'admin (⌘K) : entrées et recherche.
 *
 * Responsabilité : construire la liste des actions de création et des pages proposées d'après le registre
 * (`src/config/admin-sections.ts`) et classer les entrées pour une saisie, sans tenir compte des accents ni de la casse. Sans React, pour rester testable ;
 * l'affichage est dans `src/components/Admin/shell/AdminCommandPalette.tsx`.
 */
import {
    ADMIN_PAGES,
    ADMIN_TOP_PAGES,
    ADMIN_SECTIONS,
    isAdminPageAvailable,
    type AdminDisplayMode,
    type AdminPage,
} from '@/config/admin-sections';

/** Entrée « Aller à » de la palette, sérialisable (passée en prop à l'îlot React). */
export interface PalettePageItem {
    id: string;
    /** Libellé affiché (« Blog › Images & textes »). */
    label: string;
    /** Section, affichée à droite et utilisée pour grouper. */
    section: string;
    description: string;
    href: string;
    /** `false` : page grisée avec un badge, non sélectionnable dans ce mode. */
    available: boolean;
    /** Badge des pages indisponibles : mode dans lequel elles fonctionnent. */
    badge?: 'local' | 'distant';
}

/**
 * Retire accents et casse (« Étoiles » → « etoiles ») pour comparer une saisie à un libellé.
 *
 * @param text - Texte à normaliser.
 * @returns Le texte en minuscules, sans diacritiques.
 */
export function normalizeForSearch(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .trim();
}

/**
 * Score d'une entrée pour une saisie (signature du `filter` de cmdk).
 *
 * POURQUOI un filtre maison : celui de cmdk tient compte des accents, si bien que « etoiles » ne trouvait pas
 * « Étoiles variables ».
 *
 * @param value - Valeur de l'entrée (identifiant, ignoré pour le score).
 * @param search - Saisie.
 * @param keywords - Textes recherchables de l'entrée (libellé, section, description).
 * @returns 1 si le libellé commence par la saisie, 0,8 s'il la contient, 0,5 si chaque mot de la saisie
 *   figure quelque part, 0 sinon.
 */
export function scorePaletteEntry(value: string, search: string, keywords: string[] = []): number {
    const query = normalizeForSearch(search);
    if (!query) return 1;
    const [label = '', ...rest] = keywords.map(normalizeForSearch);
    if (label.startsWith(query)) return 1;
    if (label.includes(query)) return 0.8;
    const haystack = [label, ...rest].join(' ');
    const words = query.split(/\s+/);
    return words.every((word) => haystack.includes(word)) ? 0.5 : 0;
}

function toItem(page: AdminPage, section: string, mode: AdminDisplayMode): PalettePageItem {
    const available = isAdminPageAvailable(page, mode);
    return {
        id: page.id,
        label: page.group ? `${page.group} › ${page.label}` : page.label,
        section,
        description: page.description,
        href: page.href,
        available,
        badge: available ? undefined : mode === 'local' ? 'distant' : 'local',
    };
}

/** Créations ouvertes directement : la page cible lit `?new=true` et ouvre un formulaire vide. */
const PALETTE_ACTIONS = [
    { id: 'action-new-post', pageId: 'blog', label: 'Nouvel article', description: 'Créer un article de blog.' },
    { id: 'action-new-voyage', pageId: 'voyages', label: 'Nouveau voyage', description: 'Créer un récit de voyage.' },
    { id: 'action-new-video', pageId: 'videos', label: 'Nouvelle vidéo', description: 'Ajouter une vidéo YouTube.' },
] as const;

function toActionItem(action: (typeof PALETTE_ACTIONS)[number], mode: AdminDisplayMode): PalettePageItem {
    const page = ADMIN_PAGES.find((candidate) => candidate.id === action.pageId);
    if (!page) throw new Error(`Page inconnue pour l'action ${action.id} : ${action.pageId}`);
    return {
        ...toItem(page, 'Actions', mode),
        id: action.id,
        label: action.label,
        description: action.description,
        href: `${page.href}?new=true`,
    };
}

/**
 * Entrées de la palette : actions de création en tête, puis pages hors section (tableau de bord, mise en production)
 * et section par section.
 *
 * @param mode - Mode de l'admin : les pages qui n'y fonctionnent pas restent listées, grisées.
 * @returns Les entrées, actions d'abord puis pages dans l'ordre de la barre latérale.
 */
export function buildPalettePageItems(mode: AdminDisplayMode): PalettePageItem[] {
    return [
        ...PALETTE_ACTIONS.map((action) => toActionItem(action, mode)),
        ...ADMIN_TOP_PAGES.map((page) => toItem(page, 'Général', mode)),
        ...ADMIN_SECTIONS.flatMap((section) => section.pages.map((page) => toItem(page, section.label, mode))),
    ];
}
