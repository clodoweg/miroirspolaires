/**
 * Client de l'API Notion et conversion Markdown → blocs Notion
 *
 * Responsabilité : appeler l'API REST de Notion (retentatives, cadence sous la limite de
 * 3 requêtes par seconde), construire les valeurs de propriétés et convertir le Markdown des
 * articles en blocs Notion (paragraphes, titres, citations, images, vidéos, tableaux, listes).
 *
 * POURQUOI pas de SDK : quelques appels REST suffisent, et le dépôt évite d'ajouter des dépendances
 * pour les scripts.
 *
 * Ce module n'est pas une CLI : il est importé par `scripts/notion/sync-notion.mjs`.
 */

const NOTION_API = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
/** Délai minimal entre deux requêtes (limite publique : 3 requêtes par seconde en moyenne). */
const REQUEST_INTERVAL_MS = 350;
/** Taille maximale d'un texte dans un objet rich_text Notion (2000), avec marge. */
const TEXT_CHUNK = 1900;
/** Nombre maximal d'objets rich_text par bloc et de blocs par requête d'ajout. */
const MAX_RICH_TEXT = 100;
export const MAX_BLOCKS_PER_REQUEST = 90;

/**
 * Crée un client minimal de l'API Notion.
 *
 * @param {Object} options - Options du client.
 * @param {string} options.token - Jeton de l'intégration Notion.
 * @param {typeof fetch} [options.fetchImpl] - Implémentation de fetch (injectable dans les tests).
 * @param {number} [options.intervalMs] - Délai entre deux requêtes.
 * @returns {{ request: (method: string, path: string, body?: unknown) => Promise<any> }} Le client.
 */
export function createNotionClient({ token, fetchImpl = fetch, intervalMs = REQUEST_INTERVAL_MS }) {
    let lastCall = 0;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function request(method, path, body) {
        for (let attempt = 0; attempt < 6; attempt++) {
            const elapsed = Date.now() - lastCall;
            if (elapsed < intervalMs) await wait(intervalMs - elapsed);
            lastCall = Date.now();
            let response;
            try {
                response = await fetchImpl(`${NOTION_API}${path}`, {
                    method,
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Notion-Version': NOTION_VERSION,
                        'Content-Type': 'application/json',
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                });
            } catch {
                await wait(1000 * (attempt + 1));
                continue;
            }
            if (response.ok) return response.json();
            // POURQUOI : 429 (débit) et 5xx sont transitoires chez Notion ; le reste est une vraie erreur.
            if (response.status === 429 || response.status >= 500) {
                const retryAfter = Number(response.headers.get('retry-after')) || attempt + 1;
                await wait(retryAfter * 1000);
                continue;
            }
            const text = await response.text();
            throw new Error(`Notion ${method} ${path} : ${response.status} ${text.slice(0, 400)}`);
        }
        throw new Error(`Notion ${method} ${path} : échec après plusieurs tentatives`);
    }

    return { request };
}

/**
 * Lit toutes les pages d'une base Notion.
 *
 * @param {{ request: Function }} client - Client Notion.
 * @param {string} databaseId - Identifiant de la base.
 * @returns {Promise<any[]>} Les pages (objets page de l'API).
 */
export async function queryAllPages(client, databaseId) {
    const pages = [];
    let cursor;
    do {
        const result = await client.request('POST', `/databases/${databaseId}/query`, {
            page_size: 100,
            ...(cursor ? { start_cursor: cursor } : {}),
        });
        pages.push(...result.results);
        cursor = result.has_more ? result.next_cursor : undefined;
    } while (cursor);
    return pages;
}

/**
 * Lit tous les blocs enfants directs d'une page.
 *
 * @param {{ request: Function }} client - Client Notion.
 * @param {string} blockId - Identifiant de la page ou du bloc.
 * @returns {Promise<any[]>} Les blocs.
 */
export async function listChildren(client, blockId) {
    const children = [];
    let cursor;
    do {
        const query = `?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`;
        const result = await client.request('GET', `/blocks/${blockId}/children${query}`);
        children.push(...result.results);
        cursor = result.has_more ? result.next_cursor : undefined;
    } while (cursor);
    return children;
}

/**
 * Remplace tout le contenu d'une page par de nouveaux blocs.
 *
 * WARNING: destructif pour le corps de la page (les propriétés, dont « Notes », sont conservées).
 *
 * @param {{ request: Function }} client - Client Notion.
 * @param {string} pageId - Identifiant de la page.
 * @param {object[]} blocks - Nouveaux blocs.
 * @returns {Promise<void>}
 */
