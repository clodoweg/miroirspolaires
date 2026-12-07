import { describe, expect, it } from 'vitest';
// POURQUOI : dépendances transitives d'Astro (@astrojs/markdown-remark), les mêmes que le build Markdown.
import { fromHtml } from 'hast-util-from-html';
import { toHtml } from 'hast-util-to-html';
import type { Root } from 'hast';
import { rehypeYoutubeFacade } from './rehype-youtube-facade.mjs';

async function transform(html: string): Promise<string> {
    const tree = fromHtml(html, { fragment: true });
    rehypeYoutubeFacade()(tree);
    return toHtml(tree);
}

describe('rehypeYoutubeFacade', () => {
    it('remplace l’enveloppe 16:9 et son iframe par la façade, sans requête vers YouTube', async () => {
        const html = await transform(
            '<p>Avant</p><div style="padding:56.25% 0 0 0;position:relative;"><iframe src="https://www.youtube.com/embed/6sbrnOWqQSI" title="Vol au dessus du Sermilik"></iframe></div>',
        );
        expect(html).not.toContain('<iframe');
        expect(html).not.toContain('padding:56.25%');
        expect(html).toContain('<p>Avant</p><figure class="youtube-facade not-prose"');
        expect(html).toContain('data-youtube-id="6sbrnOWqQSI"');
        expect(html).toContain('data-youtube-title="Vol au dessus du Sermilik"');
        expect(html).toContain('aria-label="Lire la vidéo « Vol au dessus du Sermilik » (charge le lecteur YouTube)"');
        expect(html).toContain('href="/confidentialite#videos-youtube"');
    });

    it('remplace une iframe isolée et garde ses voisins', async () => {
        const html = await transform('<p>Texte <iframe src="https://youtu.be/6sbrnOWqQSI"></iframe> suite</p>');
        expect(html).not.toContain('<iframe');
        expect(html).toContain('Texte <figure');
        expect(html).toContain('</figure> suite');
        expect(html).toContain('data-youtube-title="Vidéo YouTube"');
    });

    it('remplace aussi le HTML brut laissé en nœud `raw` par le pipeline Markdown d’Astro', async () => {
        const tree = {
            type: 'root',
            children: [
                { type: 'element', tagName: 'p', properties: {}, children: [{ type: 'text', value: 'Avant' }] },
                {
                    type: 'raw',
                    value: '<div style="padding:56.25% 0 0 0;position:relative;"><iframe src="https://www.youtube.com/embed/6sbrnOWqQSI" title="Sermilik"></iframe></div>',
                },
                { type: 'raw', value: '<span>autre HTML</span>' },
            ],
        };
        rehypeYoutubeFacade()(tree as Root);
        const html = toHtml(tree as Root, { allowDangerousHtml: true });
        expect(html).not.toContain('<iframe');
        expect(html).toContain('<p>Avant</p><figure class="youtube-facade not-prose" data-youtube-id="6sbrnOWqQSI"');
        expect(html).toContain('<span>autre HTML</span>');
    });

    it('ne touche pas aux autres iframes', async () => {
        const source = '<iframe src="https://player.vimeo.com/video/1"></iframe>';
        expect(await transform(source)).toBe(source);
    });
});
