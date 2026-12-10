/**
 * Garde-fou de l'harmonisation de l'admin : règles du gabarit commun vérifiées sur les sources.
 *
 * Responsabilité : empêcher le retour des écarts corrigés par l'audit de décembre 2026
 * (`docs/audits/2026-12-admin-ux-audit.md`) :
 * - pas de bouton « Actualiser » : les panneaux se rechargent seuls (`useAutoRefresh`) ;
 * - tutoiement dans toute l'admin ;
 * - pas de couleur Tailwind brute (`text-amber-700`…) hors de `ui/status-tones.ts` ;
 * - un seul `<h1>` par page, porté par `PageHeader` (ou `EditorHeader` dans les éditeurs).
 *
 * POURQUOI lire les fichiers plutôt que rendre les pages : la règle vaut pour chaque chaîne du code, y compris les
 * branches qu'aucun test ne rend (erreurs, mode distant).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const SOURCE_DIRS = ['src/components/Admin', 'src/pages/admin'];
const EXTRA_FILES = ['src/layouts/AdminLayout.astro'];

function listSources(directory: string): string[] {
    return readdirSync(directory).flatMap((name) => {
        const fullPath = path.join(directory, name);
        if (statSync(fullPath).isDirectory()) return listSources(fullPath);
        if (!/\.(tsx?|astro)$/.test(name) || /\.test\.tsx?$/.test(name)) return [];
        return [fullPath];
    });
}

const SOURCES = [
    ...SOURCE_DIRS.flatMap((dir) => listSources(path.join(ROOT, dir))),
    ...EXTRA_FILES.map((file) => path.join(ROOT, file)),
].map((fullPath) => ({ file: path.relative(ROOT, fullPath), text: readFileSync(fullPath, 'utf8') }));

/**
 * Retire les commentaires, pour ne juger que le code et les textes affichés.
 *
 * POURQUOI la boucle : un seul passage peut laisser un commentaire reformé par ce qu'il a retiré
 * (`<!<!---->--`) ; on recommence jusqu'à ce que le texte ne change plus.
 */
function withoutComments(text: string): string {
    let current = text;
    let previous: string;
    do {
        previous = current;
        current = current
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    } while (current !== previous);
    return current;
}

function offenders(pattern: RegExp, allowed: string[] = []): string[] {
    return SOURCES.filter(({ file }) => !allowed.includes(file))
        .filter(({ text }) => pattern.test(withoutComments(text)))
        .map(({ file }) => file);
}

describe('cohérence de l’admin', () => {
    it('lit bien les sources de l’admin', () => {
        expect(SOURCES.length).toBeGreaterThan(50);
    });

    it('n’a plus de bouton « Actualiser »', () => {
        expect(offenders(/>\s*Actualiser\b|['"`]Actualiser\b/)).toEqual([]);
    });

    it('tutoie partout', () => {
        expect(offenders(/\b(vous|votre|vos|Vérifiez|Pensez à|Cliquez|Suivez)\b/)).toEqual([]);
    });

    it('n’écrit les couleurs d’état qu’à un seul endroit', () => {
        const rawColor =
            /\b(text|bg|border|ring|fill|stroke|from|to|divide|decoration|outline|accent)-(red|green|emerald|amber|yellow|orange|blue|sky|slate|gray|zinc|neutral|stone|rose|lime|teal|cyan|indigo|violet|purple|fuchsia|pink)-\d{2,3}\b/;
        expect(offenders(rawColor, ['src/components/Admin/ui/status-tones.ts'])).toEqual([]);
    });

    it('ne pose de <h1> que dans les en-têtes communs', () => {
        expect(
            offenders(/<h1[\s>]/, [
                'src/components/Admin/PageHeader.tsx',
                'src/components/Admin/editor/EditorHeader.tsx',
            ]),
        ).toEqual([]);
    });
});
