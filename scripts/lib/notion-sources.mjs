/**
 * Sources des bases de suivi Notion
 *
 * Responsabilité : construire, pour chaque base Notion de suivi, la liste des fiches à jour
 * (clé, propriétés, contenu Markdown, couverture) à partir des sources du site : CSV AstroBin,
 * collections `src/content/`, JSON de `src/data/` et tables Turso (lettre d'information,
 * boutique, journal de l'admin).
 *
 * WARNING: données personnelles exclues volontairement (noms, e-mails, téléphones, messages et
 * lieux des clients, adresses des abonnés). Ne pas les ajouter : Notion n'est pas un lieu de
 * stockage prévu par les mentions légales.
 *
 * Ce module n'est pas une CLI : il est importé par `scripts/notion/sync-notion.mjs`.
 */

import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import { getWebImageWidths, normalizeAssetKey, pickWebImageWidth, webImageUrl } from '../../src/utils/webImages.mjs';
import { slugify } from '../../src/utils/normalize.ts';
import { prop } from './notion.mjs';

export const SITE_URL = 'https://www.miroirspolaires.fr';
/** Largeur des images affichées dans Notion (versions web pré-générées sur R2). */
const NOTION_IMAGE_WIDTH = 1200;

const CARRIER_NAMES = { mondial_relay: 'Mondial Relay', remise_main_propre: 'Remise en main propre' };
const PUBLICATION_TYPES = { blog: 'Article', voyage: 'Voyage', astrophoto: 'Astrophoto' };

/**
 * Analyse le frontmatter YAML simple des contenus du site.
 *
 * Gère : chaînes (guillemets ou non), nombres, booléens, tableaux en ligne (`["a", "b"]`) et
 * listes `- item`.
 *
 * @param {string} source - Fichier Markdown complet.
 * @returns {{ data: Record<string, unknown>, body: string }} Les métadonnées et le corps.
 */
export function parseFrontmatter(source) {
    const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) return { data: {}, body: source };
    const data = {};
    const lines = match[1].split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index].match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
        if (!line) continue;
        const [, key, rest] = line;
        if (rest.trim() === '') {
            const items = [];
            while (index + 1 < lines.length && /^\s*-\s+/.test(lines[index + 1])) {
                items.push(parseScalar(lines[++index].replace(/^\s*-\s+/, '')));
            }
            data[key] = items;
        } else if (/^\[.*\]$/.test(rest.trim())) {
            const inner = rest.trim().slice(1, -1).trim();
            data[key] = inner ? inner.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((item) => parseScalar(item)) : [];
        } else {
            data[key] = parseScalar(rest);
        }
    }
    return { data, body: match[2] };
}

function parseScalar(raw) {
    const value = raw.trim();
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
    if (/^".*"$/.test(value)) return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
    return value;
}

/**
 * Construit le résolveur d'URL publiques des images (versions web R2, sinon fichier source).
 *
 * @param {Record<string, number[]>} webImages - Manifeste `src/data/web-images.json`.
 * @param {string} r2BaseUrl - URL publique du bucket (`PUBLIC_R2_URL`).
 * @returns {(imagePath: string) => string} Fonction chemin → URL.
 */
