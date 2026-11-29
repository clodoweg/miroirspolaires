/**
 * @file src/pages/api/shop/restock-alert.ts
 * @description « Me prévenir du retour en stock » : enregistre l'e-mail laissé sur la page du livre épuisé
 * (`src/lib/shop/restock-alerts.ts`). L'auteur prévient tout le monde depuis `/admin/boutique/alertes`.
 *
 * OPTIONS ET EXEMPLES :
 * - `POST /api/shop/restock-alert`
 *   Body JSON : `{ email: "camille@example.org" }`
 *   Réponse : `{ ok: true }` (201), aussi si l'adresse était déjà inscrite ; 400 si l'adresse est invalide ;
 *   429 au-delà de `RESTOCK_ALERTS_PER_CLIENT_PER_HOUR` inscriptions par client et par heure.
 *
 * WARNING: route publique. Champ piège `website`, plafond par client (empreinte de l'IP, jamais l'IP) ; la réponse ne
 * dit pas si l'adresse était déjà inscrite.
 */

import type { APIRoute } from 'astro';
import { isBoutiqueEnabled } from '../../../config/shop';
import { errorResponse, internalErrorResponse, jsonResponse } from '../../../lib/api/http';
import { getShopMode } from '../../../lib/shop/inventory';
import { addRestockAlert, normalizeAlertEmail } from '../../../lib/shop/restock-alerts';
import { resolveShopDatabase } from '../../../lib/shop/shop-database';

export const prerender = false;

async function hashClient(address: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`restock:${address}`));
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
    const { email: rawEmail, website } = body as Record<string, unknown>;
    // POURQUOI une réponse de succès : un robot qui remplit le champ piège ne doit pas apprendre qu'il est repéré.
    if (typeof website === 'string' && website.trim() !== '') {
        return jsonResponse({ ok: true }, { status: 201 });
    }
    const email = normalizeAlertEmail(rawEmail);
    if (!email) {
        return errorResponse(400, 'Merci d’indiquer une adresse e-mail valide.');
    }
    if (!(await resolveShopDatabase())) {
        console.error('[api] restock-alert: Turso indisponible');
        return errorResponse(503, 'L’inscription est momentanément indisponible.');
    }
    try {
        const clientHash = await hashClient(readClientAddress(context));
        const result = await addRestockAlert(getShopMode(), email, clientHash, new Date());
        if (result === 'rate_limited') {
            return errorResponse(429, 'Trop d’inscriptions depuis cet appareil. Réessayez plus tard.');
        }
        return jsonResponse({ ok: true }, { status: 201 });
    } catch (error) {
        return internalErrorResponse('restock-alert', error);
    }
};
