/**
 * État de la configuration des fonctions facultatives de l'admin (variables d'environnement présentes ou non).
 *
 * Responsabilité : une seule liste des variables attendues par fonction, que la page Diagnostic affiche en entier et
 * que les panneaux résument en une ligne (« Configuration incomplète ») avec un lien vers elle. Ne renvoie que des
 * noms de variables, jamais leurs valeurs.
 *
 * POURQUOI ici plutôt que dans chaque panneau : les listes recopiées divergeaient (noms de repli oubliés, variables
 * de la diffusion affichées en local) et chaque page réexpliquait la configuration.
 */
import { resolveBackupBucket } from './backups';
import { isRedeployConfigured } from './production-redeploy';
import { resolveUmamiConfig } from './umami-client';
import { resolveAccountingKey } from '@/lib/shop/accounting-stripe';

/** Fonctions dont la configuration est vérifiée. */
export type ConfigurableFeatureId =
    | 'shop-email'
    | 'shop-accounting'
    | 'newsletter-send'
    | 'newsletter-broadcast'
    | 'backups'
    | 'production-redeploy'
    | 'worker-cache-purge'
    | 'cdn-cache-purge'
    | 'audience';

export interface FeatureConfiguration {
    id: ConfigurableFeatureId;
    /** Nom de la fonction, en clair. */
    label: string;
    /** Page de l'admin qui s'en sert. */
    href: string;
    /** Ce qui ne marche pas sans elle. */
    effect: string;
    /** Variables manquantes, avec leur nom de repli entre parenthèses ; vide si tout est là. */
    missingVariables: string[];
}

type Env = Record<string, string | undefined>;

/** Une variable, ou plusieurs noms acceptés (le premier est celui à définir). */
type Requirement = string | readonly [string, ...string[]];

function isPresent(env: Env, name: string): boolean {
    return typeof env[name] === 'string' && env[name].trim() !== '';
}

function missing(env: Env, requirements: readonly Requirement[]): string[] {
    return requirements.flatMap((requirement) => {
        const names = typeof requirement === 'string' ? [requirement] : requirement;
        if (names.some((name) => isPresent(env, name))) return [];
        const [preferred, ...fallbacks] = names;
        return [fallbacks.length > 0 ? `${preferred} (ou ${fallbacks.join(', ')})` : preferred];
    });
}

/**
 * Liste les fonctions facultatives et les variables qui leur manquent.
 *
 * @param env - Variables d'environnement (injectables pour les tests).
 * @returns Une entrée par fonction, dans l'ordre d'affichage.
 */
export function collectConfigurationStatus(env: Env = process.env): FeatureConfiguration[] {
    const backupTarget = resolveBackupBucket(env);
    const umami = resolveUmamiConfig(env);
    return [
        {
            id: 'shop-email',
            label: 'Boutique : e-mails et webhook',
            href: '/admin/boutique',
            effect: 'demandes de remise en main propre non reçues, codes non envoyés, ou commandes qui ne passent pas en « Commandé »',
            // POURQUOI : SHOP_EMAIL_FROM manquant, Resend n'écrit qu'à l'adresse du compte (expéditeur de test).
            missingVariables: missing(env, [
                'RESEND_API_KEY',
                'SHOP_NOTIFY_EMAIL',
                'SHOP_EMAIL_FROM',
                'STRIPE_WEBHOOK_SECRET',
            ]),
        },
        {
            id: 'shop-accounting',
            label: 'Boutique : frais Stripe réels',
            href: '/admin/boutique/compta',
            effect: 'frais Stripe estimés, remboursements et virements absents de la compta des ventes réelles',
            missingVariables: resolveAccountingKey('live', env) ? [] : ['STRIPE_ACCOUNTING_KEY'],
        },
        {
            id: 'newsletter-send',
            label: 'Lettre d’information : envoi',
            href: '/admin/newsletter',
            effect: 'aucun e-mail ne part, même de test',
            missingVariables: missing(env, [
                ['NEWSLETTER_RESEND_API_KEY', 'RESEND_API_KEY'],
                ['NEWSLETTER_TEST_EMAIL', 'SHOP_NOTIFY_EMAIL'],
            ]),
        },
        {
            id: 'newsletter-broadcast',
            label: 'Lettre d’information : diffusion aux abonnés',
            href: '/admin/newsletter',
            effect: 'pas de liste des abonnés ni de diffusion (admin distant)',
            missingVariables: missing(env, ['NEWSLETTER_SEGMENT_ID', ['NEWSLETTER_EMAIL_FROM', 'SHOP_EMAIL_FROM']]),
        },
        {
            id: 'backups',
            label: 'Sauvegardes de la base',
            href: '/admin/infra/sauvegardes',
            effect: 'l’état des sauvegardes est invisible',
            missingVariables: 'missingVariables' in backupTarget ? backupTarget.missingVariables : [],
        },
        {
            id: 'production-redeploy',
            label: 'Redéploiement de la production',
            href: '/admin/publication',
            effect: 'pas de bouton « Redéployer »',
            missingVariables: isRedeployConfigured(env) ? [] : ['VERCEL_PRODUCTION_DEPLOY_HOOK'],
        },
        {
            id: 'worker-cache-purge',
            label: 'Purge du cache du worker d’images',
            href: '/admin/infra/cache',
            effect: 'une image remplacée reste servie dans son ancienne version',
            missingVariables: missing(env, ['IMAGE_WORKER_URL', 'IMAGE_WORKER_PURGE_KEY']),
        },
        {
            id: 'cdn-cache-purge',
            label: 'Purge du CDN de R2',
            href: '/admin/infra/cache',
            effect: 'le CDN garde l’ancienne image jusqu’à expiration',
            missingVariables: missing(env, ['CLOUDFLARE_ZONE_ID', 'CLOUDFLARE_API_TOKEN', 'PUBLIC_R2_URL']),
        },
        {
            id: 'audience',
            label: 'Audience (Umami)',
            href: '/admin',
            effect: 'pas de carte Audience sur le tableau de bord',
            missingVariables: 'missingVariables' in umami ? umami.missingVariables : [],
        },
    ];
}
