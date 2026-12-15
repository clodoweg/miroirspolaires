/**
 * Disposition des cartes du tableau de bord de l'admin.
 *
 * Responsabilité : ordre des cartes dans les deux colonnes, cartes repliées, déplacements, et lecture/écriture
 * dans `localStorage`. Sans React, pour rester testable.
 *
 * POURQUOI côté navigateur : une préférence d'affichage, propre à chaque appareil, qui ne mérite ni table Turso
 * ni commit sur `dev`.
 */

export const DASHBOARD_CARD_IDS = [
    'shop',
    'astro',
    'todo',
    'system',
    'audience',
    'quality',
    'publications',
    'newsletter',
] as const;

export type DashboardCardId = (typeof DASHBOARD_CARD_IDS)[number];

export interface DashboardLayout {
    /** Colonne de gauche puis de droite (sur bureau) ; sur mobile, les deux s'entrelacent. */
    columns: [DashboardCardId[], DashboardCardId[]];
    collapsed: DashboardCardId[];
}

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = {
    columns: [
        ['shop', 'todo', 'audience', 'publications'],
        ['astro', 'system', 'quality', 'newsletter'],
    ],
    collapsed: [],
};

export const DASHBOARD_LAYOUT_STORAGE_KEY = 'admin-dashboard-layout';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        // POURQUOI : un navigateur peut refuser l'accès au stockage (mode privé strict) ; la disposition par défaut
        // reste affichée.
        return null;
    }
}

function isCardId(value: unknown): value is DashboardCardId {
    return typeof value === 'string' && (DASHBOARD_CARD_IDS as readonly string[]).includes(value);
}

/**
 * Remet d'aplomb une disposition lue du stockage : identifiants inconnus ou en double retirés, carte manquante
 * (ajoutée au code depuis l'enregistrement) remise à sa colonne par défaut, en fin de colonne.
 *
 * @param value - Valeur brute (JSON déjà analysé).
 * @returns Une disposition complète, la disposition par défaut si la valeur est illisible.
 */
export function normalizeDashboardLayout(value: unknown): DashboardLayout {
    const raw = value as { columns?: unknown; collapsed?: unknown } | null;
    if (!raw || !Array.isArray(raw.columns) || raw.columns.length !== 2) return DEFAULT_DASHBOARD_LAYOUT;
    const seen = new Set<DashboardCardId>();
    const columns = raw.columns.map((column: unknown) =>
        (Array.isArray(column) ? column : []).filter((id): id is DashboardCardId => {
            if (!isCardId(id) || seen.has(id)) return false;
            seen.add(id);
            return true;
        }),
    ) as DashboardLayout['columns'];
    DEFAULT_DASHBOARD_LAYOUT.columns.forEach((defaults, index) => {
        for (const id of defaults) if (!seen.has(id)) columns[index].push(id);
    });
    const collapsed = Array.isArray(raw.collapsed) ? [...new Set(raw.collapsed.filter(isCardId))] : [];
    return { columns, collapsed };
}

/**
 * Lit la disposition enregistrée.
 *
 * @param storage - Stockage à lire (`localStorage` par défaut).
 * @returns La disposition, celle par défaut si rien n'est enregistré ou si la valeur est illisible.
 */
export function readDashboardLayout(storage: StorageLike | null = defaultStorage()): DashboardLayout {
    const stored = storage?.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
    if (!stored) return DEFAULT_DASHBOARD_LAYOUT;
    try {
        return normalizeDashboardLayout(JSON.parse(stored));
    } catch {
        return DEFAULT_DASHBOARD_LAYOUT;
    }
}

/**
 * Enregistre la disposition ; la disposition par défaut efface l'entrée.
 *
 * @param layout - Disposition à garder.
 * @param storage - Stockage à écrire (`localStorage` par défaut).
 */
export function writeDashboardLayout(layout: DashboardLayout, storage: StorageLike | null = defaultStorage()): void {
    try {
        if (isDefaultDashboardLayout(layout)) storage?.removeItem(DASHBOARD_LAYOUT_STORAGE_KEY);
        else storage?.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
        // POURQUOI : stockage plein ou refusé ; la disposition vaut pour la page ouverte.
    }
}

/**
 * Indique si la disposition est celle d'origine (rien de déplacé ni de replié).
 *
 * @param layout - Disposition à comparer.
 * @returns `true` si elle est identique à la disposition par défaut.
 */
export function isDefaultDashboardLayout(layout: DashboardLayout): boolean {
    return JSON.stringify(layout) === JSON.stringify(DEFAULT_DASHBOARD_LAYOUT);
}

/**
 * Déplace une carte.
 *
 * @param layout - Disposition actuelle.
 * @param id - Carte à déplacer.
 * @param column - Colonne d'arrivée (0 gauche, 1 droite).
 * @param index - Position d'arrivée dans cette colonne, comptée sans la carte déplacée ; bornée à la colonne.
 * @returns La nouvelle disposition.
 */
export function moveDashboardCard(
    layout: DashboardLayout,
    id: DashboardCardId,
    column: 0 | 1,
    index: number,
): DashboardLayout {
    const columns = layout.columns.map((ids) => ids.filter((other) => other !== id)) as DashboardLayout['columns'];
    const target = columns[column];
    target.splice(Math.max(0, Math.min(index, target.length)), 0, id);
    return { ...layout, columns };
}

/**
 * Déplace une carte d'un cran (clavier) : haut et bas dans sa colonne, gauche et droite vers l'autre colonne, à la
 * même hauteur.
 *
 * @param layout - Disposition actuelle.
 * @param id - Carte à déplacer.
 * @param direction - Sens du déplacement.
 * @returns La nouvelle disposition, inchangée au bord.
 */
export function stepDashboardCard(
    layout: DashboardLayout,
    id: DashboardCardId,
    direction: 'up' | 'down' | 'left' | 'right',
): DashboardLayout {
    const column = layout.columns[0].includes(id) ? 0 : 1;
    const index = layout.columns[column].indexOf(id);
    if (direction === 'up') return index === 0 ? layout : moveDashboardCard(layout, id, column, index - 1);
    if (direction === 'down') return moveDashboardCard(layout, id, column, index + 1);
    const targetColumn = direction === 'left' ? 0 : 1;
    return targetColumn === column ? layout : moveDashboardCard(layout, id, targetColumn, index);
}

/**
 * Replie ou déplie une carte.
 *
 * @param layout - Disposition actuelle.
 * @param id - Carte concernée.
 * @returns La nouvelle disposition.
 */
export function toggleDashboardCard(layout: DashboardLayout, id: DashboardCardId): DashboardLayout {
    const collapsed = layout.collapsed.includes(id)
        ? layout.collapsed.filter((other) => other !== id)
        : [...layout.collapsed, id];
    return { ...layout, collapsed };
}

/**
 * Ordre de lecture sur mobile, où les deux colonnes n'en font qu'une : gauche puis droite, rang par rang.
 *
 * @param layout - Disposition actuelle.
 * @returns Le rang (à partir de 1) de chaque carte.
 */
export function mobileDashboardOrder(layout: DashboardLayout): Record<DashboardCardId, number> {
    const [left, right] = layout.columns;
    const interleaved: DashboardCardId[] = [];
    for (let row = 0; row < Math.max(left.length, right.length); row++) {
        if (left[row]) interleaved.push(left[row]);
        if (right[row]) interleaved.push(right[row]);
    }
    return Object.fromEntries(interleaved.map((id, index) => [id, index + 1])) as Record<DashboardCardId, number>;
}
