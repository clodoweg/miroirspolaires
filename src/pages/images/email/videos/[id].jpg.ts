/**
 * @file src/pages/images/email/videos/[id].jpg.ts
 * @description Image de couverture d'une vidéo, en JPEG de 800 px, pour les e-mails d'annonce.
 *
 * POURQUOI : les images des vidéos sont versionnées dans `src/assets/videos/` et ne passent pas par R2 ; Astro les
 * sert sous un nom haché qui change avec le fichier. Les e-mails ont besoin d'une URL fixe et d'un format que toutes
 * les messageries affichent (JPEG). Fichiers prérendus au build, un par vidéo.
 *
 * OPTIONS ET EXEMPLES :
 * - `GET /images/email/videos/astrologie-astronomie.jpg`
 */
import { readFile } from 'node:fs/promises';
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import sharp from 'sharp';
import { resolveVideoImagePath } from '@/lib/newsletter/video-images';

/** Largeur des images d'e-mail (comme les versions web de 800 px). */
const EMAIL_IMAGE_WIDTH = 800;

export const getStaticPaths = (async () => {
    const videos = await getCollection('videos');
    return videos
        .map((video) => ({ id: video.id, imagePath: resolveVideoImagePath(video.data.image) }))
        .filter((video): video is { id: string; imagePath: string } => video.imagePath !== null)
        .map((video) => ({ params: { id: video.id }, props: { imagePath: video.imagePath } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
    const source = await readFile((props as { imagePath: string }).imagePath);
    const jpeg = await sharp(source)
        .resize({ width: EMAIL_IMAGE_WIDTH, withoutEnlargement: true })
        .jpeg({ quality: 78, mozjpeg: true })
        .toBuffer();
    return new Response(new Uint8Array(jpeg), { headers: { 'Content-Type': 'image/jpeg' } });
};
