/**
 * GET /api/admin/shop/accounting?mode=test|live : commandes, dons, saisies et réglages de la compta (`buildLedger`),
 *   avec les frais, remboursements et virements lus chez Stripe (`stripe`, `stripeStatus`).
 * POST /api/admin/shop/accounting : ajoute une saisie, ou la remplace si `id` est donné (404 si elle n'existe pas).
 *   Body JSON `{ id?, mode, kind: 'expense' | 'sale', date: 'AAAA-MM-JJ', amount (centimes), category?, counterpart?,
 *   paymentMethod?, quantity?, note? }`.
 * DELETE /api/admin/shop/accounting?id=<n>&mode=test|live : supprime une saisie.
 * PUT /api/admin/shop/accounting : enregistre les réglages. Body JSON `{ categories: string[], labelTariffs:
 *   { from: 'AAAA-MM-JJ', amount }[] }`.
 *
 * Admin local et distant (Turso partagé avec la production). `mode` absent : celui du sélecteur de la barre du haut.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import {
    addAccountingEntry,
    deleteAccountingEntry,
    loadAccountingSources,
    saveAccountingSettings,
    updateAccountingEntry,
} from '@/lib/shop/accounting';
import { loadStripeFacts } from '@/lib/shop/accounting-stripe';
import { resolveShopDatabase } from '@/lib/shop/shop-database';
import { parseBoundedInt } from '@/lib/api/http';

export const prerender = false;

const TURSO_MISSING = { error: 'Turso n’est pas configuré sur ce déploiement.' };
/** POURQUOI : les erreurs de validation sont écrites pour l'admin ; les autres (Turso) restent dans les logs. */
const VALIDATION_ERROR = /invalide|inconnu|Indiquez/;

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
    const body: unknown = await request.json().catch(() => null);
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
}

function failure(error: unknown, action: 'Lecture' | 'Enregistrement' | 'Suppression'): Response {
    const message = (error as Error).message;
    if (VALIDATION_ERROR.test(message)) return jsonResponse({ error: message }, 400);
    console.error(`[admin] shop/accounting: ${action} impossible`, error);
    return jsonResponse({ error: `${action} impossible (Turso).` }, 500);
}

export const GET: APIRoute = async ({ locals, url, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = readAdminShopMode(url.searchParams.get('mode'), cookies);
    try {
        const sources = await loadAccountingSources(mode);
        // shortcut: Stripe relu à chaque affichage (une à deux secondes) ; mettre en cache si la page devient lente.
        const stripe = await loadStripeFacts(mode, sources.orders);
        return jsonResponse({
            mode,
            ...sources,
            stripe: stripe.facts,
            stripeStatus: stripe.status,
            stripeTruncated: stripe.truncated ?? false,
        });
    } catch (error) {
        return failure(error, 'Lecture');
    }
};

export const POST: APIRoute = async ({ locals, request, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = await readBody(request);
    if (!body) return jsonResponse({ error: 'Corps JSON invalide.' }, 400);
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    // POURQUOI POST plutôt que PATCH : l'admin distant n'ouvre que GET, POST, PUT et DELETE (`remote-capabilities.ts`).
    const id = body.id === undefined ? null : Number(body.id);
    if (id !== null && (!Number.isSafeInteger(id) || id < 1))
        return jsonResponse({ error: 'Identifiant invalide.' }, 400);
    const mode = readAdminShopMode(body.mode, cookies);
    const input = {
        kind: body.kind,
        date: body.date,
        amount: body.amount,
        category: body.category,
        counterpart: body.counterpart,
        paymentMethod: body.paymentMethod,
        quantity: body.quantity,
        note: body.note,
    };
    try {
        if (id !== null) {
            const entry = await updateAccountingEntry(mode, id, input);
            return entry ? jsonResponse({ entry }) : jsonResponse({ error: 'Saisie introuvable.' }, 404);
        }
        const entry = await addAccountingEntry(mode, input, new Date());
        return jsonResponse({ entry }, 201);
    } catch (error) {
        return failure(error, 'Enregistrement');
    }
};

export const DELETE: APIRoute = async ({ locals, url, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const id = parseBoundedInt(url.searchParams.get('id'), { min: 1, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
    if (!id) return jsonResponse({ error: 'Identifiant invalide.' }, 400);
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    try {
        const deleted = await deleteAccountingEntry(readAdminShopMode(url.searchParams.get('mode'), cookies), id);
        return deleted ? jsonResponse({ deleted: true }) : jsonResponse({ error: 'Saisie introuvable.' }, 404);
    } catch (error) {
        return failure(error, 'Suppression');
    }
};

export const PUT: APIRoute = async ({ locals, request }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = await readBody(request);
    if (!body) return jsonResponse({ error: 'Corps JSON invalide.' }, 400);
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    try {
        const settings = await saveAccountingSettings(
            { categories: body.categories, labelTariffs: body.labelTariffs },
            new Date(),
        );
        return jsonResponse({ settings });
    } catch (error) {
        return failure(error, 'Enregistrement');
    }
};
