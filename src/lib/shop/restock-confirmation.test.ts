import { describe, expect, it } from 'vitest';
import {
    RESTOCK_CONFIRM_VALIDITY_MS,
    buildRestockConfirmUrl,
    createRestockConfirmToken,
    verifyRestockConfirmToken,
} from './restock-confirmation';
import { createSignupToken } from '../newsletter/signup-token';

const SECRET = 's'.repeat(40);
const NOW = Date.parse('2026-12-02T10:00:00Z');

describe('jetons de confirmation des alertes de retour en stock', () => {
    it('restitue l’adresse et le jeu de données', () => {
        const token = createRestockConfirmToken('a@b.fr', 'live', SECRET, NOW);
        expect(verifyRestockConfirmToken(token, SECRET, NOW + 1000)).toEqual({ email: 'a@b.fr', mode: 'live' });
    });

    it('refuse un jeton expiré, falsifié ou signé avec un autre secret', () => {
        const token = createRestockConfirmToken('a@b.fr', 'test', SECRET, NOW);
        expect(verifyRestockConfirmToken(token, SECRET, NOW + RESTOCK_CONFIRM_VALIDITY_MS + 1)).toBeNull();
        expect(verifyRestockConfirmToken(token, 'autre'.repeat(10), NOW)).toBeNull();
        const [, signature] = token.split('.');
        const forged = Buffer.from(JSON.stringify({ e: 'x@y.fr', m: 'live', x: NOW + 1e9 })).toString('base64url');
        expect(verifyRestockConfirmToken(`${forged}.${signature}`, SECRET, NOW)).toBeNull();
    });

    it('n’accepte pas un jeton d’inscription à la lettre d’information', () => {
        expect(verifyRestockConfirmToken(createSignupToken('a@b.fr', SECRET, NOW), SECRET, NOW)).toBeNull();
    });

    it.each([[42], [''], ['a.b.c'], ['x'.repeat(2000)], ['pas-de-point']])('refuse %o', (token) => {
        expect(verifyRestockConfirmToken(token, SECRET, NOW)).toBeNull();
    });

    it('refuse un contenu signé mais invalide (mode inconnu, adresse invalide, JSON cassé)', async () => {
        const { createHmac } = await import('node:crypto');
        const signed = (payload: string) =>
            `${payload}.${createHmac('sha256', SECRET).update(`restock-confirm:${payload}`).digest('base64url')}`;
        const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
        expect(
            verifyRestockConfirmToken(signed(encode({ e: 'a@b.fr', m: 'prod', x: NOW + 1 })), SECRET, NOW),
        ).toBeNull();
        expect(verifyRestockConfirmToken(signed(encode({ e: 'faux', m: 'live', x: NOW + 1 })), SECRET, NOW)).toBeNull();
        expect(verifyRestockConfirmToken(signed(Buffer.from('{').toString('base64url')), SECRET, NOW)).toBeNull();
    });

    it('construit le lien sur l’origine configurée', () => {
        expect(buildRestockConfirmUrl('https://dev.miroirspolaires.fr/', 'a.b+c')).toBe(
            'https://dev.miroirspolaires.fr/boutique/alerte-stock?token=a.b%2Bc',
        );
    });
});