export async function replacePageContent(client, pageId, blocks) {
    for (const block of await listChildren(client, pageId)) {
        await client.request('DELETE', `/blocks/${block.id}`);
    }
    for (let index = 0; index < blocks.length; index += MAX_BLOCKS_PER_REQUEST) {
        await client.request('PATCH', `/blocks/${pageId}/children`, {
            children: blocks.slice(index, index + MAX_BLOCKS_PER_REQUEST),
        });
    }
}

// ---------- Valeurs de propriétés ----------

/** Constructeurs des valeurs de propriétés Notion ; `null` ou vide efface la valeur. */
export const prop = {
    title: (text) => ({ title: textSegments(String(text ?? '')) }),
    text: (text) => ({ rich_text: text ? textSegments(String(text)) : [] }),
    number: (value) => ({ number: Number.isFinite(value) ? value : null }),
    select: (name) => ({ select: name ? { name: sanitizeOption(name) } : null }),
    multiSelect: (names) => ({
        multi_select: (names || []).filter(Boolean).map((name) => ({ name: sanitizeOption(name) })),
    }),
    checkbox: (value) => ({ checkbox: Boolean(value) }),
    url: (value) => ({ url: value || null }),
    date: (value) => ({ date: value ? { start: value } : null }),
};

/** Notion refuse les virgules dans les noms d'options de sélection. */
function sanitizeOption(name) {
    return String(name).replace(/,/g, ' ').trim().slice(0, 100);
}

// ---------- Texte enrichi ----------

const INLINE_TOKEN =
    /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|(?<![\w\\])_(.+?)_(?!\w)|(?<![\w*\\])\*(?!\*)(.+?)\*(?!\w)/g;

/**
 * Découpe un texte brut en objets rich_text de moins de 2000 caractères.
 *
 * @param {string} text - Texte brut.
 * @param {{ bold?: boolean, italic?: boolean, link?: string | null }} [style] - Mise en forme.
 * @returns {object[]} Les objets rich_text.
 */
export function textSegments(text, { bold = false, italic = false, link = null } = {}) {
    if (!text) return [];
    const safeLink = link && /^https?:\/\//.test(link) ? link : null;
    const segments = [];
    for (let index = 0; index < text.length; index += TEXT_CHUNK) {
        const segment = { type: 'text', text: { content: text.slice(index, index + TEXT_CHUNK) } };
        if (safeLink) segment.text.link = { url: safeLink };
        if (bold || italic) segment.annotations = { bold, italic };
        segments.push(segment);
    }
    return segments;
}

/**
 * Convertit du Markdown en ligne (liens, gras, italique, échappements) en rich_text.
 *
 * @param {string} markdown - Texte d'une ligne.
 * @param {Object} [options] - Options.
 * @param {string} [options.siteUrl] - Préfixe des liens relatifs (`/astrophotographies` → absolu).
 * @param {boolean} [options.bold] - Gras hérité.
 * @param {boolean} [options.italic] - Italique hérité.
 * @returns {object[]} Les objets rich_text.
 */
