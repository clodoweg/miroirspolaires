/**
 * @file src/pages/api/shop/restock-alert.ts
 * @description « Me prévenir du retour en stock » : envoie à l'adresse laissée sur la page du livre épuisé un lien de
 * confirmation (double opt-in, `src/lib/shop/restock-confirmation.ts`). L'adresse n'est enregistrée qu'à l'ouverture du
 * lien (`/boutique/alerte-stock`) ; l'auteur prévient ensuite tout le monde depuis `/admin/boutique/alertes`.
 *
 * OPTIONS ET EXEMPLES :
 * - `POST /api/shop/restock-alert`
 *   Body JSON : `{ email: "camille@example.org" }`
 *   Réponse : `{ ok: true }` (201), aussi si l'adresse était déjà inscrite ou plafonnée ; 400 si l'adresse est
 *   invalide ; 503 si l'e-mail de confirmation ne peut pas partir.
 *
 * WARNING: route publique qui envoie des e-mails. Champ piège, plafonds par adresse et par client
 * (`registerSignupAttempt`, empreintes, jamais l'IP en clair) ; la réponse ne dit pas si l'adresse était déjà connue
 * ni si un plafond est atteint. Le lien vient de la configuration (`confirmationSiteUrl`), jamais de l'en-tête `Host`.
 */

import type { APIRoute } from 'astro';
import { isBoutiqueEnabled } from '../../../config/shop';
import { errorResponse, internalErrorResponse, jsonResponse } from '../../../lib/api/http';
import { getNewsletterConfig } from '../../../lib/newsletter/config';
import { hashForRateLimit, registerSignupAttempt, resolveNewsletterDatabase } from '../../../lib/newsletter/store';
import { getShopMode } from '../../../lib/shop/inventory';
import { sendRestockConfirmationEmail } from '../../../lib/shop/pickup-mailer';
import { normalizeAlertEmail } from '../../../lib/shop/restock-alerts';
import { buildRestockConfirmUrl, createRestockConfirmToken } from '../../../lib/shop/restock-confirmation';

export const prerender = false;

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
    const { email: rawEmail, website } = body as Record<string, unknown>;
    // POURQUOI une réponse de succès : un robot qui remplit le champ piège ne doit pas apprendre qu'il est repéré.
    if (typeof website === 'string' && website.trim() !== '') {
        return jsonResponse({ ok: true }, { status: 201 });
    }
    const email = normalizeAlertEmail(rawEmail);
    if (!email) {
        return errorResponse(400, 'Merci d’indiquer une adresse e-mail valide.');
    }
    const config = getNewsletterConfig();
    const database = await resolveNewsletterDatabase();
    if (!config.secret || !database) {
        console.error('[api] restock-alert: secret ou Turso indisponible');
        return errorResponse(503, 'L’inscription est momentanément indisponible.');
    }
    try {
        // POURQUOI le préfixe `restock:` : plafonds séparés de ceux de la lettre d'information, même table.
        const limited = await registerSignupAttempt(
            hashForRateLimit('email', `restock:${email}`),
            hashForRateLimit('client', `restock:${readClientAddress(context)}`),
            new Date(),
            database,
        );
        if (limited) return jsonResponse({ ok: true }, { status: 201 });
        const token = createRestockConfirmToken(email, getShopMode(), config.secret);
        const sent = await sendRestockConfirmationEmail(
            email,
            buildRestockConfirmUrl(config.confirmationSiteUrl, token),
        );
        if (!sent) return errorResponse(503, 'L’e-mail de confirmation n’a pas pu partir. Réessayez plus tard.');
        return jsonResponse({ ok: true }, { status: 201 });
    } catch (error) {
        return internalErrorResponse('restock-alert', error);
    }
};
