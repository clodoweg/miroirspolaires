import { describe, expect, it, vi } from 'vitest';
import { getWebImageSet, resolveImage } from '@/utils/imageService';
import { resolveCoverImageUrl } from './cover-image';
import type { Publication } from './publications';

vi.mock('@/utils/imageService', () => ({
    resolveImage: vi.fn(),
    getWebImageSet: vi.fn(),
    toThumbUrl: (src: string) => src.replace(/(\.[a-z]+)$/i, '-thumb$1'),
}));

const BASE: Publication = {
    key: 'blog:2026/a',
    kind: 'blog',
    title: 'A',
    description: '',
    path: '/blog/2026/a',
    date: '2026-01-01',
    imagePath: '/assets/blog/2026/a/cover.jpg',
};

describe('resolveCoverImageUrl', () => {
    it('préfère la version web de 800 px', () => {
        vi.mocked(resolveImage).mockReturnValue('https://r2.example/blog/2026/a/cover.jpg');
        vi.mocked(getWebImageSet).mockReturnValue({
            pick: (width: number) => `https://r2.example/web/cover-w${width}.jpg`,
        } as never);
        expect(resolveCoverImageUrl(BASE)).toBe('https://r2.example/web/cover-w800.jpg');
    });

    it('prend la miniature d’une image R2 sans version web, et la mini d’une astrophoto', () => {
        vi.mocked(getWebImageSet).mockReturnValue(null);
        vi.mocked(resolveImage).mockReturnValue('https://r2.example/blog/2026/a/cover.jpg');
        expect(resolveCoverImageUrl(BASE)).toBe('https://r2.example/blog/2026/a/cover-thumb.jpg');
        vi.mocked(resolveImage).mockReturnValue('https://r2.example/astrophotographies/mini/2026/7_raw.jpg');
        expect(resolveCoverImageUrl({ ...BASE, kind: 'astrophoto' })).toBe(
            'https://r2.example/astrophotographies/mini/2026/7_raw.jpg',
        );
        expect(vi.mocked(resolveImage)).toHaveBeenLastCalledWith(BASE.imagePath, true);
    });

    it('renonce sans image ou pour une image locale', () => {
        expect(resolveCoverImageUrl({ ...BASE, imagePath: null })).toBeNull();
        vi.mocked(resolveImage).mockReturnValue({ src: '/_astro/v.jpg' } as never);
        expect(resolveCoverImageUrl(BASE)).toBeNull();
    });

    it('renvoie la copie d’e-mail prérendue d’une vidéo', () => {
        expect(
            resolveCoverImageUrl({
                ...BASE,
                kind: 'video',
                path: '/videos/astrologie-astronomie',
                imagePath: '../../assets/videos/a.jpg',
            }),
        ).toBe('/images/email/videos/astrologie-astronomie.jpg');
    });
});
