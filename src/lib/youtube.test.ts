import { describe, expect, it } from 'vitest';
import { buildYoutubeEmbedUrl, buildYoutubePlayLabel, extractYoutubeVideoId, isYoutubeVideoId } from './youtube.mjs';

describe('extractYoutubeVideoId', () => {
    it.each([
        ['https://www.youtube.com/watch?v=cH0THXsLTo8', 'cH0THXsLTo8'],
        ['https://www.youtube.com/watch?list=x&v=cH0THXsLTo8&t=3', 'cH0THXsLTo8'],
        ['https://youtu.be/cH0THXsLTo8?si=abc', 'cH0THXsLTo8'],
        ['https://www.youtube.com/embed/6sbrnOWqQSI', '6sbrnOWqQSI'],
        ['https://www.youtube-nocookie.com/embed/6sbrnOWqQSI', '6sbrnOWqQSI'],
        ['https://www.youtube.com/shorts/6sbrnOWqQSI', '6sbrnOWqQSI'],
    ])('reconnaît %s', (url, id) => {
        expect(extractYoutubeVideoId(url)).toBe(id);
    });

    it('refuse une URL qui n’est pas YouTube', () => {
        expect(extractYoutubeVideoId('https://vimeo.com/123456789')).toBeNull();
        expect(extractYoutubeVideoId(undefined)).toBeNull();
    });
});

describe('buildYoutubeEmbedUrl', () => {
    it('passe par youtube-nocookie avec lecture automatique', () => {
        expect(buildYoutubeEmbedUrl('6sbrnOWqQSI')).toBe(
            'https://www.youtube-nocookie.com/embed/6sbrnOWqQSI?autoplay=1',
        );
    });

    it('refuse un identifiant qui pourrait injecter autre chose dans l’URL', () => {
        expect(isYoutubeVideoId('abc"><script')).toBe(false);
        expect(() => buildYoutubeEmbedUrl('../evil')).toThrow();
    });
});

describe('buildYoutubePlayLabel', () => {
    it('annonce le titre et le chargement de YouTube', () => {
        expect(buildYoutubePlayLabel('Orion')).toBe('Lire la vidéo « Orion » (charge le lecteur YouTube)');
    });
});
