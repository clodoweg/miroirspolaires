/**
 * Analyse des fiches techniques des astrophotos (`src/data/astro_details.json`)
 *
 * Responsabilité : fonctions pures utilisées par `scripts/seo/astro-details.mjs` pour choisir la page
 * Wikipédia d'une photo, vérifier qu'elle décrit bien l'objet photographié et lire les nombres (distance,
 * taille, magnitude) dans son texte ou son infobox.
 *
 * Ce module n'est pas une CLI et n'écrit rien sur le disque.
 */

const LIGHT_YEARS_PER_PARSEC = 3.2616;

// POURQUOI : ordre des préfixes du plus long au plus court, pour que « Sh2- » passe avant « Sh ».
const CATALOGUE_PATTERN =
    /\b(NGC|IC|Messier|M|Sh\s?2-?|Sharpless\s?2?-?|Abell|Arp|Barnard|B|vdB|LDN|LBN|RCW|Gum|PGC|UGC|ESO|Caldwell|C|Ced|CG|LRG\s?\d?-?)\s?(\d+(?:[-.]\d+)?)\b/gi;

/**
 * Réduit un identifiant de catalogue à une forme comparable : « Sh2-274 », « SH 2-274 » et
 * « Sharpless 2-274 » donnent tous `sh2274`.
 *
 * @param {string} identifier - Identifiant brut (« NGC 5426 », « Messier 42 »…).
 * @returns {string} Forme normalisée, en minuscules et sans séparateurs.
 */
export function normalizeIdentifier(identifier) {
    return String(identifier ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/^sharpless\s?2?/, 'sh2')
        .replace(/^sharpless/, 'sh2')
        .replace(/^messier/, 'm')
        .replace(/^barnard/, 'b')
        .replace(/[^a-z0-9]/g, '');
}

/**
 * Liste les identifiants de catalogue cités par le titre d'une photo, puis par le champ « Objects in Field ».
 *
 * @param {string} title - Titre AstroBin de la photo.
 * @param {string} [objectsInField] - Champ « Objects in Field » du CSV (liste séparée par des virgules).
 * @returns {{ fromTitle: string[], fromField: string[] }} Identifiants normalisés, sans doublon.
 */
export function extractCatalogueIdentifiers(title, objectsInField = '') {
    const collect = (text) => [
        ...new Set([...String(text ?? '').matchAll(CATALOGUE_PATTERN)].map((m) => normalizeIdentifier(m[0]))),
    ];
    return { fromTitle: collect(title), fromField: collect(objectsInField) };
}

/**
 * Indique si le texte d'une page Wikipédia est une page d'homonymie.
 *
 * @param {string} text - Texte de la page (ou de son introduction).
 * @returns {boolean} `true` pour une page d'homonymie.
 */
export function isDisambiguationText(text) {
    return /page d[’']homonymie|peut faire référence à|peut désigner\s*:|sont appelés|may refer to|disambiguation page/i.test(
        String(text ?? ''),
    );
}

/**
 * Vérifie qu'une page Wikipédia décrit l'objet de la photo.
 *
 * POURQUOI : l'URL devinée depuis le titre, ou une redirection, mène parfois à un autre objet (RCW 75
 * rempli avec NGC 5112, Sh2-274 avec IC 443). Quand le titre de la photo cite un identifiant de catalogue,
 * la page doit le mentionner ; sinon, un identifiant du champ suffit ; sans aucun identifiant, on garde
 * la page (titre en langage courant, comme « Le récif cosmique »).
 *
 * @param {{ title: string, objectsInField?: string }} photo - Titre et objets du champ, depuis le CSV.
 * @param {string} pageTitle - Titre de la page Wikipédia.
 * @param {string} pageText - Texte de la page (l'introduction et l'infobox suffisent).
 * @returns {boolean} `true` si la page peut servir de source pour cette photo.
 */
export function pageMatchesPhoto(photo, pageTitle, pageText) {
    const { fromTitle, fromField } = extractCatalogueIdentifiers(photo.title, photo.objectsInField);
    const expected = fromTitle.length > 0 ? fromTitle : fromField;
    if (expected.length === 0) return true;

    const found = new Set(
        [...`${pageTitle ?? ''} ${pageText ?? ''}`.matchAll(CATALOGUE_PATTERN)].map((m) => normalizeIdentifier(m[0])),
    );
    return expected.some((identifier) => found.has(identifier));
}

/**
 * Construit l'URL d'une page de Wikipédia.
 *
 * @param {string} pageTitle - Titre de la page.
 * @param {'fr' | 'en'} [language] - Langue de Wikipédia.
 * @returns {string} URL https://<langue>.wikipedia.org/wiki/…
 */
