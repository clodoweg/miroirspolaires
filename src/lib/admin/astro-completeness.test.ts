import { describe, expect, it } from 'vitest';
import {
    ASTRO_LIST_FILTERS,
    getAstroChecks,
    getMissingAstroChecks,
    matchesAstroListFilter,
    parseAstroListFilter,
} from './astro-completeness';

const complete = {
    hasRaw: true,
    hasMini: true,
    hasAnnotation: true,
    hasAlt: true,
    hasWiki: true,
    hasDetails: true,
    hasSeo: true,
};

describe('complétude des astrophotos', () => {
    it('liste les contrôles dans l’ordre du pipeline', () => {
        expect(getAstroChecks(complete).map((check) => check.id)).toEqual([
            'raw',
            'mini',
            'annotation',
            'alt',
            'wiki',
            'details',
            'seo',
        ]);
        expect(getMissingAstroChecks(complete)).toEqual([]);
        expect(getMissingAstroChecks({ ...complete, hasSeo: false, hasMini: false }).map((check) => check.id)).toEqual([
            'mini',
            'seo',
        ]);
    });

    it('filtre par onglet', () => {
        const noMini = { ...complete, hasMini: false };
        const noWiki = { ...complete, hasWiki: false };
        expect(matchesAstroListFilter(complete, 'all')).toBe(true);
        expect(matchesAstroListFilter(complete, 'incomplete')).toBe(false);
        expect(matchesAstroListFilter(noMini, 'incomplete')).toBe(true);
        expect(matchesAstroListFilter(noMini, 'missing-media')).toBe(true);
        expect(matchesAstroListFilter(noWiki, 'missing-media')).toBe(false);
        expect(matchesAstroListFilter(noWiki, 'missing-wiki')).toBe(true);
        for (const id of ['missing-annotation', 'missing-alt', 'missing-details', 'missing-seo'] as const) {
            expect(matchesAstroListFilter(complete, id)).toBe(false);
        }
        expect(matchesAstroListFilter({ ...complete, hasAnnotation: false }, 'missing-annotation')).toBe(true);
        expect(matchesAstroListFilter({ ...complete, hasAlt: false }, 'missing-alt')).toBe(true);
        expect(matchesAstroListFilter({ ...complete, hasDetails: false }, 'missing-details')).toBe(true);
        expect(matchesAstroListFilter({ ...complete, hasSeo: false }, 'missing-seo')).toBe(true);
    });

    it('lit le filtre de l’URL, y compris les anciennes valeurs', () => {
        expect(parseAstroListFilter(null)).toBe('all');
        expect(parseAstroListFilter('missing-wiki')).toBe('missing-wiki');
        expect(parseAstroListFilter('missing-raw')).toBe('missing-media');
        expect(parseAstroListFilter('inconnu')).toBe('all');
        expect(ASTRO_LIST_FILTERS[0].id).toBe('all');
    });
});
