// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ADMIN_PAGES } from '@/config/admin-sections';
import { buildPalettePageItems, normalizeForSearch, scorePaletteEntry } from './command-palette';

describe('normalizeForSearch', () => {
    it('ignore accents et casse', () => {
        expect(normalizeForSearch('  Étoiles Variables ')).toBe('etoiles variables');
        expect(normalizeForSearch('Précommande')).toBe('precommande');
    });
});

describe('scorePaletteEntry', () => {
    const keywords = ['Étoiles variables', 'Données astro', 'Table Turso des étoiles variables'];

    it('trouve une entrée sans les accents', () => {
        expect(scorePaletteEntry('db-variable-stars', 'etoiles', keywords)).toBe(1);
    });

    it('classe le début du libellé avant le milieu, puis les mots dispersés', () => {
        expect(scorePaletteEntry('x', 'variables', keywords)).toBe(0.8);
        expect(scorePaletteEntry('x', 'turso donnees', keywords)).toBe(0.5);
        expect(scorePaletteEntry('x', 'boutique', keywords)).toBe(0);
    });

    it('garde tout quand la saisie est vide', () => {
        expect(scorePaletteEntry('x', '   ', keywords)).toBe(1);
    });
});

describe('buildPalettePageItems', () => {
    it('propose chaque page du registre une seule fois, tableau de bord en tête', () => {
        const pages = buildPalettePageItems('local').filter((item) => item.section !== 'Actions');
        expect(pages.map((item) => item.id).sort()).toEqual(ADMIN_PAGES.map((page) => page.id).sort());
        expect(pages[0]).toMatchObject({ id: 'dashboard', href: '/admin', available: true });
    });

    it('place en tête les créations, qui ouvrent la page cible sur un formulaire vide', () => {
        const actions = buildPalettePageItems('local').filter((item) => item.section === 'Actions');
        expect(actions.map((item) => item.href)).toEqual([
            '/admin/blog?new=true',
            '/admin/voyages?new=true',
            '/admin/videos?new=true',
        ]);
        expect(buildPalettePageItems('local')[0]).toMatchObject({ label: 'Nouvel article', available: true });
    });

    it('grise en local les pages propres à l’admin distant, avec le badge « distant »', () => {
        const publication = buildPalettePageItems('local').find((item) => item.id === 'publication');
        expect(publication).toMatchObject({ available: false, badge: 'distant', section: 'Général' });
        const remote = buildPalettePageItems('remote').find((item) => item.id === 'publication');
        expect(remote).toMatchObject({ available: true, badge: undefined });
    });

    it('nomme les pages groupées avec leur groupe', () => {
        const item = buildPalettePageItems('local').find((entry) => entry.id === 'blog-images');
        expect(item?.label).toBe('Blog › Images & textes');
    });
});
