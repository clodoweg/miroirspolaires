import { afterEach, describe, expect, it } from 'vitest';
import {
    ADMIN_SHOP_MODE_COOKIE,
    readAdminShopMode,
    resolveAdminShopMode,
    saveAdminShopModeChoice,
    serializeAdminShopModeCookie,
} from './shop-mode-preference';

function cookieJar(values: Record<string, string>) {
    return { get: (name: string) => (name in values ? { value: values[name] } : undefined) };
}

describe('resolveAdminShopMode', () => {
    it('reprend le choix enregistré', () => {
        expect(resolveAdminShopMode('test')).toBe('test');
        expect(resolveAdminShopMode('live')).toBe('live');
    });

    it('affiche les ventes réelles sans choix ou pour une valeur inconnue', () => {
        expect(resolveAdminShopMode(undefined)).toBe('live');
        expect(resolveAdminShopMode(null)).toBe('live');
        expect(resolveAdminShopMode('TEST')).toBe('live');
    });
});

describe('readAdminShopMode', () => {
    it('préfère le mode précisé par la requête', () => {
        expect(readAdminShopMode('live', cookieJar({ [ADMIN_SHOP_MODE_COOKIE]: 'test' }))).toBe('live');
    });

    it('se rabat sur le cookie, puis sur les ventes réelles', () => {
        expect(readAdminShopMode('autre', cookieJar({ [ADMIN_SHOP_MODE_COOKIE]: 'test' }))).toBe('test');
        expect(readAdminShopMode(undefined, cookieJar({}))).toBe('live');
    });
});

describe('cookie du sélecteur', () => {
    afterEach(() => {
        document.cookie = `${ADMIN_SHOP_MODE_COOKIE}=; Path=/; Max-Age=0`;
    });

    it('se garde un an pour tout le site, Secure en HTTPS seulement', () => {
        expect(serializeAdminShopModeCookie('test', true)).toBe(
            'admin-shop-mode=test; Path=/; Max-Age=31536000; SameSite=Lax; Secure',
        );
        expect(serializeAdminShopModeCookie('live', false)).not.toContain('Secure');
    });

    it('enregistre le choix dans le navigateur', () => {
        saveAdminShopModeChoice('test');
        expect(document.cookie).toContain('admin-shop-mode=test');
    });
});
