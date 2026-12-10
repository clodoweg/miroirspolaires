/**
 * Tests des miniatures des listes de l'admin.
 */
import { describe, expect, it, vi } from 'vitest';
import { getAstroThumbnailUrls, getContentThumbnailUrls, getVideoThumbnailUrls } from './list-thumbnails';

vi.mock('@/data/web-images.json', () => ({
    default: {
        'blog/2026/fjords/cover.jpg': [400, 800, 1200],
        'astrophotographies/mini/2025/123_raw.jpg': [400, 800],
    },
}));

const R2 = 'https://r2.example/';

describe('getContentThumbnailUrls', () => {
    it('préfère la version web de 400 px, puis la miniature par la route admin', () => {
        expect(getContentThumbnailUrls('blog', '/assets/blog/2026/fjords/cover.jpg', R2)).toEqual([
            'https://r2.example/web/blog/2026/fjords/cover-w400.jpg',
            '/api/admin/images/2026/fjords/cover-thumb.jpg',
        ]);
    });

    it('passe par la route des voyages et se passe de R2', () => {
        expect(getContentThumbnailUrls('voyages', '../../../assets/voyages/2025/troms/cover.png', '')).toEqual([
            '/api/admin/voyages-images/2025/troms/cover-thumb.jpg',
        ]);
    });

    it('garde une miniature déjà désignée et refuse les images hors du domaine', () => {
        expect(getContentThumbnailUrls('blog', '/assets/blog/2026/fjords/cover-thumb.jpg', '')).toEqual([
            '/api/admin/images/2026/fjords/cover-thumb.jpg',
        ]);
        expect(getContentThumbnailUrls('blog', '../../../assets/voyages/2025/troms/cover.jpg', R2)).toEqual([]);
        expect(getContentThumbnailUrls('blog', 'https://exemple.fr/photo.jpg', R2)).toEqual([]);
        expect(getContentThumbnailUrls('blog', '', R2)).toEqual([]);
    });
});

describe('getAstroThumbnailUrls', () => {
    it('sert la version web de la mini, puis la mini, jamais l’original', () => {
        expect(getAstroThumbnailUrls('2025', '123', R2)).toEqual([
            'https://r2.example/web/astrophotographies/mini/2025/123_raw-w400.jpg',
            'https://r2.example/astrophotographies/mini/2025/123_raw.jpg',
        ]);
        expect(getAstroThumbnailUrls('2024', '9', R2)).toEqual([
            'https://r2.example/astrophotographies/mini/2024/9_raw.jpg',
        ]);
    });

    it('ne renvoie rien sans R2', () => {
        expect(getAstroThumbnailUrls('2025', '123', '')).toEqual([]);
    });
});

describe('getVideoThumbnailUrls', () => {
    it('préfère la copie prérendue, puis la route admin', () => {
        expect(getVideoThumbnailUrls('nimrud')).toEqual([
            '/images/email/videos/nimrud.jpg',
            '/api/admin/videos/nimrud/thumbnail',
        ]);
    });
});
