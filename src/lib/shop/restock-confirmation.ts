/**
 * Confirmation des alertes « Me prévenir du retour en stock » (double opt-in).
 *
 * Responsabilité : signer l'adresse, le jeu de données (`test` / `live`) et une date d'expiration dans le lien
 * envoyé par e-mail (HMAC-SHA256), puis vérifier le jeton à l'ouverture de `/boutique/alerte-stock`. Rien n'est
 * enregistré avant la confirmation : une adresse tierce saisie sur la page du livre ne reçoit qu'un seul e-mail,
 * celui qui demande de confirmer.
 *
 * POURQUOI le secret de la lettre d'information : `NEWSLETTER_SECRET` existe déjà en production et sur la Preview de
 * `dev`. Un préfixe d'usage distinct (`restock-confirm`) empêche qu'un jeton d'un parcours serve dans l'autre.
 *
 * WARNING: sécurité. Le jeton est la seule preuve que la personne contrôle la boîte : comparaison en temps constant,
 * durée bornée, adresse revalidée après décodage.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ShopMode } from './inventory';
import { normalizeAlertEmail } from './restock-alerts';

/** Page ouverte depuis le lien de l'e-mail de confirmation. */
export const RESTOCK_CONFIRM_PATH = '/boutique/alerte-stock';
/** Durée de validité d'un lien de confirmation. */
export const RESTOCK_CONFIRM_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PURPOSE = 'restock-confirm';
const MAX_TOKEN_LENGTH = 1024;

function sign(payload: string, secret: string): string {
    return createHmac('sha256', secret).update(`${TOKEN_PURPOSE}:${payload}`).digest('base64url');
}

/**
 * Crée le jeton d'un lien de confirmation.
 *
 * @param email - Adresse normalisée (`normalizeAlertEmail`).
 * @param mode - Jeu de données de la demande.
 * @param secret - `NEWSLETTER_SECRET`.
 * @param now - Instant de création (ms).
 * @returns Le jeton, sûr dans une URL.
 */
export function createRestockConfirmToken(email: string, mode: ShopMode, secret: string, now = Date.now()): string {
    const payload = Buffer.from(
        JSON.stringify({ e: email, m: mode, x: now + RESTOCK_CONFIRM_VALIDITY_MS }),
        'utf8',
    ).toString('base64url');
    return `${payload}.${sign(payload, secret)}`;
}

/**
 * Vérifie un jeton de confirmation.
 *
 * @param token - Jeton lu dans l'URL.
 * @param secret - `NEWSLETTER_SECRET`.
 * @param now - Instant de vérification (ms).
 * @returns L'adresse et le jeu de données, ou `null` si le jeton est invalide, falsifié ou expiré.
 */
export function verifyRestockConfirmToken(
    token: unknown,
    secret: string,
    now = Date.now(),
): { email: string; mode: ShopMode } | null {
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;
    const expected = Buffer.from(sign(payload, secret));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
            e?: unknown;
            m?: unknown;
            x?: unknown;
        };
        if (typeof data.x !== 'number' || data.x < now) return null;
        if (data.m !== 'test' && data.m !== 'live') return null;
        const email = normalizeAlertEmail(data.e);
        return email ? { email, mode: data.m } : null;
    } catch {
        return null;
    }
}

/**
 * Lien de confirmation à mettre dans l'e-mail.
 *
 * @param siteUrl - Origine du site qui a reçu la demande, lue dans la configuration (jamais dans l'en-tête `Host`).
 * @param token - Jeton (`createRestockConfirmToken`).
 * @returns L'URL complète.
 */
export function buildRestockConfirmUrl(siteUrl: string, token: string): string {
    return `${siteUrl.replace(/\/+$/, '')}${RESTOCK_CONFIRM_PATH}?token=${encodeURIComponent(token)}`;
}
