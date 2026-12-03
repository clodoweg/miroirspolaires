/**
 * SEO des pages génériques, côté admin (`/admin/pages`).
 *
 * Responsabilité : lire `src/data/page-seo.json` (valeurs modifiées depuis l'admin) et `src/data/seo.json` par la
 * source de l'admin, présenter chaque page déclarée dans `src/config/page-seo.ts` avec ses valeurs effectives, et
 * enregistrer une modification (disque en local, commit sur `dev` à distance) avec contrôle de révision.
 *
 * WARNING: le fichier n'atteint le site qu'une fois committé et déployé.
 */
import {
    PAGE_SEO_DEFINITIONS,
    PAGE_SEO_MAX_LENGTH,
    findPageSeoDefinition,
    formatDocumentTitle,
    resolvePageSeo,
    type PageSeoOverrides,
    type ResolvedPageSeo,
} from '@/config/page-seo';
import type { ContentReader } from './stores/content-reader';
import { assertRevision, computeRevision, type ContentWriter } from './stores/content-writer';

export const PAGE_SEO_FILE_PATH = 'src/data/page-seo.json';
const SEO_JSON_PATH = 'src/data/seo.json';

export interface AdminPageSeo extends ResolvedPageSeo {
    path: string;
    label: string;
    /** Titre complet, tel que l'affichent l'onglet et Google. */
    documentTitle: string;
    defaultTitle: string;
    /** Description de repli : celle de `seo.json` si la page la lit, sinon celle du code. */
    defaultDescription: string;
}

export interface PageSeoState {
    /** Révision de `page-seo.json` lue ; à renvoyer à l'enregistrement. */
    revision: string;
    pages: AdminPageSeo[];
}

export interface PageSeoInput {
    path: string;
    /** Chaîne vide : retour à la valeur par défaut. */
    title: string;
    description: string;
}

function parseOverrides(raw: string | null): PageSeoOverrides {
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`${PAGE_SEO_FILE_PATH} n'est pas un objet JSON`);
    }
    return parsed as PageSeoOverrides;
}

function buildState(rawOverrides: string | null, seoJson: Record<string, string>): PageSeoState {
    const overrides = parseOverrides(rawOverrides);
    return {
        revision: computeRevision(rawOverrides ?? ''),
        pages: PAGE_SEO_DEFINITIONS.map((definition) => {
            const resolved = resolvePageSeo(definition, overrides, seoJson);
            const fallback = resolvePageSeo(definition, {}, seoJson);
            return {
                path: definition.path,
                label: definition.label,
                ...resolved,
                documentTitle: formatDocumentTitle(resolved.title),
                defaultTitle: fallback.title,
                defaultDescription: fallback.description,
            };
        }),
    };
}

async function readSeoJson(reader: ContentReader): Promise<Record<string, string>> {
    const raw = await reader.readText(SEO_JSON_PATH);
    return raw === null ? {} : (JSON.parse(raw) as Record<string, string>);
}

/**
 * Lit le SEO de toutes les pages génériques.
 *
 * @param reader - Source des fichiers (`getContentReader()`).
 * @returns La révision du fichier et les pages, avec leurs valeurs effectives et par défaut.
 * @throws Error si un des fichiers JSON est illisible.
 */
export async function readPageSeoState(reader: ContentReader): Promise<PageSeoState> {
    const [rawOverrides, seoJson] = await Promise.all([reader.readText(PAGE_SEO_FILE_PATH), readSeoJson(reader)]);
    return buildState(rawOverrides, seoJson);
}

function cleanText(value: unknown, maxLength: number): string | null {
    if (typeof value !== 'string') return null;
    const text = value.replace(/\s+/g, ' ').trim();
    return text.length <= maxLength ? text : null;
}

/**
 * Valide une modification reçue du client.
 *
 * @param input - Corps de la requête.
 * @returns La modification nettoyée (espaces réduits), ou un message d'erreur.
 */
export function parsePageSeoInput(input: unknown): PageSeoInput | { error: string } {
    if (!input || typeof input !== 'object') return { error: 'Corps de requête invalide.' };
    const { path, title, description } = input as Record<string, unknown>;
    if (typeof path !== 'string' || !findPageSeoDefinition(path)) return { error: 'Page inconnue.' };
    const cleanTitle = cleanText(title, PAGE_SEO_MAX_LENGTH.title);
    if (cleanTitle === null) return { error: `Le titre doit faire au plus ${PAGE_SEO_MAX_LENGTH.title} caractères.` };
    const cleanDescription = cleanText(description, PAGE_SEO_MAX_LENGTH.description);
    if (cleanDescription === null) {
        return { error: `La description doit faire au plus ${PAGE_SEO_MAX_LENGTH.description} caractères.` };
    }
    return { path, title: cleanTitle, description: cleanDescription };
}

/**
 * Enregistre le SEO d'une page. Une valeur vide, ou égale à la valeur par défaut, n'est pas gardée.
 *
 * @param reader - Source des fichiers (`getContentReader()`).
 * @param writer - Destination (`getContentWriter()`).
 * @param input - Modification validée (`parsePageSeoInput`).
 * @param expectedRevision - Révision lue par l'éditeur.
 * @returns Le nouvel état.
 * @throws ContentConflictError si le fichier a changé depuis sa lecture.
 */
export async function savePageSeo(
    reader: ContentReader,
    writer: ContentWriter,
    input: PageSeoInput,
    expectedRevision: string | undefined,
): Promise<PageSeoState> {
    const [rawOverrides, seoJson] = await Promise.all([reader.readText(PAGE_SEO_FILE_PATH), readSeoJson(reader)]);
    // POURQUOI `?? ''` : le fichier absent a la révision du contenu vide, celle que `readPageSeoState` a donnée.
    assertRevision(rawOverrides ?? '', expectedRevision, PAGE_SEO_FILE_PATH);
    const overrides = parseOverrides(rawOverrides);
    const definition = findPageSeoDefinition(input.path)!;
    const fallback = resolvePageSeo(definition, {}, seoJson);
    const entry: { title?: string; description?: string } = {};
    if (input.title && input.title !== fallback.title) entry.title = input.title;
    if (input.description && input.description !== fallback.description) entry.description = input.description;
    const next: PageSeoOverrides = { ...overrides };
    if (Object.keys(entry).length > 0) next[input.path] = entry;
    else delete next[input.path];
    const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
    const content = `${JSON.stringify(sorted, null, 2)}\n`;
    await writer.commit([{ path: PAGE_SEO_FILE_PATH, content }], `chore: update SEO of ${input.path} from admin`);
    return buildState(content, seoJson);
}
