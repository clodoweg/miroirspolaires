// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { backupTodos, collectAdminTodos } from './admin-todo';
import type { ReleaseStatus } from './github/release';
import type { ContentReader } from './stores/content-reader';

function memoryReader(files: Record<string, string>): ContentReader {
    return {
        readText: async (relativePath) => files[relativePath] ?? null,
        async listDir(relativePath) {
            const prefix = `${relativePath}/`;
            const entries = new Map<string, 'file' | 'dir'>();
            for (const file of Object.keys(files)) {
                if (!file.startsWith(prefix)) continue;
                const [head, ...rest] = file.slice(prefix.length).split('/');
                entries.set(head, rest.length > 0 ? 'dir' : 'file');
            }
            return entries.size === 0 ? null : [...entries].map(([name, type]) => ({ name, type }));
        },
    };
}

const NOW = new Date('2026-11-25T12:00:00Z');

describe('collectAdminTodos', () => {
    it('rassemble les manques de chaque section, dans l’ordre des sections', async () => {
        const reader = memoryReader({
            'data/astrobin_clodoweg_gallery_python.csv': 'ID,Title,Uploaded\n1,Orion,2024-01-05\n2,M31,2024-02-01\n',
            'src/data/wikipedia.json': JSON.stringify({ '1': { description: 'Nébuleuse' } }),
            'src/data/seo.json': JSON.stringify({ 'astrophotographies/orion-1': 'Orion' }),
            'src/content/blog/2026/a.md': '---\ntitle: A\ndate: 2026-01-01\n---\n![](/assets/blog/2026/a/1.jpg)\n',
            'src/content/voyages/2025/islande.md': '---\ntitle: Islande\n---\n',
            'src/data/lighthouse-results.json': JSON.stringify({ timestamp: '2026-09-01T00:00:00Z' }),
        });
        const release = async () => ({ ahead: 3, contentBranch: 'dev', pullRequest: null }) as unknown as ReleaseStatus;
        const { todos, errors, seoScore } = await collectAdminTodos(reader, { release, now: NOW });
        expect(errors).toEqual([]);
        expect(seoScore).toEqual(expect.any(Number));
        const titles = todos.map((todo) => `${todo.section} | ${todo.title}`);
        expect(titles).toEqual(
            expect.arrayContaining([
                'Astrophotographies | 1 photo sans description SEO',
                'Astrophotographies | 2 photos sans alt',
                'Astrophotographies | 1 photo sans description Wikipedia',
                'Blog | 1 article sans description',
                'Blog | 1 image sans alt',
                'Voyages | 1 voyage sans description SEO',
                'Qualité | Rapport Lighthouse de plus de 30 jours',
                'Publication | 3 commits sur dev pas encore en production',
            ]),
        );
        expect(titles.some((title) => title.startsWith('Pages du site | '))).toBe(false);
        expect(titles.some((title) => title.startsWith('Données astronomiques | '))).toBe(true);
        const sections = todos.map((todo) => todo.section);
        expect(sections.indexOf('Publication')).toBe(sections.length - 1);
        expect(sections[0]).toBe('Astrophotographies');
    });

    it('signale une source illisible sans masquer les autres', async () => {
        const reader = memoryReader({
            'src/data/seo.json': '{ illisible',
            'src/data/lighthouse-results.json': JSON.stringify({ timestamp: '2026-11-20T00:00:00Z' }),
        });
        const failingRelease = async () => {
            throw new Error('GitHub injoignable');
        };
        const { todos, errors, seoScore } = await collectAdminTodos(reader, { release: failingRelease, now: NOW });
        expect(seoScore).toBeNull();
        expect(errors).toEqual(
            expect.arrayContaining([expect.stringMatching(/^audit SEO :/), 'mise en production : GitHub injoignable']),
        );
        expect(todos.some((todo) => todo.section === 'Qualité')).toBe(false);
    });

    it('signale l’absence de rapport Lighthouse et ignore la publication en local', async () => {
        const { todos } = await collectAdminTodos(memoryReader({}), { now: NOW });
        expect(todos.find((todo) => todo.section === 'Qualité')?.title).toBe('Aucun rapport Lighthouse');
        expect(todos.some((todo) => todo.section === 'Publication')).toBe(false);
    });
});

describe('backupTodos', () => {
    const SECOND = new Date('2026-12-02T10:00:00Z');

    it('ne dit rien sans lecture, ni quand tout est à jour', () => {
        expect(backupTodos(null, SECOND)).toEqual([]);
        expect(
            backupTodos({ configured: true, isStale: false, isMonthlyMissing: false, latestAgeHours: 3 }, SECOND),
        ).toEqual([]);
    });

    it('nomme les variables manquantes', () => {
        const [todo] = backupTodos({ configured: false, missingVariables: ['R2_BACKUP_BUCKET_NAME'] }, SECOND);
        expect(todo).toMatchObject({ section: 'Infrastructure', href: '/admin/infra/sauvegardes' });
        expect(todo.detail).toContain('R2_BACKUP_BUCKET_NAME');
    });

    it('signale le retard et l’export complet manquant, sauf le 1er du mois', () => {
        const status = { configured: true, isStale: true, isMonthlyMissing: true, latestAgeHours: 47.6 };
        expect(backupTodos(status, SECOND).map((todo) => todo.title)).toEqual([
            'Dernière sauvegarde de la base il y a 47 h',
            'Pas d’export complet de la base ce mois-ci',
        ]);
        expect(backupTodos(status, new Date('2026-12-01T10:00:00Z'))).toHaveLength(1);
        expect(backupTodos({ configured: true, isStale: true, latestAgeHours: null }, SECOND)[0].title).toBe(
            'Aucune sauvegarde de la base',
        );
    });

    it('passe par collectAdminTodos quand la lecture est fournie', async () => {
        const { todos } = await collectAdminTodos(memoryReader({}), {
            now: SECOND,
            backups: async () => ({ configured: true, isStale: true, isMonthlyMissing: false, latestAgeHours: 40 }),
        });
        expect(todos.at(-1)?.section).toBe('Infrastructure');
    });
});
