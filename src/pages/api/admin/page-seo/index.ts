/**
 * GET /api/admin/page-seo : titre et description des pages génériques (`src/config/page-seo.ts`), avec la révision de
 *   `src/data/page-seo.json`.
 * PUT /api/admin/page-seo : `{ path, title, description, revision }` enregistre le SEO d'une page ; une valeur vide
 *   revient à la valeur par défaut. 409 si le fichier a changé depuis sa lecture.
 *
 * Admin local (disque) et distant (commit sur `dev`). WARNING: le fichier n'atteint le site qu'une fois déployé.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { parsePageSeoInput, readPageSeoState, savePageSeo } from '@/lib/admin/page-seo';
import { getContentReader } from '@/lib/admin/stores/content-reader';
import { getContentWriter, toWriteErrorResponse } from '@/lib/admin/stores/content-writer';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    try {
        return jsonResponse(await readPageSeoState(getContentReader()));
    } catch (error) {
        console.error('[admin] page-seo: lecture impossible', error);
        return jsonResponse({ error: 'Lecture du SEO des pages impossible.' }, 500);
    }
};

export const PUT: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const input = parsePageSeoInput(body);
    if ('error' in input) return jsonResponse({ error: input.error }, 400);
    const revision = typeof body?.revision === 'string' ? body.revision : undefined;
    try {
        return jsonResponse(await savePageSeo(getContentReader(), getContentWriter(), input, revision));
    } catch (error) {
        return toWriteErrorResponse(error);
    }
};
