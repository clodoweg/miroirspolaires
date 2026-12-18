/**
 * Tests de l'état de configuration : variables manquantes par fonction, noms de repli, jamais de valeur.
 */
import { describe, expect, it } from 'vitest';
import { collectConfigurationStatus } from './configuration-status';

const COMPLETE_ENV = {
    RESEND_API_KEY: 're_shop',
    SHOP_NOTIFY_EMAIL: 'boutique@example.org',
    SHOP_EMAIL_FROM: 'livre@example.org',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    STRIPE_ACCOUNTING_KEY: 'rk_live_lecture',
    NEWSLETTER_RESEND_API_KEY: 're_full',
    NEWSLETTER_TEST_EMAIL: 'test@example.org',
    NEWSLETTER_SEGMENT_ID: 'segment',
    NEWSLETTER_EMAIL_FROM: 'lettre@example.org',
    R2_ACCOUNT_ID: 'account',
    R2_BUCKET_NAME: 'images',
    R2_BACKUP_BUCKET_NAME: 'bucket-des-sauvegardes',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
    VERCEL_PRODUCTION_DEPLOY_HOOK: 'https://api.vercel.com/v1/integrations/deploy/prj/abc',
    IMAGE_WORKER_URL: 'https://worker.example.org',
    IMAGE_WORKER_PURGE_KEY: 'purge',
    CLOUDFLARE_ZONE_ID: 'zone',
    CLOUDFLARE_API_TOKEN: 'token',
    PUBLIC_R2_URL: 'https://images.example.org',
    UMAMI_API_KEY: 'umami_cle',
    PUBLIC_UMAMI_SCRIPT_URL: 'https://stats.example.org/script.js',
    PUBLIC_UMAMI_WEBSITE_ID: 'site',
};

function missingById(env: Record<string, string | undefined>) {
    return Object.fromEntries(collectConfigurationStatus(env).map((feature) => [feature.id, feature.missingVariables]));
}

describe('collectConfigurationStatus', () => {
    it('ne signale rien quand tout est défini', () => {
        expect(Object.values(missingById(COMPLETE_ENV)).flat()).toEqual([]);
    });

    it('nomme chaque variable absente, avec ses noms de repli', () => {
        const missing = missingById({});
        expect(missing['newsletter-send']).toEqual([
            'NEWSLETTER_RESEND_API_KEY (ou RESEND_API_KEY)',
            'NEWSLETTER_TEST_EMAIL (ou SHOP_NOTIFY_EMAIL)',
        ]);
        expect(missing['newsletter-broadcast']).toEqual([
            'NEWSLETTER_SEGMENT_ID',
            'NEWSLETTER_EMAIL_FROM (ou SHOP_EMAIL_FROM)',
        ]);
        expect(missing['backups']).toContain('R2_BACKUP_BUCKET_NAME');
        expect(missing['audience']).toEqual([
            'UMAMI_API_KEY',
            'UMAMI_API_URL (ou PUBLIC_UMAMI_SCRIPT_URL)',
            'UMAMI_WEBSITE_ID (ou PUBLIC_UMAMI_WEBSITE_ID)',
        ]);
        expect(missing['production-redeploy']).toEqual(['VERCEL_PRODUCTION_DEPLOY_HOOK']);
        expect(missing['shop-email']).toEqual([
            'RESEND_API_KEY',
            'SHOP_NOTIFY_EMAIL',
            'SHOP_EMAIL_FROM',
            'STRIPE_WEBHOOK_SECRET',
        ]);
        expect(missing['shop-accounting']).toEqual(['STRIPE_ACCOUNTING_KEY']);
        expect(missingById({ ...COMPLETE_ENV, STRIPE_ACCOUNTING_KEY: 'rk_test_lecture' })['shop-accounting']).toEqual([
            'STRIPE_ACCOUNTING_KEY',
        ]);
        expect(missing['worker-cache-purge']).toEqual(['IMAGE_WORKER_URL', 'IMAGE_WORKER_PURGE_KEY']);
        expect(missing['cdn-cache-purge']).toEqual(['CLOUDFLARE_ZONE_ID', 'CLOUDFLARE_API_TOKEN', 'PUBLIC_R2_URL']);
    });

    it('accepte les noms de repli et ignore les valeurs vides', () => {
        const missing = missingById({
            ...COMPLETE_ENV,
            NEWSLETTER_RESEND_API_KEY: '  ',
            RESEND_API_KEY: 're_send',
            NEWSLETTER_TEST_EMAIL: undefined,
            SHOP_NOTIFY_EMAIL: 'boutique@example.org',
        });
        expect(missing['newsletter-send']).toEqual([]);
    });

    it('refuse un hook qui n’est pas un deploy hook Vercel', () => {
        const missing = missingById({ ...COMPLETE_ENV, VERCEL_PRODUCTION_DEPLOY_HOOK: 'https://example.org/hook' });
        expect(missing['production-redeploy']).toEqual(['VERCEL_PRODUCTION_DEPLOY_HOOK']);
    });

    it('ne renvoie jamais la valeur d’une variable', () => {
        const serialized = JSON.stringify(
            collectConfigurationStatus({ ...COMPLETE_ENV, RESEND_API_KEY: 'valeur-secrete' }),
        );
        for (const value of [...Object.values(COMPLETE_ENV), 'valeur-secrete']) {
            expect(serialized).not.toContain(`"${value}"`);
        }
    });
});
