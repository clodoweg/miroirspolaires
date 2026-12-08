// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentReader } from './stores/content-reader';
import type { FileChange } from './stores/content-writer';

const store = vi.hoisted(() => ({
    files: new Map<string, string>(),
    commits: [] as { changes: FileChange[]; message: string }[],
    binary: vi.fn(),
}));

vi.mock('./stores/content-reader', async (importOriginal) => {
    const original = await importOriginal<typeof import('./stores/content-reader')>();
    const memoryReader: ContentReader = {
        async readText(relativePath) {
            return store.files.get(relativePath) ?? null;
        },
        async listDir(relativePath) {
            const prefix = `${relativePath}/`;
            const names = [...store.files.keys()]
                .filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
                .map((key) => key.slice(prefix.length));
            return names.length ? names.map((name) => ({ name, type: 'file' as const })) : null;
        },
    };
    return { ...original, getContentReader: () => memoryReader, readRepositoryBinary: store.binary };
});

vi.mock('./stores/content-writer', async (importOriginal) => {
    const original = await importOriginal<typeof import('./stores/content-writer')>();
    return {
        ...original,
        getContentWriter: () => ({
            async commit(changes: FileChange[], message: string) {
                store.commits.push({ changes, message });
                for (const change of changes) {
                    if (change.content === null) store.files.delete(change.path);
                    else store.files.set(change.path, change.content);
                }
                return { commitSha: null };
            },
        }),
    };
});

import { ContentConflictError, computeRevision } from './stores/content-writer';
import {
    VideoExistsError,
    VideoValidationError,
    deleteVideo,
    fetchYouTubeThumbnail,
    listVideos,
    normalizeVideoInput,
    parseVideoMarkdown,
    parseYouTubeId,
    readVideo,
    readVideoThumbnail,
    saveVideoThumbnail,
    stringifyVideoMarkdown,
    videoMarkdownPath,
    writeVideo,
} from './videos-files';

const SAMPLE = `---
title: "Un titre \\"cité\\""
date: "2024-05-01"
duration: "12:34"
image: "../../assets/videos/un-titre.jpg"
videoUrl: "https://www.youtube.com/watch?v=abcdefghijk"
description: ""
categories: ["Astronomie", "Histoire"]
---
Le corps.
`;

const INPUT = {
    title: 'Nouvelle',
    date: '2026-12-01',
    duration: '9:05',
    videoUrl: 'https://youtu.be/abcdefghijk',
    description: '',
    categories: ['Astronomie', ' Astronomie ', ''],
};

beforeEach(() => {
    store.files.clear();
    store.commits.length = 0;
    store.binary.mockReset();
});

describe('format des fichiers', () => {
    it('relit et réécrit à l’identique toutes les vidéos du dépôt', () => {
        const directory = path.join(process.cwd(), 'src/content/videos');
        const files = readdirSync(directory).filter((name) => name.endsWith('.md'));
        expect(files.length).toBeGreaterThan(0);
        for (const name of files) {
            const source = readFileSync(path.join(directory, name), 'utf-8');
            const { frontmatter, image, body } = parseVideoMarkdown(source);
            expect(stringifyVideoMarkdown(frontmatter, image, body)).toBe(source);
        }
    });

    it('lit les guillemets échappés et les catégories', () => {
        const parsed = parseVideoMarkdown(SAMPLE);
        expect(parsed.frontmatter).toEqual({
            title: 'Un titre "cité"',
            date: '2024-05-01',
            duration: '12:34',
            videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
            description: '',
            categories: ['Astronomie', 'Histoire'],
        });
        expect(parsed.body).toBe('Le corps.');
        expect(stringifyVideoMarkdown(parsed.frontmatter, parsed.image, parsed.body)).toBe(SAMPLE);
    });

    it('tolère un fichier sans frontmatter ou une valeur sans guillemets', () => {
        expect(parseVideoMarkdown('Juste du texte\n').body).toBe('Juste du texte');
        expect(parseVideoMarkdown("---\ntitle: 'Simple'\ncategories: x\n---\n").frontmatter).toMatchObject({
            title: 'Simple',
            categories: [],
        });
    });

    it('omet la durée vide', () => {
        const content = stringifyVideoMarkdown(
            { ...normalizeVideoInput(INPUT), duration: '' },
            'x.jpg',
            '\n\nCorps\n\n',
        );
        expect(content).not.toContain('duration');
        expect(content.endsWith('---\nCorps\n')).toBe(true);
    });
});

