/**
 * Barre de filtres d'une liste de l'admin : onglets à gauche, recherche et listes déroulantes à droite, sur une ligne.
 *
 * Responsabilité : un seul agencement pour toutes les listes filtrables (astrophotos, blog, voyages, vidéos, SEO,
 * performance, lettre d'information, scripts). Les onglets gardent le style de `FilterTabs` ; la barre porte la ligne
 * de base sous laquelle ils se soulignent.
 *
 * POURQUOI les listes sans libellé visible : le libellé reste lu par les lecteurs d'écran (`aria-label`) et la
 * première option dit ce que la liste filtre (« Toutes les années »). Un libellé au-dessus de chaque champ décalait
 * la ligne et doublait sa hauteur.
 */
import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import FilterTabs, { type FilterTab } from './FilterTabs';

/** Nombre d'onglets au-delà duquel les champs passent au-dessus des onglets, même sur grand écran. */
const MAX_TABS_BESIDE_CONTROLS = 4;

interface TabsConfig<T extends string> {
    value: T;
    onChange: (value: T) => void;
    tabs: FilterTab<T>[];
    /** Nom des onglets pour les lecteurs d'écran. */
    label: string;
}

interface Props<T extends string> {
    tabs?: TabsConfig<T>;
    /** Champ de recherche et listes déroulantes (`FilterSearch`, `FilterSelect`), à droite. */
    children?: ReactNode;
}

/**
 * Barre de filtres.
 *
 * @param props.tabs - Onglets de filtre (facultatifs).
 * @param props.children - Contrôles de droite.
 * @returns La barre.
 */
export default function FilterBar<T extends string>({ tabs, children }: Props<T>) {
    // POURQUOI : au-delà de quatre onglets (blog, voyages, SEO), onglets et champs ne tenaient pas sur une ligne ; les
    // onglets passaient sur deux lignes et les listes s'empilaient à droite. Les champs passent alors au-dessus,
    // alignés à droite, et les onglets gardent toute la largeur.
    const hasManyTabs = (tabs?.tabs.length ?? 0) > MAX_TABS_BESIDE_CONTROLS;
    return (
        // POURQUOI flex-col-reverse : sur mobile, les champs passent au-dessus et les onglets restent collés à la
        // ligne de base qu'ils soulignent.
        <div
            className={`flex flex-col-reverse gap-3 border-b border-mp-border ${hasManyTabs ? '' : 'lg:flex-row lg:items-end lg:justify-between'}`}
        >
            {tabs ? (
                <FilterTabs<T> value={tabs.value} onChange={tabs.onChange} tabs={tabs.tabs} label={tabs.label} bare />
            ) : (
                <span aria-hidden="true" />
            )}
            {children && (
                <div className={`flex flex-wrap items-center gap-2 lg:justify-end ${hasManyTabs ? '' : 'lg:pb-2'}`}>
                    {children}
                </div>
            )}
        </div>
    );
}

interface SearchProps {
    value: string;
    onChange: (value: string) => void;
    /** Ce que la recherche couvre, en indication (« Titre, slug, description »). */
    placeholder: string;
    /** Nom du champ pour les lecteurs d'écran. */
    label?: string;
}

/**
 * Champ de recherche de la barre : loupe, indication, libellé accessible.
 *
 * @param props.value - Saisie.
 * @param props.onChange - Appelé à chaque frappe.
 * @param props.placeholder - Indication.
 * @param props.label - Libellé accessible (« Rechercher » par défaut).
 * @returns Le champ.
 */
export function FilterSearch({ value, onChange, placeholder, label = 'Rechercher' }: SearchProps) {
    return (
        // POURQUOI basis-full sous 1024 px : partagée avec les listes, la recherche se réduisait à « Titr » ou à sa
        // seule loupe, posée sur la liste voisine.
        <div className="relative min-w-0 basis-full lg:w-72 lg:flex-none lg:basis-auto">
            <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-mp-text-muted"
                aria-hidden="true"
            />
            {/* POURQUOI pl-8! : .admin-input (style global hors couche) l'emporte sur un utilitaire simple. */}
            <input
                type="search"
                aria-label={label}
                placeholder={placeholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="admin-input min-h-touch pl-8! lg:min-h-9"
            />
        </div>
    );
}

export interface FilterSelectOption {
    value: string;
    label: string;
}

interface SelectProps {
    value: string;
    onChange: (value: string) => void;
    /** Nom de la liste pour les lecteurs d'écran. */
    label: string;
    /** Options, la première étant d'ordinaire « Toutes les … ». */
    options: FilterSelectOption[];
}

/**
 * Liste déroulante de la barre.
 *
 * @param props.label - Libellé accessible.
 * @param props.options - Options.
 * @returns La liste.
 */
export function FilterSelect({ value, onChange, label, options }: SelectProps) {
    return (
        <select
            aria-label={label}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="admin-input min-h-touch w-auto! min-w-0 flex-1 lg:min-h-9 lg:flex-none"
        >
            {options.map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    );
}
