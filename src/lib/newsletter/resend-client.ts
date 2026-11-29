/**
 * Appels à l'API Resend pour la lettre d'information : e-mails unitaires, contacts et diffusions (broadcasts).
 *
 * Responsabilité : un `fetch` par appel vers `api.resend.com`, côté serveur (donc hors CSP), avec délai
 * d'expiration. Les abonnés confirmés vivent dans un segment Resend (`NEWSLETTER_SEGMENT_ID`) : Resend gère la
 * désinscription en un clic (`{{{RESEND_UNSUBSCRIBE_URL}}}`) et les diffusions ne comptent pas dans le quota
 * des e-mails transactionnels (100 par jour en offre gratuite).
 *
 * WARNING: sécurité. La clé d'API ne figure jamais dans un log ni dans une réponse ; les erreurs de Resend ne
 * sont que journalisées.
 */
import { UPSTREAM_TIMEOUT_MS } from '@/lib/api/http';

const RESEND_API = 'https://api.resend.com';

export interface TransactionalEmail {
    to: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
    headers?: Record<string, string>;
    /** Clé d'idempotence Resend (24 h) : un double clic ne renvoie pas l'e-mail. */
    idempotencyKey?: string;
}

export interface BroadcastInput {
    segmentId: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    /** Nom interne de la diffusion, visible seulement dans le tableau de bord Resend. */
    name: string;
    replyTo?: string;
}

async function callResend(
    apiKey: string,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
): Promise<Response> {
    return fetch(`${RESEND_API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...extraHeaders },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS.lookup),
    });
}

async function logFailure(context: string, response: Response): Promise<void> {
    console.error(`[newsletter] Resend a refusé : ${context}`, response.status, await response.text().catch(() => ''));
}

/**
 * Envoie un e-mail unitaire (confirmation d'inscription, test de diffusion).
 *
 * @param apiKey - `RESEND_API_KEY`.
 * @param email - Contenu et destinataire.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function sendTransactionalEmail(apiKey: string, email: TransactionalEmail): Promise<boolean> {
    try {
        const response = await callResend(
            apiKey,
            'POST',
            '/emails',
            {
                from: email.from,
                to: [email.to],
                subject: email.subject,
                html: email.html,
                text: email.text,
                ...(email.replyTo && { reply_to: email.replyTo }),
                ...(email.headers && { headers: email.headers }),
            },
            email.idempotencyKey ? { 'Idempotency-Key': email.idempotencyKey } : {},
        );
        if (!response.ok) {
            await logFailure('e-mail', response);
            return false;
        }
        return true;
    } catch (error) {
        console.error('[newsletter] envoi impossible', error);
        return false;
    }
}

/**
 * Ajoute une adresse confirmée au segment des abonnés, ou la réabonne si elle s'était désinscrite.
 *
 * POURQUOI deux étapes en repli : la création échoue si le contact existe déjà (ancien abonné, contact de la
 * boutique). On remet alors `unsubscribed: false` et on le rattache au segment, ce qui est idempotent.
 *
 * @param apiKey - `RESEND_API_KEY`.
 * @param email - Adresse confirmée.
 * @param segmentId - `NEWSLETTER_SEGMENT_ID`.
 * @returns `true` si le contact est abonné à l'issue de l'appel.
 */
export async function subscribeContact(apiKey: string, email: string, segmentId: string): Promise<boolean> {
    try {
        const created = await callResend(apiKey, 'POST', '/contacts', {
            email,
            unsubscribed: false,
            segments: [{ id: segmentId }],
        });
        if (created.ok) return true;
        if (created.status >= 500 || created.status === 401 || created.status === 403) {
            await logFailure('création du contact', created);
            return false;
        }
        const encodedEmail = encodeURIComponent(email);
        const updated = await callResend(apiKey, 'PATCH', `/contacts/${encodedEmail}`, { unsubscribed: false });
        if (!updated.ok) {
            await logFailure('réabonnement du contact', updated);
            return false;
        }
        const attached = await callResend(
            apiKey,
            'POST',
            `/contacts/${encodedEmail}/segments/${encodeURIComponent(segmentId)}`,
        );
        // POURQUOI 409/422 acceptés : le contact est déjà dans le segment.
        if (!attached.ok && attached.status !== 409 && attached.status !== 422) {
            await logFailure('ajout au segment', attached);
            return false;
        }
        return true;
    } catch (error) {
        console.error('[newsletter] inscription impossible', error);
        return false;
    }
}

/**
 * Crée une diffusion et l'envoie aussitôt à tout le segment.
 *
 * WARNING: effet irréversible. Chaque abonné reçoit l'e-mail ; l'appelant doit avoir vérifié que la
 * publication n'a pas déjà été diffusée (`claimBroadcast`).
 *
 * @param apiKey - `RESEND_API_KEY`.
 * @param input - Contenu de la diffusion.
 * @returns L'identifiant Resend de la diffusion, ou `null` en cas d'échec.
 */
export async function sendBroadcast(apiKey: string, input: BroadcastInput): Promise<string | null> {
    try {
        const response = await callResend(apiKey, 'POST', '/broadcasts', {
            segment_id: input.segmentId,
            from: input.from,
            subject: input.subject,
            html: input.html,
            text: input.text,
            name: input.name,
            ...(input.replyTo && { reply_to: input.replyTo }),
            send: true,
        });
        if (!response.ok) {
            await logFailure('diffusion', response);
            return null;
        }
        const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
        return typeof body?.id === 'string' ? body.id : null;
    } catch (error) {
        console.error('[newsletter] diffusion impossible', error);
        return null;
    }
}
