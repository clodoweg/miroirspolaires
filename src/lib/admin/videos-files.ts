/**
 * Fichiers des vidéos éditées par l'admin : `src/content/videos/<slug>.md` et leur vignette
 * `src/assets/videos/<slug>.jpg` (dossier versionné, `LOCAL_ONLY_DIRS`).
 *
 * Responsabilité : lire et réécrire le frontmatter des vidéos dans leur format exact (valeurs entre
 * guillemets doubles, catégories en tableau sur une ligne), lister les vidéos, enregistrer une vignette
 * (fichier envoyé ou image de YouTube) avec son entrée de `image-dimensions.json`, et supprimer une vidéo.
 * Tout passe par `getContentReader()` / `getContentWriter()`, donc aussi par commit sur l'admin distant.
 */
import sharp, { type OutputInfo } from 'sharp';
import { getVideoThumbnailUrls } from './list-thumbnails';
import { jsonResponse, validateSlug } from './shared';
import { getContentReader, readRepositoryBinary, type ContentReader } from './stores/content-reader';
import {
    assertRevision,
    computeRevision,
    getContentWriter,
    toWriteErrorResponse,
    type FileChange,
} from './stores/content-writer';

export const VIDEOS_CONTENT_DIR = 'src/content/videos';
export const VIDEOS_ASSETS_DIR = 'src/assets/videos';
const DIMENSIONS_PATH = 'src/data/image-dimensions.json';

/** Largeur maximale d'une vignette : celle des vignettes existantes (1920 × 1080). */
export const VIDEO_THUMBNAIL_WIDTH = 1920;
/** Poids maximal d'une image envoyée (sous la limite de 4,5 Mo des fonctions Vercel). */
export const MAX_THUMBNAIL_UPLOAD_BYTES = 4 * 1024 * 1024;

export interface VideoFrontmatter {
    title: string;
    date: string;
    duration: string;
    videoUrl: string;
    description: string;
    categories: string[];
}

export interface VideoListEntry extends VideoFrontmatter {
    slug: string;
    hasThumbnail: boolean;
    /** Identifiant YouTube tiré de `videoUrl`, `null` si l'URL n'en contient pas. */
    youtubeId: string | null;
    /** Miniature pour la liste de l'admin, URL par ordre de préférence (`list-thumbnails.ts`). */
    thumbnailUrls?: string[];
}

export interface VideoFull extends VideoListEntry {
    body: string;
    /** Valeur brute du champ `image`, conservée si elle ne suit pas la convention `<slug>.jpg`. */
    image: string;
    revision: string;
}

/** Création refusée : une vidéo porte déjà ce slug. */
export class VideoExistsError extends Error {
    constructor(readonly slug: string) {
        super(`La vidéo ${slug} existe déjà`);
        this.name = 'VideoExistsError';
    }
}

/** Saisie refusée (champ manquant ou invalide, vignette absente). */
export class VideoValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'VideoValidationError';
    }
}

/**
 * Chemin du Markdown d'une vidéo.
 *
 * @param slug - Slug validé.
 * @returns Le chemin relatif à la racine.
 * @throws Si le slug est invalide.
 */
export function videoMarkdownPath(slug: string): string {
    if (!validateSlug(slug)) throw new VideoValidationError('Slug invalide');
    return `${VIDEOS_CONTENT_DIR}/${slug}.md`;
}

/**
 * Chemin de la vignette d'une vidéo.
 *
 * @param slug - Slug validé.
 * @returns Le chemin relatif à la racine.
 * @throws Si le slug est invalide.
 */
export function videoThumbnailPath(slug: string): string {
    if (!validateSlug(slug)) throw new VideoValidationError('Slug invalide');
    return `${VIDEOS_ASSETS_DIR}/${slug}.jpg`;
}

function videoImageField(slug: string): string {
    return `../../assets/videos/${slug}.jpg`;
}

function dimensionsKey(slug: string): string {
    return `videos/${slug}.jpg`;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extrait l'identifiant d'une vidéo YouTube.
 *
 * @param url - URL `watch?v=`, `youtu.be/`, `embed/` ou `shorts/`.
 * @returns L'identifiant (11 caractères), ou `null` si l'URL n'est pas celle d'une vidéo YouTube.
 */
export function parseYouTubeId(url: string): string | null {
    let parsed: URL;
    try {
        parsed = new URL(url.trim());
    } catch {
        return null;
    }
    const host = parsed.hostname.replace(/^(www|m)\./, '');
    let candidate: string | null = null;
    if (host === 'youtu.be') candidate = parsed.pathname.slice(1);
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
        candidate = parsed.searchParams.get('v') ?? parsed.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] ?? null;
    }
    return candidate && YOUTUBE_ID_RE.test(candidate) ? candidate : null;
}

