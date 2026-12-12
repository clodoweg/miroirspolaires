/**
 * Briques communes aux listes d'objets du ciel profond (`CatalogueViewer`, `RecommendationsViewer`)
 *
 * Responsabilité : verdict de faisabilité, options des sélecteurs, recherche texte, colonnes
 * « Faisabilité » et « Score » et bascule vignettes / tableau, identiques dans les deux listes.
 * Les filtres de plage reprennent ceux des petits corps (`Objects/small-bodies/RangeFilters.tsx`).
 */

import { LayoutGrid, LayoutList, Sparkles } from 'lucide-react';
import { findTelescope } from '@/lib/equipment/catalog';
import { getConstellationName } from '@/lib/constellations';
import { categorize, typeLabel } from '@/lib/catalogues/classify';
import type { CameraSettings } from '@/lib/settings/userSettings';
import type { FeasibilityStatus } from '@/lib/objects/small-bodies';
import { foldAccents } from '@/utils/normalize';
import type { ListColumn } from './EntryListView';

/** Verdict de faisabilité affiché dans la colonne du même nom. */
export interface DeepSkyFeasibility {
    status: FeasibilityStatus;
    label: string;
    color: string;
}

/** Champs communs aux objets listés. */
interface DeepSkyItem {
    id: string;
    label: string;
    commonName?: string;
    type?: string;
    constellation?: string;
}

/**
 * Magnitude limite photographique de l'instrument, au format des listes du ciel profond.
 *
 * POURQUOI une formule à part : voir le WARNING de `src/lib/astro/instrument.ts`.
 *
 * @param camera - Réglages de l'utilisateur (absents dans certains tests).
 * @returns La magnitude limite photographique (bornée entre 10 et 24).
 */
export function deepSkyPhotoLimitMagnitude(camera: CameraSettings | undefined): number {
    const effectiveFocal = (camera?.focalLengthMm ?? 400) * (camera?.focalMultiplier ?? 1);
    const aperture =
        findTelescope(camera?.telescopeId)?.apertureMm || Math.max(20, Math.min(2000, Math.round(effectiveFocal / 6)));
    const limitVisual = 2.7 + 5 * Math.log10(aperture);
    const fRatio = effectiveFocal / Math.max(1, aperture);
    const gainFratio = 5 * Math.log10(Math.max(1, 8.0 / fRatio));
    return Math.min(24, Math.max(10, limitVisual + 3.0 + gainFratio));
}

/**
 * Verdict de faisabilité d'un objet.
 *
 * @param maxAlt - Hauteur maximale atteinte (degrés).
 * @param mag - Magnitude de l'objet, si connue.
 * @param limitMagPhoto - Magnitude limite photographique de l'instrument.
 * @param neverHighEnough - Force « Inobservable » (ex. aucune heure au-dessus de 30° cette nuit).
 * @returns Le verdict, son libellé et ses classes de couleur.
 */
