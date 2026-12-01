/**
 * Publications annoncées aux abonnés : articles de blog, voyages, astrophotos et vidéos.
 *
 * Responsabilité : ramener les quatre sources du site (collections `blog`, `voyages`, `videos` et CSV des
 * astrophotos) à une seule forme, triée de la plus récente à la plus ancienne. Le flux RSS (`/rss.xml`) et la
 * page de diffusion de l'admin (`/admin/publication/diffusion`) lisent cette même liste, pour qu'un contenu
 * annoncé par e-mail figure aussi dans le flux.
 *
 * POURQUOI les brouillons sont exclus : ni le flux ni la lettre ne doivent pointer vers une page absente du site.
 */

import type { PublicationKind } from './publication-kinds';

export { PUBLICATION_KIND_LABELS, type PublicationKind } from './publication-kinds';

export interface Publication {
    /** Identifiant stable : `<kind>:<id>`. Sert de clé d'historique pour éviter une double diffusion. */
    key: string;
    kind: PublicationKind;
    title: string;
    description: string;
    /** Chemin de la page sur le site, sans barre finale (`/blog/2026/mon-article`). */
    path: string;
    /** Date de publication (ISO `AAAA-MM-JJ`). */
    date: string;
    /** Chemin de l'image de couverture tel qu'écrit dans le contenu (résolu par `resolveImage`). */
    imagePath: string | null;
}

interface ContentEntryLike<Data> {
    id: string;
    data: Data;
    /** Texte Markdown de l'entrée, quand le chargeur le fournit. */
    body?: string;
}

interface BlogData {
    title: string;
    date: string;
    description: string;
    seoDescription?: string;
    image: string;
    draft?: boolean;
}

interface VoyageData {
    title: string;
    date?: string;
    description?: string;
    image: string;
    year?: number;
    draft?: boolean;
}

interface VideoData {
    title: string;
    date: string;
    description: string;
    image: string;
}

interface PhotoLike {
    id: number;
    slug: string;
    title: string;
    uploaded: string;
    description: string;
    imagePath: string;
}

export interface PublicationSources {
    /** Descriptions SEO (`src/data/seo.json`), clé `voyages/<année>/<slug>` : seul texte de la plupart des galeries. */
    seoDescriptions?: Record<string, string>;
    blog: ContentEntryLike<BlogData>[];
    voyages: ContentEntryLike<VoyageData>[];
    videos: ContentEntryLike<VideoData>[];
    photos: PhotoLike[];
}

/**
 * Normalise une date de contenu en `AAAA-MM-JJ`.
 *
 * POURQUOI : le blog accepte aussi `JJ/MM/AAAA` (voir `src/pages/blog/[...slug].astro`), et le CSV d'AstroBin
 * peut porter une heure après la date.
 *
 * @param value - Date brute (`2026-05-22`, `22/05/2026`, `2026-05-22 10:12:00`).
 * @returns La date ISO, ou `null` si elle est illisible.
 */
export function normalizePublicationDate(value: unknown): string | null {
    if (typeof value !== 'string' && !(value instanceof Date)) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
    const trimmed = value.trim();
    const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const french = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (french) return `${french[3]}-${french[2]}-${french[1]}`;
    return null;
}

function yearFromId(id: string): number | null {
    const match = id.match(/^(\d{4})\//);
    return match ? Number(match[1]) : null;
}

/**
 * Premier paragraphe de texte d'un corps Markdown, sans balisage.
 *
 * POURQUOI : les vidéos (et certains voyages) laissent `description` vide et portent leur résumé dans le texte.
 *
 * @param body - Corps Markdown de l'entrée.
 * @returns Le premier paragraphe en texte brut, ou une chaîne vide.
 */
export function summaryFromMarkdown(body: string | undefined): string {
    if (!body) return '';
    const paragraph = body
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .find((block) => block !== '' && !/^(#|!\[|<|>|-{3}|\||```|import |export )/.test(block));
    if (!paragraph) return '';
    return paragraph
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanDescription(...candidates: (string | undefined)[]): string {
    return candidates.find((value) => typeof value === 'string' && value.trim() !== '')?.trim() ?? '';
}

/**
 * Construit la liste des publications à partir des sources du site.
 *
 * @param sources - Entrées des collections et astrophotos (déjà filtrées des brouillons pour ces dernières).
 * @returns Les publications datées, de la plus récente à la plus ancienne.
 */
export function buildPublications(sources: PublicationSources): Publication[] {
    const publications: Publication[] = [];

    for (const entry of sources.blog) {
        if (entry.data.draft) continue;
        const date = normalizePublicationDate(entry.data.date);
        if (!date) continue;
        publications.push({
            key: `blog:${entry.id}`,
            kind: 'blog',
            title: entry.data.title,
            description: cleanDescription(
                entry.data.seoDescription,
                entry.data.description,
                summaryFromMarkdown(entry.body),
            ),
            path: `/blog/${entry.id}`,
            date,
            imagePath: entry.data.image || null,
        });
    }

    for (const entry of sources.voyages) {
        if (entry.data.draft) continue;
        // POURQUOI : un voyage sans date n'a que son année (dossier ou champ `year`) ; on le date du 1er janvier.
        const year = entry.data.year ?? yearFromId(entry.id);
        const date = normalizePublicationDate(entry.data.date) ?? (year ? `${year}-01-01` : null);
        if (!date) continue;
        publications.push({
            key: `voyage:${entry.id}`,
            kind: 'voyage',
            title: entry.data.title,
            description: cleanDescription(
                entry.data.description,
                summaryFromMarkdown(entry.body),
                sources.seoDescriptions?.[`voyages/${entry.id}`],
            ),
            path: `/voyages/${entry.id}`,
            date,
            imagePath: entry.data.image || null,
        });
    }

    for (const entry of sources.videos) {
        const date = normalizePublicationDate(entry.data.date);
        if (!date) continue;
        publications.push({
            key: `video:${entry.id}`,
            kind: 'video',
            title: entry.data.title,
            description: cleanDescription(entry.data.description, summaryFromMarkdown(entry.body)),
            path: `/videos/${entry.id}`,
            date,
            imagePath: entry.data.image || null,
        });
    }

    for (const photo of sources.photos) {
        const date = normalizePublicationDate(photo.uploaded);
        if (!date) continue;
        publications.push({
            key: `astrophoto:${photo.id}`,
            kind: 'astrophoto',
            title: photo.title,
            description: cleanDescription(photo.description),
            path: `/astrophotographies/${photo.slug}`,
            date,
            imagePath: `../../assets/astrophotographies/${photo.imagePath}`,
        });
    }

    return publications.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

/**
 * Charge les publications du site (collections Astro et CSV des astrophotos).
 *
 * @returns Les publications, de la plus récente à la plus ancienne.
 */
export async function loadPublications(): Promise<Publication[]> {
    const [{ getCollection }, { photos }, { default: seoDescriptions }] = await Promise.all([
        import('astro:content'),
        import('@/lib/photos'),
        import('@/data/seo.json'),
    ]);
    const [blog, voyages, videos] = await Promise.all([
        getCollection('blog'),
        getCollection('voyages'),
        getCollection('videos'),
    ]);
    return buildPublications({
        blog,
        voyages,
        videos,
        photos,
        seoDescriptions: seoDescriptions as Record<string, string>,
    });
}