export function createImageResolver(webImages, r2BaseUrl) {
    return (imagePath) => {
        if (/^https?:\/\//.test(imagePath)) return imagePath;
        const key = normalizeAssetKey(imagePath);
        const widths = getWebImageWidths(webImages, key);
        if (widths) return webImageUrl(r2BaseUrl, key, pickWebImageWidth(widths, NOTION_IMAGE_WIDTH));
        return `${r2BaseUrl.replace(/\/$/, '')}/${encodeURI(key)}`;
    };
}

/**
 * Retire les commentaires HTML jusqu'à stabilité.
 *
 * @param {string} text - Texte source.
 * @returns {string} Le texte sans commentaire HTML.
 */
function stripHtmlComments(text) {
    // POURQUOI : une seule passe laisse un commentaire reformé par imbrication (`<!<!-- -->-- -->`).
    let previous;
    let current = text;
    do {
        previous = current;
        current = current.replace(/<!--[\s\S]*?-->/g, '');
    } while (current !== previous);
    return current;
}

/**
 * Échappe une valeur pour une cellule de tableau Markdown.
 *
 * @param {string} value - Valeur brute.
 * @returns {string} La valeur avec `\` et `|` échappés.
 */
function escapeTableCell(value) {
    return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

/**
 * Réécrit le corps Markdown d'un article pour Notion : images en URL R2, liens absolus,
 * vidéos YouTube intégrées, HTML du site remplacé.
 *
 * @param {string} body - Corps Markdown.
 * @param {(imagePath: string) => string} resolveImage - Résolveur d'images.
 * @returns {string} Le Markdown adapté.
 */
export function adaptBodyForNotion(body, resolveImage) {
    return stripHtmlComments(body)
        .replace(
            /<div[^>]*>\s*<a href="([^"]+)"[^>]*>\s*([^<]+?)\s*<svg[\s\S]*?<\/a>\s*<\/div>/g,
            (_, href, label) => `[${label.trim()}](${href.startsWith('/') ? SITE_URL + href : href})`,
        )
        .replace(
            /<div[^>]*><iframe src="https:\/\/www\.youtube\.com\/embed\/([^"]+)"[^>]*>[\s\S]*?<\/iframe><\/div>/g,
            (_, id) => `\n<video source="https://www.youtube.com/watch?v=${id}"></video>\n`,
        )
        .replace(/[ \t]*!\[([^\]]*)\]\(([^)\s]+)\)[ \t]*/g, (_, alt, src) => `\n\n![${alt}](${resolveImage(src)})\n\n`)
        .replace(/\]\((\/[^)]*)\)/g, (_, href) => `](${SITE_URL}${href})`)
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function countWords(markdown) {
    return (markdown.match(/[\p{L}\p{N}_]+/gu) || []).length;
}

function readJson(projectRoot, relativePath) {
    return JSON.parse(fs.readFileSync(path.join(projectRoot, relativePath), 'utf8'));
}

function listMarkdown(directory) {
    if (!fs.existsSync(directory)) return [];
    return fs
        .readdirSync(directory, { recursive: true })
        .filter((file) => file.endsWith('.md'))
        .map((file) => path.join(directory, file))
        .sort();
}

/**
 * Fiches des collections `blog`, `voyages` et `videos`.
 *
 * @param {string} projectRoot - Racine du dépôt.
 * @param {(imagePath: string) => string} resolveImage - Résolveur d'images.
 * @returns {{ blog: object[], voyages: object[], videos: object[] }} Les fiches par base.
 */