describe('parseYouTubeId', () => {
    it.each([
        ['https://www.youtube.com/watch?v=F_Q7M1wMK-A', 'F_Q7M1wMK-A'],
        ['https://youtu.be/F_Q7M1wMK-A', 'F_Q7M1wMK-A'],
        ['https://m.youtube.com/embed/F_Q7M1wMK-A', 'F_Q7M1wMK-A'],
        ['https://youtube.com/shorts/F_Q7M1wMK-A', 'F_Q7M1wMK-A'],
        ['https://example.org/watch?v=F_Q7M1wMK-A', null],
        ['https://www.youtube.com/watch?v=court', null],
        ['pas une url', null],
    ])('%s → %s', (url, expected) => {
        expect(parseYouTubeId(url)).toBe(expected);
    });
});

describe('normalizeVideoInput', () => {
    it('nettoie les catégories', () => {
        expect(normalizeVideoInput(INPUT).categories).toEqual(['Astronomie']);
    });

    it.each([
        [{ title: '' }, 'Titre manquant'],
        [{ date: '01/12/2026' }, 'Date attendue'],
        [{ duration: '9 min' }, 'Durée attendue'],
        [{ videoUrl: 'https://example.org' }, 'URL YouTube invalide'],
    ])('refuse %o', (patch, message) => {
        expect(() => normalizeVideoInput({ ...INPUT, ...patch })).toThrow(message);
    });
});

describe('lecture', () => {
    it('liste les vidéos de la plus récente à la plus ancienne', async () => {
        store.files.set('src/content/videos/un-titre.md', SAMPLE);
        store.files.set('src/content/videos/autre.md', SAMPLE.replace('2024-05-01', '2025-01-01'));
        store.files.set('src/content/videos/_brouillon.md', SAMPLE);
        store.files.set('src/assets/videos/un-titre.jpg', 'x');
        const videos = await listVideos();
        expect(videos.map((video) => [video.slug, video.hasThumbnail, video.youtubeId])).toEqual([
            ['autre', false, 'abcdefghijk'],
            ['un-titre', true, 'abcdefghijk'],
        ]);
    });

    it('renvoie une liste vide sans dossier', async () => {
        expect(await listVideos()).toEqual([]);
    });

    it('lit une vidéo avec sa révision', async () => {
        store.files.set('src/content/videos/un-titre.md', SAMPLE);
        expect(await readVideo('un-titre')).toMatchObject({
            slug: 'un-titre',
            body: 'Le corps.',
            image: '../../assets/videos/un-titre.jpg',
            hasThumbnail: false,
            revision: computeRevision(SAMPLE),
        });
        expect(await readVideo('absente')).toBeNull();
        expect(() => videoMarkdownPath('../x')).toThrow(VideoValidationError);
    });

    it('lit la vignette par le lecteur binaire', async () => {
        store.binary.mockResolvedValue(Buffer.from('img'));
        expect(String(await readVideoThumbnail('un-titre'))).toBe('img');
        expect(store.binary).toHaveBeenCalledWith('src/assets/videos/un-titre.jpg');
    });
});

