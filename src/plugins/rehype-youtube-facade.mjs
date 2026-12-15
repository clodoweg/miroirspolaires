/**
 * Rehype YouTube Facade Plugin
 *
 * Remplace les lecteurs YouTube intégrés en HTML dans le Markdown (`<iframe src="…youtube.com/embed/…">`,
 * y compris ceux insérés par l'éditeur de l'admin) par la façade de `src/lib/youtube.mjs` : un bouton
 * de lecture et une mention, sans requête vers Google. Le script `src/scripts/youtube-facade.ts`
 * charge le lecteur au clic.
 *
 * POURQUOI : un `<iframe>` YouTube dépose des traceurs dès l'affichage de la page, sans consentement.
 */
import { fromHtml } from 'hast-util-from-html';
import { visit, SKIP } from 'unist-util-visit';
import {
    YOUTUBE_FACADE_CLASSES,
    YOUTUBE_FACADE_NOTICE,
    YOUTUBE_PLAY_ICON_PATH,
    YOUTUBE_PRIVACY_HREF,
    buildYoutubePlayLabel,
    extractYoutubeVideoId,
} from '../lib/youtube.mjs';

const DEFAULT_TITLE = 'Vidéo YouTube';

function classList(classes) {
    return classes.split(' ');
}

function isBlankText(node) {
    return node.type === 'text' && !node.value.trim();
}

/**
 * Construit l'arbre hast de la façade (même structure que `YouTubeFacade.astro`, sans vignette).
 * @param {string} videoId - Identifiant de la vidéo.
 * @param {string} title - Titre affiché et annoncé.
 * @returns {object} Élément hast `<figure>`.
 */
export function createYoutubeFacadeNode(videoId, title) {
    return {
        type: 'element',
        tagName: 'figure',
        properties: {
            className: classList(YOUTUBE_FACADE_CLASSES.root),
            dataYoutubeId: videoId,
            dataYoutubeTitle: title,
        },
        children: [
            {
                type: 'element',
                tagName: 'div',
                properties: { className: classList(YOUTUBE_FACADE_CLASSES.screen) },
                children: [
                    {
                        type: 'element',
                        tagName: 'button',
                        properties: {
                            type: 'button',
                            className: classList(YOUTUBE_FACADE_CLASSES.play),
                            ariaLabel: buildYoutubePlayLabel(title),
                            dataUmamiEvent: 'lecture-video',
                        },
                        children: [
                            {
                                type: 'element',
                                tagName: 'svg',
                                properties: {
                                    viewBox: '0 0 24 24',
                                    fill: 'currentColor',
                                    ariaHidden: 'true',
                                    focusable: 'false',
                                },
                                children: [
                                    {
                                        type: 'element',
                                        tagName: 'path',
                                        properties: { d: YOUTUBE_PLAY_ICON_PATH },
                                        children: [],
                                    },
                                ],
                            },
                            {
                                type: 'element',
                                tagName: 'span',
                                properties: {},
                                children: [{ type: 'text', value: title }],
                            },
                        ],
                    },
                ],
            },
            {
                type: 'element',
                tagName: 'figcaption',
                properties: { className: classList(YOUTUBE_FACADE_CLASSES.notice) },
                children: [
                    { type: 'text', value: `${YOUTUBE_FACADE_NOTICE} ` },
                    {
                        type: 'element',
                        tagName: 'a',
                        properties: { href: YOUTUBE_PRIVACY_HREF },
                        children: [{ type: 'text', value: 'En savoir plus' }],
                    },
                ],
            },
        ],
    };
}

const YOUTUBE_IFRAME_IN_RAW_HTML = /<iframe[^>]+youtube(?:-nocookie)?\.com\/embed\//i;

/**
 * Remplace les éléments `<iframe>` YouTube d'un arbre hast par la façade.
 * @param {object} tree - Racine hast.
 */
function replaceYoutubeIframes(tree) {
    visit(tree, 'element', (node, index, parent) => {
        if (node.tagName !== 'iframe' || !parent || index === undefined) return;
        const videoId = extractYoutubeVideoId(String(node.properties?.src ?? ''));
        if (!videoId) return;

        const title = String(node.properties?.title ?? '').trim() || DEFAULT_TITLE;
        const facade = createYoutubeFacadeNode(videoId, title);

        // POURQUOI : l'éditeur et les anciens articles enveloppent l'iframe dans un `<div>` à marge
        // interne 56,25 % (ratio 16:9) ; la façade a son propre ratio, l'enveloppe ajouterait un vide.
        const siblings = parent.children.filter((child) => !isBlankText(child));
        const isOnlyChildOfWrapper = parent.type === 'element' && parent.tagName === 'div' && siblings.length === 1;
        if (isOnlyChildOfWrapper) {
            parent.tagName = facade.tagName;
            parent.properties = facade.properties;
            parent.children = facade.children;
            return SKIP;
        }

        parent.children.splice(index, 1, facade);
        return [SKIP, index + 1];
    });
}

/**
 * Crée le plugin rehype qui remplace les iframes YouTube par la façade.
 * @returns {(tree: import('hast').Root) => void} Transformateur rehype.
 */
export function rehypeYoutubeFacade() {
    return (tree) => {
        // POURQUOI : Astro n'applique `rehype-raw` qu'après les plugins utilisateur ; le HTML écrit dans le
        // Markdown arrive ici en nœuds `raw` (texte brut), qu'il faut analyser pour y trouver les iframes.
        visit(tree, 'raw', (node, index, parent) => {
            if (!parent || index === undefined || !YOUTUBE_IFRAME_IN_RAW_HTML.test(node.value)) return;
            const fragment = fromHtml(node.value, { fragment: true });
            replaceYoutubeIframes(fragment);
            parent.children.splice(index, 1, ...fragment.children);
            return [SKIP, index + fragment.children.length];
        });
        replaceYoutubeIframes(tree);
    };
}
