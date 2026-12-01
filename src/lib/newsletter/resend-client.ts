/**
 * Appels à l'API Resend pour la lettre d'information : e-mails unitaires, contacts et diffusions (broadcasts).
 *
 * Responsabilité : un `fetch` par appel vers `api.resend.com`, côté serveur (donc hors CSP), avec délai
 * d'expiration. Les abonnés confirmés vivent dans un segment Resend (`NEWSLETTER_SEGMENT_ID`) : la désinscription passe
 * par la page `/newsletter/desinscription` (jeton du contact) et les diffusions ne comptent pas dans le quota
 * des e-mails transactionnels (100 par jour en offre gratuite).
 *
 * WARNING: sécurité. La clé d'API ne figure jamais dans un log ni dans une réponse ; les erreurs de Resend ne
 * sont que journalisées.
 */
import { UPSTREAM_TIMEOUT_MS } from '@/lib/api/http';

const RESEND_API = 'https://api.resend.com';

/**
 * Propriété de contact Resend qui porte le jeton du lien de désinscription.
 *
 * WARNING: la propriété doit exister dans Resend (créée une fois, type `string`) ; sans elle, Resend refuse la
 * création ou la mise à jour du contact et l'inscription échoue.
 */
export const UNSUBSCRIBE_PROPERTY = 'desinscription';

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
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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
 * @param unsubscribeToken - Jeton aléatoire du lien de désinscription, rangé dans la propriété `desinscription`.
 * @returns `true` si le contact est abonné à l'issue de l'appel.
 */
