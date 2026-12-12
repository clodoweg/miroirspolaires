/**
 * Champs de filtres avancés du planificateur de transits d'exoplanètes
 *
 * Responsabilité : rendre les listes (type, visibilité, faisabilité, constellation) et les bornes
 * numériques (magnitude, profondeur, score) placées dans `ObjectFilterBar`. L'état vit dans
 * `ExoplanetViewer` ; ce composant ne fait que le lire et le modifier champ par champ.
 */

import { useId } from 'react';
import CustomSelect from '@/components/UI/CustomSelect';
import { RangeFilterList, type RangeFilterField } from '@/components/Objects/small-bodies/RangeFilters';
import { COMPATIBILITY_FILTER_OPTIONS } from '@/lib/objects/small-bodies';
import type {
    ExoplanetCategory,
    ExoplanetFilterCriteria,
    FeasibilityFilter,
    TransitFilter,
} from '@/lib/objects/exoplanets';

type RangeKey = 'minMag' | 'maxMag' | 'minDepth' | 'maxDepth' | 'minScore' | 'maxScore';

interface ExoplanetFilterFieldsProps {
    filters: ExoplanetFilterCriteria;
    onChange: <Key extends keyof ExoplanetFilterCriteria>(key: Key, value: ExoplanetFilterCriteria[Key]) => void;
    constellationOptions: { value: string; label: string }[];
}

const RANGE_FIELDS: RangeFilterField<RangeKey>[] = [
    { label: 'Magnitude Étoile (V min-max)', minKey: 'minMag', maxKey: 'maxMag', step: '0.5' },
    { label: 'Profondeur (% min-max)', minKey: 'minDepth', maxKey: 'maxDepth', step: '0.1' },
    { label: 'Score (0-100 min-max)', minKey: 'minScore', maxKey: 'maxScore', min: '0', max: '100' },
];

/**
 * Champs de filtres avancés des exoplanètes.
 *
 * @param props - Filtres courants, setter par champ et options de constellation.
 * @returns Les champs, à placer comme enfants d'`ObjectFilterBar`.
 */
export default function ExoplanetFilterFields({ filters, onChange, constellationOptions }: ExoplanetFilterFieldsProps) {
    // POURQUOI : identifiant stable pour associer chaque label de filtre à son premier champ (a11y).
    const filterId = useId();

    return (
        <>
            {/* 1. Type */}
            <CustomSelect
                label="Type"
                value={filters.exoplanetCategory}
                onChange={(val) => onChange('exoplanetCategory', val as ExoplanetCategory)}
                options={[
                    { value: 'all', label: 'Tous' },
                    { value: 'confirmed', label: 'Confirmées' },
                    { value: 'candidates', label: 'Candidates TESS' },
                ]}
            />

            {/* 2. Visibilité */}
            <CustomSelect
                label="Visibilité"
                value={filters.transitFilter}
                onChange={(val) => onChange('transitFilter', val as TransitFilter)}
                options={[
                    { value: 'all', label: 'Tous' },
                    { value: 'oui', label: 'Oui (optimal)' },
                    { value: 'partiel', label: 'Partiel' },
                    { value: 'horizon', label: 'Horizon (bas)' },
                    { value: 'jour', label: 'Jour / Crépuscule' },
                ]}
            />

            {/* 3. Faisabilité */}
            <CustomSelect
                label="Faisabilité"
                value={filters.difficultyFilter}
                onChange={(val) => onChange('difficultyFilter', val as FeasibilityFilter)}
                options={COMPATIBILITY_FILTER_OPTIONS}
            />

            {/* 4. Constellation */}
            <CustomSelect
                label="Constellation"
                value={filters.constellationFilter}
                onChange={(val) => onChange('constellationFilter', val)}
                options={constellationOptions}
            />

            <RangeFilterList idPrefix={filterId} fields={RANGE_FIELDS} values={filters} onChange={onChange} />
        </>
    );
}