export function wikipediaUrl(pageTitle, language = 'fr') {
    const title = pageTitle.charAt(0).toUpperCase() + pageTitle.slice(1);
    return `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

/**
 * Liste, par ordre de préférence, les titres de pages Wikipédia françaises à essayer pour une photo.
 *
 * POURQUOI : un titre comme « Nébuleuse RCW 75 » ou « Nébuleuse de la Méduse (SH2-274) » ne correspond pas
 * toujours à une page, ou mène à une page d'homonymie. Le script essaie chaque candidat et garde le premier
 * qui existe, n'est pas une homonymie et passe `pageMatchesPhoto()`.
 *
 * @param {string} title - Titre AstroBin de la photo.
 * @param {string} [objectsInField] - Champ « Objects in Field » du CSV.
 * @returns {string[]} Titres de pages candidats, sans doublon.
 */
export function candidatePageTitles(title, objectsInField = '') {
    if (!title) return [];
    const withoutParenthetical = title.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const parenthetical = title.match(/\(([^)]+)\)\s*$/)?.[1]?.trim();
    const withoutGenericWord = withoutParenthetical.replace(
        // POURQUOI : sans drapeau i, pour que la suite commence par une majuscule (« RCW 75 », pas « de la Méduse »).
        /^(?:[Nn]ébuleuse|[Gg]alaxies?|[Aa]mas(?: globulaire| ouvert)?)\s+(?=[A-Z0-9])/,
        '',
    );
    const catalogueMentions = [...`${title} ${objectsInField}`.matchAll(CATALOGUE_PATTERN)].map((m) =>
        m[0].replace(/\s+/g, ' ').trim(),
    );

    const candidates = [withoutParenthetical, withoutGenericWord, parenthetical, ...catalogueMentions]
        .filter(Boolean)
        .flatMap((candidate) => {
            const messier = candidate.match(/^M\s?(\d+)$/i);
            return messier ? [`Messier ${messier[1]}`, candidate] : [candidate];
        });
    return [...new Set(candidates.map((c) => c.charAt(0).toUpperCase() + c.slice(1)))];
}

/**
 * Convertit un nombre écrit à la française ou à l'anglaise.
 *
 * POURQUOI : « 20,900 » (anglais) vaut 20 900 et non 20,9 ; « 42,1 » (français) vaut 42,1. Un groupe de
 * trois chiffres après une virgule ou une espace est un séparateur de milliers.
 *
 * @param {string} raw - Nombre brut (« 6 400 », « 20,900 », « 1.5 », « 42,1 »).
 * @returns {number | null} La valeur, ou `null` si ce n'est pas un nombre.
 */
export function parseLocalizedNumber(raw) {
    const text = String(raw ?? '')
        .replace(/[\u00a0\u202f\u2009]/g, ' ')
        .trim();
    if (!text) return null;
    let normalized;
    if (/^\d{1,3}(?:[ ,]\d{3})+(?:\.\d+)?$/.test(text)) {
        normalized = text.replace(/[ ,]/g, '');
    } else if (/^\d{1,3}(?: \d{3})+(?:,\d+)?$/.test(text)) {
        normalized = text.replace(/ /g, '').replace(',', '.');
    } else {
        normalized = text.replace(/ /g, '').replace(',', '.');
    }
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
}

/**
 * Lit une magnitude dans un texte (« 8.5 », « +11,4 (V) »).
 *
 * @param {string | null} text - Texte d'une cellule d'infobox.
 * @returns {number | null} La magnitude, ou `null`.
 */
export function parseMagnitude(text) {
    if (!text) return null;
    const clean = text
        .replace(/\[.*?\]/g, '')
        .replace(/[−–]/g, '-')
        .trim();
    const match = clean.match(/([-+]?\d+(?:[.,]\d+)?)/);
    if (!match) return null;
    const value = Number(match[1].replace(',', '.'));
    return Number.isFinite(value) && value > -30 && value < 30 ? value : null;
}

const NUMBER = String.raw`(\d[\d\s\u00a0\u202f,.]*)`;
const DISTANCE_UNITS = [
    {
        pattern: new RegExp(
            `${NUMBER}\\s*(?:Mly|million(?:s)?\\s*(?:of\\s*)?(?:ly|light[- ]years?|d['’]a\\.?\\s?l\\.?|d['’]années-lumière))`,
            'i',
        ),
        factor: 1e6,
    },
    {
        pattern: new RegExp(`${NUMBER}\\s*(?:Gly|milliards?\\s*d['’](?:a\\.?\\s?l\\.?|années-lumière))`, 'i'),
        factor: 1e9,
    },
    { pattern: new RegExp(`${NUMBER}\\s*kly`, 'i'), factor: 1e3 },
    { pattern: new RegExp(`${NUMBER}\\s*Mpc`, 'i'), factor: 1e6 * LIGHT_YEARS_PER_PARSEC },
    { pattern: new RegExp(`${NUMBER}\\s*kpc`, 'i'), factor: 1e3 * LIGHT_YEARS_PER_PARSEC },
    { pattern: new RegExp(`${NUMBER}\\s*(?:ly|light[- ]years?|a\\.\\s?l\\.?|al\\b|années-lumière)`, 'i'), factor: 1 },
    { pattern: new RegExp(`${NUMBER}\\s*(?:pc|parsecs?)\\b`, 'i'), factor: LIGHT_YEARS_PER_PARSEC },
];

/**
 * Lit une distance ou une taille et la convertit en années-lumière.
 *
 * Gère ly, kly, Mly, Gly, pc (ou « parsecs »), kpc, Mpc, « a.l. », « années-lumière », « millions d'années-lumière »,
 * les séparateurs de milliers français et anglais, et ignore incertitudes, notes et parenthèses.
 *
 * @param {string | null} text - Texte contenant la valeur (« 130 Mly (40 Mpc) », « 6 400 pc »).
 * @returns {number | null} La valeur en années-lumière, ou `null`.
 */
export function parseDistance(text) {
    if (!text) return null;
    const clean = String(text)
        .replace(/\[.*?\]/g, '')
        .replace(/\(.*?\)/g, '')
        .replace(/(?:±|\+\/-)\s*[\d\s,.]+/g, '')
        .replace(/[~≈∼<>]/g, ' ')
        .replace(/[\u00a0\u202f\u2009]/g, ' ');

    for (const { pattern, factor } of DISTANCE_UNITS) {
        const match = clean.match(pattern);
        if (!match) continue;
        const value = parseLocalizedNumber(match[1].replace(/[\s,.]+$/, ''));
        if (value !== null && value > 0) return value * factor;
    }
    return null;
}
