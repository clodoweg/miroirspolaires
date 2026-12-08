/**
 * Résumé de l'état de la mise en production pour la barre du haut de l'admin distant.
 *
 * Responsabilité : traduire `ReleaseStatus` (`/api/admin/release`) en une pastille courte (ton, libellé, détail),
 * et garder la dernière réponse quelques instants en `sessionStorage`.
 *
 * POURQUOI un cache : la pastille est sur chaque page ; sans lui, chaque navigation relancerait trois appels à
 * l'API GitHub (comparaison des branches, PR, checks).
 */
import type { ReleaseStatus } from './github/release';
import { pluralize } from './formats';

export type ProductionTone = 'success' | 'pending' | 'warning' | 'danger';

export interface ProductionSummary {
    tone: ProductionTone;
    label: string;
    detail: string;
}

/**
 * Résume l'écart entre la branche de contenu et la production.
 *
 * @param status - Réponse de `/api/admin/release`.
 * @returns Ton, libellé court et phrase de détail (infobulle, lecteur d'écran).
 */
export function summarizeProductionStatus(
    status: Pick<ReleaseStatus, 'ahead' | 'pullRequest' | 'contentBranch' | 'productionBranch'>,
): ProductionSummary {
    const { ahead, pullRequest, contentBranch, productionBranch } = status;
    if (ahead === 0) {
        return {
            tone: 'success',
            label: 'Production à jour',
            detail: `${productionBranch} contient tout ${contentBranch}.`,
        };
    }
    const pending = pluralize(ahead, 'commit');
    const base = `${pending} de ${contentBranch} à publier`;
    if (!pullRequest) {
        return { tone: 'pending', label: `${ahead} à publier`, detail: `${base}, aucune PR ouverte.` };
    }
    if (pullRequest.checks === 'failure') {
        return {
            tone: 'danger',
            label: 'CI en échec',
            detail: `${base} : la CI de la PR #${pullRequest.number} échoue.`,
        };
    }
    if (pullRequest.checks === 'success' && pullRequest.mergeable !== false) {
        return {
            tone: 'warning',
            label: `${ahead} prêts`,
            detail: `${base} : PR #${pullRequest.number} prête à fusionner.`,
        };
    }
    if (pullRequest.mergeable === false) {
        return {
            tone: 'danger',
            label: 'PR en conflit',
            detail: `${base} : la PR #${pullRequest.number} est en conflit.`,
        };
    }
    return {
        tone: 'pending',
        label: `${ahead} à publier`,
        detail: `${base} : CI de la PR #${pullRequest.number} en cours.`,
    };
}

interface CachedValue<T> {
    savedAt: number;
    value: T;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function sessionStorageOrNull(): StorageLike | null {
    try {
        return typeof window === 'undefined' ? null : window.sessionStorage;
    } catch {
        return null;
    }
}

/**
 * Lit une valeur mise en cache si elle est assez récente.
 *
 * @param key - Clé de stockage.
 * @param maxAgeMs - Âge maximal accepté.
 * @param options.now - Instant courant en ms (tests).
 * @param options.storage - Stockage (`sessionStorage` par défaut).
 * @returns La valeur, ou `null` si absente, périmée ou illisible.
 */
export function readFreshCache<T>(
    key: string,
    maxAgeMs: number,
    { now = Date.now(), storage = sessionStorageOrNull() }: { now?: number; storage?: StorageLike | null } = {},
): T | null {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    try {
        const cached = JSON.parse(raw) as CachedValue<T>;
        if (typeof cached.savedAt !== 'number' || now - cached.savedAt > maxAgeMs) return null;
        return cached.value;
    } catch {
        return null;
    }
}

/**
 * Met une valeur en cache avec son heure d'enregistrement.
 *
 * @param key - Clé de stockage.
 * @param value - Valeur sérialisable en JSON.
 * @param options.now - Instant courant en ms (tests).
 * @param options.storage - Stockage (`sessionStorage` par défaut).
 */
export function writeCache<T>(
    key: string,
    value: T,
    { now = Date.now(), storage = sessionStorageOrNull() }: { now?: number; storage?: StorageLike | null } = {},
): void {
    try {
        storage?.setItem(key, JSON.stringify({ savedAt: now, value } satisfies CachedValue<T>));
    } catch {
        // POURQUOI : le cache n'est qu'une économie d'appels ; son échec ne change rien à l'affichage.
    }
}

export const PRODUCTION_STATUS_CACHE_KEY = 'admin-production-status';
/** Événement `window` publié quand une page relit l'état de la production ; `detail` porte le nouvel état. */
export const PRODUCTION_STATUS_EVENT = 'admin-production-status';

/**
 * Partage un état de production fraîchement lu avec la pastille de la barre du haut.
 *
 * POURQUOI : la page de mise en production relit l'état après chaque action ; la pastille se met à jour sans
 * rappeler l'API GitHub.
 *
 * @param status - Réponse de `/api/admin/release`.
 */
export function publishProductionStatus(status: ReleaseStatus): void {
    writeCache(PRODUCTION_STATUS_CACHE_KEY, status);
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<ReleaseStatus>(PRODUCTION_STATUS_EVENT, { detail: status }));
    }
}
