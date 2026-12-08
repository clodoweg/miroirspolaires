import { describe, expect, it } from 'vitest';
import {
    contentEntryKey,
    getContentChecks,
    getContentListFilters,
    matchesContentListFilter,
    parseContentListFilter,
    type ContentListRow,
} from './content-completeness';

const COMPLETE: ContentListRow = {
    year: '2026',
    slug: 'fjords',
    title: 'Fjords',
    description: 'Un récit.',
    image: '../../../assets/voyages/2026/fjords/cover.jpg',
};
const EMPTY: ContentListRow = { year: '2025', slug: 'vide', title: 'Vide', description: ' ', image: '', draft: true };
const GAPS = { missingAltsByEntry: { '2025/vide': 3, '2026/autre': 1 }, missingSeo: ['2025/vide'] };

describe('getContentChecks', () => {
    it('contrôle couverture et description sans les manques du serveur', () => {
        expect(getContentChecks('blog', EMPTY, null)).toEqual([
            { id: 'cover', label: 'Couverture', ok: false },
            { id: 'description', label: 'Description', ok: false },
        ]);
    });

    it('ajoute les alts, et le SEO pour les voyages seulement', () => {
        expect(getContentChecks('voyages', EMPTY, GAPS).slice(1)).toEqual([
            { id: 'alts', label: 'Alts des images', ok: false, detail: '3 images' },
            { id: 'seo', label: 'Description SEO', ok: false },
        ]);
        expect(getContentChecks('blog', EMPTY, GAPS).map((check) => check.id)).toEqual([
            'cover',
            'description',
            'alts',
        ]);
        expect(getContentChecks('voyages', COMPLETE, GAPS).every((check) => check.ok)).toBe(true);
        expect(
            getContentChecks('blog', { ...COMPLETE, slug: 'autre' }, GAPS).find((check) => check.id === 'alts'),
        ).toMatchObject({ ok: false, detail: '1 image' });
    });
});

describe('filtres', () => {
    it('propose Sans SEO aux voyages, Sans description au blog', () => {
        const blog = getContentListFilters('blog').map((option) => option.value);
        const voyages = getContentListFilters('voyages').map((option) => option.value);
        expect(blog).toContain('missing-description');
        expect(blog).not.toContain('missing-seo');
        expect(voyages).toContain('missing-seo');
        expect(voyages).not.toContain('missing-description');
    });

    it('lit le filtre de l’URL', () => {
        expect(parseContentListFilter('voyages', 'missing-seo')).toBe('missing-seo');
        expect(parseContentListFilter('blog', 'missing-seo')).toBe('all');
        expect(parseContentListFilter('blog', null)).toBe('all');
    });

    it.each([
        ['all', COMPLETE, true],
        ['incomplete', COMPLETE, false],
        ['incomplete', EMPTY, true],
        ['drafts', EMPTY, true],
        ['drafts', COMPLETE, false],
        ['missing-cover', EMPTY, true],
        ['missing-alts', EMPTY, true],
        ['missing-seo', COMPLETE, false],
    ] as const)('%s sur %o', (filter, row, expected) => {
        expect(matchesContentListFilter(filter, row, getContentChecks('voyages', row, GAPS))).toBe(expected);
    });

    it('construit la clé des manques', () => {
        expect(contentEntryKey(COMPLETE)).toBe('2026/fjords');
    });
});
