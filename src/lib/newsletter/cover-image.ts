/**
 * Image de couverture d'une publication pour l'e-mail d'annonce.
 *
 * Responsabilité : trouver une URL absolue et légère (environ 800 px) de l'image, sans passer par le worker,
 * qui sert l'original au-delà de 500 Ko (voir CLAUDE.md). Ordre : version web pré-générée, `mini/` des
 * astrophotos, `-thumb.jpg` des autres images R2. Une image versionnée dans git (vidéos) n'a pas d'URL stable
 * hors du site : l'e-mail part alors sans image.
 */
import { getWebImageSet, resolveImage, toThumbUrl } from '@/utils/imageService';
import type { Publication } from './publications';

const EMAIL_IMAGE_WIDTH = 800;

/**
 * URL absolue de l'image de couverture, adaptée à un e-mail.
 *
 * @param publication - Publication annoncée.
 * @returns L'URL, ou `null` s'il n'y a pas d'image servie depuis R2.
 */
export function resolveCoverImageUrl(publication: Publication): string | null {
    if (!publication.imagePath) return null;
    const isAstrophoto = publication.kind === 'astrophoto';
    const resolved = resolveImage(publication.imagePath, isAstrophoto);
    if (typeof resolved !== 'string' || !/^https?:\/\//.test(resolved)) return null;
    const webImage = getWebImageSet(resolved);
    if (webImage) return webImage.pick(EMAIL_IMAGE_WIDTH);
    if (isAstrophoto) return resolved;
    const thumb = toThumbUrl(resolved);
    return typeof thumb === 'string' ? thumb : null;
}
