// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getShopMode, isStripeConfigured, parseShopMode } from './shop-mode';

afterEach(() => vi.unstubAllEnvs());

describe('mode de la boutique', () => {
    it('lit la clé Stripe du déploiement', () => {
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_example');
        expect(getShopMode()).toBe('live');
        expect(isStripeConfigured()).toBe(true);
        vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_example');
        expect(getShopMode()).toBe('test');
    });

    it('signale une clé absente', () => {
        vi.stubEnv('STRIPE_SECRET_KEY', '');
        expect(isStripeConfigured()).toBe(false);
        expect(getShopMode()).toBe('test');
    });

    it('ne reconnaît que test et live', () => {
        expect(parseShopMode('live')).toBe('live');
        expect(parseShopMode('prod')).toBeNull();
    });
});
