import { describe, expect, it } from 'vitest';
import { adaptBodyForNotion, collectTursoItems, createImageResolver, parseFrontmatter } from './notion-sources.mjs';

describe('parseFrontmatter', () => {
    it('lit chaînes, nombres, booléens, listes et tableaux en ligne', () => {
        const { data, body } = parseFrontmatter(
            [
                '---',
                'title: "La côte \\"sud\\""',
                "description: 'L''Islande'",
                'year: 2009',
                'draft: false',
                'categories: ["Astronomie", "Récits, voyages"]',
                'gallery:',
                '  - "../a.jpg"',
                '  - ../b.jpg',
                '---',
                'Corps',
            ].join('\n'),
        );
        expect(data).toEqual({
            title: 'La côte "sud"',
            description: "L'Islande",
            year: 2009,
            draft: false,
            categories: ['Astronomie', 'Récits, voyages'],
            gallery: ['../a.jpg', '../b.jpg'],
        });
        expect(body).toBe('Corps');
    });

    it('renvoie le fichier entier sans frontmatter', () => {
        expect(parseFrontmatter('texte')).toEqual({ data: {}, body: 'texte' });
    });
});

describe('createImageResolver', () => {
    const resolve = createImageResolver(
        { 'blog/2024/a/photo.jpg': [400, 800, 1200], 'blog/2024/a/petite.jpg': [400, 750] },
        'https://r2.fr/',
    );

    it('choisit la version web de 1200 px, ou la plus large', () => {
        expect(resolve('../../../assets/blog/2024/a/photo.jpg')).toBe('https://r2.fr/web/blog/2024/a/photo-w1200.jpg');
        expect(resolve('/assets/blog/2024/a/petite.jpg')).toBe('https://r2.fr/web/blog/2024/a/petite-w750.jpg');
    });

    it('retombe sur le fichier source sans version web', () => {
        expect(resolve('/assets/blog/2024/a/autre image.jpg')).toBe('https://r2.fr/blog/2024/a/autre%20image.jpg');
        expect(resolve('https://ailleurs.fr/x.jpg')).toBe('https://ailleurs.fr/x.jpg');
    });
});

describe('adaptBodyForNotion', () => {
    const resolve = (src) => `R2:${src}`;

    it('isole les images et rend les liens absolus', () => {
        const result = adaptBodyForNotion('Texte ![alt](/assets/a.jpg)\nLégende ([moi](/astrophotographies))', resolve);
        expect(result).toBe(
            'Texte\n\n![alt](R2:/assets/a.jpg)\n\nLégende ([moi](https://www.miroirspolaires.fr/astrophotographies))',
        );
    });

    it("remplace l'iframe YouTube, le bouton HTML et les commentaires", () => {
        const body = [
            '<!-- Image removed -->',
            '<div style="x"><iframe src="https://www.youtube.com/embed/ID1" frameborder="0"></iframe></div>',
            '<div class="c">\n    <a href="/videos" class="b">\n        Voir les vidéos\n        <svg><path d="M5"/></svg>\n    </a>\n</div>',
        ].join('\n');
        const result = adaptBodyForNotion(body, resolve);
        expect(result).toContain('<video source="https://www.youtube.com/watch?v=ID1"></video>');
        expect(result).toContain('[Voir les vidéos](https://www.miroirspolaires.fr/videos)');
        expect(result).not.toContain('<!--');
    });

    it('retire les commentaires HTML imbriqués', () => {
        expect(adaptBodyForNotion('a<!<!-- x -->-- y -->b', resolve)).toBe('ab');
    });
});

describe('collectTursoItems', () => {
    function fakeTurso(tables) {
        return {
            execute: async (sql) => {
                const table = sql.match(/FROM (\w+)/)[1];
                if (!(table in tables)) throw new Error(`SQLITE_ERROR: no such table: ${table}`);
                return { rows: tables[table] };
            },
        };
    }

    it('construit les fiches avec une clé source et sans données personnelles', async () => {
        const items = await collectTursoItems(
            fakeTurso({
                newsletter_dispatches: [
                    {
                        id: 'd1',
                        publication_key: 'blog:2026/x',
                        mode: 'test',
                        status: 'sent',
                        title: 'X',
                        created_at: '2026-12-01T07:00:00Z',
                    },
                ],
                shop_orders: [
                    {
                        id: 'cs_test_123456',
                        mode: 'live',
                        created_at: '2026-12-01T08:00:00Z',
                        carrier_id: 'mondial_relay',
                        quantity: 1,
                        amount_total: 3901,
                        is_preorder: 0,
                        status: 'paid',
                        tracking_number: '',
                        status_changed_at: null,
                    },
                ],
                admin_jobs: [
                    {
                        id: 'j1',
                        script_id: 'seo-check',
                        status: 'succeeded',
                        actor: 'a',
                        created_at: '2026-11-12T08:00:00Z',
                        started_at: '2026-11-12T08:00:00Z',
                        finished_at: '2026-11-12T08:03:00Z',
                        exit_code: 0,
                    },
                ],
            }),
        );
        expect(items.newsletter[0].key).toBe('d1');
        expect(items.newsletter[0].properties.Type).toEqual({ select: { name: 'Article' } });
        expect(items.newsletter[0].properties['Clé source'].rich_text[0].text.content).toBe('d1');
        const order = items.orders[0].properties;
        expect(order['Montant (€)']).toEqual({ number: 39.01 });
        expect(order.Transporteur).toEqual({ select: { name: 'Mondial Relay' } });
        expect(JSON.stringify(items.orders)).not.toMatch(/customer|email|phone/i);
        expect(items.jobs[0].properties['Durée (min)']).toEqual({ number: 3 });
        // POURQUOI : une table pas encore créée ne doit pas faire échouer la synchronisation.
        expect(items.audit).toEqual([]);
        expect(items.pickups).toEqual([]);
    });

    it('reprend le mode des remises en main propre, ou suppose une vente réelle sur une table sans colonne mode', async () => {
        const pickup = { id: 'p1', created_at: '2026-12-01T08:00:00Z', status: 'pending' };
        const withMode = await collectTursoItems(fakeTurso({ shop_pickup_requests: [{ ...pickup, mode: 'test' }] }));
        expect(withMode.pickups[0].properties.Mode).toEqual({ select: { name: 'test' } });

        const legacy = {
            execute: async (sql) => {
                if (!sql.includes('shop_pickup_requests')) throw new Error('SQLITE_ERROR: no such table: x');
                if (sql.includes('mode')) throw new Error('SQLITE_ERROR: no such column: mode');
                return { rows: [pickup] };
            },
        };
        const withoutMode = await collectTursoItems(legacy);
        expect(withoutMode.pickups[0].properties.Mode).toEqual({ select: { name: 'live' } });
    });
});
