/**
 * Miniatures des listes de l'admin (blog, voyages, astrophotos).
 *
 * Responsabilité : donner, pour une entrée, les URL de sa miniature par ordre de préférence. Le composant
 * `ListThumbnail` essaie la suivante si une URL échoue, puis affiche un emplacement vide.
 *
 * POURQUOI : une liste charge des dizaines d'images de quelques dizaines de pixels. Jamais l'original (plusieurs
 * Mo, que le worker renvoie sans le redimensionner au-delà de 500 Ko) : d'abord la version web de 400 px
 * (`src/data/web-images.json`), servie directement par R2, puis la miniature `-thumb.jpg` de la couverture (blog,
 * voyages) par la route admin des images, qui lit `src/assets/` en local et redirige vers R2 à distance, ou la
 * `mini/` sur R2 (astrophotos). Sans import de `imageService.ts`, dont l'`import.meta.glob` de tous les assets
 * alourdirait les routes de liste.
 */
import webImagesManifest from '@/data/web-images.json';
import { getWebImageWidths, normalizeAssetKey, pickWebImageWidth, webImageUrl } from '@/utils/webImages.mjs';

const webImages = webImagesManifest as Record<string, number[]>;

/** Largeur visée : la plus petite version web suffit pour une vignette de liste, même en haute densité. */
const LIST_THUMBNAIL_WIDTH = 400;

/** Route admin qui sert les images d'un domaine (`src/pages/api/admin/<route>/<année>/<slug>/<fichier>`). */
const IMAGE_ROUTES = { blog: 'images', voyages: 'voyages-images' } as const;

/** Clé `<domaine>/<année>/<slug>/<fichier>`, avec les mêmes contraintes que les routes admin des images. */
const CONTENT_IMAGE_KEY = /^(blog|voyages)\/(\d{4})\/([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9._~-]+)$/;

function getR2BaseUrl(): string {
    return import.meta.env?.PUBLIC_R2_URL || process.env.PUBLIC_R2_URL || '';
}

function webImageThumbnail(r2BaseUrl: string, key: string): string | null {
    if (!r2BaseUrl) return null;
    const widths = getWebImageWidths(webImages, key);
    return widths ? webImageUrl(r2BaseUrl, key, pickWebImageWidth(widths, LIST_THUMBNAIL_WIDTH)) : null;
}

/**
 * URL candidates de la miniature d'un article ou d'un récit de voyage.
 *
 * @param scope - `blog` ou `voyages`.
 * @param image - Champ `image` du frontmatter (`/assets/blog/…` ou `../../../assets/voyages/…`).
 * @param r2BaseUrl - URL publique du bucket R2 (`PUBLIC_R2_URL` par défaut).
 * @returns Les URL par ordre de préférence, vide si l'image n'est pas une image du domaine.
 */
export function getContentThumbnailUrls(
    scope: 'blog' | 'voyages',
    image: string,
    r2BaseUrl: string = getR2BaseUrl(),
): string[] {
    const key = normalizeAssetKey(image);
    const match = key.match(CONTENT_IMAGE_KEY);
    if (!match || match[1] !== scope) return [];
    const [, , year, slug, fileName] = match;
    const thumbFileName = /-thumb\.jpe?g$/i.test(fileName) ? fileName : fileName.replace(/\.[^.]+$/, '-thumb.jpg');
    const urls = [
        webImageThumbnail(r2BaseUrl, key),
        `/api/admin/${IMAGE_ROUTES[scope]}/${year}/${slug}/${thumbFileName}`,
    ];
    return urls.filter((url): url is string => url !== null);
}

/**
 * URL candidates de la miniature d'une astrophoto.
 *
 * WARNING: performance. Jamais l'original `astrophotographies/<année>/…_raw.jpg` (des dizaines de Mo) : seulement
 * la version web de la `mini/`, puis la `mini/` elle-même.
 *
 * @param year - Année du dossier de la photo.
 * @param id - Identifiant AstroBin.
 * @param r2BaseUrl - URL publique du bucket R2 (`PUBLIC_R2_URL` par défaut).
 * @returns Les URL par ordre de préférence, vide sans R2 configuré.
 */
export function getAstroThumbnailUrls(year: string, id: string, r2BaseUrl: string = getR2BaseUrl()): string[] {
    if (!r2BaseUrl) return [];
    const miniKey = `astrophotographies/mini/${year}/${id}_raw.jpg`;
    const urls = [webImageThumbnail(r2BaseUrl, miniKey), `${r2BaseUrl.replace(/\/$/, '')}/${encodeURI(miniKey)}`];
    return urls.filter((url): url is string => url !== null);
}

/**
 * URL candidates de la miniature d'une vidéo.
 *
 * POURQUOI : la copie JPEG de 800 px prérendue pour les e-mails (`/images/email/videos/<slug>.jpg`) est légère et
 * servie par le site ; la route admin, qui lit l'image complète (par GitHub à distance), ne sert que de secours,
 * par exemple pour une vignette envoyée depuis le dernier déploiement.
 *
 * @param slug - Slug de la vidéo.
 * @returns Les URL par ordre de préférence.
 */
export function getVideoThumbnailUrls(slug: string): string[] {
    return [`/images/email/videos/${slug}.jpg`, `/api/admin/videos/${slug}/thumbnail`];
}
