/**
 * Complétude d'une astrophoto dans l'admin : ce qui est prêt, ce qui manque, et les filtres de la liste.
 *
 * Responsabilité : une seule définition des contrôles (médias, calque, textes) pour la colonne « Complétude »,
 * le tiroir de détail et les onglets de filtre d'`AstroPhotosPanel.tsx`.
 */

/** Indicateurs d'une photo, tels que `/api/admin/astrophotos/recent` les renvoie. */
export interface AstroCompletenessFlags {
    hasRaw: boolean;
    hasMini: boolean;
    hasAnnotation: boolean;
    hasAlt: boolean;
    hasWiki: boolean;
    hasDetails: boolean;
    hasSeo: boolean;
}

export type AstroCheckId = 'raw' | 'mini' | 'annotation' | 'alt' | 'wiki' | 'details' | 'seo';

export interface AstroCheck {
    id: AstroCheckId;
    label: string;
    /** Comment le compléter, montré quand il manque. */
    fix: string;
    ok: boolean;
}

const CHECKS: { id: AstroCheckId; flag: keyof AstroCompletenessFlags; label: string; fix: string }[] = [
    { id: 'raw', flag: 'hasRaw', label: 'Image originale', fix: 'Retraiter la photo ou relancer l’import.' },
    { id: 'mini', flag: 'hasMini', label: 'Miniature', fix: 'Retraiter la photo ou relancer l’import.' },
    {
        id: 'annotation',
        flag: 'hasAnnotation',
        label: 'Calque d’annotations',
        fix: 'Redessiner les annotations (Importer).',
    },
    { id: 'alt', flag: 'hasAlt', label: 'Texte alternatif', fix: 'Construit depuis le CSV au prochain import.' },
    { id: 'wiki', flag: 'hasWiki', label: 'Description Wikipedia', fix: 'À compléter dans la fiche.' },
    { id: 'details', flag: 'hasDetails', label: 'Fiche technique', fix: 'À compléter dans la fiche.' },
    { id: 'seo', flag: 'hasSeo', label: 'Description SEO', fix: 'Dans Claude Code : /generate-seo astro.' },
];

/**
 * Liste les contrôles d'une photo, dans l'ordre du pipeline.
 *
 * @param photo - Indicateurs de la photo.
 * @returns Chaque contrôle avec son état.
 */
export function getAstroChecks(photo: AstroCompletenessFlags): AstroCheck[] {
    return CHECKS.map(({ id, flag, label, fix }) => ({ id, label, fix, ok: photo[flag] }));
}

/**
 * Contrôles manquants d'une photo.
 *
 * @param photo - Indicateurs de la photo.
 * @returns Les contrôles en défaut.
 */
export function getMissingAstroChecks(photo: AstroCompletenessFlags): AstroCheck[] {
    return getAstroChecks(photo).filter((check) => !check.ok);
}

export type AstroListFilter =
    'all' | 'incomplete' | 'missing-media' | `missing-${'annotation' | 'alt' | 'wiki' | 'details' | 'seo'}`;

export const ASTRO_LIST_FILTERS: { id: AstroListFilter; label: string }[] = [
    { id: 'all', label: 'Toutes' },
    { id: 'incomplete', label: 'À compléter' },
    { id: 'missing-media', label: 'Médias manquants' },
    { id: 'missing-annotation', label: 'Sans calque' },
    { id: 'missing-alt', label: 'Sans alt' },
    { id: 'missing-wiki', label: 'Sans Wikipedia' },
    { id: 'missing-details', label: 'Sans fiche tech.' },
    { id: 'missing-seo', label: 'Sans SEO' },
];

/** Onglets de la liste : toutes les photos, ou celles à compléter. */
export const ASTRO_LIST_TABS = ASTRO_LIST_FILTERS.filter(({ id }) => id === 'all' || id === 'incomplete');

/** Manques précis, choisis dans une liste déroulante sous l'onglet « À compléter ». */
export const ASTRO_GAP_FILTERS = ASTRO_LIST_FILTERS.filter(({ id }) => id.startsWith('missing-'));

/** Anciennes valeurs de `?filtre=` (liens de la liste « À faire »), ramenées aux onglets actuels. */
const LEGACY_FILTERS: Record<string, AstroListFilter> = {
    'missing-raw': 'missing-media',
    'missing-mini': 'missing-media',
};

/**
 * Lit le filtre demandé dans l'URL.
 *
 * @param value - Valeur de `?filtre=`.
 * @returns Le filtre reconnu, `all` sinon.
 */
export function parseAstroListFilter(value: string | null | undefined): AstroListFilter {
    if (!value) return 'all';
    if (value in LEGACY_FILTERS) return LEGACY_FILTERS[value];
    return ASTRO_LIST_FILTERS.some((filter) => filter.id === value) ? (value as AstroListFilter) : 'all';
}

/**
 * Indique si une photo appartient à un onglet de filtre.
 *
 * @param photo - Indicateurs de la photo.
 * @param filter - Onglet.
 * @returns `true` si la photo y figure.
 */
export function matchesAstroListFilter(photo: AstroCompletenessFlags, filter: AstroListFilter): boolean {
    switch (filter) {
        case 'all':
            return true;
        case 'incomplete':
            return getMissingAstroChecks(photo).length > 0;
        case 'missing-media':
            return !photo.hasRaw || !photo.hasMini;
        case 'missing-annotation':
            return !photo.hasAnnotation;
        case 'missing-alt':
            return !photo.hasAlt;
        case 'missing-wiki':
            return !photo.hasWiki;
        case 'missing-details':
            return !photo.hasDetails;
        case 'missing-seo':
            return !photo.hasSeo;
    }
}
