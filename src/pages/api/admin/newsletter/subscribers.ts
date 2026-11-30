/**
 * Abonnés de la lettre d'information, lus dans le segment Resend (`NEWSLETTER_SEGMENT_ID`).
 *
 * - `GET /api/admin/newsletter/subscribers` : `{ subscribers: [{ id, email, createdAt, unsubscribed }] }`, les plus
 *   récents d'abord.
 * - `DELETE /api/admin/newsletter/subscribers` : `{ id: "<identifiant Resend>" }` supprime le contact.
 *
 * Admin local et distant : seule la clé Resend « Full access » (`NEWSLETTER_RESEND_API_KEY`) lit et supprime
 * des contacts.
 *
 * WARNING: la suppression est définitive (droit à l'effacement) ; l'interface la confirme avant l'appel.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { getNewsletterConfig } from '@/lib/newsletter/config';
import { deleteContact, listSegmentContacts } from '@/lib/newsletter/resend-client';

export const prerender = false;

const CONTACT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readConfiguration(): { apiKey: string; segmentId: string } | Response {
    const config = getNewsletterConfig();
    if (!config.apiKey || !config.segmentId) {
        return jsonResponse(
            { error: 'NEWSLETTER_RESEND_API_KEY ou NEWSLETTER_SEGMENT_ID manque sur ce déploiement.' },
            503,
        );
    }
    return { apiKey: config.apiKey, segmentId: config.segmentId };
}

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const configuration = readConfiguration();
    if (configuration instanceof Response) return configuration;
    const subscribers = await listSegmentContacts(configuration.apiKey, configuration.segmentId);
    if (!subscribers) {
        return jsonResponse(
            { error: 'Resend refuse la lecture des abonnés : la clé doit avoir le droit « Full access ».' },
            502,
        );
    }
    subscribers.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return jsonResponse({ subscribers });
};

export const DELETE: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    const id = typeof body?.id === 'string' && CONTACT_ID_PATTERN.test(body.id) ? body.id : null;
    if (!id) return jsonResponse({ error: 'Identifiant d’abonné invalide.' }, 400);
    const configuration = readConfiguration();
    if (configuration instanceof Response) return configuration;
    const deleted = await deleteContact(configuration.apiKey, id);
    if (!deleted) return jsonResponse({ error: 'Resend a refusé la suppression (voir les logs).' }, 502);
    return jsonResponse({ deleted: true });
};
