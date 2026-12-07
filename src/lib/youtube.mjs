/**
 * Façade YouTube : identifiants de vidéo, URL d'intégration et textes communs au composant
 * `YouTubeFacade.astro`, au plugin `rehype-youtube-facade.mjs` (vidéos intégrées dans le Markdown)
 * et au script client `src/scripts/youtube-facade.ts`.
 *
 * POURQUOI : un lecteur YouTube chargé à l'affichage de la page dépose des traceurs de Google sans
 * consentement (recommandations de la CNIL). La façade n'affiche qu'une vignette locale et un bouton ;
 * le lecteur n'est chargé qu'au clic, qui vaut consentement, depuis `youtube-nocookie.com`.
 */

/** Ancre de la politique de confidentialité qui décrit les vidéos YouTube. */
export const YOUTUBE_PRIVACY_HREF = '/confidentialite#videos-youtube';

/** Mention affichée sous chaque façade. */
export const YOUTUBE_FACADE_NOTICE =
    'Vidéo hébergée par YouTube : la lancer charge le lecteur de Google, qui peut déposer des cookies.';

/** Classes de la façade (définies dans `src/styles/base.css`, `@layer components`). */
export const YOUTUBE_FACADE_CLASSES = {
    root: 'youtube-facade not-prose',
    screen: 'youtube-facade-screen',
    poster: 'youtube-facade-poster',
    play: 'youtube-facade-play',
    notice: 'youtube-facade-notice',
    frame: 'youtube-facade-frame',
};

const VIDEO_ID_PATTERN = /^[\w-]{11}$/;
const VIDEO_URL_PATTERN =
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/;

/**
 * Indique si une chaîne est un identifiant de vidéo YouTube valide (11 caractères).
 * @param {unknown} value - Valeur à tester.
 * @returns {value is string} `true` si l'identifiant est utilisable dans une URL d'intégration.
 */
export function isYoutubeVideoId(value) {
    return typeof value === 'string' && VIDEO_ID_PATTERN.test(value);
}

/**
 * Extrait l'identifiant d'une URL YouTube (watch, youtu.be, embed, shorts, live, nocookie).
 * @param {string | undefined | null} url - URL de la vidéo.
 * @returns {string | null} L'identifiant, ou `null` si l'URL n'est pas une vidéo YouTube.
 */
export function extractYoutubeVideoId(url) {
    if (!url) return null;
    return VIDEO_URL_PATTERN.exec(url)?.[1] ?? null;
}

/**
 * Construit l'URL du lecteur, lancé d'emblée puisqu'il n'est chargé qu'au clic sur la façade.
 * @param {string} videoId - Identifiant validé par `isYoutubeVideoId`.
 * @returns {string} URL `youtube-nocookie.com` avec lecture automatique.
 */
export function buildYoutubeEmbedUrl(videoId) {
    if (!isYoutubeVideoId(videoId)) throw new Error(`Identifiant YouTube invalide : ${videoId}`);
    return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
}

/** Tracé SVG (viewBox 0 0 24 24) de l'icône de lecture, partagé par le composant et le plugin. */
export const YOUTUBE_PLAY_ICON_PATH = 'M8 5v14l11-7z';

/**
 * Libellé accessible du bouton de lecture.
 * @param {string} title - Titre de la vidéo.
 * @returns {string} Libellé annonçant aussi le chargement de YouTube.
 */
export function buildYoutubePlayLabel(title) {
    return `Lire la vidéo « ${title} » (charge le lecteur YouTube)`;
}
