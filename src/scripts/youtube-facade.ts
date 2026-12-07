/**
 * Charge le lecteur YouTube au clic sur une façade (`YouTubeFacade.astro` ou plugin
 * `rehype-youtube-facade.mjs`). Écoute déléguée sur le document : elle survit aux navigations du
 * ClientRouter sans réinitialisation.
 */
import { YOUTUBE_FACADE_CLASSES, buildYoutubeEmbedUrl, isYoutubeVideoId } from '@/lib/youtube.mjs';

const PLAYER_PERMISSIONS =
    'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';

/**
 * Remplace le contenu de l'écran d'une façade par le lecteur YouTube.
 * @param facade - Élément racine portant `data-youtube-id`.
 * @returns `true` si le lecteur a été inséré.
 */
export function loadYoutubePlayer(facade: HTMLElement): boolean {
    const videoId = facade.dataset.youtubeId;
    const screen = facade.querySelector<HTMLElement>(`.${YOUTUBE_FACADE_CLASSES.screen}`);
    if (!isYoutubeVideoId(videoId) || !screen) return false;

    const frame = document.createElement('iframe');
    frame.src = buildYoutubeEmbedUrl(videoId);
    frame.title = facade.dataset.youtubeTitle || 'Vidéo YouTube';
    frame.className = YOUTUBE_FACADE_CLASSES.frame;
    frame.allow = PLAYER_PERMISSIONS;
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    screen.replaceChildren(frame);
    frame.focus();
    return true;
}

document.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest?.(`.${YOUTUBE_FACADE_CLASSES.play}`);
    const facade = button?.closest<HTMLElement>('[data-youtube-id]');
    if (facade) loadYoutubePlayer(facade);
});
