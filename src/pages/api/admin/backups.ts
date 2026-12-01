/**
 * GET /api/admin/backups : état des sauvegardes Turso (bucket R2 privé `R2_BACKUP_BUCKET_NAME`).
 *
 * Lecture seule, en local comme sur l'admin distant : noms, tailles et nombres de lignes des sauvegardes, jamais
 * leur contenu. Le lancement passe par l'entrée `backup-db` de `SCRIPTS` (console locale ou job GitHub Actions).
 */
import type { APIRoute } from 'astro';
import { loadBackupStatus } from '@/lib/admin/backups';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    try {
        return jsonResponse(await loadBackupStatus(), 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
        // POURQUOI : message R2 seulement (jeton refusé, bucket absent) ; la route est réservée à l'admin.
        return jsonResponse({ error: (error as Error).message ?? String(error) }, 502);
    }
};
