/**
 * Jetons des liens de confirmation d'inscription (double opt-in).
 *
 * Responsabilité : signer l'adresse e-mail et une date d'expiration (HMAC-SHA256), puis vérifier un jeton reçu.
 * Rien n'est stocké avant la confirmation : l'adresse n'entre dans Resend qu'une fois le lien ouvert.
 *
 * WARNING: sécurité. Le jeton est la seule preuve que la personne contrôle la boîte : comparaison en temps
 * constant (`timingSafeEqual`), secret d'au moins `NEWSLETTER_SECRET_MIN_LENGTH` caractères, durée bornée.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Durée de validité d'un lien de confirmation. */
export const SIGNUP_TOKEN_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PURPOSE = 'newsletter-confirm';
/** Longueur maximale d'une adresse e-mail (RFC 5321). */
export const MAX_EMAIL_LENGTH = 254;
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

/**
 * Normalise et valide une adresse e-mail saisie dans le formulaire.
 *
 * @param value - Saisie brute.
 * @returns L'adresse en minuscules, ou `null` si elle est invalide.
 */
export function normalizeSubscriberEmail(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const email = value.trim().toLowerCase();
    if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return null;
    return EMAIL_PATTERN.test(email) ? email : null;
}

function sign(payload: string, secret: string): string {
    return createHmac('sha256', secret).update(`${TOKEN_PURPOSE}:${payload}`).digest('base64url');
}

/**
 * Crée le jeton d'un lien de confirmation.
 *
 * @param email - Adresse normalisée (`normalizeSubscriberEmail`).
 * @param secret - `NEWSLETTER_SECRET`.
 * @param now - Instant de création (ms).
 * @returns Le jeton, sûr dans une URL.
 */
export function createSignupToken(email: string, secret: string, now: number = Date.now()): string {
    const payload = Buffer.from(JSON.stringify({ e: email, x: now + SIGNUP_TOKEN_VALIDITY_MS })).toString('base64url');
    return `${payload}.${sign(payload, secret)}`;
}

/**
 * Vérifie un jeton de confirmation.
 *
 * @param token - Jeton reçu dans l'URL ou le formulaire.
 * @param secret - `NEWSLETTER_SECRET`.
 * @param now - Instant de vérification (ms).
 * @returns L'adresse confirmée, ou `null` si le jeton est invalide, falsifié ou expiré.
 */
export function verifySignupToken(token: unknown, secret: string, now: number = Date.now()): string | null {
    if (typeof token !== 'string' || token.length > 1024) return null;
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(sign(payload, secret));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { e?: unknown; x?: unknown };
        if (typeof data.x !== 'number' || data.x < now) return null;
        return normalizeSubscriberEmail(data.e);
    } catch {
        return null;
    }
}
