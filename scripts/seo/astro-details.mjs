/**
 * Fiches techniques des astrophotos depuis Wikipédia
 *
 * Responsabilité :
 * - Créer dans src/data/astro_details.json une fiche pour chaque photo du CSV qui n'en a pas.
 * - Trouver la page Wikipédia de l'objet : d'abord la source de src/data/wikipedia.json, puis les titres
 *   candidats tirés du titre et des objets du champ (scripts/lib/astro-details-parse.mjs). Une page n'est
 *   retenue que si elle existe, n'est pas une page d'homonymie et cite l'identifiant de catalogue de la
 *   photo (`pageMatchesPhoto`). Sans page fiable, `source_url` reste null : rien n'est inventé.
 * - Compléter distance, dimensions et magnitude manquantes : texte de la page française, puis infobox de la
 *   page anglaise. Une valeur déjà présente n'est jamais remplacée (l'éditeur de l'admin fait foi).
 *
 * POURQUOI : l'ancienne version devinait l'URL depuis le titre sans vérifier la page, ce qui a rempli des
 * fiches avec un autre objet (RCW 75 avec NGC 5112, Sh2-274 avec IC 443) et lu « 20,900 ly » comme 20 a.l.
 *
 * Effet distant : lecture de Wikipédia (une requête par seconde au plus). Effet local :
 * src/data/astro_details.json, écrit après chaque fiche modifiée.
 *
 * Par défaut, seules les fiches sans source Wikipédia (nouvelles photos comprises) sont traitées.
 *
 * Options disponibles :
 *   --all   Repasse aussi sur toutes les fiches qui ont une source mais des chiffres manquants, et
 *           signale les sources qui ne citent pas l'objet de la photo (environ 190 pages, plusieurs minutes).
 *
 * Code de sortie : 1 si une erreur inattendue arrête le script. Une page introuvable n'est pas une erreur.
 *
 * Exemples d'utilisation :
 *   node scripts/seo/astro-details.mjs          # nouvelles fiches et fiches sans source
 *   node scripts/seo/astro-details.mjs --all    # audit complet de toutes les fiches
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Papa from 'papaparse';
import * as cheerio from 'cheerio';
import {
    candidatePageTitles,
    isDisambiguationText,
    pageMatchesPhoto,
    parseDistance,
    parseMagnitude,
    wikipediaUrl,
} from '../lib/astro-details-parse.mjs';
import { parseCliArgs } from '../lib/args.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CSV_PATH = path.join(__dirname, '../../data/astrobin_clodoweg_gallery_python.csv');
const JSON_PATH = path.join(__dirname, '../../src/data/astro_details.json');
const WIKIPEDIA_PATH = path.join(__dirname, '../../src/data/wikipedia.json');

const USER_AGENT = 'MiroirsPolairesBot/1.0 (https://www.miroirspolaires.fr)';
// POURQUOI : l'API et les pages de Wikipédia renvoient « too many requests » au-delà de quelques appels par seconde.
const REQUEST_DELAY_MS = 1000;

/**
 * Indique si une URL pointe vers Wikipédia (toute langue).
 *
 * POURQUOI : `url.includes('wikipedia.org')` accepterait `https://exemple.com/wikipedia.org` ; on vérifie le
 * nom d'hôte, seul à décider où part la requête.
 *
 * @param {unknown} url - URL à tester.
 * @returns {boolean} `true` pour une URL https de wikipedia.org ou d'un de ses sous-domaines.
 */
