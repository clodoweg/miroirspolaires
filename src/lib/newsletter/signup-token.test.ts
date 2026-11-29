// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
    createSignupToken,
    MAX_EMAIL_LENGTH,
    normalizeSubscriberEmail,
    SIGNUP_TOKEN_VALIDITY_MS,
    verifySignupToken,
} from './signup-token';

const SECRET = 's'.repeat(40);
const NOW = Date.parse('2026-11-29T10:00:00Z');

describe('normalizeSubscriberEmail', () => {
    it('met en minuscules et retire les espaces', () => {
        expect(normalizeSubscriberEmail('  Camille@Example.ORG ')).toBe('camille@example.org');
    });

    it.each([[''], ['camille'], ['camille@example'], ['a b@example.org'], ['<x>@example.org'], [42], [null]])(
        'refuse %s',
        (value) => {
            expect(normalizeSubscriberEmail(value)).toBeNull();
        },
    );

    it('refuse une adresse trop longue', () => {
        expect(normalizeSubscriberEmail(`${'a'.repeat(MAX_EMAIL_LENGTH)}@example.org`)).toBeNull();
    });
});

describe('createSignupToken / verifySignupToken', () => {
    it('retrouve l’adresse d’un jeton valide', () => {
        const token = createSignupToken('camille@example.org', SECRET, NOW);
        expect(verifySignupToken(token, SECRET, NOW + 1000)).toBe('camille@example.org');
    });

    it('refuse un jeton expiré', () => {
        const token = createSignupToken('camille@example.org', SECRET, NOW);
        expect(verifySignupToken(token, SECRET, NOW + SIGNUP_TOKEN_VALIDITY_MS + 1)).toBeNull();
    });

    it('refuse un jeton signé avec un autre secret ou modifié', () => {
        const token = createSignupToken('camille@example.org', SECRET, NOW);
        expect(verifySignupToken(token, 'autre'.repeat(10), NOW)).toBeNull();
        const [, signature] = token.split('.');
        const forged = `${Buffer.from(JSON.stringify({ e: 'pirate@example.org', x: NOW + 1e9 })).toString('base64url')}.${signature}`;
        expect(verifySignupToken(forged, SECRET, NOW)).toBeNull();
    });

    it.each([[undefined], [''], ['abc'], ['a.b.c'], ['x'.repeat(2000)]])('refuse le jeton %s', (token) => {
        expect(verifySignupToken(token, SECRET, NOW)).toBeNull();
    });

    it('refuse une charge utile illisible même bien signée', async () => {
        const { createHmac } = await import('node:crypto');
        const payload = Buffer.from('pas du json').toString('base64url');
        const signature = createHmac('sha256', SECRET).update(`newsletter-confirm:${payload}`).digest('base64url');
        expect(verifySignupToken(`${payload}.${signature}`, SECRET, NOW)).toBeNull();
    });
});
