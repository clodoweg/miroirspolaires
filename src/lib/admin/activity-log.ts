/**
 * Journal d'activité du navigateur pour le centre d'activité de l'admin.
 *
 * Responsabilité : garder dans `localStorage` les dernières notifications (scripts lancés en local, jobs distants
 * terminés, erreurs affichées en toast), les marquer lues et prévenir les autres îlots React de la page.
 *
 * POURQUOI côté navigateur : chaque page Astro monte ses îlots séparément et les scripts locaux ne sont
 * enregistrés nulle part côté serveur. Un événement `window` relie les îlots d'une page, l'événement `storage`
 * les autres onglets.
 */

export type ActivityTone = 'running' | 'success' | 'error' | 'info';

export interface ActivityEntry {
    id: string;
    tone: ActivityTone;
    title: string;
    detail?: string;
    /** Page où suivre ou relancer l'action. */
    href?: string;
    /** Script concerné : le centre d'activité en affiche le libellé. */
    scriptId?: string;
    /** Date de création (ISO). */
    at: string;
    /** Dernière mise à jour (ISO), absente tant que l'entrée n'a pas changé. */
    updatedAt?: string;
    read: boolean;
}

export type ActivityInput = Omit<ActivityEntry, 'id' | 'at' | 'read' | 'updatedAt'>;

export const ACTIVITY_STORAGE_KEY = 'admin-activity';
export const ACTIVITY_EVENT = 'admin-activity-change';
export const MAX_ACTIVITY_ENTRIES = 40;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        // POURQUOI : un navigateur peut refuser l'accès au stockage (mode privé strict) ; l'admin reste utilisable.
        return null;
    }
}

function isActivityEntry(value: unknown): value is ActivityEntry {
    if (!value || typeof value !== 'object') return false;
    const entry = value as Record<string, unknown>;
    return typeof entry.id === 'string' && typeof entry.title === 'string' && typeof entry.at === 'string';
}

/**
 * Lit le journal, le plus récent en premier.
 *
 * @param storage - Stockage à lire (`localStorage` par défaut).
 * @returns Les entrées valides ; une liste vide si le stockage est absent ou illisible.
 */
export function readActivity(storage: StorageLike | null = defaultStorage()): ActivityEntry[] {
    const raw = storage?.getItem(ACTIVITY_STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter(isActivityEntry) : [];
    } catch {
        return [];
    }
}

function writeActivity(entries: ActivityEntry[], storage: StorageLike | null): void {
    if (!storage) return;
    try {
        storage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ACTIVITY_ENTRIES)));
    } catch {
        // POURQUOI : quota dépassé ou stockage refusé ; perdre une notification ne doit pas casser l'action.
        return;
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ACTIVITY_EVENT));
}

let sequence = 0;

/**
 * Ajoute une entrée en tête du journal (40 au plus).
 *
 * @param input - Contenu de l'entrée.
 * @param options.now - Date courante (tests).
 * @param options.storage - Stockage à écrire (`localStorage` par défaut).
 * @returns L'identifiant de l'entrée, pour la mettre à jour ensuite.
 */
export function recordActivity(
    input: ActivityInput,
    { now = new Date(), storage = defaultStorage() }: { now?: Date; storage?: StorageLike | null } = {},
): string {
    sequence += 1;
    const id = `${now.getTime().toString(36)}-${sequence}`;
    const entry: ActivityEntry = { ...input, id, at: now.toISOString(), read: false };
    writeActivity([entry, ...readActivity(storage)], storage);
    return id;
}

/**
 * Met à jour une entrée existante et la repasse en non lue.
 *
 * @param id - Identifiant renvoyé par `recordActivity`.
 * @param patch - Champs à remplacer.
 * @param options.now - Date courante (tests).
 * @param options.storage - Stockage à écrire (`localStorage` par défaut).
 * @param options.isProgress - Simple avancement (dernière ligne d'un script) : l'entrée garde son état lu, pour ne
 *   pas rallumer la pastille à chaque ligne.
 * @returns `false` si l'entrée n'existe plus (journal vidé entre-temps).
 */
