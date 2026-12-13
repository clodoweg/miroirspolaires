/**
 * @file src/components/Catalogues/CatalogueViewer.tsx
 * @description Visionneuse de catalogue d'objets célestes avec filtrage avancé et calcul d'observabilité.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CatalogueEntry } from '@/lib/catalogues/fetch';
import type { CatalogueDef } from '@/lib/catalogues/registry';
import { useUserSettings } from '@/lib/settings/useUserSettings';
import { getConstellationName } from '@/lib/constellations';
import {
    COMPATIBILITY_FILTER_OPTIONS,
    VISIBILITY_FILTER_OPTIONS,
    filterByRange,
    optionLabel,
    type CompatibilityFilter,
    type VisibilityFilter,
} from '@/lib/objects/small-bodies';
import EntryListView, { defaultCatalogueColumns, type ListColumn } from './EntryListView';
import {
    ViewModeToggle,
    deepSkyConstellationOptions,
    deepSkyPhotoLimitMagnitude,
    deepSkyTypeOptions,
    evaluateDeepSkyFeasibility,
    feasibilityColumn,
    matchesDeepSkyQuery,
    matchesDeepSkyVisibility,
    scoreColumn,
    type DeepSkyFeasibility,
    type ViewMode,
} from './deep-sky';
import ObjectFilterBar, { type ActiveFilterChip } from '@/components/Filters/ObjectFilterBar';
import {
    RangeFilterList,
    buildRangeChips,
    emptyRangeValues,
    type RangeFilterChip,
    type RangeFilterField,
} from '@/components/Objects/small-bodies/RangeFilters';
import CustomSelect from '@/components/UI/CustomSelect';
import { UserSettingsModal } from '@/components/Settings/UserSettingsBar';

interface Props {
    slug: string;
    catalogue: CatalogueDef;
    children?: ReactNode;
}

interface ApiResponse {
    catalogue: CatalogueDef;
    page: number;
    limit: number;
    total: number;
    entries: CatalogueEntry[];
}

export interface EvaluatedCatalogueEntry extends CatalogueEntry {
    feasibility: DeepSkyFeasibility;
    score: number;
}

type RangeKey = 'minMag' | 'maxMag' | 'minSize' | 'maxSize' | 'minMaxAlt' | 'maxMaxAlt' | 'minScore' | 'maxScore';

const RANGE_FIELDS: RangeFilterField<RangeKey>[] = [
    { label: 'Magnitude (min-max)', minKey: 'minMag', maxKey: 'maxMag', step: '0.5' },
    { label: 'Taille apparente (′ min-max)', minKey: 'minSize', maxKey: 'maxSize', step: '1' },
    { label: 'Hauteur Max (° min-max)', minKey: 'minMaxAlt', maxKey: 'maxMaxAlt' },
    { label: 'Score (0-100 min-max)', minKey: 'minScore', maxKey: 'maxScore', min: '0', max: '100' },
];

const RANGE_CHIPS: RangeFilterChip<RangeKey>[] = [
    { key: 'minMag', label: 'Mag Min', suffix: '' },
    { key: 'maxMag', label: 'Mag Max', suffix: '' },
    { key: 'minSize', label: 'Taille Min', suffix: '′' },
    { key: 'maxSize', label: 'Taille Max', suffix: '′' },
    { key: 'minMaxAlt', label: 'Hauteur Min', suffix: '°' },
    { key: 'maxMaxAlt', label: 'Hauteur Max', suffix: '°' },
    { key: 'minScore', label: 'Score Min', suffix: '' },
    { key: 'maxScore', label: 'Score Max', suffix: '' },
];

const PAGE_SIZE = 100;

export default function CatalogueViewer({ slug, catalogue, children }: Props) {
    const filterId = useId();
    const { location, camera, isLocationCustom, isCameraCustom, setLocation, setCamera, resetLocation, resetCamera } =
        useUserSettings();

    const [date, setDate] = useState<Date>(() => new Date());
    const [query, setQuery] = useState('');
    const [rawEntries, setRawEntries] = useState<CatalogueEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);
    const [viewMode, setViewMode] = useState<ViewMode>('table');

    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    // Filtres principaux & avancés
    const [typeFilter, setTypeFilter] = useState('all');
    const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
    const [compatibilityFilter, setCompatibilityFilter] = useState<CompatibilityFilter>('all');
    const [constellationFilter, setConstellationFilter] = useState('all');
    const [ranges, setRanges] = useState(() => emptyRangeValues(RANGE_FIELDS));

    const setRange = useCallback((key: RangeKey, value: string) => {
        setRanges((prev) => ({ ...prev, [key]: value }));
    }, []);

    const abortRef = useRef<AbortController | null>(null);

    // Chargement initial des objets du catalogue depuis l'API
    useEffect(() => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setLoading(true);
        setError(null);

        const params = new URLSearchParams({
            page: '1',
            limit: '2000',
            sort: 'default',
            lat: String(location?.lat ?? 48.8566),
        });
        if (import.meta.env.DEV) params.set('_cb', String(Date.now()));

        fetch(`/api/catalogue/${slug}?${params.toString()}`, { signal: controller.signal })
            .then(async (res) => {
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error(data?.error || `Erreur ${res.status}`);
                return data;
            })
            .then((data: ApiResponse) => {
                setRawEntries(data.entries);
                setLoading(false);
            })
            .catch((e) => {
                if ((e as Error).name === 'AbortError') return;
                setError((e as Error).message);
                setLoading(false);
            });
    }, [slug, location?.lat]);

    // Évaluation de la faisabilité et calcul du score pour chaque objet
    const evaluatedEntries = useMemo<EvaluatedCatalogueEntry[]>(() => {
        const limitMagPhoto = deepSkyPhotoLimitMagnitude(camera);

        return rawEntries.map((e) => {
            const maxAlt = e.bestMonthMaxAlt ?? 0;
            const feasibility = evaluateDeepSkyFeasibility(maxAlt, e.mag, limitMagPhoto);

            const magCoeff = typeof e.mag === 'number' ? Math.max(0, 1 - (e.mag - 4) / 12) : 0.5;
            const altCoeff = Math.max(0, Math.min(1, (maxAlt - 15) / 60));
            const feasibilityCoeff =
                feasibility.status === 'gerable'
                    ? 1.0
                    : feasibility.status === 'delicat'
                      ? 0.7
                      : feasibility.status === 'hors_portee'
                        ? 0.3
                        : 0.0;
            const score = Math.round(Math.max(0, Math.min(100, magCoeff * 40 + altCoeff * 40 + feasibilityCoeff * 20)));

            return { ...e, feasibility, score };
        });
    }, [rawEntries, camera]);

    const availableTypes = useMemo(() => deepSkyTypeOptions(evaluatedEntries), [evaluatedEntries]);
    const availableConstellations = useMemo(() => deepSkyConstellationOptions(evaluatedEntries), [evaluatedEntries]);

    const filteredEntries = useMemo(() => {
        let result = evaluatedEntries.filter(
            (e) =>
                matchesDeepSkyQuery(e, query, typeFilter, e.description ?? '') &&
                matchesDeepSkyVisibility(e.bestMonthMaxAlt ?? 0, visibilityFilter) &&
                (compatibilityFilter === 'all' || e.feasibility.status === compatibilityFilter) &&
                (constellationFilter === 'all' || e.constellation === constellationFilter),
        );
        result = filterByRange(result, ranges.minMag, ranges.maxMag, (e) => e.mag ?? NaN);
        result = filterByRange(result, ranges.minSize, ranges.maxSize, (e) => e.sizeArcmin ?? NaN);
        result = filterByRange(result, ranges.minMaxAlt, ranges.maxMaxAlt, (e) => e.bestMonthMaxAlt ?? 0);
        return filterByRange(result, ranges.minScore, ranges.maxScore, (e) => e.score);
    }, [evaluatedEntries, query, typeFilter, visibilityFilter, compatibilityFilter, constellationFilter, ranges]);

    useEffect(() => {
        setDisplayLimit(PAGE_SIZE);
    }, [query, typeFilter, visibilityFilter, compatibilityFilter, constellationFilter, ranges]);

    const displayedEntries = useMemo(() => {
        return filteredEntries.slice(0, displayLimit);
    }, [filteredEntries, displayLimit]);

    const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
        const chips: ActiveFilterChip[] = [];
        if (typeFilter !== 'all') {
            chips.push({ key: 'typeFilter', label: 'Type', value: typeFilter });
        }
        if (visibilityFilter !== 'all') {
            chips.push({
                key: 'visibilityFilter',
                label: 'Visibilité',
                value: optionLabel(VISIBILITY_FILTER_OPTIONS, visibilityFilter),
            });
        }
        if (compatibilityFilter !== 'all') {
            chips.push({
                key: 'compatibilityFilter',
                label: 'Faisabilité',
                value: optionLabel(COMPATIBILITY_FILTER_OPTIONS, compatibilityFilter),
            });
        }
        if (constellationFilter !== 'all') {
            chips.push({
                key: 'constellationFilter',
                label: 'Constellation',
                value: getConstellationName(constellationFilter),
            });
        }
        return [...chips, ...buildRangeChips(ranges, RANGE_CHIPS)];
    }, [typeFilter, visibilityFilter, compatibilityFilter, constellationFilter, ranges]);

    const handleClearFilterChip = useCallback(
        (key: string) => {
            if (key === 'typeFilter') setTypeFilter('all');
            else if (key === 'visibilityFilter') setVisibilityFilter('all');
            else if (key === 'compatibilityFilter') setCompatibilityFilter('all');
            else if (key === 'constellationFilter') setConstellationFilter('all');
            else if (key in ranges) setRange(key as RangeKey, '');
        },
        [ranges, setRange],
    );

    const handleResetFilters = useCallback(() => {
        setQuery('');
        setTypeFilter('all');
        setVisibilityFilter('all');
        setCompatibilityFilter('all');
        setConstellationFilter('all');
        setRanges(emptyRangeValues(RANGE_FIELDS));
    }, []);

    const columns = useMemo<ListColumn<EvaluatedCatalogueEntry>[]>(() => {
        const filteredBase = defaultCatalogueColumns<EvaluatedCatalogueEntry>().filter((c) =>
            ['id', 'type', 'mag', 'size', 'bestMonth', 'bestMonthMaxAlt'].includes(c.key),
        );
        return [
            ...filteredBase,
            feasibilityColumn<EvaluatedCatalogueEntry>(),
            scoreColumn<EvaluatedCatalogueEntry>(
                "Score d'observabilité (0-100) basé sur l'altitude maximale au zénith (>30°), la taille apparente de l'objet et la période de visibilité.",
            ),
        ];
    }, []);

    return (
        <div className="space-y-8">
            <ObjectFilterBar
                query={query}
                onQueryChange={setQuery}
                searchPlaceholder={`Filtrer le catalogue ${catalogue.shortName} (nom, type, constellation, description…)`}
                isLoading={loading}
                showAdvanced={isFilterOpen}
                onToggleAdvanced={() => setIsFilterOpen((prev) => !prev)}
                activeFilters={activeFilterChips}
                onClearFilter={handleClearFilterChip}
                onReset={handleResetFilters}
                onOpenSettings={() => setIsSettingsOpen(true)}
                isSettingsCustom={isLocationCustom || isCameraCustom}
                rightControls={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
            >
                <CustomSelect
                    label="Type"
                    value={typeFilter}
                    onChange={(val) => setTypeFilter(val)}
                    options={availableTypes}
                />
                <CustomSelect
                    label="Visibilité"
                    value={visibilityFilter}
                    onChange={(val) => setVisibilityFilter(val as VisibilityFilter)}
                    options={VISIBILITY_FILTER_OPTIONS}
                />
                <CustomSelect
                    label="Faisabilité"
                    value={compatibilityFilter}
                    onChange={(val) => setCompatibilityFilter(val as CompatibilityFilter)}
                    options={COMPATIBILITY_FILTER_OPTIONS}
                />
                <CustomSelect
                    label="Constellation"
                    value={constellationFilter}
                    onChange={(val) => setConstellationFilter(val)}
                    options={availableConstellations}
                />
                <RangeFilterList idPrefix={filterId} fields={RANGE_FIELDS} values={ranges} onChange={setRange} />
            </ObjectFilterBar>

            <UserSettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                location={location}
                camera={camera}
                isLocationCustom={isLocationCustom}
                isCameraCustom={isCameraCustom}
                onLocationChange={setLocation}
                onCameraChange={setCamera}
                onResetLocation={resetLocation}
                onResetCamera={resetCamera}
                date={date}
                onDateChange={setDate}
            />

            <EntryListView<EvaluatedCatalogueEntry>
                entries={displayedEntries}
                columns={columns}
                defaultSort={{ col: 'score', dir: 'desc' }}
                total={filteredEntries.length}
                hasMore={displayedEntries.length < filteredEntries.length}
                onLoadMore={() => setDisplayLimit((prev) => prev + PAGE_SIZE)}
                pageSize={PAGE_SIZE}
                loading={loading}
                error={error}
                topContent={children}
                view={viewMode}
                onViewChange={setViewMode}
                hideViewToggle
            />
        </div>
    );
}