export function collectContentItems(projectRoot, resolveImage) {
    const seo = readJson(projectRoot, 'src/data/seo.json');
    const webImages = readJson(projectRoot, 'src/data/web-images.json');
    const result = { blog: [], voyages: [], videos: [] };

    for (const collection of ['blog', 'voyages', 'videos']) {
        const root = path.join(projectRoot, 'src/content', collection);
        for (const file of listMarkdown(root)) {
            const relative = path.relative(root, file).replace(/\\/g, '/').replace(/\.md$/, '');
            const { data, body } = parseFrontmatter(fs.readFileSync(file, 'utf8'));
            const pageUrl = `${SITE_URL}/${collection}/${collection === 'videos' ? relative.split('/').pop() : relative}`;
            const adaptedBody = adaptBodyForNotion(body, resolveImage);
            const parts = [];
            if (collection !== 'videos' && data.description) parts.push(`<quote>${data.description}</quote>`);
            if (collection === 'videos') {
                parts.push(`<video source="${data.videoUrl}"></video>`);
                if (data.duration) parts.push(`Durée : ${data.duration}`);
            } else if (data.image && data.showImage !== false) {
                parts.push(`![Image de couverture](${resolveImage(data.image)})`);
            }
            if (adaptedBody) parts.push(adaptedBody);
            if (collection === 'voyages' && Array.isArray(data.gallery) && data.gallery.length) {
                parts.push('## Galerie', ...data.gallery.map((image) => `![](${resolveImage(image)})`));
            }
            const content = parts.join('\n\n');
            const youtubeId = String(data.videoUrl || '').split('v=')[1];
            const cover =
                collection === 'videos'
                    ? youtubeId
                        ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
                        : null
                    : data.image
                      ? resolveImage(data.image)
                      : null;
            const webCount = Object.keys(webImages).filter((key) =>
                key.startsWith(`${collection}/${relative}/`),
            ).length;
            const photoCount =
                Array.isArray(data.gallery) && data.gallery.length
                    ? data.gallery.length
                    : (body.match(/!\[/g) || []).length;
            const seoKey = `${collection}/${relative}`;

            let properties;
            if (collection === 'blog') {
                properties = {
                    Titre: prop.title(data.title),
                    Date: prop.date(String(data.date || '').slice(0, 10) || null),
                    Catégories: prop.multiSelect(data.categories),
                    Photos: prop.number(photoCount),
                    Mots: prop.number(countWords(body)),
                    'Versions web': prop.number(webCount),
                    SEO: prop.checkbox(Boolean(data.seoDescription) || seoKey in seo),
                    Brouillon: prop.checkbox(data.draft === true),
                    Page: prop.url(pageUrl),
                };
            } else if (collection === 'voyages') {
                const countries = Array.isArray(data.country) ? data.country : data.country ? [data.country] : [];
                properties = {
                    Titre: prop.title(data.title),
                    Année: prop.number(Number(data.year) || Number(relative.slice(0, 4))),
                    Pays: prop.multiSelect(countries),
                    Saison: prop.select(data.season || null),
                    Photos: prop.number(photoCount),
                    'Versions web': prop.number(webCount),
                    SEO: prop.checkbox(seoKey in seo),
                    Brouillon: prop.checkbox(data.draft === true),
                    Page: prop.url(pageUrl),
                };
            } else {
                properties = {
                    Titre: prop.title(data.title),
                    Date: prop.date(String(data.date || '').slice(0, 10) || null),
                    Durée: prop.text(data.duration || ''),
                    Catégories: prop.multiSelect(data.categories),
                    YouTube: prop.url(data.videoUrl || null),
                    Brouillon: prop.checkbox(data.draft === true),
                    Page: prop.url(pageUrl),
                };
            }
            result[collection].push({ key: pageUrl, properties, content, cover });
        }
    }
    return result;
}

function formatAcquisition(row, filterNames) {
    const lines = [];
    for (const filter of filterNames) {
        const counts = String(row[`${filter} - Number`] ?? '').trim();
        const durations = String(row[`${filter} - Duration`] ?? '').trim();
        if (!counts || !durations) continue;
        const countList = counts.split(';').map(Number).filter(Number.isFinite);
        let durationList = durations.split(';').map(Number).filter(Number.isFinite);
        if (durationList.length === 1) durationList = countList.map(() => durationList[0]);
        const totalSeconds = countList.reduce((sum, count, index) => sum + count * (durationList[index] ?? 0), 0);
        const uniqueDurations = [...new Set(durationList.map((value) => `${Math.round(value)} s`))].sort().join(' / ');
        const total = countList.reduce((sum, count) => sum + count, 0);
        lines.push(
            `| ${escapeTableCell(filter)} | ${total} | ${uniqueDurations} | ${(totalSeconds / 3600).toFixed(1)} h |`,
        );
    }
    return lines;
}

/**
 * Fiches des astrophotos, depuis le CSV AstroBin.
 *
 * @param {string} projectRoot - Racine du dépôt.
 * @param {(imagePath: string) => string} resolveImage - Résolveur d'images.
 * @returns {object[]} Les fiches.
 */
export function collectAstroItems(projectRoot, resolveImage) {
    const seo = readJson(projectRoot, 'src/data/seo.json');
    const alt = readJson(projectRoot, 'src/data/alt.json');
    const webImages = readJson(projectRoot, 'src/data/web-images.json');
    const drafts = readJson(projectRoot, 'src/data/drafts.json');
    const csv = fs.readFileSync(path.join(projectRoot, 'data/astrobin_clodoweg_gallery_python.csv'), 'utf8');
    // POURQUOI : le CSV répète les colonnes Telescopes/Cameras/Mounts ; on garde la première occurrence.
    const parsed = Papa.parse(csv, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (header, index) =>
            index > 0 && ['Telescopes', 'Cameras', 'Mounts'].includes(header.trim())
                ? `${header.trim()}#${index}`
                : header.trim(),
    });
    const filterNames = (parsed.meta.fields || [])
        .filter((field) => field.endsWith(' - Duration'))
        .map((field) => field.slice(0, -' - Duration'.length));

    const items = [];
    for (const row of parsed.data) {
        const value = (name) => String(row[name] ?? '').trim();
        const id = value('ID');
        if (!id || !value('Title')) continue;
        const year = value('Uploaded').slice(0, 4);
        const sourceKey = `astrophotographies/mini/${year}/${id}_raw.jpg`;
        const imageUrl = resolveImage(sourceKey);
        const slug = `${slugify(value('Title'))}-${id}`;
        const details = [
            ['Objets dans le champ', value('Objects in Field')],
            ['Constellation', value('Constellation')],
            ['Ascension droite', value('RA')],
            ['Déclinaison', value('Dec')],
            ['Champ', value('Field Size')],
            ['Échelle', value('Pixel Scale') && `${value('Pixel Scale')} ″/px`],
            ['Orientation', value('Orientation') && `${value('Orientation')}°`],
            ['Intégration', value('Integration (h:m:s)')],
            ['Télescope', value('Telescopes')],
            ['Caméra', value('Cameras')],
            ['Monture', value('Mounts')],
            ['Observatoire', value('Collections')],
            ['Lieu', value('Locations')],
        ].filter(([, detail]) => detail);
        const parts = [`![${value('Title')}](${imageUrl})`];
        if (value('Description')) parts.push(value('Description'));
        parts.push(
            `## Détails\n\n| | |\n|---|---|\n${details.map(([label, detail]) => `| ${label} | ${escapeTableCell(detail)} |`).join('\n')}`,
        );
        const acquisition = formatAcquisition(row, filterNames);
        if (acquisition.length) {
            parts.push(
                `## Acquisition\n\n| Filtre | Poses | Durée unitaire | Total |\n|---|---|---|---|\n${acquisition.join('\n')}`,
            );
        }

        items.push({
            key: Number(id),
            cover: imageUrl,
            content: parts.join('\n\n'),
            properties: {
                Titre: prop.title(value('Title')),
                'ID AstroBin': prop.number(Number(id)),
                Date: prop.date(value('Uploaded').slice(0, 10) || null),
                Type: prop.select(value('Type') || null),
                Constellation: prop.select(value('Constellation') || null),
                Observatoire: prop.select(value('Collections') || null),
                Lieu: prop.select(value('Locations') || null),
                Télescope: prop.select(value('Telescopes') || null),
                Caméra: prop.select(value('Cameras') || null),
                'Intégration (h)': prop.number(Math.round((Number(value('Integration (s)')) || 0) / 36) / 100),
                Page: prop.url(`${SITE_URL}/astrophotographies/${slug}`),
                AstroBin: prop.url(value('Url') || null),
                SEO: prop.checkbox(`astrophotographies/${slug}` in seo),
                Alt: prop.checkbox(`/assets/astrophotographies/${year}/${id}_raw.jpg` in alt),
                'Versions web': prop.checkbox(Boolean(getWebImageWidths(webImages, sourceKey))),
                Brouillon: prop.checkbox(id in drafts),
            },
        });
    }
    return items;
}

