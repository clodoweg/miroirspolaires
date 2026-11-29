/**
 * Diffusion des nouvelles publications aux abonnés de la lettre d'information.
 *
 * - `GET /api/admin/newsletter` : publications récentes, avec leur dernier test et leur diffusion (Turso), le
 *   mode de l'admin (`test` en local, `broadcast` à distance) et l'état de la configuration.
 * - `POST /api/admin/newsletter` : `{ key: "blog:2026/mon-article", action: "test" | "broadcast" }`.
 *   `test` envoie l'annonce à l'adresse de test ; `broadcast` (admin distant seulement) l'envoie à tous les
 *   abonnés, une seule fois, et seulement si la page est en ligne en production.
 *
 * WARNING: `broadcast` écrit chez tous les abonnés. Il est refusé en local : `npm run dev` ne doit jamais
 * pouvoir diffuser, même avec les variables de production dans `.env`.
 */
import type { APIRoute } from 'astro';
import { isLocalAdmin } from '@/lib/admin/auth/access';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { getNewsletterConfig } from '@/lib/newsletter/config';
import { resolveCoverImageUrl } from '@/lib/newsletter/cover-image';
import { broadcastAnnouncement, publicationUrl, sendTestAnnouncement } from '@/lib/newsletter/dispatch';
import { loadPublications } from '@/lib/newsletter/publications';
import { listDispatches, resolveNewsletterDatabase, type Dispatch } from '@/lib/newsletter/store';

export const prerender = false;

/** Nombre de publications proposées à la diffusion. */
const LISTED_PUBLICATIONS = 40;
const MAX_KEY_LENGTH = 200;

export const GET: APIRoute = async ({ locals }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const config = getNewsletterConfig();
    const publications = (await loadPublications()).slice(0, LISTED_PUBLICATIONS);

    let dispatches: Dispatch[] = [];
    let historyError: string | null = null;
    if (await resolveNewsletterDatabase()) {
        try {
            dispatches = await listDispatches(500);
        } catch (error) {
            console.error('[admin] newsletter: historique illisible', error);
            historyError = 'Historique des envois illisible (Turso).';
        }
    } else {
        historyError = 'Turso n’est pas configuré : historique indisponible.';
    }

    return jsonResponse({
        mode: isLocalAdmin(locals) ? 'test' : 'broadcast',
        config: {
            apiKey: Boolean(config.apiKey),
            segmentId: Boolean(config.segmentId),
            secret: Boolean(config.secret),
            sender: config.hasCustomSender,
            testRecipient: config.testRecipient,
        },
        historyError,
        publications: publications.map((publication) => ({
            ...publication,
            url: publicationUrl(publication, config.siteUrl),
            broadcast:
                dispatches.find((item) => item.publicationKey === publication.key && item.mode === 'broadcast') ?? null,
            lastTest:
                dispatches.find((item) => item.publicationKey === publication.key && item.mode === 'test') ?? null,
        })),
    });
};

export const POST: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = (await request.json().catch(() => null)) as { key?: unknown; action?: unknown } | null;
    const key = typeof body?.key === 'string' && body.key.length <= MAX_KEY_LENGTH ? body.key : null;
    const action = body?.action === 'test' || body?.action === 'broadcast' ? body.action : null;
    if (!key || !action) return jsonResponse({ error: 'Requête invalide : key et action attendus.' }, 400);

    if (action === 'broadcast' && isLocalAdmin(locals)) {
        return jsonResponse(
            { error: 'En local, seul l’envoi de test est possible. La diffusion se fait depuis l’admin distant.' },
            403,
        );
    }

    const publication = (await loadPublications()).find((item) => item.key === key);
    if (!publication) return jsonResponse({ error: 'Publication introuvable.' }, 404);

    try {
        const dependencies = { config: getNewsletterConfig(), imageUrl: resolveCoverImageUrl(publication) };
        const outcome =
            action === 'test'
                ? await sendTestAnnouncement(publication, dependencies)
                : await broadcastAnnouncement(publication, dependencies);
        if (!outcome.ok) return jsonResponse({ error: outcome.error }, outcome.status);
        return jsonResponse({ dispatch: outcome.dispatch, recipient: outcome.recipient ?? null });
    } catch (error) {
        console.error('[admin] newsletter: envoi impossible', error);
        return jsonResponse({ error: 'Envoi impossible (voir les logs).' }, 500);
    }
};
