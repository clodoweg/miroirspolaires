/**
 * Inscription à la lettre d'information, en deux temps (double opt-in).
 *
 * Responsabilité : la logique des routes publiques `POST /api/newsletter/subscribe` (e-mail de confirmation, aussi
 * envoyé à l'acheteur qui coche la case d'abonnement en commandant le livre : `requestBuyerSubscription`)
 * et `/newsletter/confirmer` (entrée dans le segment Resend, dès l'ouverture du lien), sans dépendre d'Astro, pour être testée
 * directement. Chaque issue se traduit par une page de `/newsletter/*` vers laquelle la route redirige.
 *
 * WARNING: sécurité. Route publique qui envoie des e-mails : champ piège, plafonds par adresse et par client
 * (`registerSignupAttempt`), et une réponse identique que l'adresse soit nouvelle, déjà abonnée ou plafonnée,
 * pour ne rien révéler de la liste des abonnés.
 */
import { getNewsletterConfig, type NewsletterConfig } from './config';
import { buildConfirmationEmail } from './emails';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
    getContactUnsubscribeState,
    sendTransactionalEmail,
    subscribeContact,
    unsubscribeContact,
} from './resend-client';
import { createSignupToken, normalizeSubscriberEmail, verifySignupToken } from './signup-token';
import { hashForRateLimit, registerSignupAttempt, resolveNewsletterDatabase, type NewsletterDatabase } from './store';

/** Pages de résultat, sous `/newsletter`. */
export const NEWSLETTER_RESULT_PATHS = {
    sent: '/newsletter/envoye',
    confirmed: '/newsletter/confirme',
    invalidEmail: '/newsletter/erreur?raison=adresse',
    invalidLink: '/newsletter/erreur?raison=lien',
    unavailable: '/newsletter/erreur?raison=indisponible',
} as const;

export type NewsletterResult = keyof typeof NEWSLETTER_RESULT_PATHS;

export interface SubscribeInput {
    email: unknown;
    /** Champ piège, invisible pour un humain. */
    honeypot: unknown;
    /** Adresse du client (IP), réduite à une empreinte. */
    clientAddress: string;
}

export interface SubscriptionDependencies {
    config?: NewsletterConfig;
    database?: NewsletterDatabase;
    now?: Date;
}

/**
 * Indique si l'inscription peut fonctionner sur ce déploiement.
 *
 * @param config - Configuration lue.
 * @returns `true` si la clé Resend, le segment et le secret sont définis.
 */
export function isSubscriptionConfigured(config: NewsletterConfig): boolean {
    return Boolean(config.apiKey && config.segmentId && config.secret);
}

/**
 * Traite une demande d'inscription : envoie l'e-mail de confirmation.
 *
 * @param input - Saisie du formulaire.
 * @param dependencies - Configuration, base et horloge injectables (tests).
 * @returns L'issue, qui choisit la page affichée.
 */
export async function requestSubscription(
    input: SubscribeInput,
    dependencies: SubscriptionDependencies = {},
): Promise<NewsletterResult> {
    // POURQUOI une issue de succès : un robot qui remplit le champ piège ne doit pas apprendre qu'il est repéré.
    if (typeof input.honeypot === 'string' && input.honeypot.trim() !== '') return 'sent';
    const email = normalizeSubscriberEmail(input.email);
    if (!email) return 'invalidEmail';

    const config = dependencies.config ?? getNewsletterConfig();
    if (!isSubscriptionConfigured(config)) {
        console.error('[newsletter] inscription : configuration incomplète');
        return 'unavailable';
    }
    const database = await resolveNewsletterDatabase(dependencies.database);
    if (!database) {
        console.error('[newsletter] inscription : Turso indisponible');
        return 'unavailable';
    }

    const now = dependencies.now ?? new Date();
    const limited = await registerSignupAttempt(
        hashForRateLimit('email', email),
        hashForRateLimit('client', input.clientAddress),
        now,
        database,
    );
    if (limited) return 'sent';

    const token = createSignupToken(email, config.secret!, now.getTime());
    const confirmUrl = `${config.confirmationSiteUrl}/newsletter/confirmer?token=${encodeURIComponent(token)}`;
    const sent = await sendTransactionalEmail(config.apiKey!, {
        to: email,
        from: config.from,
        ...buildConfirmationEmail(confirmUrl),
    });
    return sent ? 'sent' : 'unavailable';
}

