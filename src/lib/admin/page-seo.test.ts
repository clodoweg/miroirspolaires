import { describe, expect, it, vi } from 'vitest';
import { PAGE_SEO_DEFINITIONS, findPageSeoDefinition } from '@/config/page-seo';
import { PAGE_SEO_FILE_PATH, parsePageSeoInput, readPageSeoState, savePageSeo } from './page-seo';
import { ContentConflictError, computeRevision } from './stores/content-writer';
import type { ContentReader } from './stores/content-reader';

function createReader(files: Record<string, string | null>): ContentReader {
    return {
        readText: vi.fn(async (filePath: string) => files[filePath] ?? null),
        listDir: vi.fn(),
    } as unknown as ContentReader;
}

function createWriter() {
    return { commit: vi.fn().mockResolvedValue({ commitSha: null }) };
}

const SHOP_PATH = '/boutique/parmi-les-etoiles';
const shopDefault = findPageSeoDefinition(SHOP_PATH)!;

describe('readPageSeoState', () => {
    it('présente toutes les pages, fichier absent', async () => {
        const state = await readPageSeoState(createReader({}));
        expect(state.revision).toBe(computeRevision(''));
        expect(state.pages).toHaveLength(PAGE_SEO_DEFINITIONS.length);
        const shop = state.pages.find((page) => page.path === SHOP_PATH)!;
        expect(shop.titleSource).toBe('default');
        expect(shop.documentTitle).toContain(shop.title);
        expect(shop.defaultTitle).toBe(shopDefault.title);
    });

    it('applique les valeurs enregistrées et seo.json', async () => {
        const overrides = JSON.stringify({ [SHOP_PATH]: { title: 'Livre' } });
        const state = await readPageSeoState(
            createReader({
                [PAGE_SEO_FILE_PATH]: overrides,
                'src/data/seo.json': JSON.stringify({ 'blog/index': 'Blog depuis seo.json' }),
            }),
        );
        expect(state.revision).toBe(computeRevision(overrides));
        expect(state.pages.find((page) => page.path === SHOP_PATH)).toMatchObject({
            title: 'Livre',
            titleSource: 'admin',
            documentTitle: 'Livre | Miroirs Polaires',
        });
        expect(state.pages.find((page) => page.path === '/blog')).toMatchObject({
            description: 'Blog depuis seo.json',
            descriptionSource: 'seo-json',
            defaultDescription: 'Blog depuis seo.json',
        });
    });

    it('refuse un fichier qui n’est pas un objet', async () => {
        await expect(readPageSeoState(createReader({ [PAGE_SEO_FILE_PATH]: '[]' }))).rejects.toThrow(/objet JSON/);
    });
});

describe('parsePageSeoInput', () => {
    it('nettoie les espaces', () => {
        expect(parsePageSeoInput({ path: SHOP_PATH, title: '  Un   titre ', description: 'Une\ndescription' })).toEqual(
            {
                path: SHOP_PATH,
                title: 'Un titre',
                description: 'Une description',
            },
        );
    });

    it.each([
        [null, 'Corps de requête invalide.'],
        [{ path: '/inconnue', title: '', description: '' }, 'Page inconnue.'],
        [{ path: SHOP_PATH, title: 3, description: '' }, 'Le titre doit faire au plus 120 caractères.'],
        [
            { path: SHOP_PATH, title: '', description: 'x'.repeat(321) },
            'La description doit faire au plus 320 caractères.',
        ],
    ])('refuse %j', (input, error) => {
        expect(parsePageSeoInput(input)).toEqual({ error });
    });
});

describe('savePageSeo', () => {
    it('écrit la modification et renvoie le nouvel état', async () => {
        const writer = createWriter();
        const state = await savePageSeo(
            createReader({}),
            writer,
            { path: SHOP_PATH, title: 'Livre', description: shopDefault.description },
            computeRevision(''),
        );
        const [changes, message] = writer.commit.mock.calls[0];
        expect(changes).toEqual([
            { path: PAGE_SEO_FILE_PATH, content: `${JSON.stringify({ [SHOP_PATH]: { title: 'Livre' } }, null, 2)}\n` },
        ]);
        expect(message).toBe(`chore: update SEO of ${SHOP_PATH} from admin`);
        expect(state.pages.find((page) => page.path === SHOP_PATH)?.title).toBe('Livre');
    });

    it('retire l’entrée quand on revient aux valeurs par défaut, et trie les clés', async () => {
        const raw = JSON.stringify({ [SHOP_PATH]: { title: 'Livre' }, '/cgv': { title: 'CGV' } });
        const writer = createWriter();
        await savePageSeo(
            createReader({ [PAGE_SEO_FILE_PATH]: raw }),
            writer,
            { path: SHOP_PATH, title: '', description: '' },
            computeRevision(raw),
        );
        expect(JSON.parse(writer.commit.mock.calls[0][0][0].content)).toEqual({ '/cgv': { title: 'CGV' } });

        const sortWriter = createWriter();
        await savePageSeo(
            createReader({ [PAGE_SEO_FILE_PATH]: raw }),
            sortWriter,
            { path: '/a-propos', title: 'Qui suis-je', description: '' },
            computeRevision(raw),
        );
        expect(Object.keys(JSON.parse(sortWriter.commit.mock.calls[0][0][0].content))).toEqual([
            '/a-propos',
            SHOP_PATH,
            '/cgv',
        ]);
    });

    it('refuse une révision périmée', async () => {
        const writer = createWriter();
        await expect(
            savePageSeo(
                createReader({ [PAGE_SEO_FILE_PATH]: '{}' }),
                writer,
                { path: SHOP_PATH, title: 'Livre', description: '' },
                computeRevision(''),
            ),
        ).rejects.toBeInstanceOf(ContentConflictError);
        expect(writer.commit).not.toHaveBeenCalled();
    });
});
