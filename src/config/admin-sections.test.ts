// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    ADMIN_PAGES,
    ADMIN_SECTIONS,
    ADMIN_TOP_PAGES,
    getAdminGroupTabs,
    getAdminNavEntries,
    getAdminPage,
    getAdminPageTitle,
    getAdminSectionOf,
    getStripeDashboardUrl,
    isAdminPageAvailable,
    resolveLegacyAdminHref,
} from './admin-sections';

const PAGES_DIR = path.join(process.cwd(), 'src/pages');

/** Fichier Astro qui sert une URL de l'admin (`/admin/x` → `admin/x.astro` ou `admin/x/index.astro`). */
function pageFileFor(href: string): string | null {
    const base = path.join(PAGES_DIR, href);
    if (existsSync(`${base}.astro`)) return `${base}.astro`;
    if (existsSync(path.join(base, 'index.astro'))) return path.join(base, 'index.astro');
    return null;
}

function listAdminPageFiles(dir = path.join(PAGES_DIR, 'admin')): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listAdminPageFiles(full);
        return entry.name.endsWith('.astro') ? [full] : [];
    });
}

describe('registre des pages de l’admin', () => {
    it('a des identifiants et des URL uniques', () => {
        const ids = ADMIN_PAGES.map((page) => page.id);
        const hrefs = ADMIN_PAGES.map((page) => page.href);
        expect(new Set(ids).size).toBe(ids.length);
        expect(new Set(hrefs).size).toBe(hrefs.length);
    });

    it('pointe chaque entrée vers une page qui existe et qui déclare le bon `active`', () => {
        for (const page of ADMIN_PAGES) {
            const file = pageFileFor(page.href);
            expect(file, page.href).not.toBeNull();
            expect(readFileSync(file as string, 'utf8'), page.href).toContain(`active="${page.id}"`);
        }
    });

    it('référence toutes les pages de src/pages/admin, sauf l’aperçu et la redirection', () => {
        const registered = new Set(ADMIN_PAGES.map((page) => pageFileFor(page.href)));
        const ignored = new Set(['apercu.astro', '[...legacy].astro']);
        for (const file of listAdminPageFiles()) {
            if (ignored.has(path.basename(file))) continue;
            expect(registered.has(file), path.relative(PAGES_DIR, file)).toBe(true);
        }
    });

    it('ne réutilise jamais une URL actuelle comme ancienne URL', () => {
        const current = new Set(ADMIN_PAGES.map((page) => page.href));
        for (const legacy of ADMIN_PAGES.flatMap((page) => page.legacyHrefs ?? [])) {
            expect(current.has(legacy), legacy).toBe(false);
        }
    });

    it('rattache chaque page à une section, sauf le tableau de bord et la mise en production', () => {
        expect(getAdminSectionOf('dashboard')).toBeUndefined();
        expect(getAdminSectionOf('publication')).toBeUndefined();
        expect(getAdminSectionOf('upstream')?.id).toBe('donnees');
        const sectioned = ADMIN_SECTIONS.flatMap((section) => section.pages).length;
        expect(sectioned).toBe(ADMIN_PAGES.length - ADMIN_TOP_PAGES.length);
    });

    it('lève une erreur pour un identifiant inconnu', () => {
        expect(() => getAdminPage('inconnu' as never)).toThrow();
    });
});