export async function subscribeContact(
    apiKey: string,
    email: string,
    segmentId: string,
    unsubscribeToken: string,
): Promise<boolean> {
    try {
        const created = await callResend(apiKey, 'POST', '/contacts', {
            email,
            unsubscribed: false,
            segments: [{ id: segmentId }],
            properties: { [UNSUBSCRIBE_PROPERTY]: unsubscribeToken },
        });
        if (created.ok) return true;
        if (created.status >= 500 || created.status === 401 || created.status === 403) {
            await logFailure('création du contact', created);
            return false;
        }
        const encodedEmail = encodeURIComponent(email);
        const updated = await callResend(apiKey, 'PATCH', `/contacts/${encodedEmail}`, {
            unsubscribed: false,
            properties: { [UNSUBSCRIBE_PROPERTY]: unsubscribeToken },
        });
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

/** Abonné tel que l'admin l'affiche. */
export interface SegmentContact {
    id: string;
    email: string;
    createdAt: string;
    unsubscribed: boolean;
}

/** Plafond de lecture : 50 pages de 100 contacts, bien au-delà de l'offre gratuite (1 000 contacts). */
const MAX_CONTACT_PAGES = 50;

function toSegmentContact(raw: unknown): SegmentContact | null {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || typeof item.email !== 'string') return null;
    return {
        id: item.id,
        email: item.email,
        createdAt: typeof item.created_at === 'string' ? item.created_at : '',
        unsubscribed: item.unsubscribed === true,
    };
}

/**
 * Liste les contacts du segment des abonnés, page par page.
 *
 * @param apiKey - Clé Resend « Full access ».
 * @param segmentId - `NEWSLETTER_SEGMENT_ID`.
 * @returns Les contacts, ou `null` si Resend refuse ou ne répond pas.
 */
export async function listSegmentContacts(apiKey: string, segmentId: string): Promise<SegmentContact[] | null> {
    const contacts: SegmentContact[] = [];
    let after: string | null = null;
    try {
        for (let page = 0; page < MAX_CONTACT_PAGES; page++) {
            const query = new URLSearchParams({ segment_id: segmentId, limit: '100' });
            if (after) query.set('after', after);
            const response = await callResend(apiKey, 'GET', `/contacts?${query}`);
            if (!response.ok) {
                await logFailure('liste des contacts', response);
                return null;
            }
            const body = (await response.json().catch(() => null)) as { data?: unknown; has_more?: unknown } | null;
            if (!body || !Array.isArray(body.data)) return null;
            const pageContacts = body.data
                .map(toSegmentContact)
                .filter((item): item is SegmentContact => item !== null);
            contacts.push(...pageContacts);
            if (body.has_more !== true || pageContacts.length === 0) break;
            after = pageContacts[pageContacts.length - 1].id;
        }
        return contacts;
    } catch (error) {
        console.error('[newsletter] lecture des contacts impossible', error);
        return null;
    }
}

/**
 * Supprime définitivement un contact de Resend (tous segments confondus).
 *
 * WARNING: effet irréversible. L'adresse disparaît de Resend ; la personne peut se réinscrire depuis le site.
 *
 * @param apiKey - Clé Resend « Full access ».
 * @param contactId - Identifiant Resend du contact.
 * @returns `true` si Resend a supprimé le contact (ou s'il n'existait plus).
 */
export async function deleteContact(apiKey: string, contactId: string): Promise<boolean> {
    try {
        const response = await callResend(apiKey, 'DELETE', `/contacts/${encodeURIComponent(contactId)}`);
        if (response.ok || response.status === 404) return true;
        await logFailure('suppression du contact', response);
        return false;
    } catch (error) {
        console.error('[newsletter] suppression du contact impossible', error);
        return false;
    }
}

/** État d'un contact utile à la désinscription. */
export interface ContactUnsubscribeState {
    exists: boolean;
    unsubscribed: boolean;
    /** Jeton rangé dans la propriété `desinscription`, ou `null`. */
    token: string | null;
}

function readPropertyValue(properties: unknown, key: string): string | null {
    if (!properties || typeof properties !== 'object') return null;
    const raw = (properties as Record<string, unknown>)[key];
    // POURQUOI deux formes : la lecture d'un contact renvoie `{ value, type }`, l'écriture une valeur simple.
    const value = raw && typeof raw === 'object' ? (raw as { value?: unknown }).value : raw;
    return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Lit l'état d'un contact pour vérifier un lien de désinscription.
 *
 * @param apiKey - Clé Resend « Full access ».
 * @param email - Adresse du lien.
 * @returns L'état (`exists: false` si le contact n'existe pas), ou `null` si Resend ne répond pas.
 */
export async function getContactUnsubscribeState(
    apiKey: string,
    email: string,
): Promise<ContactUnsubscribeState | null> {
    try {
        const response = await callResend(apiKey, 'GET', `/contacts/${encodeURIComponent(email)}`);
        if (response.status === 404) return { exists: false, unsubscribed: false, token: null };
        if (!response.ok) {
            await logFailure('lecture du contact', response);
            return null;
        }
        const body = (await response.json().catch(() => null)) as {
            unsubscribed?: unknown;
            properties?: unknown;
        } | null;
        if (!body) return null;
        return {
            exists: true,
            unsubscribed: body.unsubscribed === true,
            token: readPropertyValue(body.properties, UNSUBSCRIBE_PROPERTY),
        };
    } catch (error) {
        console.error('[newsletter] lecture du contact impossible', error);
        return null;
    }
}

/**
 * Désinscrit un contact de toutes les diffusions (il reste visible dans l'admin, marqué « désinscrit »).
 *
 * @param apiKey - Clé Resend « Full access ».
 * @param email - Adresse à désinscrire.
 * @returns `true` si Resend a enregistré la désinscription.
 */
export async function unsubscribeContact(apiKey: string, email: string): Promise<boolean> {
    try {
        const response = await callResend(apiKey, 'PATCH', `/contacts/${encodeURIComponent(email)}`, {
            unsubscribed: true,
        });
        if (response.ok) return true;
        await logFailure('désinscription du contact', response);
        return false;
    } catch (error) {
        console.error('[newsletter] désinscription impossible', error);
        return false;
    }
}
