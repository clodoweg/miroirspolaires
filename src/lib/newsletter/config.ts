/**
 * Configuration de la lettre d'information (inscription, confirmation, diffusion), lue dans l'environnement.
 *
 * Variables (serveur uniquement, voir `docs/newsletter.md`) :
 * - `NEWSLETTER_RESEND_API_KEY` : clé d'API Resend « Full access » (sinon `RESEND_API_KEY`). Inscrire un contact
 *   dans un segment et créer une diffusion exigent ce droit ; la clé de la boutique, limitée à l'envoi
 *   (« Sending access »), répond 401 `restricted_api_key`.
 * - `NEWSLETTER_SEGMENT_ID` : segment Resend des abonnés confirmés, destinataire des diffusions.
 * - `NEWSLETTER_SECRET` : secret HMAC des liens de confirmation (32 caractères au moins).
 * - `NEWSLETTER_EMAIL_FROM` : expéditeur, sur le domaine vérifié (sinon `SHOP_EMAIL_FROM`).
 * - `NEWSLETTER_TEST_EMAIL` : destinataire des envois de test de l'admin (sinon `SHOP_NOTIFY_EMAIL`).
 * - `NEWSLETTER_CONFIRM_URL` : site vers lequel pointe le lien de confirmation (sinon la production). Sur la
 *   Preview de `dev`, `https://dev.miroirspolaires.fr`, pour tester l'inscription avant la mise en production.
 *
 * WARNING: sécurité. Aucune de ces valeurs ne doit apparaître dans une réponse ou un log.
 */

export const NEWSLETTER_SITE_URL = 'https://www.miroirspolaires.fr';
const DEFAULT_FROM = 'Miroirs Polaires <onboarding@resend.dev>';
/** Longueur minimale du secret HMAC : en dessous, les liens de confirmation sont refusés. */
export const NEWSLETTER_SECRET_MIN_LENGTH = 32;

export interface NewsletterConfig {
    apiKey: string | null;
    segmentId: string | null;
    secret: string | null;
    from: string;
    /** `true` si l'expéditeur vient de la configuration (et pas de l'adresse de test de Resend). */
    hasCustomSender: boolean;
    testRecipient: string | null;
    /** Site public : liens des annonces et vérification de mise en ligne (toujours la production). */
    siteUrl: string;
    /** Site du lien de confirmation d'inscription (celui qui a reçu la demande). */
    confirmationSiteUrl: string;
}

function readEnv(name: string): string | null {
    const value = (typeof process !== 'undefined' ? process.env[name] : undefined) ?? import.meta.env?.[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * Lit `NEWSLETTER_CONFIRM_URL`, limitée à une origine HTTPS (ou `http://localhost`).
 *
 * WARNING: sécurité. L'URL vient de la configuration, jamais de la requête : un en-tête `Host` forgé ne doit
 * pas pouvoir faire envoyer par le site un lien vers un domaine tiers.
 *
 * @returns L'origine du lien de confirmation, sans barre finale.
 */
function readConfirmationSiteUrl(): string {
    const raw = readEnv('NEWSLETTER_CONFIRM_URL');
    if (!raw) return NEWSLETTER_SITE_URL;
    try {
        const url = new URL(raw);
        const isAllowed = url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
        return isAllowed ? url.origin : NEWSLETTER_SITE_URL;
    } catch {
        return NEWSLETTER_SITE_URL;
    }
}

/**
 * Lit la configuration de la lettre d'information.
 *
 * @returns Les valeurs présentes, `null` pour celles qui manquent.
 */
export function getNewsletterConfig(): NewsletterConfig {
    const secret = readEnv('NEWSLETTER_SECRET');
    const sender = readEnv('NEWSLETTER_EMAIL_FROM') ?? readEnv('SHOP_EMAIL_FROM');
    return {
        // POURQUOI une clé distincte : la boutique garde une clé limitée à l'envoi.
        apiKey: readEnv('NEWSLETTER_RESEND_API_KEY') ?? readEnv('RESEND_API_KEY'),
        segmentId: readEnv('NEWSLETTER_SEGMENT_ID'),
        secret: secret && secret.length >= NEWSLETTER_SECRET_MIN_LENGTH ? secret : null,
        from: sender ?? DEFAULT_FROM,
        hasCustomSender: sender !== null,
        testRecipient: readEnv('NEWSLETTER_TEST_EMAIL') ?? readEnv('SHOP_NOTIFY_EMAIL'),
        siteUrl: NEWSLETTER_SITE_URL,
        confirmationSiteUrl: readConfirmationSiteUrl(),
    };
}
