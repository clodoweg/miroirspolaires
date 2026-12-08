/**
 * Lecture, enregistrement et suppression d'une vidéo, en local comme sur l'admin distant.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin, validateSlug } from '@/lib/admin/shared';
import {
    deleteVideo,
    readVideo,
    toVideoErrorResponse,
    writeVideo,
    type VideoFrontmatter,
} from '@/lib/admin/videos-files';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    const video = await readVideo(slug);
    return video ? jsonResponse(video) : jsonResponse({ error: 'Not found' }, 404);
};

export const PUT: APIRoute = async ({ params, request, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    const body = (await request.json().catch(() => null)) as {
        frontmatter?: Partial<Record<keyof VideoFrontmatter, unknown>>;
        body?: unknown;
        revision?: unknown;
    } | null;
    if (!body?.frontmatter || typeof body.body !== 'string') {
        return jsonResponse({ error: 'Missing frontmatter or body' }, 400);
    }
    const expectedRevision = typeof body.revision === 'string' ? body.revision : undefined;
    try {
        return jsonResponse(await writeVideo(slug, body.frontmatter, body.body, { expectedRevision }));
    } catch (error) {
        return toVideoErrorResponse(error);
    }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const slug = params.slug ?? '';
    if (!validateSlug(slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    try {
        await deleteVideo(slug);
    } catch (error) {
        return toVideoErrorResponse(error);
    }
    return jsonResponse({ ok: true });
};
