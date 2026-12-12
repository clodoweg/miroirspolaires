/**
 * @file VariableStarsAdvancedFilters.tsx
 * @description Contrôles du panneau de filtres avancés des étoiles variables.
 *
 * Responsabilité : rendre les listes (type, visibilité, faisabilité, constellation) et les
 * paires min-max (magnitude, amplitude, période, score) insérées dans `ObjectFilterBar`.
 * L'état reste dans `VariableStarsViewer` : ce composant ne fait que l'afficher et le modifier.
 */

import { useId } from 'react';
import CustomSelect from '@/components/UI/CustomSelect';
import { RangeFilterInput } from '@/components/Objects/small-bodies/RangeFilters';
import { COMPATIBILITY_FILTER_OPTIONS, VISIBILITY_FILTER_OPTIONS } from '@/lib/objects/small-bodies';
import type { CompatibilityFilter, VariableStarType, VisibilityFilter } from '@/lib/objects/variable-stars';

export interface VariableStarsAdvancedFiltersProps {
    filterType: 'all' | VariableStarType;
    onFilterTypeChange: (value: 'all' | VariableStarType) => void;
    visibilityFilter: VisibilityFilter;
    onVisibilityFilterChange: (value: VisibilityFilter) => void;
    compatibilityFilter: CompatibilityFilter;
    onCompatibilityFilterChange: (value: CompatibilityFilter) => void;
    constellationFilter: string;
    onConstellationFilterChange: (value: string) => void;
    constellationOptions: { value: string; label: string }[];
    minMag: string;
    maxMag: string;
    onMinMagChange: (value: string) => void;
    onMaxMagChange: (value: string) => void;
    minAmplitude: string;
    maxAmplitude: string;
    onMinAmplitudeChange: (value: string) => void;
    onMaxAmplitudeChange: (value: string) => void;
    minPeriod: string;
    maxPeriod: string;
    onMinPeriodChange: (value: string) => void;
    onMaxPeriodChange: (value: string) => void;
    minScore: string;
    maxScore: string;
    onMinScoreChange: (value: string) => void;
    onMaxScoreChange: (value: string) => void;
}

/**
 * Filtres avancés des étoiles variables (rendus en fragment, enfants directs de la grille de la barre).
 *
 * @param props - Valeurs courantes et setters de chaque filtre.
 * @returns Les contrôles de filtre.
 */
export default function VariableStarsAdvancedFilters(props: VariableStarsAdvancedFiltersProps) {
    // POURQUOI : identifiant stable pour associer chaque label de filtre à son premier champ (a11y).
    const filterId = useId();

    return (
        <>
            {/* 1. Type */}
            <CustomSelect
                label="Type"
                value={props.filterType}
                onChange={(val) => props.onFilterTypeChange(val as 'all' | VariableStarType)}
                options={[
                    { value: 'all', label: 'Tous' },
                    { value: 'eclipsing', label: 'Éclipses' },
                    { value: 'cepheid', label: 'Céphéides' },
                    { value: 'mira', label: 'Mira' },
                    { value: 'cataclysmique', label: 'Cataclysmiques' },
                    { value: 'semiregular', label: 'Semi-régulières' },
                ]}
            />

            {/* 2. Visibilité */}
            <CustomSelect
                label="Visibilité"
                value={props.visibilityFilter}
                onChange={(val) => props.onVisibilityFilterChange(val as VisibilityFilter)}
                options={VISIBILITY_FILTER_OPTIONS}
            />

            {/* 3. Faisabilité */}
            <CustomSelect
                label="Faisabilité"
                value={props.compatibilityFilter}
                onChange={(val) => props.onCompatibilityFilterChange(val as CompatibilityFilter)}
                options={COMPATIBILITY_FILTER_OPTIONS}
            />

            {/* 4. Constellation */}
            <CustomSelect
                label="Constellation"
                value={props.constellationFilter}
                onChange={(val) => props.onConstellationFilterChange(val)}
                options={props.constellationOptions}
            />

            <RangeFilterInput
                id={`${filterId}-1`}
                label="Magnitude Étoile (V min-max)"
                minValue={props.minMag}
                maxValue={props.maxMag}
                onMinChange={props.onMinMagChange}
                onMaxChange={props.onMaxMagChange}
                step="0.5"
            />

            <RangeFilterInput
                id={`${filterId}-2`}
                label="Amplitude (mag min-max)"
                minValue={props.minAmplitude}
                maxValue={props.maxAmplitude}
                onMinChange={props.onMinAmplitudeChange}
                onMaxChange={props.onMaxAmplitudeChange}
                step="0.1"
            />

            <RangeFilterInput
                id={`${filterId}-3`}
                label="Période (jours min-max)"
                minValue={props.minPeriod}
                maxValue={props.maxPeriod}
                onMinChange={props.onMinPeriodChange}
                onMaxChange={props.onMaxPeriodChange}
                step="0.1"
            />

            <RangeFilterInput
                id={`${filterId}-4`}
                label="Score (0-100 min-max)"
                minValue={props.minScore}
                maxValue={props.maxScore}
                onMinChange={props.onMinScoreChange}
                onMaxChange={props.onMaxScoreChange}
                min="0"
                max="100"
            />
        </>
    );
}
