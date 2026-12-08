// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { describeNavChildren, getNavItems, isNavHrefActive } from './navigation';

describe('menu mobile', () => {
    it('reconnaît la page affichée et ses sous-pages, sans confondre les préfixes', () => {
        expect(isNavHrefActive('/objets', '/objets')).toBe(true);
        expect(isNavHrefActive('/objets', '/objets/m31/')).toBe(true);
        expect(isNavHrefActive('/objets', '/objets-du-jour')).toBe(false);
        expect(isNavHrefActive('/', '/blog')).toBe(false);
        expect(isNavHrefActive('/', '/')).toBe(true);
    });

    it('résume les pages d’un menu', () => {
        expect(describeNavChildren([{ label: 'Blog' }, { label: 'Vidéos' }])).toBe('Blog · Vidéos');
        expect(
            describeNavChildren([
                { label: 'Carte' },
                { label: 'Objets' },
                { label: 'Catalogues' },
                { label: 'Comètes' },
            ]),
        ).toBe('4 pages · Carte, Objets…');
    });

    it('ne lie jamais l’admin depuis le site public', () => {
        const hrefs = getNavItems().flatMap((item) => [item.href, ...(item.children ?? []).map((child) => child.href)]);
        expect(hrefs.filter((href) => href?.startsWith('/admin'))).toEqual([]);
    });

    it('donne une icône à chaque menu', () => {
        for (const item of getNavItems()) expect(item.icon, item.label).toBeDefined();
    });
});