describe('écriture', () => {
    it('exige une vignette avant de créer', async () => {
        await expect(writeVideo('nouvelle', INPUT, 'Corps', { isNew: true })).rejects.toThrow('vignette');
        expect(store.commits).toHaveLength(0);
    });

    it('crée une vidéo dont la vignette existe', async () => {
        store.files.set('src/assets/videos/nouvelle.jpg', 'x');
        const saved = await writeVideo('nouvelle', INPUT, 'Corps', { isNew: true });
        expect(saved).toMatchObject({ slug: 'nouvelle', image: '../../assets/videos/nouvelle.jpg', body: 'Corps' });
        expect(store.commits[0].message).toBe('chore: create video nouvelle from admin');
        expect(store.files.get('src/content/videos/nouvelle.md')).toContain('categories: ["Astronomie"]');
        await expect(writeVideo('nouvelle', INPUT, 'Corps', { isNew: true })).rejects.toBeInstanceOf(VideoExistsError);
    });

    it('met à jour en gardant le champ image et refuse une révision périmée', async () => {
        store.files.set('src/content/videos/un-titre.md', SAMPLE.replace('un-titre.jpg', 'ancien-nom.jpg'));
        const revision = computeRevision(store.files.get('src/content/videos/un-titre.md') as string);
        const saved = await writeVideo('un-titre', INPUT, 'Nouveau corps', { expectedRevision: revision });
        expect(saved.image).toBe('../../assets/videos/ancien-nom.jpg');
        expect(store.commits[0].message).toBe('chore: update video un-titre from admin');
        await expect(writeVideo('un-titre', INPUT, 'Encore', { expectedRevision: revision })).rejects.toBeInstanceOf(
            ContentConflictError,
        );
        await expect(writeVideo('absente', INPUT, 'x')).rejects.toThrow('introuvable');
    });
});

describe('vignettes', () => {
    it('réencode l’image et met à jour les dimensions', async () => {
        store.files.set(
            'src/data/image-dimensions.json',
            '{\n  "zz/a.jpg": {\n    "width": 1,\n    "height": 1\n  }\n}\n',
        );
        const png = await sharp({ create: { width: 2400, height: 1350, channels: 3, background: '#123456' } })
            .png()
            .toBuffer();
        expect(await saveVideoThumbnail('nouvelle', png)).toEqual({ width: 1920, height: 1080 });
        const [commit] = store.commits;
        expect(commit.changes[0]).toMatchObject({ path: 'src/assets/videos/nouvelle.jpg', encoding: 'base64' });
        const jpeg = await sharp(Buffer.from(commit.changes[0].content as string, 'base64')).metadata();
        expect(jpeg.format).toBe('jpeg');
        expect(Object.keys(JSON.parse(store.files.get('src/data/image-dimensions.json') as string))).toEqual([
            'videos/nouvelle.jpg',
            'zz/a.jpg',
        ]);
    });

    it('refuse une image illisible', async () => {
        await expect(saveVideoThumbnail('nouvelle', Buffer.from('pas une image'))).rejects.toThrow('Image illisible');
    });

    it('télécharge la plus grande vignette YouTube disponible', async () => {
        const fetchImpl = vi.fn(async (url: string) =>
            url.includes('maxresdefault') ? new Response('', { status: 404 }) : new Response('jpeg'),
        );
        const image = await fetchYouTubeThumbnail('abcdefghijk', fetchImpl as unknown as typeof fetch);
        expect(String(image)).toBe('jpeg');
        expect(fetchImpl).toHaveBeenNthCalledWith(2, 'https://i.ytimg.com/vi/abcdefghijk/sddefault.jpg');
        const failing = vi.fn(async () => {
            throw new Error('réseau');
        });
        await expect(fetchYouTubeThumbnail('abcdefghijk', failing as unknown as typeof fetch)).rejects.toThrow(
            'introuvable',
        );
        await expect(fetchYouTubeThumbnail('../../x')).rejects.toThrow('invalide');
    });
});

describe('suppression', () => {
    it('supprime le Markdown, la vignette et les dimensions en un commit', async () => {
        store.files.set('src/content/videos/un-titre.md', SAMPLE);
        store.files.set('src/assets/videos/un-titre.jpg', 'x');
        store.files.set('src/data/image-dimensions.json', '{"videos/un-titre.jpg":{"width":1,"height":1}}');
        await deleteVideo('un-titre');
        expect(store.commits).toHaveLength(1);
        expect(store.commits[0].changes.map((change) => [change.path, change.content])).toEqual([
            ['src/content/videos/un-titre.md', null],
            ['src/assets/videos/un-titre.jpg', null],
            ['src/data/image-dimensions.json', '{}\n'],
        ]);
    });

    it('ne commite rien si rien n’existe', async () => {
        store.files.set('src/data/image-dimensions.json', '{}\n');
        await deleteVideo('absente');
        expect(store.commits).toHaveLength(0);
    });
});