export function evaluateDeepSkyFeasibility(
    maxAlt: number,
    mag: number | undefined,
    limitMagPhoto: number,
    neverHighEnough = false,
): DeepSkyFeasibility {
    if (maxAlt < 15 || neverHighEnough) {
        return {
            label: 'Inobservable',
            color: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
            status: 'inobservable',
        };
    }
    if (typeof mag === 'number' && mag > limitMagPhoto) {
        return {
            label: 'Setup insuffisant',
            color: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
            status: 'hors_portee',
        };
    }
    if (maxAlt < 30 || (typeof mag === 'number' && mag > limitMagPhoto - 1.5)) {
        return { label: 'Délicat', color: 'bg-amber-500/10 text-amber-400 border-amber-500/20', status: 'delicat' };
    }
    return { label: 'Gérable', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20', status: 'gerable' };
}

/**
 * Teste si une hauteur maximale correspond au filtre de visibilité.
 *
 * @param maxAlt - Hauteur maximale (degrés).
 * @param filter - Valeur du filtre (`all`, `parfaite`, `observable`, `basse`, `invisible`).
 * @returns `true` si l'objet est retenu.
 */
export function matchesDeepSkyVisibility(maxAlt: number, filter: string): boolean {
    if (filter === 'parfaite') return maxAlt >= 60;
    if (filter === 'observable') return maxAlt >= 30;
    if (filter === 'basse') return maxAlt < 30 && maxAlt >= 15;
    if (filter === 'invisible') return maxAlt < 15;
    return true;
}

/**
 * Teste la recherche texte et le filtre de type.
 *
 * @param item - Objet listé.
 * @param query - Recherche saisie.
 * @param typeFilter - Catégorie, type détaillé ou type brut sélectionné (`all` sinon).
 * @param extraText - Texte supplémentaire où chercher (ex. description).
 * @returns `true` si l'objet est retenu.
 */
export function matchesDeepSkyQuery(item: DeepSkyItem, query: string, typeFilter: string, extraText = ''): boolean {
    const qClean = foldAccents(query).trim();
    if (qClean) {
        const constName = foldAccents(item.constellation ? getConstellationName(item.constellation) : '');
        const haystack = foldAccents(
            `${item.id} ${item.label} ${item.commonName ?? ''} ${typeLabel(item.type)} ${categorize(item.type)} ${item.constellation ?? ''} ${constName} ${extraText}`,
        );
        if (!haystack.includes(qClean)) return false;
    }
    if (typeFilter !== 'all' && typeFilter !== '') {
        if (typeFilter !== categorize(item.type) && typeFilter !== typeLabel(item.type) && typeFilter !== item.type)
            return false;
    }
    return true;
}

const CATEGORY_ORDER: Record<string, number> = { Nébuleuse: 1, Galaxie: 2, Amas: 3, Étoile: 4, Autre: 5 };

/**
 * Options du sélecteur de type (catégories présentes, dans un ordre fixe).
 *
 * @param items - Objets listés.
 * @returns Les options, précédées de « Tous ».
 */
export function deepSkyTypeOptions(items: readonly DeepSkyItem[]): { value: string; label: string }[] {
    const categories = new Set(items.map((it) => categorize(it.type)).filter(Boolean));
    const sorted = Array.from(categories).sort((a, b) => (CATEGORY_ORDER[a] ?? 99) - (CATEGORY_ORDER[b] ?? 99));
    return [{ value: 'all', label: 'Tous' }, ...sorted.map((cat) => ({ value: cat, label: cat }))];
}

/**
 * Options du sélecteur de constellation (présentes dans la liste, triées par nom français).
 *
 * @param items - Objets listés.
 * @returns Les options, précédées de « Toutes ».
 */
export function deepSkyConstellationOptions(items: readonly DeepSkyItem[]): { value: string; label: string }[] {
    const codes = new Set(items.map((it) => it.constellation).filter((code): code is string => !!code));
    const list = Array.from(codes)
        .map((code) => ({ value: code, label: getConstellationName(code) || code }))
        .sort((a, b) => (a.label || '').localeCompare(b.label || '', 'fr'));
    return [{ value: 'all', label: 'Toutes' }, ...list];
}

const FEASIBILITY_ORDER: Record<string, number> = { gerable: 0, delicat: 1, inobservable: 2, hors_portee: 3 };

const FEASIBILITY_TOOLTIPS: Record<FeasibilityStatus, string> = {
    gerable: 'Gérable : Cible bien visible ce soir (hauteur > 30°) et parfaitement adaptée à votre matériel.',
    delicat: "Délicat : Cible basse (< 30°) ou proche de la limite d'ouverture / magnitude de votre instrument.",
    inobservable: "Inobservable : Cible sous l'horizon ou n'atteignant pas une hauteur suffisante ce soir.",
    hors_portee: 'Setup insuffisant : Magnitude trop faible pour le diamètre et le temps de pose de votre instrument.',
};

/**
 * Colonne « Faisabilité ».
 *
 * @returns La colonne, triable du plus au moins faisable.
 */
export function feasibilityColumn<T extends { feasibility: DeepSkyFeasibility }>(): ListColumn<T> {
    return {
        key: 'feasibility',
        header: 'Faisabilité',
        align: 'center',
        sortKey: 'feasibility',
        compare: (a, b) =>
            (FEASIBILITY_ORDER[a.feasibility.status] ?? 4) - (FEASIBILITY_ORDER[b.feasibility.status] ?? 4),
        cellClassName: 'text-center whitespace-nowrap',
        render: (e) => (
            <span
                title={FEASIBILITY_TOOLTIPS[e.feasibility.status]}
                className={`inline-block cursor-help rounded-sm border px-2 py-0.5 text-[11px] ${e.feasibility.color}`}
            >
                {e.feasibility.label}
            </span>
        ),
    };
}

/**
 * Colonne « Score ».
 *
 * @param tooltip - Explication du score propre à la liste.
 * @returns La colonne.
 */
export function scoreColumn<T extends { score?: number }>(tooltip: string): ListColumn<T> {
    return {
        key: 'score',
        header: 'Score',
        align: 'right',
        sortKey: 'score',
        compare: (a, b) => (a.score ?? 0) - (b.score ?? 0),
        cellClassName: 'font-mono font-bold whitespace-nowrap text-mp-accent text-right',
        render: (e) => (
            <span
                title={tooltip}
                className="inline-flex cursor-help items-center justify-end gap-1 rounded-full border border-mp-accent/20 bg-mp-accent/10 px-2 py-0.5 font-mono text-xs font-bold text-mp-accent"
            >
                <Sparkles className="h-3 w-3" />
                {e.score ?? 0}
            </span>
        ),
    };
}

/** Mode d'affichage de la liste. */
export type ViewMode = 'grid' | 'table';

/**
 * Bascule vignettes / tableau de la barre de filtres.
 *
 * @param props - Mode courant et callback de changement.
 * @returns Les deux boutons.
 */
export function ViewModeToggle({ value, onChange }: { value: ViewMode; onChange: (mode: ViewMode) => void }) {
    const buttonClass = (mode: ViewMode) =>
        `cursor-pointer px-3 py-2 transition-colors ${
            value === mode
                ? 'bg-mp-accent font-semibold text-mp-ui-black'
                : 'bg-mp-bg text-mp-text-muted hover:text-mp-text-heading'
        }`;
    return (
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-mp-border-light">
            <button
                type="button"
                onClick={() => onChange('grid')}
                className={buttonClass('grid')}
                title="Vue vignettes"
            >
                <LayoutGrid className="h-4 w-4" />
            </button>
            <button
                type="button"
                onClick={() => onChange('table')}
                className={buttonClass('table')}
                title="Vue tableau"
            >
                <LayoutList className="h-4 w-4" />
            </button>
        </div>
    );
}
