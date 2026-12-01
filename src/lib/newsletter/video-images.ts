/**
 * Images des vidéos pour les e-mails d'annonce.
 *
 * Responsabilité : relier une vidéo (collection `videos`) à son image versionnée dans `src/assets/videos/` et à la
 * copie JPEG de 800 px prérendue par `src/pages/images/email/videos/[id].jpg.ts`.
 *
 * POURQUOI une copie : Astro sert ces images sous un nom haché, qui change avec le fichier ; un e-mail a besoin
 * d'une URL fixe et d'un format que toutes les messageries affichent.
 */
import path from 'node:path';

/** Préfixe des copies d'e-mail, servies à la racine du site. */
export const VIDEO_EMAIL_IMAGE_PREFIX = '/images/email/videos/';

/**
 * Chemin disque de l'image d'une vidéo, depuis le frontmatter (`../../assets/videos/<nom>.jpg`).
 *
 * WARNING: sécurité. Seul le nom de fichier est gardé (`basename`) : la valeur du frontmatter ne peut pas faire
 * lire un fichier hors de `src/assets/videos/`.
 *
 * @param image - Valeur du champ `image` de la vidéo.
 * @param root - Racine du projet (`process.cwd()` par défaut).
 * @returns Le chemin sous `src/assets/videos/`, ou `null` si l'image n'y est pas.
 */
export function resolveVideoImagePath(image: string, root: string = process.cwd()): string | null {
    const fileName = path.basename(image);
    if (!image.includes('assets/videos/') || !/\.(jpe?g|png|webp)$/i.test(fileName)) return null;
    return path.join(root, 'src', 'assets', 'videos', fileName);
}

/**
 * Chemin public de la copie d'e-mail d'une vidéo.
 *
 * @param videoPath - Chemin de la page de la vidéo (`/videos/<id>`).
 * @returns `/images/email/videos/<id>.jpg`, ou `null` si le chemin n'est pas celui d'une vidéo.
 */
export function videoEmailImagePath(videoPath: string): string | null {
    const match = videoPath.match(/^\/videos\/([a-z0-9][a-z0-9-]*)$/i);
    return match ? `${VIDEO_EMAIL_IMAGE_PREFIX}${match[1]}.jpg` : null;
}