export function inlineMarkdown(markdown, { siteUrl = '', bold = false, italic = false } = {}) {
    const text = String(markdown).replace(/\\([-_*[\]()#>!`.|])/g, '$1');
    const result = [];
    let position = 0;
    for (const match of text.matchAll(INLINE_TOKEN)) {
        if (match.index > position) result.push(...textSegments(text.slice(position, match.index), { bold, italic }));
        if (match[1]) {
            const href = match[2].startsWith('/') ? `${siteUrl}${match[2]}` : match[2];
            result.push(...textSegments(match[1], { bold, italic, link: href }));
        } else if (match[3]) {
            result.push(...inlineMarkdown(match[3], { siteUrl, bold: true, italic }));
        } else {
            result.push(...inlineMarkdown(match[4] ?? match[5], { siteUrl, bold, italic: true }));
        }
        position = match.index + match[0].length;
    }
    if (position < text.length) result.push(...textSegments(text.slice(position), { bold, italic }));
    return result;
}

// ---------- Blocs ----------

const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;

function imageBlock(url, caption) {
    const block = { type: 'image', image: { type: 'external', external: { url } } };
    // POURQUOI : un nom de fichier en guise d'alt n'apporte rien comme légende.
    if (caption && !/\.(jpe?g|png|webp|gif)$/i.test(caption)) block.image.caption = textSegments(caption);
    return block;
}

function textBlocks(type, richText) {
    if (richText.length === 0) return [];
    const blocks = [];
    for (let index = 0; index < richText.length; index += MAX_RICH_TEXT) {
        blocks.push({ type, [type]: { rich_text: richText.slice(index, index + MAX_RICH_TEXT) } });
    }
    return blocks;
}

function paragraphRichText(lines, siteUrl) {
    const result = [];
    lines.forEach((line, index) => {
        result.push(...inlineMarkdown(line.replace(/\s{2,}$|\\$/, ''), { siteUrl }));
        if (index < lines.length - 1) result.push({ type: 'text', text: { content: '\n' } });
    });
    return result;
}

function splitTableRow(line) {
    return line
        .trim()
        .replace(/^\||\|$/g, '')
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim());
}

/**
 * Convertit le Markdown d'un article (CommonMark simple + balises `<quote>` et `<video>`) en blocs.
 *
 * Gère : paragraphes (retours à la ligne conservés), titres, images seules sur leur ligne,
 * `<quote>…</quote>`, `<video source="…">`, tableaux à barres verticales, listes à puces et numérotées.
 *
 * @param {string} markdown - Contenu Markdown.
 * @param {Object} [options] - Options.
 * @param {string} [options.siteUrl] - Préfixe des liens relatifs.
 * @returns {object[]} Les blocs Notion.
 */
export function markdownToBlocks(markdown, { siteUrl = '' } = {}) {
    const blocks = [];
    for (const rawParagraph of String(markdown)
        .trim()
        .split(/\n\s*\n/)) {
        const paragraph = rawParagraph.replace(/^\n+|\n+$/g, '');
        if (!paragraph.trim()) continue;
        const lines = paragraph.split('\n');
        const first = lines[0].trim();

        const video = first.match(/^<video source="([^"]+)"/);
        if (video) {
            blocks.push({ type: 'video', video: { type: 'external', external: { url: video[1] } } });
            continue;
        }
        const quote = paragraph.match(/^<quote>([\s\S]*)<\/quote>$/);
        if (quote) {
            blocks.push(...textBlocks('quote', inlineMarkdown(quote[1].trim(), { siteUrl })));
            continue;
        }
        const heading = first.match(/^(#{1,4})\s+(.*)$/);
        if (heading && lines.length === 1) {
            const level = Math.min(Math.max(heading[1].length, 2), 3);
            blocks.push({
                type: `heading_${level}`,
                [`heading_${level}`]: { rich_text: inlineMarkdown(heading[2], { siteUrl }) },
            });
            continue;
        }
        if (first.startsWith('|') && lines.length >= 2 && /^\|[\s:|-]+\|$/.test(lines[1].trim())) {
            const header = splitTableRow(lines[0]);
            const body = lines
                .slice(2)
                .filter((line) => line.trim())
                .map(splitTableRow);
            const hasHeader = header.some(Boolean);
            const width = header.length;
            const rows = (hasHeader ? [header, ...body] : body).map((cells) => ({
                type: 'table_row',
                table_row: {
                    cells: Array.from({ length: width }, (_, index) =>
                        inlineMarkdown((cells[index] ?? '').replace(/\\\|/g, '|'), { siteUrl }),
                    ),
                },
            }));
            blocks.push({
                type: 'table',
                table: { table_width: width, has_column_header: hasHeader, has_row_header: !hasHeader, children: rows },
            });
            continue;
        }
        if (lines.every((line) => /^\s*[-*]\s+/.test(line))) {
            for (const line of lines) {
                blocks.push(
                    ...textBlocks('bulleted_list_item', inlineMarkdown(line.replace(/^\s*[-*]\s+/, ''), { siteUrl })),
                );
            }
            continue;
        }
        if (lines.every((line) => /^\s*\d+[.)]\s+/.test(line))) {
            for (const line of lines) {
                blocks.push(
                    ...textBlocks(
                        'numbered_list_item',
                        inlineMarkdown(line.replace(/^\s*\d+[.)]\s+/, ''), { siteUrl }),
                    ),
                );
            }
            continue;
        }
        // POURQUOI : une image collée à une ligne de texte doit quand même devenir un bloc image.
        let buffer = [];
        const flush = () => {
            if (buffer.length) blocks.push(...textBlocks('paragraph', paragraphRichText(buffer, siteUrl)));
            buffer = [];
        };
        for (const line of lines) {
            const image = line.match(IMAGE_LINE);
            if (image) {
                flush();
                blocks.push(imageBlock(image[2], image[1]));
            } else {
                buffer.push(line);
            }
        }
        flush();
    }
    return blocks;
}