export function updateActivity(
    id: string,
    patch: Partial<Pick<ActivityEntry, 'tone' | 'title' | 'detail' | 'href'>>,
    {
        now = new Date(),
        storage = defaultStorage(),
        isProgress = false,
    }: { now?: Date; storage?: StorageLike | null; isProgress?: boolean } = {},
): boolean {
    const entries = readActivity(storage);
    const index = entries.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    entries[index] = {
        ...entries[index],
        ...patch,
        updatedAt: now.toISOString(),
        read: isProgress ? entries[index].read : false,
    };
    writeActivity(entries, storage);
    return true;
}

/**
 * Marque toutes les entrées comme lues.
 *
 * @param storage - Stockage à écrire (`localStorage` par défaut).
 */
export function markAllActivityRead(storage: StorageLike | null = defaultStorage()): void {
    const entries = readActivity(storage);
    if (entries.every((entry) => entry.read)) return;
    writeActivity(
        entries.map((entry) => ({ ...entry, read: true })),
        storage,
    );
}

/**
 * Vide le journal, sauf les actions encore en cours (sinon leur fin n'aurait plus d'entrée à mettre à jour).
 *
 * @param storage - Stockage à écrire (`localStorage` par défaut).
 */
export function clearActivity(storage: StorageLike | null = defaultStorage()): void {
    writeActivity(
        readActivity(storage).filter((entry) => entry.tone === 'running'),
        storage,
    );
}

/**
 * Compte les entrées non lues.
 *
 * @param entries - Journal.
 * @returns Le nombre d'entrées non lues.
 */
export function countUnreadActivity(entries: readonly ActivityEntry[]): number {
    return entries.filter((entry) => !entry.read).length;
}

/** État minimal d'un job distant, tel que `/api/admin/jobs` le renvoie. */
export interface JobSnapshot {
    id: string;
    scriptId: string;
    status: string;
}

const ACTIVE_JOB_STATUSES = new Set(['queued', 'running']);

/**
 * Repère les jobs distants qui viennent de se terminer depuis le dernier relevé.
 *
 * POURQUOI : seul un job vu actif puis terminé produit une notification ; un job déjà fini au premier relevé
 * (ouverture de l'admin le lendemain) n'en produit pas.
 *
 * @param previousStatuses - États relevés la fois précédente, par identifiant.
 * @param jobs - Jobs actuels.
 * @returns Les jobs passés d'un état actif à un état final.
 */
export function findFinishedJobs<T extends JobSnapshot>(
    previousStatuses: Readonly<Record<string, string>>,
    jobs: readonly T[],
): T[] {
    return jobs.filter((job) => {
        const previous = previousStatuses[job.id];
        return previous !== undefined && ACTIVE_JOB_STATUSES.has(previous) && !ACTIVE_JOB_STATUSES.has(job.status);
    });
}

/**
 * Indique si un job distant attend ou tourne encore.
 *
 * @param job - Job à tester.
 * @returns `true` pour `queued` et `running`.
 */
export function isActiveJobStatus(job: Pick<JobSnapshot, 'status'>): boolean {
    return ACTIVE_JOB_STATUSES.has(job.status);
}

/** Clé `sessionStorage` des derniers jobs distants relus par le centre d'activité. */
export const JOBS_CACHE_KEY = 'admin-activity-jobs';
/** Événement `window` : un job distant vient d'être lancé ou annulé. */
export const JOBS_CHANGE_EVENT = 'admin-jobs-change';

/**
 * Prévient le centre d'activité qu'un job distant vient d'être lancé ou annulé.
 *
 * POURQUOI : sans cela, le centre garderait sa liste en cache (aucun job actif) et ne suivrait pas le job, ni sur
 * cette page ni sur la suivante.
 */
export function notifyJobsChanged(): void {
    if (typeof window === 'undefined') return;
    try {
        window.sessionStorage.removeItem(JOBS_CACHE_KEY);
    } catch {
        // POURQUOI : sans stockage, il n'y a pas de cache à invalider.
    }
    window.dispatchEvent(new CustomEvent(JOBS_CHANGE_EVENT));
}

/** Événement `window` : un script local ou un job distant vient de finir, les données affichées ont pu changer. */
export const DATA_CHANGED_EVENT = 'admin-data-changed';

/**
 * Prévient les panneaux de la page qu'un traitement vient de finir, pour qu'ils relisent leurs données.
 *
 * POURQUOI : l'admin n'a plus de bouton « Actualiser » ; les panneaux se rechargent seuls (`useAutoRefresh`).
 */
export function notifyAdminDataChanged(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
}
