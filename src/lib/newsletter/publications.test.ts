import { describe, expect, it, vi } from 'vitest';
import { getCollection } from 'astro:content';
import { buildPublications, loadPublications, normalizePublicationDate, summaryFromMarkdown } from './publications';

vi.mock('@/lib/photos', () => ({
    photos: [
        {
            id: 42,
            slug: 'm42-42',
            title: 'M42',
            uploaded: '2026-04-27',
            description: 'Orion',
            imagePath: '2026/42_raw.jpg',
        },
    ],
}));

describe('normalizePublicationDate', () => {
    it.each([
        ['2026-05-22', '2026-05-22'],
        ['2026-05-22 10:12:00', '2026-05-22'],
        ['22/05/2026', '2026-05-22'],
        [new Date('2026-05-22T08:00:00Z'), '2026-05-22'],
    ])('lit %s', (value, expected) => {
        expect(normalizePublicationDate(value)).toBe(expected);
    });

    it.each([['mai 2026'], [''], [undefined], [12], [new Date('invalide')]])('refuse %s', (value) => {
        expect(normalizePublicationDate(value)).toBeNull();
    });
});

describe('buildPublications', () => {
    const sources = {
        blog: [
            {
                id: '2026/road-trip',
                data: {
                    title: 'Road trip',
                    date: '2026-05-22',
                    description: 'Court',
                    seoDescription: 'SEO',
                    image: '/assets/blog/x.jpg',
                },
            },
            {
                id: '2026/brouillon',
                data: { title: 'Brouillon', date: '2026-06-01', description: '', image: '', draft: true },
            },
            { id: '2026/sans-date', data: { title: 'Sans date', date: 'bientôt', description: '', image: '' } },
        ],
        voyages: [
            { id: '2025/norvege', data: { title: 'Norvège', image: 'cover.jpg' } },
            {
                id: '2026/islande',
                data: { title: 'Islande', date: '2026-03-01', description: ' Glace ', image: 'i.jpg' },
            },
            { id: 'sans-annee', data: { title: 'Perdu', image: '' } },
            { id: '2026/cache', data: { title: 'Caché', image: '', draft: true } },
        ],
        videos: [
            { id: 'astrologie', data: { title: 'Astrologie', date: '2023-04-13', description: '', image: 'v.jpg' } },
            { id: 'mauvaise', data: { title: 'Mauvaise', date: '?', description: '', image: '' } },
        ],
        photos: [
            {
                id: 7,
                slug: 'orion-7',
                title: 'Orion',
                uploaded: '2026-04-27',
                description: '',
                imagePath: '2026/7_raw.jpg',
            },
            { id: 8, slug: 'x-8', title: 'X', uploaded: '', description: '', imagePath: '' },
        ],
    };

    it('réunit les quatre sources, sans brouillon ni date illisible, de la plus récente à la plus ancienne', () => {
        const publications = buildPublications(sources);
        expect(publications.map((item) => item.key)).toEqual([
            'blog:2026/road-trip',
            'astrophoto:7',
            'voyage:2026/islande',
            'voyage:2025/norvege',
            'video:astrologie',
        ]);
    });

    it('construit chemins, descriptions et images', () => {
        const byKey = Object.fromEntries(buildPublications(sources).map((item) => [item.key, item]));
        expect(byKey['blog:2026/road-trip']).toMatchObject({ path: '/blog/2026/road-trip', description: 'SEO' });
        expect(byKey['voyage:2025/norvege']).toMatchObject({ date: '2025-01-01', path: '/voyages/2025/norvege' });
        expect(byKey['voyage:2026/islande'].description).toBe('Glace');
        expect(byKey['video:astrologie'].path).toBe('/videos/astrologie');
        expect(byKey['astrophoto:7']).toMatchObject({
            path: '/astrophotographies/orion-7',
            imagePath: '../../assets/astrophotographies/2026/7_raw.jpg',
        });
    });

    it('utilise le champ year d’un voyage sans date', () => {
        const [voyage] = buildPublications({
            blog: [],
            videos: [],
            photos: [],
            voyages: [{ id: 'norvege', data: { title: 'N', image: '', year: 2024 } }],
        });
        expect(voyage.date).toBe('2024-01-01');
        expect(voyage.imagePath).toBeNull();
    });
});

describe('loadPublications', () => {
    it('lit les collections et le CSV', async () => {
        vi.mocked(getCollection).mockImplementation((async (name: string) =>
            name === 'blog'
                ? [{ id: '2026/a', data: { title: 'A', date: '2026-01-02', description: '', image: '' } }]
                : []) as unknown as typeof getCollection);
        const keys = (await loadPublications()).map((item) => item.key);
        expect(keys).toEqual(['astrophoto:42', 'blog:2026/a']);
    });
});

describe('summaryFromMarkdown', () => {
    it('prend le premier paragraphe de texte, sans balisage', () => {
        const body = [
            '## Titre',
            '![Image](../a.jpg)',
            'Depuis **toujours**, les [hommes](https://x.fr) observent les _étoiles_.\nSuite du paragraphe.',
            'Second paragraphe.',
        ].join('\n\n');
        expect(summaryFromMarkdown(body)).toBe(
            'Depuis toujours, les hommes observent les étoiles. Suite du paragraphe.',
        );
    });

    it('renvoie une chaîne vide sans texte', () => {
        expect(summaryFromMarkdown(undefined)).toBe('');
        expect(summaryFromMarkdown('## Titre\n\n<div></div>')).toBe('');
    });

    it('sert de description aux vidéos et voyages qui n’en ont pas', () => {
        const publications = buildPublications({
            blog: [],
            photos: [],
            voyages: [{ id: '2026/a', data: { title: 'A', image: '', description: '' }, body: 'Résumé du voyage.' }],
            videos: [
                {
                    id: 'v',
                    data: { title: 'V', date: '2026-01-01', description: '', image: '' },
                    body: 'Résumé de la vidéo.',
                },
            ],
        });
        expect(publications.map((item) => item.description)).toEqual(['Résumé de la vidéo.', 'Résumé du voyage.']);
    });

    it('prend la description SEO d’une galerie sans texte', () => {
        const [voyage] = buildPublications({
            blog: [],
            photos: [],
            videos: [],
            voyages: [{ id: '2026/norvege', data: { title: 'N', image: '', description: '' }, body: '' }],
            seoDescriptions: { 'voyages/2026/norvege': 'Fjords et villages de pêcheurs.' },
        });
        expect(voyage.description).toBe('Fjords et villages de pêcheurs.');
    });
});