function isWikipediaUrl(url) {
    if (typeof url !== 'string') return false;
    try {
        const { protocol, hostname } = new URL(url);
        return protocol === 'https:' && (hostname === 'wikipedia.org' || hostname.endsWith('.wikipedia.org'));
    } catch {
        return false;
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Télécharge une page Wikipédia et renvoie son contenu analysable.
 *
 * @param {string} url - URL de la page.
 * @returns {Promise<{ url: string, title: string, text: string, $: cheerio.CheerioAPI } | null>} La page,
 *   ou `null` si elle n'existe pas ou est une page d'homonymie.
 */
async function fetchWikipediaPage(url) {
    await sleep(REQUEST_DELAY_MS);
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!response.ok) return null;
    const $ = cheerio.load(await response.text());
    const title = $('#firstHeading').text().trim();
    const text = $('.mw-parser-output').text();
    if ($('#disambigbox, .homonymie, .bandeau-homonymie').length > 0 || isDisambiguationText(text.slice(0, 1500))) {
        return null;
    }
    return { url: response.url || url, title, text, $ };
}

/**
 * Cherche une page Wikipédia qui décrit bien l'objet de la photo.
 *
 * @param {{ title: string, objectsInField: string }} photo - Titre et objets du champ, depuis le CSV.
 * @param {string | null} descriptionSource - Source de la description dans wikipedia.json, essayée en premier.
 * @returns {Promise<Awaited<ReturnType<typeof fetchWikipediaPage>>>} La page retenue, ou `null`.
 */
async function findMatchingPage(photo, descriptionSource) {
    const urls = [
        ...(isWikipediaUrl(descriptionSource) ? [descriptionSource] : []),
        ...candidatePageTitles(photo.title, photo.objectsInField).map((pageTitle) => wikipediaUrl(pageTitle)),
    ];
    for (const url of [...new Set(urls)]) {
        const page = await fetchWikipediaPage(url);
        if (page && pageMatchesPhoto(photo, page.title, page.text)) return page;
    }
    return null;
}

// POURQUOI : nombre suivi d'une unité, pour ne pas confondre une distance avec une date ou un numéro de catalogue.
const FRENCH_QUANTITY = String.raw`(\d[\d\s\u00a0\u202f,.]*\s*(?:millions?\s*d['’]|milliards?\s*d['’])?\s*(?:années-lumière|a\.\s?l\.?|al\b|k?pc\b|Mpc\b|parsecs?\b))`;

/**
 * Complète la fiche depuis le texte d'une page française.
 *
 * @param {string} text - Texte de la page.
 * @param {Record<string, any>} details - Fiche à compléter (modifiée en place).
 * @param {string[]} changes - Journal des valeurs ajoutées.
 */
function extractFromFrenchProse(text, details, changes) {
    if (details.apparent_magnitude === null) {
        // POURQUOI : « apparente » est exigé ; sans lui, la magnitude d'une supernova ou d'une étoile du champ passait.
        const magMatch = text.match(
            /magnitude\s+apparente\s*(?:est\s*)?(?:de|:|d['’]environ)?\s*([+-]?\d+(?:[.,]\d+)?)/i,
        );
        const magnitude = magMatch ? parseMagnitude(magMatch[1]) : null;
        if (magnitude !== null) {
            details.apparent_magnitude = magnitude;
            changes.push(`Mag (FR): ${magnitude}`);
        }
    }

    if (details.dimensions_ly === null) {
        const dimMatch = text.match(
            new RegExp(
                `(?:diamètre|taille|envergure|s['’]étend sur)\\s*(?:est\\s*)?(?:d['’]environ|de|d['’]|:)?\\s*(?:environ|quelque)?\\s*${FRENCH_QUANTITY}`,
                'i',
            ),
        );
        const dimensions = dimMatch ? parseDistance(dimMatch[1]) : null;
        if (dimensions) {
            details.dimensions_ly = Math.round(dimensions);
            changes.push(`Dim (FR): ${details.dimensions_ly} ly`);
        }
    }

    if (details.distance_ly === null) {
        const distMatch = text.match(
            new RegExp(
                `(?:située?|distante?|se trouve|distance (?:est )?(?:estimée|évaluée)?|distance d['’])\\s*(?:à|de)?\\s*(?:au moins|environ|quelque|près de)?\\s*${FRENCH_QUANTITY}`,
                'i',
            ),
        );
        const distance = distMatch ? parseDistance(distMatch[1]) : null;
        if (distance) {
            details.distance_ly = Math.round(distance);
            changes.push(`Dist (FR): ${details.distance_ly} ly`);
        }
    }
}

/**
 * Complète la fiche depuis l'infobox d'une page anglaise.
 *
 * @param {cheerio.CheerioAPI} $ - Page anglaise.
 * @param {Record<string, any>} details - Fiche à compléter (modifiée en place).
 * @param {string[]} changes - Journal des valeurs ajoutées.
 */
function extractFromEnglishInfobox($, details, changes) {
    const infobox = $('.infobox').first();
    if (!infobox.length) return;

    const getValue = (regex) => {
        let value = null;
        $('tr', infobox).each((_, row) => {
            if (regex.test($(row).find('th').text().trim())) {
                value = $(row).find('td').text().trim();
                return false;
            }
        });
        return value;
    };

    if (details.apparent_magnitude === null) {
        const magnitude = parseMagnitude(getValue(/Apparent magnitude/i));
        if (magnitude !== null) {
            details.apparent_magnitude = magnitude;
            changes.push(`Mag (EN): ${magnitude}`);
        }
    }

    if (details.distance_ly === null) {
        const distance = parseDistance(getValue(/^Distance/i));
        if (distance !== null) {
            details.distance_ly = Math.round(distance);
            changes.push(`Dist (EN): ${details.distance_ly} ly`);
        }
    }

    if (details.dimensions_ly === null) {
        const radius = parseDistance(getValue(/^Radius/i));
        const diameter = parseDistance(getValue(/Diameter|^Size|^Dimensions/i));
        const dimensions = diameter ?? (radius !== null ? radius * 2 : null);
        if (dimensions !== null) {
            details.dimensions_ly = Math.round(dimensions);
            changes.push(`Dim (EN): ${details.dimensions_ly} ly (${diameter !== null ? 'Diameter' : 'Radius'})`);
        }
    }

    if (details.apparent_dimensions === null) {
        const apparentDimensions = getValue(/Apparent\s*dimensions/i)
            ?.replace(/\[.*?\]/g, '')
            .replace(/\.mw-parser-output.*/g, '')
            .trim();
        if (apparentDimensions) {
            details.apparent_dimensions = apparentDimensions;
            changes.push(`AppDim (EN): ${apparentDimensions}`);
        }
    }
}

const hasMissingNumbers = (entry) =>
    entry.distance_ly === null || entry.dimensions_ly === null || entry.apparent_magnitude === null;

async function syncAstroDetails() {
    const { flags } = parseCliArgs(process.argv.slice(2), { flags: { all: ['--all'] } });
    console.log('🚀 Fiches techniques des astrophotos (Wikipédia)…');

    if (!fs.existsSync(CSV_PATH)) throw new Error(`CSV introuvable : ${CSV_PATH}`);
    const { data: rows } = Papa.parse(fs.readFileSync(CSV_PATH, 'utf8'), { header: true });
    const details = fs.existsSync(JSON_PATH) ? JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')) : {};
    const descriptions = fs.existsSync(WIKIPEDIA_PATH) ? JSON.parse(fs.readFileSync(WIKIPEDIA_PATH, 'utf8')) : {};
    const save = () => fs.writeFileSync(JSON_PATH, JSON.stringify(details, null, 2));

    const photos = new Map();
    let seededCount = 0;
    for (const row of rows) {
        if (!row.ID || !row.Title) continue;
        const id = String(row.ID);
        photos.set(id, { title: row.Title, objectsInField: row['Objects in Field'] ?? '' });
        if (!details[id]) {
            details[id] = {
                id,
                discovery: null,
                object_type: null,
                dimensions_ly: null,
                distance_ly: null,
                apparent_dimensions: null,
                apparent_magnitude: null,
                apparent_radius: null,
                source_url: null,
            };
            seededCount++;
        }
    }
    if (seededCount > 0) {
        console.log(`🌱 ${seededCount} nouvelle(s) fiche(s).`);
        save();
    }

    let updatedCount = 0;
    const unresolved = [];
    const mismatched = [];

    for (const [id, photo] of photos) {
        const entry = details[id];
        const needsSource = !isWikipediaUrl(entry.source_url);
        if (!needsSource && !(flags.all && hasMissingNumbers(entry))) continue;

        const changes = [];
        try {
            let page;
            if (needsSource) {
                page = await findMatchingPage(photo, descriptions[id]?.source ?? null);
                if (!page) {
                    unresolved.push(`[${id}] ${photo.title}`);
                    continue;
                }
                entry.source_url = page.url;
                changes.push(`Source: ${page.title}`);
            } else {
                page = await fetchWikipediaPage(entry.source_url);
                // POURQUOI : une source enregistrée peut décrire un autre objet ; on n'y prend plus aucun chiffre.
                if (!page || !pageMatchesPhoto(photo, page.title, page.text)) {
                    mismatched.push(`[${id}] ${photo.title} → ${entry.source_url}`);
                    continue;
                }
            }

            if (new URL(page.url).hostname.startsWith('en.')) {
                extractFromEnglishInfobox(page.$, entry, changes);
            } else {
                extractFromFrenchProse(page.text, entry, changes);
                const englishUrl = page.$('.interlanguage-link.interwiki-en a').attr('href');
                if (hasMissingNumbers(entry) && isWikipediaUrl(englishUrl)) {
                    const englishPage = await fetchWikipediaPage(englishUrl);
                    if (englishPage) extractFromEnglishInfobox(englishPage.$, entry, changes);
                }
            }

            if (changes.length > 0) {
                console.log(`✅ [${id}] ${photo.title} : ${changes.join(', ')}`);
                updatedCount++;
                save();
            }
        } catch (error) {
            console.error(`❌ [${id}] ${photo.title} : ${error.message}`);
        }
    }

    if (unresolved.length > 0) {
        console.log(`\n⚠️  ${unresolved.length} photo(s) sans page Wikipédia fiable (fiche à remplir dans l'admin) :`);
        unresolved.forEach((line) => console.log(`   ${line}`));
    }
    if (mismatched.length > 0) {
        console.log(
            `\n⚠️  ${mismatched.length} source(s) qui ne citent pas l'objet de la photo (à vérifier dans l'admin) :`,
        );
        mismatched.forEach((line) => console.log(`   ${line}`));
    }
    console.log(`\n✨ Terminé. Nouvelles fiches : ${seededCount}, fiches complétées : ${updatedCount}.`);
}

// POURQUOI : l'admin et update-photos.mjs jugent le succès sur le code de sortie.
syncAstroDetails().catch((error) => {
    console.error(error);
    process.exit(1);
});
