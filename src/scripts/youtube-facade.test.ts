import { beforeEach, describe, expect, it } from 'vitest';
import { loadYoutubePlayer } from './youtube-facade';

function renderFacade(videoId: string): HTMLElement {
    document.body.innerHTML = `
        <figure class="youtube-facade not-prose" data-youtube-title="Orion">
            <div class="youtube-facade-screen"><button type="button" class="youtube-facade-play">Lire</button></div>
            <figcaption class="youtube-facade-notice">Mention</figcaption>
        </figure>`;
    const facade = document.querySelector<HTMLElement>('figure')!;
    facade.dataset.youtubeId = videoId;
    return facade;
}

describe('youtube-facade', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('ne charge aucun lecteur avant le clic', () => {
        renderFacade('6sbrnOWqQSI');
        expect(document.querySelector('iframe')).toBeNull();
    });

    it('charge le lecteur youtube-nocookie au clic sur le bouton', () => {
        renderFacade('6sbrnOWqQSI');
        document.querySelector<HTMLButtonElement>('.youtube-facade-play')!.click();
        const frame = document.querySelector('iframe');
        expect(frame?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/6sbrnOWqQSI?autoplay=1');
        expect(frame?.title).toBe('Orion');
        expect(document.querySelector('.youtube-facade-play')).toBeNull();
        expect(document.querySelector('.youtube-facade-notice')).not.toBeNull();
    });

    it('refuse un identifiant invalide', () => {
        const facade = renderFacade('pas-valide');
        expect(loadYoutubePlayer(facade)).toBe(false);
        expect(document.querySelector('iframe')).toBeNull();
    });
});
