/**
 * Liste et création des vidéos (`src/content/videos/`), en local comme sur l'admin distant.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin, validateSlug } from '@/lib/admin/shared';
import { listVideos, toVideoErrorResponse, writeVideo, type VideoFrontmatter } from '@/lib/admin/videos-files';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    return jsonResponse(await listVideos());
};

export const POST: APIRoute = async ({ request, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = (await request.json().catch(() => null)) as {
        slug?: unknown;
        frontmatter?: Partial<Record<keyof VideoFrontmatter, unknown>>;
        body?: unknown;
    } | null;
    if (typeof body?.slug !== 'string' || !body.frontmatter || typeof body.body !== 'string') {
        return jsonResponse({ error: 'Missing slug, frontmatter, or body' }, 400);
    }
    if (!validateSlug(body.slug)) return jsonResponse({ error: 'Invalid slug' }, 400);
    try {
        return jsonResponse(await writeVideo(body.slug, body.frontmatter, body.body, { isNew: true }));
    } catch (error) {
        return toVideoErrorResponse(error);
    }
};
