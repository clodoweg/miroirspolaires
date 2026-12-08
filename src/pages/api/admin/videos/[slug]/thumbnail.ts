/**
 * Vignette d'une vidéo (`src/assets/videos/<slug>.jpg`) : aperçu, envoi d'une image ou reprise de la
 * vignette YouTube. L'image est réencodée et committée avec son entrée de `image-dimensions.json`.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin, validateSlug } from '@/lib/admin/shared';
import {
    MAX_THUMBNAIL_UPLOAD_BYTES,
    fetchYouTubeThumbnail,
    parseYouTubeId,
    readVideoThumbnail,
    saveVideoThumbnail,
    toVideoErrorResponse,
} from '@/lib/admin/videos-files';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    const image = await readVideoThumbnail(slug);
    if (!image) return jsonResponse({ error: 'Not found' }, 404);
    return new Response(new Uint8Array(image), {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' },
    });
};

/** Envoi d'une image brute (corps de la requête, `Content-Type: image/*`). */
export const PUT: APIRoute = async ({ params, request, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    if (!(request.headers.get('content-type') ?? '').startsWith('image/')) {
        return jsonResponse({ error: 'Image attendue' }, 415);
    }
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > MAX_THUMBNAIL_UPLOAD_BYTES) return jsonResponse({ error: 'Image trop lourde (4 Mo maximum)' }, 413);
    const data = Buffer.from(await request.arrayBuffer());
    if (data.length === 0) return jsonResponse({ error: 'Image vide' }, 400);
    if (data.length > MAX_THUMBNAIL_UPLOAD_BYTES)
        return jsonResponse({ error: 'Image trop lourde (4 Mo maximum)' }, 413);
    try {
        return jsonResponse({ ok: true, ...(await saveVideoThumbnail(slug, data)) });
    } catch (error) {
        return toVideoErrorResponse(error);
    }
};

/** Reprise de la vignette YouTube : `{ "videoUrl": "https://www.youtube.com/watch?v=…" }`. */
export const POST: APIRoute = async ({ params, request, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    const body = (await request.json().catch(() => null)) as { videoUrl?: unknown } | null;
    const youtubeId = typeof body?.videoUrl === 'string' ? parseYouTubeId(body.videoUrl) : null;
    if (!youtubeId) return jsonResponse({ error: 'URL YouTube invalide' }, 400);
    try {
        const image = await fetchYouTubeThumbnail(youtubeId);
        return jsonResponse({ ok: true, ...(await saveVideoThumbnail(slug, image)) });
    } catch (error) {
        return toVideoErrorResponse(error);
    }
};