describe('zones de l’admin', () => {
    it('range les pages en Publications, Boutique, Qualité, Données astro et Système', () => {
        expect(ADMIN_SECTIONS.map((section) => section.label)).toEqual([
            'Publications',
            'Boutique',
            'Qualité',
            'Données astro',
            'Système',
        ]);
        expect(getAdminSectionOf('newsletter')?.id).toBe('publications');
        expect(ADMIN_TOP_PAGES.map((page) => page.id)).toEqual(['dashboard', 'publication']);
        expect(resolveLegacyAdminHref('/admin/publication/diffusion')).toBe('/admin/newsletter');
        expect(resolveLegacyAdminHref('/admin/publication/diagnostic')).toBe('/admin/infra/diagnostic');
        expect(getAdminSectionOf('audience')?.id).toBe('qualite');
    });

    it('regroupe chaque groupe de pages en une seule entrée de la barre latérale', () => {
        const publications = ADMIN_SECTIONS.find((section) => section.id === 'publications')!;
        expect(getAdminNavEntries(publications).map((entry) => [entry.label, entry.href])).toEqual([
            ['Astrophotos', '/admin/astrophotos'],
            ['Blog', '/admin/blog'],
            ['Voyages', '/admin/voyages'],
            ['Vidéos', '/admin/videos'],
            ['Pages du site', '/admin/pages'],
            ['Newsletter', '/admin/newsletter'],
        ]);
    });

    it('garde les pages d’un groupe contiguës, pour des onglets dans l’ordre du registre', () => {
        for (const section of ADMIN_SECTIONS) {
            const groups = section.pages.map((page) => page.group).filter(Boolean);
            const runs = groups.filter((group, index) => group !== groups[index - 1]);
            expect(new Set(runs).size, section.id).toBe(runs.length);
        }
    });

    it('donne en onglets les pages sœurs d’une page groupée, et aucun hors groupe', () => {
        expect(getAdminGroupTabs('blog-images').map((page) => page.id)).toEqual(['blog', 'blog-images']);
        expect(getAdminGroupTabs('db-comets').map((page) => page.label)).toEqual([
            'Exoplanètes',
            'Étoiles variables',
            'Comètes',
            'Astéroïdes',
        ]);
        expect(getAdminGroupTabs('upstream')).toEqual([]);
        expect(getAdminGroupTabs('dashboard')).toEqual([]);
    });
});

describe('getAdminPageTitle', () => {
    it('préfixe le groupe quand la page en a un', () => {
        expect(getAdminPageTitle(getAdminPage('blog-images'))).toBe('Blog › Images & textes');
        expect(getAdminPageTitle(getAdminPage('upstream'))).toBe('Routes CDS');
    });
});

describe('isAdminPageAvailable', () => {
    it('suit la disponibilité déclarée', () => {
        expect(isAdminPageAvailable(getAdminPage('blog'), 'remote')).toBe(true);
        expect(isAdminPageAvailable({ ...getAdminPage('blog'), availability: 'local' }, 'remote')).toBe(false);
        expect(isAdminPageAvailable(getAdminPage('publication'), 'local')).toBe(false);
        expect(isAdminPageAvailable(getAdminPage('publication'), 'remote')).toBe(true);
    });
});

describe('resolveLegacyAdminHref', () => {
    it('redirige les anciennes URL, avec ou sans / final', () => {
        expect(resolveLegacyAdminHref('/admin/seo')).toBe('/admin/qualite/seo');
        expect(resolveLegacyAdminHref('/admin/upstream/')).toBe('/admin/donnees/routes-cds');
        expect(resolveLegacyAdminHref('/admin/scripts')).toBe('/admin/infra/scripts');
    });

    it('ignore les URL inconnues ou actuelles', () => {
        expect(resolveLegacyAdminHref('/admin/inconnue')).toBeNull();
        expect(resolveLegacyAdminHref('/admin/qualite/seo')).toBeNull();
        expect(resolveLegacyAdminHref('/admin')).toBeNull();
    });
});

describe('liens extérieurs de l’admin', () => {
    it('lie le tableau de bord Stripe depuis la section Boutique, en mode réel ou test', () => {
        const shop = ADMIN_SECTIONS.find((section) => section.id === 'boutique');
        const stripe = shop?.externalLinks?.find((link) => link.id === 'stripe');
        expect(stripe?.href('live')).toBe('https://dashboard.stripe.com/payments');
        expect(stripe?.href('test')).toBe('https://dashboard.stripe.com/test/payments');
        expect(getStripeDashboardUrl('live')).toBe('https://dashboard.stripe.com/payments');
    });

    it('n’utilise que des URL HTTPS', () => {
        for (const link of ADMIN_SECTIONS.flatMap((section) => section.externalLinks ?? [])) {
            expect(link.href('live')).toMatch(/^https:\/\//);
            expect(link.href('test')).toMatch(/^https:\/\//);
        }
    });
});