/**
 * Envoie l'e-mail de confirmation d'abonnement à l'acheteur qui a coché la case « nouvelles publications » au moment
 * de commander. Même double opt-in que le formulaire `/newsletter` : rien n'est inscrit sans clic sur le lien.
 *
 * N'échoue jamais : un échec est journalisé, il ne doit ni bloquer la commande ni faire rejouer le webhook Stripe.
 *
 * @param order - Commande payée qui vient d'être enregistrée (appelée une seule fois par commande).
 * @param dependencies - Configuration, base et horloge injectables (tests).
 * @returns L'issue, ou `null` si l'acheteur n'a pas coché la case ou que l'envoi a échoué.
 */
export async function requestBuyerSubscription(
    order: { id: string; customerEmail: string; newsletterOptIn?: boolean },
    dependencies: SubscriptionDependencies = {},
): Promise<NewsletterResult | null> {
    if (!order.newsletterOptIn) return null;
    try {
        // POURQUOI l'identifiant de commande comme « client » : le plafond par client vise les robots du formulaire
        // public ; une adresse IP commune à tous les acheteurs (le serveur Stripe) les bloquerait au bout de quelques-uns.
        return await requestSubscription(
            { email: order.customerEmail, honeypot: '', clientAddress: `order:${order.id}` },
            dependencies,
        );
    } catch (error) {
        console.error('[newsletter] inscription après commande impossible', error);
        return null;
    }
}

/**
 * Confirme une inscription : ajoute l'adresse du jeton au segment des abonnés.
 *
 * @param token - Jeton du lien de confirmation.
 * @param dependencies - Configuration et horloge injectables (tests).
 * @returns L'issue, qui choisit la page affichée.
 */
export async function confirmSubscription(
    token: unknown,
    dependencies: SubscriptionDependencies = {},
): Promise<NewsletterResult> {
    const config = dependencies.config ?? getNewsletterConfig();
    if (!isSubscriptionConfigured(config)) {
        console.error('[newsletter] confirmation : configuration incomplète');
        return 'unavailable';
    }
    const email = verifySignupToken(token, config.secret!, (dependencies.now ?? new Date()).getTime());
    if (!email) return 'invalidLink';
    // POURQUOI un jeton aléatoire rangé chez Resend : la Preview et la production n'ont pas le même secret, mais toutes
    // deux lisent le contact ; le lien de désinscription d'une diffusion reste valable quel que soit le site.
    const unsubscribeToken = randomBytes(24).toString('base64url');
    const subscribed = await subscribeContact(config.apiKey!, email, config.segmentId!, unsubscribeToken);
    return subscribed ? 'confirmed' : 'unavailable';
}

/** Issue d'un lien de désinscription. */
export type UnsubscribeResult = 'unsubscribed' | 'invalidLink' | 'unavailable';

const UNSUBSCRIBE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

function tokensMatch(expected: string, received: string): boolean {
    const expectedBuffer = Buffer.from(expected);
    const receivedBuffer = Buffer.from(received);
    return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}

/**
 * Désinscrit l'abonné d'un lien « Se désinscrire » d'une diffusion.
 *
 * WARNING: sécurité. L'adresse seule ne suffit pas : le jeton du lien doit être celui rangé chez Resend sur ce
 * contact (comparaison en temps constant), sinon n'importe qui pourrait désinscrire n'importe quelle adresse.
 *
 * @param input - Adresse et jeton lus dans l'URL.
 * @param dependencies - Configuration injectable (tests).
 * @returns L'issue, qui choisit le message affiché.
 */
export async function unsubscribeWithToken(
    input: { email: unknown; token: unknown },
    dependencies: Pick<SubscriptionDependencies, 'config'> = {},
): Promise<UnsubscribeResult> {
    // POURQUOI : Resend insère l'adresse telle quelle dans l'URL ; un « + » y est lu comme une espace.
    const email = normalizeSubscriberEmail(typeof input.email === 'string' ? input.email.replace(/ /g, '+') : null);
    const token = typeof input.token === 'string' && UNSUBSCRIBE_TOKEN_PATTERN.test(input.token) ? input.token : null;
    if (!email || !token) return 'invalidLink';
    const config = dependencies.config ?? getNewsletterConfig();
    if (!config.apiKey) {
        console.error('[newsletter] désinscription : clé Resend absente');
        return 'unavailable';
    }
    const contact = await getContactUnsubscribeState(config.apiKey, email);
    if (!contact) return 'unavailable';
    if (!contact.exists || !contact.token || !tokensMatch(contact.token, token)) return 'invalidLink';
    if (contact.unsubscribed) return 'unsubscribed';
    return (await unsubscribeContact(config.apiKey, email)) ? 'unsubscribed' : 'unavailable';
}
