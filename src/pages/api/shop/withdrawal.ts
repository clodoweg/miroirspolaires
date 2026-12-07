/**
 * @file src/pages/api/shop/withdrawal.ts
 * @description Fonction de rétractation en ligne (directive (UE) 2023/2673) : reçoit la déclaration envoyée depuis
 * `/boutique/retractation`, l'enregistre dans Turso (`src/lib/shop/withdrawals.ts`), la rattache à la commande de la
 * même adresse quand elle existe, envoie à l'acheteur un accusé de réception daté et prévient l'auteur
 * (`src/lib/shop/pickup-mailer.ts`).
 *
 * OPTIONS ET EXEMPLES :
 * - `POST /api/shop/withdrawal`
 *   Body JSON : `{ name: "Camille", email: "camille@example.org", orderDate: "2026-12-01", reason: "" }`
 *   (`orderDate` et `reason` facultatifs).
 *   Réponse : `{ ok: true, reference: "RT-1A2B3C4D", receivedAt: "2026-12-07T10:24:00.000Z",
 *   acknowledgementSent: true }` (201), 400 si un champ est invalide, 429 au-delà des plafonds, 503 sans Turso.
 *
 * WARNING: route publique. Le champ piège `website` et les plafonds (`WITHDRAWAL_LIMITS`) limitent le spam ;
 * l'adresse IP n'est jamais stockée, seulement son empreinte. La réponse est la même qu'une commande soit retrouvée
 * ou non : elle ne doit pas révéler si une adresse a commandé.
 */

import type { APIRoute } from 'astro';
import { isBoutiqueEnabled } from '../../../config/shop';
import { errorResponse, internalErrorResponse, jsonResponse } from '../../../lib/api/http';
import { validateWithdrawalInput } from '../../../lib/shop/checkout-validation';
import { getShopMode } from '../../../lib/shop/inventory';
import { resolveTestSiteUrl } from '../../../lib/shop/pickup-codes';
import { notifyAuthorOfWithdrawal, sendWithdrawalAcknowledgement } from '../../../lib/shop/pickup-mailer';
import { createWithdrawal, isWithdrawalRateLimited, resolveWithdrawalDatabase } from '../../../lib/shop/withdrawals';

export const prerender = false;

const FALLBACK_SITE_URL = 'https://www.miroirspolaires.fr';

async function hashClient(address: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`withdrawal:${address}`));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readClientAddress(context: Parameters<APIRoute>[0]): string {
    try {
        return context.clientAddress || 'inconnu';
    } catch {
        // POURQUOI : Astro lève si l'adaptateur ne fournit pas l'adresse (tests, certains environnements).
        return context.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'inconnu';
    }
}

export const POST: APIRoute = async (context) => {
    if (!isBoutiqueEnabled()) {
        return errorResponse(403, 'La boutique est actuellement désactivée.');
    }

    const body: unknown = await context.request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
        return errorResponse(400, 'Corps de requête JSON manquant ou invalide.');
    }
    // POURQUOI une réponse de succès : un robot qui remplit le champ piège ne doit pas apprendre qu'il est repéré.
    const honeypot = (body as Record<string, unknown>).website;
    if (typeof honeypot === 'string' && honeypot.trim() !== '') {
        return jsonResponse(
            { ok: true, reference: null, receivedAt: new Date().toISOString(), acknowledgementSent: false },
            { status: 201 },
        );
    }

    const now = new Date();
    const input = validateWithdrawalInput(body, now);
    if (!input) {
        return errorResponse(
            400,
            'Merci d’indiquer votre nom et une adresse e-mail valide (date de commande au format jour/mois/année, motif de 1 000 caractères au plus).',
        );
    }

    if (!(await resolveWithdrawalDatabase())) {
        console.error('[api] withdrawal: Turso indisponible');
        return errorResponse(
            503,
            'Le formulaire est momentanément indisponible. Envoyez votre rétractation par e-mail à boutique@miroirspolaires.fr.',
        );
    }

    try {
        const clientHash = await hashClient(readClientAddress(context));
        if (await isWithdrawalRateLimited(input.email, clientHash, now)) {
            return errorResponse(429, 'Vous avez déjà envoyé plusieurs demandes. Réessayez plus tard.');
        }
        // POURQUOI le mode de la clé Stripe : une demande faite sur la Preview vise une commande de test.
        const withdrawal = await createWithdrawal({ ...input, clientHash, mode: getShopMode() }, now);
        const siteUrl =
            resolveTestSiteUrl(context.request.url, import.meta.env.DEV, process.env.VERCEL_ENV) ??
            (import.meta.env.SITE || FALLBACK_SITE_URL);
        // POURQUOI sans échec : la demande est enregistrée (et datée) même si un e-mail ne part pas ; la page affiche
        // alors la référence et invite à la conserver.
        const [acknowledgementSent] = await Promise.all([
            sendWithdrawalAcknowledgement(withdrawal, siteUrl),
            notifyAuthorOfWithdrawal(withdrawal),
        ]);
        return jsonResponse(
            { ok: true, reference: withdrawal.reference, receivedAt: withdrawal.createdAt, acknowledgementSent },
            { status: 201 },
        );
    } catch (error) {
        return internalErrorResponse('withdrawal', error);
    }
};
