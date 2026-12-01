/**
 * Image de couverture d'une publication pour l'e-mail d'annonce.
 *
 * Responsabilité : trouver une URL absolue et légère (environ 800 px) de l'image, sans passer par le worker,
 * qui sert l'original au-delà de 500 Ko (voir CLAUDE.md). Ordre : version web pré-générée, `mini/` des
 * astrophotos, `-thumb.jpg` des autres images R2. Les vidéos, dont l'image est versionnée dans git, renvoient le
 * chemin relatif de leur copie JPEG prérendue (`video-images.ts`) : l'e-mail le préfixe par le site qui le sert.
 */
import { getWebImageSet, resolveImage, toThumbUrl } from '@/utils/imageService';
import type { Publication } from './publications';
import { videoEmailImagePath } from './video-images';

const EMAIL_IMAGE_WIDTH = 800;

/**
 * URL absolue de l'image de couverture, adaptée à un e-mail.
 *
 * @param publication - Publication annoncée.
 * @returns L'URL absolue (R2) ou le chemin relatif au site (vidéos), ou `null` sans image utilisable.
 */
export function resolveCoverImageUrl(publication: Publication): string | null {
    if (!publication.imagePath) return null;
    if (publication.kind === 'video') return videoEmailImagePath(publication.path);
    const isAstrophoto = publication.kind === 'astrophoto';
    const resolved = resolveImage(publication.imagePath, isAstrophoto);
    if (typeof resolved !== 'string' || !/^https?:\/\//.test(resolved)) return null;
    const webImage = getWebImageSet(resolved);
    if (webImage) return webImage.pick(EMAIL_IMAGE_WIDTH);
    if (isAstrophoto) return resolved;
    const thumb = toThumbUrl(resolved);
    return typeof thumb === 'string' ? thumb : null;
}
