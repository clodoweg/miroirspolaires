import { describe, expect, it, vi } from 'vitest';
import {
    createNotionClient,
    inlineMarkdown,
    markdownToBlocks,
    prop,
    replacePageContent,
    textSegments,
} from './notion.mjs';

describe('textSegments', () => {
    it('découpe les textes de plus de 1900 caractères', () => {
        const segments = textSegments('a'.repeat(4000));
        expect(segments).toHaveLength(3);
        expect(segments[0].text.content).toHaveLength(1900);
    });

    it("ignore un lien qui n'est pas en http(s)", () => {
        expect(textSegments('x', { link: 'javascript:alert(1)' })[0].text.link).toBeUndefined();
        expect(textSegments('x', { link: 'https://a.fr' })[0].text.link).toEqual({ url: 'https://a.fr' });
    });
});

describe('inlineMarkdown', () => {
    it('convertit liens, gras et italique', () => {
        const parts = inlineMarkdown('Voir [la page](/blog) en **gras** et _italique_.', {
            siteUrl: 'https://site.fr',
        });
        expect(parts.map((part) => part.text.content)).toEqual([
            'Voir ',
            'la page',
            ' en ',
            'gras',
            ' et ',
            'italique',
            '.',
        ]);
        expect(parts[1].text.link.url).toBe('https://site.fr/blog');
        expect(parts[3].annotations.bold).toBe(true);
        expect(parts[5].annotations.italic).toBe(true);
    });

    it('retire les échappements Markdown', () => {
        expect(inlineMarkdown('\\- tiret')[0].text.content).toBe('- tiret');
    });

    it("ne prend pas un mot_avec_soulignés pour de l'italique", () => {
        expect(inlineMarkdown('fichier_DSC_1.jpg')).toHaveLength(1);
    });
});

describe('markdownToBlocks', () => {
    it('produit titres, citations, images, vidéos et paragraphes', () => {
        const blocks = markdownToBlocks(
            [
                '<quote>Chapeau</quote>',
                '## Titre',
                '![Légende](https://r2/a.jpg)',
                '![photo.jpg](https://r2/b.jpg)',
                'Ligne 1\nLigne 2',
                '<video source="https://www.youtube.com/watch?v=abc"></video>',
            ].join('\n\n'),
        );
        expect(blocks.map((block) => block.type)).toEqual([
            'quote',
            'heading_2',
            'image',
            'image',
            'paragraph',
            'video',
        ]);
        expect(blocks[2].image.caption[0].text.content).toBe('Légende');
        // POURQUOI : un nom de fichier n'est pas une légende utile.
        expect(blocks[3].image.caption).toBeUndefined();
        expect(blocks[4].paragraph.rich_text.map((part) => part.text.content)).toEqual(['Ligne 1', '\n', 'Ligne 2']);
    });

    it('sort une image collée à du texte en bloc séparé', () => {
        const blocks = markdownToBlocks('Avant\n![](https://r2/a.jpg)\nAprès');
        expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'image', 'paragraph']);
    });

    it('convertit un tableau à barres avec ou sans en-tête', () => {
        const [withHeader] = markdownToBlocks('| A | B |\n|---|---|\n| 1 | 2 \\| 3 |');
        expect(withHeader.table.has_column_header).toBe(true);
        expect(withHeader.table.children).toHaveLength(2);
        expect(withHeader.table.children[1].table_row.cells[1][0].text.content).toBe('2 | 3');

        const [withoutHeader] = markdownToBlocks('| | |\n|---|---|\n| Clé | Valeur |');
        expect(withoutHeader.table.has_column_header).toBe(false);
        expect(withoutHeader.table.has_row_header).toBe(true);
        expect(withoutHeader.table.children).toHaveLength(1);
    });

    it('convertit les listes', () => {
        const blocks = markdownToBlocks('- un\n- deux\n\n1. premier\n2. second');
        expect(blocks.map((block) => block.type)).toEqual([
            'bulleted_list_item',
            'bulleted_list_item',
            'numbered_list_item',
            'numbered_list_item',
        ]);
    });

    it('limite un bloc à 100 éléments de texte', () => {
        const longParagraph = Array.from({ length: 150 }, (_, index) => `**g${index}** t`).join(' ');
        const blocks = markdownToBlocks(longParagraph);
        expect(blocks.length).toBeGreaterThan(1);
        expect(blocks.every((block) => block.paragraph.rich_text.length <= 100)).toBe(true);
    });
});

describe('prop', () => {
    it('retire les virgules des options de sélection', () => {
        expect(prop.select('A, B')).toEqual({ select: { name: 'A  B' } });
        expect(prop.select('')).toEqual({ select: null });
    });

    it('efface un nombre non fini', () => {
        expect(prop.number(Number.NaN)).toEqual({ number: null });
    });
});

describe('createNotionClient', () => {
    const jsonResponse = (status, body, headers = {}) => ({
        ok: status < 400,
        status,
        headers: { get: (name) => headers[name] ?? null },
        json: async () => body,
        text: async () => JSON.stringify(body),
    });

    it('réessaie après une limite de débit', async () => {
        const fetchImpl = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse(429, {}, { 'retry-after': '0' }))
            .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
        const client = createNotionClient({ token: 't', fetchImpl, intervalMs: 0 });
        await expect(client.request('GET', '/x')).resolves.toEqual({ ok: true });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
        expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer t');
    });

    it('lève une erreur sur un 400', async () => {
        const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(400, { message: 'mauvais' }));
        const client = createNotionClient({ token: 't', fetchImpl, intervalMs: 0 });
        await expect(client.request('POST', '/pages', {})).rejects.toThrow(/400/);
    });
});

describe('replacePageContent', () => {
    it('supprime les anciens blocs puis ajoute les nouveaux par lots', async () => {
        const calls = [];
        const client = {
            request: vi.fn(async (method, path) => {
                calls.push(`${method} ${path}`);
                if (method === 'GET') return { results: [{ id: 'old1' }, { id: 'old2' }], has_more: false };
                return {};
            }),
        };
        const blocks = Array.from({ length: 100 }, () => ({ type: 'paragraph', paragraph: { rich_text: [] } }));
        await replacePageContent(client, 'page', blocks);
        expect(calls).toEqual([
            'GET /blocks/page/children?page_size=100',
            'DELETE /blocks/old1',
            'DELETE /blocks/old2',
            'PATCH /blocks/page/children',
            'PATCH /blocks/page/children',
        ]);
    });
});
