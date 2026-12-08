/**
 * Complétude des articles de blog et des récits de voyage, pour les listes de l'admin.
 *
 * Responsabilité : dire, entrée par entrée, ce qui manque avant publication (couverture, description, alts des
 * images, description SEO des voyages) et filtrer la liste sur ces manques. Les alts et le SEO viennent de
 * `/api/admin/content-gaps` (`content-gaps-reader.ts`) ; le reste, du frontmatter listé.
 */

export type ContentScope = 'blog' | 'voyages';

/** Champs communs aux listes du blog (`PostListEntry`) et des voyages (`VoyageListEntry`). */
export interface ContentListRow {
    year: string;
    slug: string;
    title: string;
    description: string;
    image: string;
    draft?: boolean;
}

/** Manques calculés côté serveur (`ContentGaps`), `null` tant qu'ils ne sont pas chargés. */
export interface ContentGapsSummary {
    missingAltsByEntry: Record<string, number>;
    missingSeo: string[];
}

export type ContentCheckId = 'cover' | 'description' | 'alts' | 'seo';

export interface ContentCheck {
    id: ContentCheckId;
    label: string;
    ok: boolean;
    /** Précision affichée quand le contrôle échoue (« 3 images »). */
    detail?: string;
}

export type ContentListFilter = 'all' | 'incomplete' | 'drafts' | `missing-${ContentCheckId}`;

export interface ContentListFilterOption {
    value: ContentListFilter;
    label: string;
}

/**
 * Clé d'une entrée dans les manques (`<année>/<slug>`).
 *
 * @param row - Entrée.
 * @returns La clé.
 */
export function contentEntryKey(row: Pick<ContentListRow, 'year' | 'slug'>): string {
    return `${row.year}/${row.slug}`;
}

/**
 * Contrôles d'une entrée.
 *
 * POURQUOI pas de contrôle SEO pour le blog : sa description SEO est recopiée de la description à
 * l'enregistrement (`enrichPostMetadataAndAlts`). À l'inverse, les voyages laissent `description` vide et
 * tiennent leur texte dans `seo.json` : pour eux, seul le SEO est contrôlé.
 *
 * @param scope - Domaine.
 * @param row - Entrée listée.
 * @param gaps - Manques du serveur ; sans eux, les contrôles d'alts et de SEO sont omis.
 * @returns Les contrôles, dans l'ordre d'affichage.
 */
export function getContentChecks(
    scope: ContentScope,
    row: ContentListRow,
    gaps: ContentGapsSummary | null,
): ContentCheck[] {
    const checks: ContentCheck[] = [{ id: 'cover', label: 'Couverture', ok: row.image.trim() !== '' }];
    if (scope === 'blog') {
        checks.push({ id: 'description', label: 'Description', ok: row.description.trim() !== '' });
    }
    if (gaps) {
        const missingAlts = gaps.missingAltsByEntry[contentEntryKey(row)] ?? 0;
        checks.push({
            id: 'alts',
            label: 'Alts des images',
            ok: missingAlts === 0,
            detail: missingAlts > 0 ? `${missingAlts} image${missingAlts > 1 ? 's' : ''}` : undefined,
        });
        if (scope === 'voyages') {
            checks.push({ id: 'seo', label: 'Description SEO', ok: !gaps.missingSeo.includes(contentEntryKey(row)) });
        }
    }
    return checks;
}

/**
 * Filtres proposés pour un domaine.
 *
 * @param scope - Domaine.
 * @returns Les filtres, dans l'ordre des onglets.
 */
export function getContentListFilters(scope: ContentScope): ContentListFilterOption[] {
    return [
        { value: 'all', label: 'Tous' },
        { value: 'incomplete', label: 'À compléter' },
        { value: 'drafts', label: 'Brouillons' },
        { value: 'missing-cover', label: 'Sans couverture' },
        scope === 'blog'
            ? { value: 'missing-description', label: 'Sans description' }
            : { value: 'missing-seo', label: 'Sans SEO' },
        { value: 'missing-alts', label: 'Alts manquants' },
    ];
}

/**
 * Lit un filtre depuis l'URL (`?filtre=`).
 *
 * @param scope - Domaine.
 * @param value - Valeur brute.
 * @returns Le filtre, `all` s'il est inconnu.
 */
export function parseContentListFilter(scope: ContentScope, value: string | null): ContentListFilter {
    return getContentListFilters(scope).find((option) => option.value === value)?.value ?? 'all';
}

/**
 * Indique si une entrée passe un filtre.
 *
 * @param filter - Filtre actif.
 * @param row - Entrée.
 * @param checks - Ses contrôles (`getContentChecks`).
 * @returns `true` si l'entrée doit être affichée.
 */
export function matchesContentListFilter(
    filter: ContentListFilter,
    row: ContentListRow,
    checks: ContentCheck[],
): boolean {
    if (filter === 'all') return true;
    if (filter === 'drafts') return row.draft === true;
    if (filter === 'incomplete') return checks.some((check) => !check.ok);
    const id = filter.slice('missing-'.length) as ContentCheckId;
    return checks.some((check) => check.id === id && !check.ok);
}
