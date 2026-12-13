/**
 * POST /api/admin/notion/sync : lance la synchronisation des bases Notion (workflow `notion-sync.yml` sur la
 * branche de production). Corps facultatif `{ force?: boolean }` : réécrire toutes les fiches.
 *
 * Admin distant uniquement : le lancement passe par la GitHub App de l'admin.
 */
import type { APIRoute } from 'astro';
import { getAdminAccessMode, getRemoteAdminConfig } from '@/lib/admin/auth/config';
import { GitHubApiError } from '@/lib/admin/github/app-client';
import { triggerNotionSync } from '@/lib/admin/notion-sync';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { getRemoteGitHubClient } from '@/lib/admin/stores/content-reader';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (getAdminAccessMode() !== 'remote') {
        return jsonResponse(
            { error: 'La synchronisation Notion se lance depuis l’admin distant (Preview de dev).' },
            501,
        );
    }
    const body = (await request.json().catch(() => null)) as { force?: unknown } | null;
    try {
        const result = await triggerNotionSync({
            client: getRemoteGitHubClient(),
            productionBranch: getRemoteAdminConfig().productionBranch,
            force: body?.force === true,
        });
        return jsonResponse({ ok: true, ...result });
    } catch (error) {
        if (error instanceof GitHubApiError) {
            console.error('[admin-notion-sync] GitHub', error);
            return jsonResponse({ error: 'GitHub a refusé le lancement (permission Actions de l’App ?).' }, 502);
        }
        throw error;
    }
};