function parseValue(raw: string): unknown {
    const value = raw.trim();
    if (value === '') return '';
    try {
        return JSON.parse(value);
    } catch {
        // POURQUOI : une valeur YAML sans guillemets (saisie à la main) reste lisible.
        return value.replace(/^'(.*)'$/, '$1');
    }
}

/**
 * Lit le Markdown d'une vidéo.
 *
 * POURQUOI un lecteur dédié plutôt que `parseFrontmatter` (`shared.ts`) : les vidéos écrivent leurs
 * catégories en tableau sur une ligne (`["Astronomie"]`), que ce dernier ne sait pas lire.
 *
 * @param source - Contenu du fichier.
 * @returns Les champs connus, la valeur brute d'`image` et le corps (sans retour à la ligne final).
 */
export function parseVideoMarkdown(source: string): { frontmatter: VideoFrontmatter; image: string; body: string } {
    const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const data: Record<string, unknown> = {};
    if (match) {
        for (const line of match[1].split(/\r?\n/)) {
            const field = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
            if (field) data[field[1]] = parseValue(field[2]);
        }
    }
    const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : '');
    return {
        frontmatter: {
            title: text('title'),
            date: text('date'),
            duration: text('duration'),
            videoUrl: text('videoUrl'),
            description: text('description'),
            categories: Array.isArray(data.categories) ? data.categories.map(String) : [],
        },
        image: text('image'),
        body: (match ? match[2] : source).replace(/\r\n/g, '\n').replace(/\n$/, ''),
    };
}

/**
 * Écrit le Markdown d'une vidéo dans le format des fichiers existants.
 *
 * POURQUOI `JSON.stringify` : une chaîne JSON est une chaîne YAML entre guillemets doubles valide (mêmes
 * échappements), et les fichiers existants sont relus à l'identique.
 *
 * @param frontmatter - Champs saisis.
 * @param image - Valeur du champ `image`.
 * @param body - Corps Markdown.
 * @returns Le contenu du fichier.
 */
export function stringifyVideoMarkdown(frontmatter: VideoFrontmatter, image: string, body: string): string {
    const lines = ['---', `title: ${JSON.stringify(frontmatter.title)}`, `date: ${JSON.stringify(frontmatter.date)}`];
    if (frontmatter.duration) lines.push(`duration: ${JSON.stringify(frontmatter.duration)}`);
    lines.push(
        `image: ${JSON.stringify(image)}`,
        `videoUrl: ${JSON.stringify(frontmatter.videoUrl)}`,
        `description: ${JSON.stringify(frontmatter.description)}`,
        `categories: [${frontmatter.categories.map((category) => JSON.stringify(category)).join(', ')}]`,
        '---',
        body.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, ''),
    );
    return `${lines.join('\n')}\n`;
}

/**
 * Valide et normalise une saisie.
 *
 * @param input - Champs reçus de l'éditeur.
 * @returns Les champs nettoyés.
 * @throws VideoValidationError si un champ obligatoire manque ou est mal formé.
 */
export function normalizeVideoInput(input: Partial<Record<keyof VideoFrontmatter, unknown>>): VideoFrontmatter {
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const frontmatter: VideoFrontmatter = {
        title: text(input.title),
        date: text(input.date),
        duration: text(input.duration),
        videoUrl: text(input.videoUrl),
        description: text(input.description),
        categories: Array.isArray(input.categories)
            ? [...new Set(input.categories.map((category) => text(category)).filter(Boolean))]
            : [],
    };
    if (!frontmatter.title) throw new VideoValidationError('Titre manquant');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(frontmatter.date)) throw new VideoValidationError('Date attendue : AAAA-MM-JJ');
    if (frontmatter.duration && !/^\d{1,2}(:\d{2}){1,2}$/.test(frontmatter.duration)) {
        throw new VideoValidationError('Durée attendue : mm:ss ou h:mm:ss');
    }
    if (!parseYouTubeId(frontmatter.videoUrl)) throw new VideoValidationError('URL YouTube invalide');
    return frontmatter;
}

async function listThumbnails(reader: ContentReader): Promise<Set<string>> {
    const entries = (await reader.listDir(VIDEOS_ASSETS_DIR)) ?? [];
    return new Set(entries.filter((entry) => entry.type === 'file').map((entry) => entry.name));
}

/**
 * Liste les vidéos, de la plus récente à la plus ancienne.
 *
 * @param reader - Lecteur (disque ou branche de contenu).
 * @returns Les vidéos.
 */
