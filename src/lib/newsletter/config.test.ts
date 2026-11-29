import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNewsletterConfig, NEWSLETTER_SECRET_MIN_LENGTH } from './config';

describe('getNewsletterConfig', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('lit les variables et leurs replis', () => {
        vi.stubEnv('RESEND_API_KEY', ' re_key ');
        vi.stubEnv('NEWSLETTER_SEGMENT_ID', 'seg-1');
        vi.stubEnv('NEWSLETTER_SECRET', 'x'.repeat(NEWSLETTER_SECRET_MIN_LENGTH));
        vi.stubEnv('NEWSLETTER_EMAIL_FROM', '');
        vi.stubEnv('SHOP_EMAIL_FROM', 'Boutique <b@mp.fr>');
        vi.stubEnv('NEWSLETTER_TEST_EMAIL', '');
        vi.stubEnv('SHOP_NOTIFY_EMAIL', 'auteur@example.org');
        expect(getNewsletterConfig()).toMatchObject({
            apiKey: 're_key',
            segmentId: 'seg-1',
            from: 'Boutique <b@mp.fr>',
            hasCustomSender: true,
            testRecipient: 'auteur@example.org',
        });
    });

    it('ignore un secret trop court et prend l’expéditeur de test de Resend par défaut', () => {
        vi.stubEnv('NEWSLETTER_SECRET', 'court');
        vi.stubEnv('NEWSLETTER_EMAIL_FROM', '');
        vi.stubEnv('SHOP_EMAIL_FROM', '');
        const config = getNewsletterConfig();
        expect(config.secret).toBeNull();
        expect(config.hasCustomSender).toBe(false);
        expect(config.from).toContain('onboarding@resend.dev');
    });
});
