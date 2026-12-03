import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
    PAGE_SEO_DEFINITIONS,
    findPageSeoDefinition,
    formatDocumentTitle,
    getPageSeo,
    resolvePageSeo,
    type PageSeoDefinition,
} from './page-seo';

const definition: PageSeoDefinition = {
    path: '/test',
    label: 'Test',
    title: 'Titre par défaut',
    description: 'Description par défaut',
    seoJsonKey: 'test/index',
};

function listAstroPages(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === 'admin' ? [] : listAstroPages(fullPath);
        return entry.name.endsWith('.astro') ? [fullPath] : [];
    });
}

describe('resolvePageSeo', () => {
    it('garde les valeurs par défaut sans modification', () => {
        expect(resolvePageSeo({ ...definition, seoJsonKey: undefined }, {}, {})).toEqual({
            title: 'Titre par défaut',
            description: 'Description par défaut',
            titleSource: 'default',
            descriptionSource: 'default',
        });
    });

    it('préfère seo.json à la description par défaut', () => {
        const resolved = resolvePageSeo(definition, {}, { 'test/index': 'Depuis seo.json' });
        expect(resolved.description).toBe('Depuis seo.json');
        expect(resolved.descriptionSource).toBe('seo-json');
    });

    it('fait primer les valeurs de l’admin, sauf si elles sont vides', () => {
        const resolved = resolvePageSeo(
            definition,
            { '/test': { title: ' Nouveau titre ', description: '  ' } },
            { 'test/index': 'Depuis seo.json' },
        );
        expect(resolved).toEqual({
            title: 'Nouveau titre',
            titleSource: 'admin',
            description: 'Depuis seo.json',
            descriptionSource: 'seo-json',
        });
    });
});

describe('getPageSeo', () => {
    it('renvoie le SEO de la boutique', () => {
        const seo = getPageSeo('/boutique/parmi-les-etoiles');
        expect(seo.title).toContain('Parmi les étoiles');
        expect(seo.description.length).toBeGreaterThan(0);
    });

    it('lève une erreur pour une page non déclarée', () => {
        expect(() => getPageSeo('/inconnue')).toThrow(/Page sans SEO déclaré/);
    });

    it('chaque page qui appelle getPageSeo est déclarée', () => {
        const pagesDirectory = path.resolve(__dirname, '../pages');
        const calledPaths = listAstroPages(pagesDirectory).flatMap((file) =>
            [...readFileSync(file, 'utf8').matchAll(/getPageSeo\("([^"]+)"\)/g)].map((match) => match[1]),
        );
        expect(calledPaths.length).toBe(PAGE_SEO_DEFINITIONS.length);
        for (const calledPath of calledPaths) expect(findPageSeoDefinition(calledPath)).toBeDefined();
    });

    it('n’a pas de chemin en double', () => {
        const paths = PAGE_SEO_DEFINITIONS.map((page) => page.path);
        expect(new Set(paths).size).toBe(paths.length);
    });
});

describe('formatDocumentTitle', () => {
    it('ajoute le nom du site', () => {
        expect(formatDocumentTitle('Blog')).toBe('Blog | Miroirs Polaires');
    });

    it('ne le répète pas', () => {
        expect(formatDocumentTitle('Miroirs Polaires - Accueil')).toBe('Miroirs Polaires - Accueil');
    });
});