export async function listVideos(reader: ContentReader = getContentReader()): Promise<VideoListEntry[]> {
    const entries = (await reader.listDir(VIDEOS_CONTENT_DIR)) ?? [];
    const thumbnails = await listThumbnails(reader);
    const files = entries.filter((entry) => entry.type === 'file' && /^[^_].*\.md$/.test(entry.name));
    const videos = await Promise.all(
        files.map(async (entry): Promise<VideoListEntry | null> => {
            const slug = entry.name.replace(/\.md$/, '');
            const source = await reader.readText(`${VIDEOS_CONTENT_DIR}/${entry.name}`, entry.sha);
            if (source === null) return null;
            const { frontmatter } = parseVideoMarkdown(source);
            return {
                slug,
                ...frontmatter,
                hasThumbnail: thumbnails.has(`${slug}.jpg`),
                youtubeId: parseYouTubeId(frontmatter.videoUrl),
                thumbnailUrls: thumbnails.has(`${slug}.jpg`) ? getVideoThumbnailUrls(slug) : [],
            };
        }),
    );
    return videos
        .filter((video): video is VideoListEntry => video !== null)
        .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

/**
 * Lit une vidéo.
 *
 * @param slug - Slug.
 * @param reader - Lecteur.
 * @returns La vidéo et sa révision, ou `null` si elle n'existe pas.
 */
export async function readVideo(slug: string, reader: ContentReader = getContentReader()): Promise<VideoFull | null> {
    const source = await reader.readText(videoMarkdownPath(slug));
    if (source === null) return null;
    const { frontmatter, image, body } = parseVideoMarkdown(source);
    const thumbnails = await listThumbnails(reader);
    return {
        slug,
        ...frontmatter,
        image,
        body,
        hasThumbnail: thumbnails.has(`${slug}.jpg`),
        youtubeId: parseYouTubeId(frontmatter.videoUrl),
        revision: computeRevision(source),
    };
}

/**
 * Crée ou réécrit une vidéo.
 *
 * WARNING: effet distant. Sur l'admin distant, l'enregistrement est un commit sur la branche de contenu.
 *
 * @param slug - Slug.
 * @param input - Champs saisis (validés ici).
 * @param body - Corps Markdown.
 * @param options - `expectedRevision` : révision lue par l'éditeur ; `isNew` : création.
 * @returns La vidéo enregistrée.
 * @throws VideoExistsError à la création d'un slug pris, VideoValidationError si la saisie est invalide
 *   ou si la vignette manque (le build échouerait), ContentConflictError si le fichier a changé.
 */
export async function writeVideo(
    slug: string,
    input: Partial<Record<keyof VideoFrontmatter, unknown>>,
    body: string,
    options: { expectedRevision?: string; isNew?: boolean } = {},
): Promise<VideoFull> {
    const markdownPath = videoMarkdownPath(slug);
    const frontmatter = normalizeVideoInput(input);
    const reader = getContentReader();
    const current = await reader.readText(markdownPath);
    if (options.isNew && current !== null) throw new VideoExistsError(slug);
    if (!options.isNew && current === null) throw new VideoValidationError('Vidéo introuvable');
    assertRevision(current, options.expectedRevision, markdownPath);

    const thumbnails = await listThumbnails(reader);
    const existingImage = current === null ? '' : parseVideoMarkdown(current).image;
    // POURQUOI : une vidéo sans vignette casse le build (`resolveImage` sur un fichier absent).
    if (!existingImage && !thumbnails.has(`${slug}.jpg`)) {
        throw new VideoValidationError('Ajoutez d’abord une vignette');
    }
    const image = existingImage || videoImageField(slug);
    const content = stringifyVideoMarkdown(frontmatter, image, body);
    await getContentWriter().commit(
        [{ path: markdownPath, content }],
        `chore: ${options.isNew ? 'create' : 'update'} video ${slug} from admin`,
    );
    const saved = parseVideoMarkdown(content);
    return {
        slug,
        ...saved.frontmatter,
        image,
        body: saved.body,
        hasThumbnail: thumbnails.has(`${slug}.jpg`),
        youtubeId: parseYouTubeId(frontmatter.videoUrl),
        revision: computeRevision(content),
    };
}

async function dimensionsChange(
    reader: ContentReader,
    slug: string,
    size: { width: number; height: number } | null,
): Promise<FileChange[]> {
    const raw = await reader.readText(DIMENSIONS_PATH);
    let dimensions: Record<string, unknown> = {};
    try {
        const parsed = JSON.parse(raw ?? '{}') as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
            dimensions = parsed as Record<string, unknown>;
    } catch {
        // POURQUOI : un manifeste illisible est reconstruit plutôt que de bloquer l'enregistrement.
    }
    if (size) dimensions[dimensionsKey(slug)] = size;
    else delete dimensions[dimensionsKey(slug)];
    // POURQUOI le même tri et le même format que `compute-image-dimensions.mjs` : diff minimal.
    const content = `${JSON.stringify(
        Object.fromEntries(Object.entries(dimensions).sort(([a], [b]) => a.localeCompare(b))),
        null,
        2,
    )}\n`;
    return content === raw ? [] : [{ path: DIMENSIONS_PATH, content }];
}

/**
 * Réencode et enregistre la vignette d'une vidéo, avec son entrée de `image-dimensions.json`.
 *
 * POURQUOI réencoder : les vignettes sont versionnées dans git ; une image de 1920 px en JPEG q82 reste
 * sous 300 Ko, comme les vignettes existantes. Les dimensions évitent le CLS (images absentes en CI).
 *
 * WARNING: effet distant. Sur l'admin distant, l'enregistrement est un commit sur la branche de contenu.
 *
 * @param slug - Slug de la vidéo (la vidéo peut ne pas exister encore).
 * @param source - Image envoyée (JPEG, PNG ou WebP).
 * @returns Les dimensions de la vignette enregistrée.
 * @throws VideoValidationError si l'image est illisible.
 */
export async function saveVideoThumbnail(slug: string, source: Buffer): Promise<{ width: number; height: number }> {
    const thumbnailPath = videoThumbnailPath(slug);
    let output: { data: Buffer; info: OutputInfo };
    try {
        output = await sharp(source)
            .rotate()
            .resize({ width: VIDEO_THUMBNAIL_WIDTH, withoutEnlargement: true })
            .jpeg({ quality: 82, mozjpeg: true })
            .toBuffer({ resolveWithObject: true });
    } catch {
        throw new VideoValidationError('Image illisible');
    }
    const size = { width: output.info.width, height: output.info.height };
    const reader = getContentReader();
    await getContentWriter().commit(
        [
            { path: thumbnailPath, content: output.data.toString('base64'), encoding: 'base64' },
            ...(await dimensionsChange(reader, slug, size)),
        ],
        `chore: update video thumbnail ${slug} from admin`,
    );
    return size;
}

/**
 * Télécharge la vignette d'une vidéo YouTube (la plus grande disponible).
 *
 * WARNING: sécurité. L'URL n'est construite qu'à partir d'un identifiant validé (11 caractères sûrs),
 * vers le seul hôte `i.ytimg.com` : aucune URL fournie par le client n'est appelée.
 *
 * @param youtubeId - Identifiant validé par `parseYouTubeId`.
 * @param fetchImpl - `fetch` injectable (tests).
 * @returns L'image.
 * @throws VideoValidationError si aucune vignette n'est disponible.
 */
export async function fetchYouTubeThumbnail(youtubeId: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
    if (!YOUTUBE_ID_RE.test(youtubeId)) throw new VideoValidationError('Identifiant YouTube invalide');
    for (const variant of ['maxresdefault', 'sddefault', 'hqdefault']) {
        const response = await fetchImpl(`https://i.ytimg.com/vi/${youtubeId}/${variant}.jpg`).catch(() => null);
        if (response?.ok) return Buffer.from(await response.arrayBuffer());
    }
    throw new VideoValidationError('Vignette YouTube introuvable');
}

/**
 * Lit la vignette d'une vidéo (aperçu dans l'admin).
 *
 * @param slug - Slug.
 * @returns L'image, ou `null` si elle n'existe pas.
 */
export async function readVideoThumbnail(slug: string): Promise<Buffer | null> {
    return readRepositoryBinary(videoThumbnailPath(slug));
}

/**
 * Supprime une vidéo, sa vignette et son entrée de `image-dimensions.json`, en un seul commit.
 *
 * WARNING: effet destructif (et distant sur l'admin distant).
 *
 * @param slug - Slug.
 */
export async function deleteVideo(slug: string): Promise<void> {
    const markdownPath = videoMarkdownPath(slug);
    const reader = getContentReader();
    const changes: FileChange[] = [];
    if ((await reader.readText(markdownPath)) !== null) changes.push({ path: markdownPath, content: null });
    if ((await listThumbnails(reader)).has(`${slug}.jpg`)) {
        changes.push({ path: videoThumbnailPath(slug), content: null });
    }
    changes.push(...(await dimensionsChange(reader, slug, null)));
    if (changes.length === 0) return;
    await getContentWriter().commit(changes, `chore: delete video ${slug} from admin`);
}

/**
 * Traduit l'échec d'une opération sur une vidéo en réponse HTTP.
 *
 * @param error - Erreur levée par ce module ou par l'écrivain de contenu.
 * @returns 400 (saisie invalide), 409 (slug pris ou conflit de révision), 502 (refus de GitHub).
 * @throws L'erreur d'origine si elle est inattendue.
 */
export function toVideoErrorResponse(error: unknown): Response {
    if (error instanceof VideoValidationError) return jsonResponse({ error: error.message }, 400);
    if (error instanceof VideoExistsError) return jsonResponse({ error: 'Une vidéo porte déjà ce slug' }, 409);
    return toWriteErrorResponse(error);
}