async function readTable(turso, sql, sqlWithoutNewColumns = null) {
    try {
        return (await turso.execute(sql)).rows;
    } catch (error) {
        // POURQUOI : les tables de la boutique et du journal sont créées à la première écriture.
        if (/no such table/i.test(String(error?.message))) return [];
        // POURQUOI : une colonne ajoutée par le site (`mode` des remises en main propre) n'existe qu'après le premier
        // passage du code qui migre la table ; la synchronisation ne doit pas échouer d'ici là.
        if (sqlWithoutNewColumns && /no such column/i.test(String(error?.message))) {
            return readTable(turso, sqlWithoutNewColumns);
        }
        throw error;
    }
}

function minutesBetween(start, end) {
    if (!start || !end) return null;
    return Math.round((Date.parse(end) - Date.parse(start)) / 6000) / 10;
}

/**
 * Fiches des tables Turso (lettre d'information, boutique, admin), sans données personnelles.
 *
 * @param {import('@libsql/client').Client} turso - Client Turso.
 * @returns {Promise<Record<string, object[]>>} Les fiches par base.
 */
export async function collectTursoItems(turso) {
    const dispatches = await readTable(
        turso,
        'SELECT id, publication_key, mode, status, title, created_at FROM newsletter_dispatches',
    );
    const orders = await readTable(
        turso,
        'SELECT id, mode, created_at, carrier_id, quantity, amount_total, is_preorder, status, tracking_number, status_changed_at FROM shop_orders',
    );
    const pickups = await readTable(
        turso,
        'SELECT id, mode, created_at, status, decided_at, expires_at, used_at FROM shop_pickup_requests',
        'SELECT id, created_at, status, decided_at, expires_at, used_at FROM shop_pickup_requests',
    );
    const movements = await readTable(
        turso,
        'SELECT id, mode, created_at, kind, quantity, note FROM shop_stock_movements',
    );
    const jobs = await readTable(
        turso,
        'SELECT id, script_id, status, actor, created_at, started_at, finished_at, exit_code FROM admin_jobs',
    );
    const audit = await readTable(turso, 'SELECT id, at, actor, method, path, status FROM admin_audit_log');

    const withKey = (key, properties) => ({
        key: String(key),
        properties: { ...properties, 'Clé source': prop.text(String(key)) },
    });

    return {
        newsletter: dispatches.map((row) =>
            withKey(row.id, {
                Titre: prop.title(row.title),
                Publication: prop.text(row.publication_key),
                Type: prop.select(PUBLICATION_TYPES[String(row.publication_key).split(':')[0]] || null),
                Mode: prop.select(row.mode),
                Statut: prop.select(row.status),
                Date: prop.date(row.created_at),
            }),
        ),
        orders: orders.map((row) =>
            withKey(row.id, {
                Commande: prop.title(
                    `Commande du ${String(row.created_at).slice(0, 10)} (${String(row.id).slice(-6)})`,
                ),
                Date: prop.date(row.created_at),
                Mode: prop.select(row.mode),
                Transporteur: prop.select(CARRIER_NAMES[row.carrier_id] || row.carrier_id),
                Quantité: prop.number(Number(row.quantity)),
                'Montant (€)': prop.number(Number(row.amount_total) / 100),
                Précommande: prop.checkbox(Number(row.is_preorder) === 1),
                Statut: prop.select(row.status),
                'N° de suivi': prop.text(row.tracking_number || ''),
                'Changement de statut': prop.date(row.status_changed_at || null),
            }),
        ),
        pickups: pickups.map((row) =>
            withKey(row.id, {
                Demande: prop.title(`Demande du ${String(row.created_at).slice(0, 10)}`),
                'Reçue le': prop.date(row.created_at),
                // POURQUOI `live` par défaut : valeur de la colonne pour une demande antérieure au mode.
                Mode: prop.select(row.mode || 'live'),
                Statut: prop.select(row.status),
                'Décidée le': prop.date(row.decided_at || null),
                'Expire le': prop.date(row.expires_at || null),
                'Code utilisé le': prop.date(row.used_at || null),
            }),
        ),
        stock: movements.map((row) =>
            withKey(row.id, {
                Mouvement: prop.title(`${row.kind} (${Number(row.quantity) > 0 ? '+' : ''}${row.quantity})`),
                Date: prop.date(row.created_at),
                Mode: prop.select(row.mode),
                Type: prop.select(row.kind),
                Quantité: prop.number(Number(row.quantity)),
                Note: prop.text(row.note || ''),
            }),
        ),
        jobs: jobs.map((row) =>
            withKey(row.id, {
                Script: prop.title(row.script_id),
                Statut: prop.select(row.status),
                'Lancé par': prop.text(row.actor),
                'Créée le': prop.date(row.created_at),
                'Terminée le': prop.date(row.finished_at || null),
                'Durée (min)': prop.number(minutesBetween(row.started_at || row.created_at, row.finished_at)),
                'Code de sortie': prop.number(
                    row.exit_code === null || row.exit_code === undefined ? null : Number(row.exit_code),
                ),
            }),
        ),
        audit: audit.map((row) =>
            withKey(row.id, {
                Route: prop.title(row.path),
                Date: prop.date(row.at),
                Méthode: prop.select(row.method),
                'Code HTTP': prop.number(Number(row.status)),
                Auteur: prop.text(row.actor),
            }),
        ),
    };
}
