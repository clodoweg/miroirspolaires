import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { photos } from '@/lib/photos';
import { isSitemapPage } from '../../scripts/build/sitemap-filter.mjs';
import { LEGACY_REDIRECTS } from './legacy-redirects.mjs';
import { GALLERY_BY_STORY } from './travel-stories';

describe('GALLERY_BY_STORY', () => {
    it.each(Object.entries(GALLERY_BY_STORY))('%s et %s existent', (story, gallery) => {
        expect(existsSync(`src/content/blog/${story}.md`)).toBe(true);
        expect(existsSync(`src/content/voyages/${gallery}.md`)).toBe(true);
    });
});

describe('LEGACY_REDIRECTS', () => {
    it('ne vise que des astrophotos existantes', () => {
        const paths = new Set(photos.map((photo) => `/astrophotographies/${photo.slug}`));
        const targets = Object.values(LEGACY_REDIRECTS).filter((target) => target.startsWith('/astrophotographies/'));
        expect(targets.filter((target) => !paths.has(target))).toEqual([]);
    });
});

describe('isSitemapPage', () => {
    const isListed = (path: string, isShopEnabled = true) =>
        isSitemapPage(`https://www.miroirspolaires.fr${path}`, isShopEnabled);

    it('garde les pages indexables, dont le livre', () => {
        for (const path of ['/', '/carte-du-ciel/', '/boutique/parmi-les-etoiles/', '/cgv/', '/newsletter/']) {
            expect(isListed(path), path).toBe(true);
        }
    });

    it('exclut les pages noindex, les redirections et l’admin', () => {
        for (const path of [
            '/admin/',
            '/carte-du-ciel/messier/',
            '/boutique/',
            '/boutique/confirmation/',
            '/newsletter/erreur/',
            '/astrophotographies/m1-1/tiroir/',
        ]) {
            expect(isListed(path), path).toBe(false);
        }
    });

    it('exclut la boutique et les CGV quand la boutique est fermée', () => {
        expect(isListed('/boutique/parmi-les-etoiles/', false)).toBe(false);
        expect(isListed('/cgv/', false)).toBe(false);
    });
});
