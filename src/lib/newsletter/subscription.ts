/**
 * Inscription à la lettre d'information, en deux temps (double opt-in).
 *
 * Responsabilité : la logique des routes publiques `POST /api/newsletter/subscribe` (e-mail de confirmation)
 * et `POST /api/newsletter/confirm` (entrée dans le segment Resend), sans dépendre d'Astro, pour être testée
 * directement. Chaque issue se traduit par une page de `/newsletter/*` vers laquelle la route redirige.
 *
 * WARNING: sécurité. Route publique qui envoie des e-mails : champ piège, plafonds par adresse et par client
 * (`registerSignupAttempt`), et une réponse identique que l'adresse soit nouvelle, déjà abonnée ou plafonnée,
 * pour ne rien révéler de la liste des abonnés.
 */
import { getNewsletterConfig, type NewsletterConfig } from './config';
import { buildConfirmationEmail } from './emails';
import { sendTransactionalEmail, subscribeContact } from './resend-client';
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
    const subscribed = await subscribeContact(config.apiKey!, email, config.segmentId!);
    return subscribed ? 'confirmed' : 'unavailable';
}

/**
 * Vérifie un jeton sans rien enregistrer (affichage de la page de confirmation).
 *
 * @param token - Jeton du lien.
 * @param config - Configuration (injectable).
 * @returns `true` si le jeton est valide et non expiré.
 */
export function isSignupTokenValid(token: unknown, config: NewsletterConfig = getNewsletterConfig()): boolean {
    return config.secret !== null && verifySignupToken(token, config.secret) !== null;
}
