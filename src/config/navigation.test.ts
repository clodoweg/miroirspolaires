// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { describeNavChildren, getAdminNavItem, getNavItems, isNavHrefActive } from './navigation';

const hrefs = (mode: Parameters<typeof getAdminNavItem>[0]) =>
    getAdminNavItem(mode)?.children?.map((child) => child.href) ?? [];

describe('getAdminNavItem', () => {
    it('n’existe pas hors dev et hors Preview de la branche de contenu', () => {
        expect(getAdminNavItem('disabled')).toBeNull();
    });

    it('en local, propose les raccourcis locaux sans ceux propres à l’admin distant', () => {
        expect(getAdminNavItem('local')?.label).toBe('Admin');
        expect(hrefs('local')).toEqual([
            '/admin',
            '/admin/astrophotos',
            '/admin/blog',
            '/admin/voyages',
            '/admin/boutique',
        ]);
    });

    it('à distance, ne propose que des pages servies par l’admin distant', () => {
        expect(hrefs('remote')).toEqual([
            '/admin',
            '/admin/astrophotos',
            '/admin/blog',
            '/admin/voyages',
            '/admin/boutique',
            '/admin/publication',
        ]);
    });

    it('nomme « Boutique » l’entrée de la boutique', () => {
        const shop = getAdminNavItem('remote')?.children?.find((child) => child.href === '/admin/boutique');
        expect(shop?.label).toBe('Boutique');
    });
});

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

    it('donne une icône à chaque menu', () => {
        for (const item of [...getNavItems(), getAdminNavItem('local')!]) expect(item.icon, item.label).toBeDefined();
    });
});
