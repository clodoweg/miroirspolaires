/**
 * GET /api/admin/shop/stock?mode=test|live : stock, chiffres, registre des mouvements, réglages de précommande et
 *   nombre de personnes qui attendent le retour en stock.
 * POST /api/admin/shop/stock : ajoute un mouvement saisi à la main.
 *   Body JSON `{ mode, kind: 'restock' | 'gift' | 'return' | 'adjustment', quantity, note?, recipient?, cost? }`.
 *   `cost` (centimes, arrivée de livres seulement) : coût du tirage, enregistré aussi comme dépense « Impression »
 *   de la compta (`addAccountingEntry`), avec le nombre d'exemplaires.
 * PUT /api/admin/shop/stock : enregistre la précommande. Body JSON `{ mode, preorderEnabled, preorderMonth: 'AAAA-MM', preorderLimit }` ; le mois et le maximum
 *   (tirage commandé à l'imprimeur) sont obligatoires pour activer la précommande.
 *
 * Admin local et distant (Turso partagé avec la production). `mode` sépare les paiements de test des ventes réelles ;
 * absent, c'est celui du sélecteur de la barre du haut (`readAdminShopMode`).
 *
 * WARNING: la précommande et le stock décident aussitôt de ce que le site public accepte de vendre.
 */
import type { APIRoute } from 'astro';
import { jsonResponse, requireAdmin } from '@/lib/admin/shared';
import { readAdminShopMode } from '@/lib/admin/shop-mode-preference';
import {
    addStockMovement,
    getPreorderSettings,
    getShopMode,
    getStockSummary,
    MAX_PREORDER_LIMIT,
    normalizeEstimatedMonth,
    parsePreorderLimit,
    listStockMovements,
    savePreorderSettings,
} from '@/lib/shop/inventory';
import { listRestockAlerts } from '@/lib/shop/restock-alerts';
import { resolveShopDatabase } from '@/lib/shop/shop-database';
import { addAccountingEntry } from '@/lib/shop/accounting';
import { toParisDate } from '@/lib/shop/accounting-ledger';

export const prerender = false;

const TURSO_MISSING = { error: 'Turso n’est pas configuré sur ce déploiement.' };

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
    const body: unknown = await request.json().catch(() => null);
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
}

export const GET: APIRoute = async ({ locals, url, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = readAdminShopMode(url.searchParams.get('mode'), cookies);
    try {
        const [summary, movements, preorder, alerts] = await Promise.all([
            getStockSummary(mode),
            listStockMovements(mode, 300),
            getPreorderSettings(mode),
            listRestockAlerts(mode),
        ]);
        return jsonResponse({
            mode,
            environmentMode: getShopMode(),
            summary,
            movements,
            preorder,
            pendingAlerts: alerts.length,
        });
    } catch (error) {
        console.error('[admin] shop/stock: lecture impossible', error);
        return jsonResponse({ error: 'Lecture du stock impossible (Turso).' }, 500);
    }
};

export const POST: APIRoute = async ({ locals, request, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = await readBody(request);
    if (!body) return jsonResponse({ error: 'Corps JSON invalide.' }, 400);
    const hasCost = body.kind === 'restock' && body.cost !== undefined && body.cost !== null && body.cost !== '';
    const cost = Number(body.cost);
    if (hasCost && (!Number.isInteger(cost) || cost <= 0)) {
        return jsonResponse({ error: 'Coût du tirage invalide.' }, 400);
    }
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    const mode = readAdminShopMode(body.mode, cookies);
    const now = new Date();
    let movement;
    try {
        movement = await addStockMovement(
            mode,
            { kind: body.kind, quantity: body.quantity, note: body.note, recipient: body.recipient },
            now,
        );
    } catch (error) {
        const message = (error as Error).message;
        // POURQUOI : les erreurs de validation sont écrites pour l'admin ; les autres (Turso) restent dans les logs.
        if (/invalide|inconnu|Indiquez/.test(message)) return jsonResponse({ error: message }, 400);
        console.error('[admin] shop/stock: enregistrement impossible', error);
        return jsonResponse({ error: 'Enregistrement impossible (Turso).' }, 500);
    }
    if (!hasCost) return jsonResponse({ movement }, 201);
    try {
        const expense = await addAccountingEntry(
            mode,
            {
                kind: 'expense',
                date: toParisDate(now.toISOString()),
                amount: cost,
                category: 'Impression',
                counterpart: 'Imprimeur',
                quantity: movement.quantity,
                note: typeof body.note === 'string' ? body.note : '',
            },
            now,
        );
        return jsonResponse({ movement, expense }, 201);
    } catch (error) {
        // POURQUOI 207 : les livres sont bien entrés en stock ; seul le coût est à ressaisir dans la compta.
        console.error('[admin] shop/stock: coût du tirage non enregistré', error);
        return jsonResponse(
            { movement, error: 'Livres enregistrés, mais pas le coût du tirage : ajoute-le dans Compta.' },
            207,
        );
    }
};

export const PUT: APIRoute = async ({ locals, request, cookies }) => {
    const blocked = requireAdmin(locals);
    if (blocked) return blocked;
    const body = await readBody(request);
    if (!body || typeof body.preorderEnabled !== 'boolean') {
        return jsonResponse({ error: 'Réglages de précommande invalides.' }, 400);
    }
    const rawMonth = body.preorderMonth === '' || body.preorderMonth == null ? null : body.preorderMonth;
    const month = rawMonth === null ? null : normalizeEstimatedMonth(rawMonth);
    if (rawMonth !== null && !month) {
        return jsonResponse({ error: 'Mois de livraison estimé invalide.' }, 400);
    }
    if (body.preorderEnabled && month === null) {
        return jsonResponse({ error: 'Indiquez un mois de livraison estimé pour activer la précommande.' }, 400);
    }
    const rawLimit = body.preorderLimit === '' || body.preorderLimit == null ? null : body.preorderLimit;
    const limit = rawLimit === null ? null : parsePreorderLimit(rawLimit);
    if (rawLimit !== null && limit === null) {
        return jsonResponse(
            { error: `Le maximum de précommandes doit être un entier entre 0 et ${MAX_PREORDER_LIMIT}.` },
            400,
        );
    }
    if (body.preorderEnabled && limit === null) {
        return jsonResponse({ error: 'Indiquez un maximum de précommandes pour activer la précommande.' }, 400);
    }
    if (!(await resolveShopDatabase())) return jsonResponse(TURSO_MISSING, 503);
    try {
        const preorder = await savePreorderSettings(
            readAdminShopMode(body.mode, cookies),
            { enabled: body.preorderEnabled, estimatedMonth: month, limit },
            new Date(),
        );
        return jsonResponse({ preorder });
    } catch (error) {
        console.error('[admin] shop/stock: précommande impossible', error);
        return jsonResponse({ error: 'Enregistrement impossible (Turso).' }, 500);
    }
};
