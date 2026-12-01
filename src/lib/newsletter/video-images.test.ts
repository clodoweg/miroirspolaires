import { describe, expect, it } from 'vitest';
import { resolveVideoImagePath, videoEmailImagePath } from './video-images';

describe('resolveVideoImagePath', () => {
    it('trouve l’image sous src/assets/videos/', () => {
        expect(resolveVideoImagePath('../../assets/videos/astrologie.jpg', '/projet')).toBe(
            '/projet/src/assets/videos/astrologie.jpg',
        );
    });

    it('ne sort jamais du dossier des vidéos', () => {
        expect(resolveVideoImagePath('../../assets/videos/../../../secret.jpg', '/projet')).toBe(
            '/projet/src/assets/videos/secret.jpg',
        );
    });

    it.each([['/assets/blog/2026/a/cover.jpg'], ['../../assets/videos/notes.txt'], ['']])('refuse %s', (image) => {
        expect(resolveVideoImagePath(image, '/projet')).toBeNull();
    });
});

describe('videoEmailImagePath', () => {
    it('donne le chemin de la copie d’e-mail', () => {
        expect(videoEmailImagePath('/videos/la-supernova-de-1054')).toBe(
            '/images/email/videos/la-supernova-de-1054.jpg',
        );
    });

    it.each([['/blog/2026/a'], ['/videos/../x'], ['/videos/']])('refuse %s', (videoPath) => {
        expect(videoEmailImagePath(videoPath)).toBeNull();
    });
});
