/**
 * Envoi de l'annonce d'une publication depuis l'admin (`/admin/publication/diffusion`).
 *
 * Responsabilité :
 * - `sendTestAnnouncement` : l'e-mail d'annonce à la seule adresse de test (`NEWSLETTER_TEST_EMAIL`). C'est la
 *   seule action en `npm run dev`.
 * - `broadcastAnnouncement` : la diffusion Resend à tout le segment des abonnés, depuis l'admin distant
 *   uniquement, une fois la page en ligne en production et une seule fois par publication.
 *
 * WARNING: effet irréversible. Une diffusion part chez tous les abonnés ; les gardes (page en production,
 * réservation unique dans Turso, expéditeur vérifié) ne doivent pas être assouplies.
 */
import { UPSTREAM_TIMEOUT_MS } from '@/lib/api/http';
import type { NewsletterConfig } from './config';
import { buildAnnouncementEmail } from './emails';
import type { Publication } from './publications';
import { sendBroadcast, sendTransactionalEmail } from './resend-client';
import {
    claimBroadcast,
    completeBroadcast,
    recordTestDispatch,
    resolveNewsletterDatabase,
    type Dispatch,
    type NewsletterDatabase,
} from './store';

export type DispatchOutcome =
    { ok: true; dispatch: Dispatch | null; recipient?: string } | { ok: false; status: number; error: string };

export interface DispatchDependencies {
    config: NewsletterConfig;
    /** URL absolue de l'image de couverture (calculée par l'appelant). */
    imageUrl?: string | null;
    database?: NewsletterDatabase;
    now?: Date;
    /** Vérifie qu'une URL répond en production (injectable dans les tests). */
    isLive?: (url: string) => Promise<boolean>;
}

/**
 * Indique si une page répond 200 sur le site public.
 *
 * @param url - URL absolue de la page.
 * @returns `true` si la page est en ligne.
 */
export async function isPageLive(url: string): Promise<boolean> {
    try {
        const response = await fetch(url, {
            method: 'HEAD',
            redirect: 'follow',
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS.lookup),
        });
        return response.ok;
    } catch {
        return false;
    }
}

/**
 * URL publique d'une publication.
 *
 * @param publication - Publication.
 * @param siteUrl - URL de base du site.
 * @returns L'URL absolue.
 */
export function publicationUrl(publication: Publication, siteUrl: string): string {
    return `${siteUrl.replace(/\/+$/, '')}${publication.path}`;
}

/**
 * Envoie l'annonce à l'adresse de test.
 *
 * @param publication - Publication annoncée.
 * @param dependencies - Configuration, image, base et horloge.
 * @returns Le résultat, avec l'envoi enregistré (ou `null` si Turso est indisponible).
 */
export async function sendTestAnnouncement(
    publication: Publication,
    dependencies: DispatchDependencies,
): Promise<DispatchOutcome> {
    const { config } = dependencies;
    if (!config.apiKey) return { ok: false, status: 503, error: 'RESEND_API_KEY manque sur ce déploiement.' };
    if (!config.testRecipient) {
        return {
            ok: false,
            status: 503,
            error: 'NEWSLETTER_TEST_EMAIL (ou SHOP_NOTIFY_EMAIL) manque sur ce déploiement.',
        };
    }
    const content = buildAnnouncementEmail(publication, {
        siteUrl: config.siteUrl,
        imageUrl: dependencies.imageUrl,
        // POURQUOI : un test n'est pas une diffusion (pas de marques Resend) ; le lien montre l'aperçu de la page.
        unsubscribeUrl: `${config.confirmationSiteUrl}/newsletter/desinscription?apercu=1`,
        // POURQUOI : le logo des e-mails n'existe en production qu'après la mise en production ; un test depuis la
        // Preview de `dev` le prend sur la Preview (`NEWSLETTER_CONFIRM_URL`).
        assetBaseUrl: config.confirmationSiteUrl,
    });
    const sent = await sendTransactionalEmail(config.apiKey, {
        to: config.testRecipient,
        from: config.from,
        ...content,
        subject: `[Test] ${content.subject}`,
    });
    const now = dependencies.now ?? new Date();
    let dispatch: Dispatch | null = null;
    try {
        if (await resolveNewsletterDatabase(dependencies.database)) {
            dispatch = await recordTestDispatch(publication.key, publication.title, sent, now, dependencies.database);
        }
    } catch (error) {
        // POURQUOI : l'historique est un confort ; son échec ne doit pas masquer le résultat de l'envoi.
        console.error('[newsletter] historique du test non enregistré', error);
    }
    if (!sent) return { ok: false, status: 502, error: 'Resend a refusé l’e-mail de test (voir les logs).' };
    return { ok: true, dispatch, recipient: config.testRecipient };
}

/**
 * Diffuse l'annonce à tous les abonnés.
 *
 * @param publication - Publication annoncée.
 * @param dependencies - Configuration, image, base, horloge et vérification de mise en ligne.
 * @returns Le résultat, avec la diffusion enregistrée.
 */
export async function broadcastAnnouncement(
    publication: Publication,
    dependencies: DispatchDependencies,
): Promise<DispatchOutcome> {
    const { config } = dependencies;
    const missing = [
        !config.apiKey && 'RESEND_API_KEY',
        !config.segmentId && 'NEWSLETTER_SEGMENT_ID',
        !config.hasCustomSender && 'NEWSLETTER_EMAIL_FROM',
    ].filter(Boolean);
    if (missing.length > 0) {
        return { ok: false, status: 503, error: `Configuration incomplète : ${missing.join(', ')}.` };
    }
    const database = await resolveNewsletterDatabase(dependencies.database);
    if (!database) return { ok: false, status: 503, error: 'Turso n’est pas configuré sur ce déploiement.' };

    const url = publicationUrl(publication, config.siteUrl);
    const isLive = dependencies.isLive ?? isPageLive;
    if (!(await isLive(url))) {
        return {
            ok: false,
            status: 409,
            error: 'La page n’est pas encore en ligne en production : mettez en production avant de diffuser.',
        };
    }

    const now = dependencies.now ?? new Date();
    const claimed = await claimBroadcast(publication.key, publication.title, now, database);
    if (!claimed) return { ok: false, status: 409, error: 'Cette publication a déjà été diffusée.' };

    const content = buildAnnouncementEmail(publication, { siteUrl: config.siteUrl, imageUrl: dependencies.imageUrl });
    let broadcastId: string | null = null;
    try {
        broadcastId = await sendBroadcast(config.apiKey!, {
            segmentId: config.segmentId!,
            from: config.from,
            name: `${publication.key} · ${publication.title}`.slice(0, 200),
            replyTo: config.testRecipient ?? undefined,
            ...content,
        });
    } finally {
        await completeBroadcast(claimed.id, broadcastId, database);
    }
    if (!broadcastId) return { ok: false, status: 502, error: 'Resend a refusé la diffusion (voir les logs).' };
    return { ok: true, dispatch: { ...claimed, status: 'sent', broadcastId } };
}
