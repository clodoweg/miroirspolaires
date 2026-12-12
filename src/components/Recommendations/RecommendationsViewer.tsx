/**
 * @file src/components/Recommendations/RecommendationsViewer.tsx
 * @description Composant interactif pour la consultation et le filtrage des recommandations d'observation.
 *
 * POURQUOI : Présente à l'astronome amateur la liste calculée des cibles remarquables (score 0-100),
 * intégrée dans une barre d'outils et de filtrage unifiée (ObjectFilterBar), synchronisée avec
 * la localisation et le matériel de l'utilisateur.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { UserSettingsModal } from '@/components/Settings/UserSettingsBar';
import { ObservabilityModal } from '@/components/UI/ObservabilityModal';
import { useUserSettings } from '@/lib/settings/useUserSettings';
import type { ObsLocation } from '@/lib/objects/observation';
import type { Recommendation } from '@/lib/recommendations/score';
import EntryListView, { defaultCatalogueColumns, type ListColumn } from '@/components/Catalogues/EntryListView';
import { getConstellationName } from '@/lib/constellations';
import { formatMonthYear } from '@/lib/format';
import {
    COMPATIBILITY_FILTER_OPTIONS,
    VISIBILITY_FILTER_OPTIONS,
    filterByRange,
    optionLabel,
    type CompatibilityFilter,
    type VisibilityFilter,
} from '@/lib/objects/small-bodies';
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
} from '@/components/Catalogues/deep-sky';
import ObjectFilterBar, { type ActiveFilterChip } from '@/components/Filters/ObjectFilterBar';
import {
    RangeFilterList,
    buildRangeChips,
    emptyRangeValues,
    type RangeFilterChip,
    type RangeFilterField,
} from '@/components/Objects/small-bodies/RangeFilters';
import CustomSelect from '@/components/UI/CustomSelect';
import { quantizeCoordinate, quantizeDateToHour } from '@/lib/recommendations/query';

interface ApiResponse {
    referenceMonthStart: string;
    items: Recommendation[];
    poolSize: number;
    location: ObsLocation;
}

interface InitialPayload {
    referenceMonthStart: string;
    items: Recommendation[];
    poolSize: number;
    location: ObsLocation;
}

interface Props {
    initialData?: InitialPayload | null;
    initialDate?: string;
}

const OFFSET_COLOR: Record<number, string> = {
    [-1]: 'text-mp-text-secondary',
    [0]: 'text-emerald-300',
    [1]: 'text-mp-accent',
};

export interface EvaluatedRecommendation extends Recommendation {
    feasibility: DeepSkyFeasibility;
}

type RangeKey =
    | 'minMag'
    | 'maxMag'
    | 'minNightHours'
    | 'maxNightHours'
    | 'minSize'
    | 'maxSize'
    | 'minPeakAlt'
    | 'maxPeakAlt'
    | 'minScore'
    | 'maxScore';

const RANGE_FIELDS: RangeFilterField<RangeKey>[] = [
    { label: 'Magnitude (min-max)', minKey: 'minMag', maxKey: 'maxMag', step: '0.5' },
    { label: 'Nuit > 30° (heures min-max)', minKey: 'minNightHours', maxKey: 'maxNightHours', step: '0.5' },
    { label: 'Taille apparente (′ min-max)', minKey: 'minSize', maxKey: 'maxSize', step: '1' },
    { label: 'Hauteur Max (° min-max)', minKey: 'minPeakAlt', maxKey: 'maxPeakAlt' },
    { label: 'Score (0-100 min-max)', minKey: 'minScore', maxKey: 'maxScore', min: '0', max: '100' },
];

const RANGE_CHIPS: RangeFilterChip<RangeKey>[] = [
    { key: 'minMag', label: 'Mag Min', suffix: '' },
    { key: 'maxMag', label: 'Mag Max', suffix: '' },
    { key: 'minNightHours', label: 'Nuit > 30° Min', suffix: 'h' },
    { key: 'maxNightHours', label: 'Nuit > 30° Max', suffix: 'h' },
    { key: 'minSize', label: 'Taille Min', suffix: '′' },
    { key: 'maxSize', label: 'Taille Max', suffix: '′' },
    { key: 'minPeakAlt', label: 'Hauteur Min', suffix: '°' },
    { key: 'maxPeakAlt', label: 'Hauteur Max', suffix: '°' },
    { key: 'minScore', label: 'Score Min', suffix: '' },
    { key: 'maxScore', label: 'Score Max', suffix: '' },
];

const PAGE_SIZE = 100;

export default function RecommendationsViewer({ initialData = null, initialDate }: Props) {
    const filterId = useId();
    const { location, camera, isLocationCustom, isCameraCustom, setLocation, setCamera, resetLocation, resetCamera } =
        useUserSettings();
    const [date, setDate] = useState<Date>(() => (initialDate ? new Date(initialDate) : new Date()));
    const [items, setItems] = useState<Recommendation[]>(initialData?.items ?? []);
    const [reference, setReference] = useState<Date | null>(
        initialData ? new Date(initialData.referenceMonthStart) : null,
    );
    const [poolSize, setPoolSize] = useState<number | null>(initialData?.poolSize ?? null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isSynthModalOpen, setIsSynthModalOpen] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>('table');
    const [displayLimit, setDisplayLimit] = useState(PAGE_SIZE);

    // Filtres principaux & avancés
    const [typeFilter, setTypeFilter] = useState('all');
    const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
    const [compatibilityFilter, setCompatibilityFilter] = useState<CompatibilityFilter>('all');
    const [constellationFilter, setConstellationFilter] = useState('all');
    const [catalogueFilter, setCatalogueFilter] = useState('all');
    const [ranges, setRanges] = useState(() => emptyRangeValues(RANGE_FIELDS));

    const setRange = useCallback((key: RangeKey, value: string) => {
        setRanges((prev) => ({ ...prev, [key]: value }));
    }, []);

    const skipInitialFetch = useRef(!!initialData);

    const fetchRecs = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const params = new URLSearchParams({
                // POURQUOI : valeurs quantifiées pour partager le cache CDN de la route entre visiteurs.
                lat: String(quantizeCoordinate(location?.lat ?? 48.8566)),
                lon: String(quantizeCoordinate(location?.lon ?? 2.3522)),
                name: location?.name ?? 'Paris',
                date: quantizeDateToHour(date).toISOString(),
            });
            if (import.meta.env.DEV) params.set('_cb', String(Date.now()));
            const res = await fetch(`/api/recommendations?${params.toString()}`);
            const payload: ApiResponse | { error: string } = await res.json();
            if (!res.ok) {
                setError(('error' in payload && payload.error) || `Erreur ${res.status}`);
                return;
            }
            const data = payload as ApiResponse;
            setItems(data.items);
            setReference(new Date(data.referenceMonthStart));
            setPoolSize(data.poolSize);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setLoading(false);
        }
    }, [location, date]);

    useEffect(() => {
        if (skipInitialFetch.current) {
            skipInitialFetch.current = false;
            return;
        }
        fetchRecs();
    }, [fetchRecs]);

    // Évaluation de la faisabilité pour chaque recommandation selon le matériel
    const evaluatedItems = useMemo<EvaluatedRecommendation[]>(() => {
        const limitMagPhoto = deepSkyPhotoLimitMagnitude(camera);
        return items.map((rec) => ({
            ...rec,
            feasibility: evaluateDeepSkyFeasibility(
                rec.peakAltDeg,
                rec.mag,
                limitMagPhoto,
                (rec.nightHoursAbove30 ?? 0) === 0,
            ),
        }));
    }, [items, camera]);

    const availableTypes = useMemo(() => deepSkyTypeOptions(items), [items]);
    const availableConstellations = useMemo(() => deepSkyConstellationOptions(items), [items]);

    const availableCatalogues = useMemo(() => {
        const set = new Set<string>();
        items.forEach((it) => {
            if (it.catalogue) set.add(it.catalogue);
        });
        const list = Array.from(set)
            .map((c) => ({
                value: c,
                label: c.toUpperCase(),
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
        return [{ value: 'all', label: 'Tous' }, ...list];
    }, [items]);

    const filtered = useMemo(() => {
        let result = evaluatedItems.filter(
            (it) =>
                matchesDeepSkyQuery(it, query, typeFilter) &&
                (constellationFilter === 'all' || it.constellation === constellationFilter) &&
                (catalogueFilter === 'all' || it.catalogue?.toLowerCase() === catalogueFilter.toLowerCase()) &&
                matchesDeepSkyVisibility(it.peakAltDeg, visibilityFilter) &&
                (compatibilityFilter === 'all' || it.feasibility.status === compatibilityFilter),
        );
        result = filterByRange(result, ranges.minMag, ranges.maxMag, (it) => it.mag ?? NaN);
        result = filterByRange(result, ranges.minNightHours, ranges.maxNightHours, (it) => it.nightHoursAbove30 ?? 0);
        result = filterByRange(result, ranges.minSize, ranges.maxSize, (it) => it.sizeArcmin ?? NaN);
        result = filterByRange(result, ranges.minPeakAlt, ranges.maxPeakAlt, (it) => it.peakAltDeg);
        return filterByRange(result, ranges.minScore, ranges.maxScore, (it) => it.score ?? 0);
    }, [
        evaluatedItems,
        query,
        typeFilter,
        constellationFilter,
        catalogueFilter,
        visibilityFilter,
        compatibilityFilter,
        ranges,
    ]);

    useEffect(() => {
        setDisplayLimit(PAGE_SIZE);
    }, [query, typeFilter, constellationFilter, catalogueFilter, visibilityFilter, compatibilityFilter, ranges]);

    const displayedRecommendations = useMemo(() => {
        return filtered.slice(0, displayLimit);
    }, [filtered, displayLimit]);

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
        if (catalogueFilter !== 'all') {
            chips.push({ key: 'catalogueFilter', label: 'Catalogue', value: catalogueFilter.toUpperCase() });
        }
        return [...chips, ...buildRangeChips(ranges, RANGE_CHIPS)];
    }, [typeFilter, visibilityFilter, compatibilityFilter, constellationFilter, catalogueFilter, ranges]);

    const handleClearFilterChip = useCallback(
        (key: string) => {
            if (key === 'typeFilter') setTypeFilter('all');
            else if (key === 'visibilityFilter') setVisibilityFilter('all');
            else if (key === 'compatibilityFilter') setCompatibilityFilter('all');
            else if (key === 'constellationFilter') setConstellationFilter('all');
            else if (key === 'catalogueFilter') setCatalogueFilter('all');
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
        setCatalogueFilter('all');
        setRanges(emptyRangeValues(RANGE_FIELDS));
    }, []);

    const columns = useMemo<ListColumn<EvaluatedRecommendation>[]>(() => {
        const base = defaultCatalogueColumns<EvaluatedRecommendation>();

        const feasibilityCol = feasibilityColumn<EvaluatedRecommendation>();
        const scoreCol = scoreColumn<EvaluatedRecommendation>(
            "Score d'observabilité (0-100) basé sur l'altitude maximale au zénith (>30°), la durée utile nocturne, la taille apparente de l'objet et la période de visibilité optimale.",
        );

        const trailingCols: ListColumn<EvaluatedRecommendation>[] = [
            {
                key: 'peakMonth',
                header: 'Mois',
                align: 'left',
                sortKey: 'peakMonth',
                compare: (a, b) => new Date(a.peakMonthStart).getTime() - new Date(b.peakMonthStart).getTime(),
                cellClassName: 'whitespace-nowrap text-left',
                hideOnMobile: true,
                render: (e) => (
                    <span className={OFFSET_COLOR[e.peakOffset]}>{formatMonthYear(new Date(e.peakMonthStart))}</span>
                ),
            },
            {
                key: 'peakAlt',
                header: 'Hauteur',
                align: 'right',
                sortKey: 'peakAlt',
                compare: (a, b) => a.peakAltDeg - b.peakAltDeg,
                cellClassName: 'text-xs text-mp-text-muted font-sans whitespace-nowrap text-right',
                hideOnMobile: true,
                render: (e) => `${e.peakAltDeg.toFixed(0)}°`,
            },
            {
                key: 'nightHoursAbove30',
                header: 'Nuit > 30°',
                align: 'right',
                sortKey: 'nightHoursAbove30',
                compare: (a, b) => (a.nightHoursAbove30 ?? 0) - (b.nightHoursAbove30 ?? 0),
                cellClassName: 'text-xs text-mp-text-muted font-sans whitespace-nowrap text-right',
                hideOnMobile: true,
                render: (e) => (typeof e.nightHoursAbove30 === 'number' ? `${e.nightHoursAbove30}h` : '—'),
            },
        ];

        const filteredBase = base.filter(
            (c) =>
                !['bestMonth', 'bestMonthMaxAlt', 'ra', 'dec', 'commonName', 'category', 'constellation'].includes(
                    c.key,
                ),
        );

        return [...filteredBase, feasibilityCol, scoreCol, ...trailingCols];
    }, []);

    return (
        <div className="space-y-8">
            <ObjectFilterBar
                query={query}
                onQueryChange={setQuery}
                searchPlaceholder="Filtrer (nom, type, constellation, description…)"
                isLoading={loading}
                showAdvanced={isFilterOpen}
                onToggleAdvanced={() => setIsFilterOpen((prev) => !prev)}
                activeFilters={activeFilterChips}
                onClearFilter={handleClearFilterChip}
                onReset={handleResetFilters}
                onOpenSettings={() => setIsSettingsOpen(true)}
                isSettingsCustom={isLocationCustom || isCameraCustom}
                onOpenSynth={() => setIsSynthModalOpen(true)}
                rightControls={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
            >
                {/* 1. Type */}
                <CustomSelect
                    label="Type"
                    value={typeFilter}
                    onChange={(val) => setTypeFilter(val)}
                    options={availableTypes}
                />

                {/* 2. Visibilité */}
                <CustomSelect
                    label="Visibilité"
                    value={visibilityFilter}
                    onChange={(val) => setVisibilityFilter(val as VisibilityFilter)}
                    options={VISIBILITY_FILTER_OPTIONS}
                />

                {/* 3. Faisabilité */}
                <CustomSelect
                    label="Faisabilité"
                    value={compatibilityFilter}
                    onChange={(val) => setCompatibilityFilter(val as CompatibilityFilter)}
                    options={COMPATIBILITY_FILTER_OPTIONS}
                />

                {/* 4. Constellation */}
                <CustomSelect
                    label="Constellation"
                    value={constellationFilter}
                    onChange={(val) => setConstellationFilter(val)}
                    options={availableConstellations}
                />

                {/* Catalogue */}
                <CustomSelect
                    label="Catalogue"
                    value={catalogueFilter}
                    onChange={(val) => setCatalogueFilter(val)}
                    options={availableCatalogues}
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

            {/* Modale de Synthèse d'Observabilité */}
            <ObservabilityModal
                isOpen={isSynthModalOpen}
                onClose={() => setIsSynthModalOpen(false)}
                title="Fenêtre d'observation & Synthèse"
            >
                {reference && (
                    <div className="space-y-4">
                        <div className="space-y-1 rounded-xl border border-mp-glass-border bg-mp-glass-bg p-3.5">
                            <span className="block text-xs text-mp-text-muted">Fenêtre d'observation optimale</span>
                            <p className="font-medium text-mp-text-body">
                                Objets dont la culmination en pleine nuit tombe entre{' '}
                                <span className="font-semibold text-mp-accent">
                                    {formatMonthYear(new Date(reference.getFullYear(), reference.getMonth() - 1, 1))}
                                </span>{' '}
                                et{' '}
                                <span className="font-semibold text-mp-accent">
                                    {formatMonthYear(new Date(reference.getFullYear(), reference.getMonth() + 1, 1))}
                                </span>
                                , depuis <span className="font-semibold text-mp-accent">{location.name}</span>.
                            </p>
                        </div>
                        {poolSize !== null && (
                            <div className="space-y-1 rounded-xl border border-mp-glass-border bg-mp-glass-bg p-3.5">
                                <span className="block text-xs text-mp-text-muted">Base de données & Critères</span>
                                <p className="text-xs leading-relaxed text-mp-text-muted">
                                    Pool analysé : {poolSize} objets issus de l'ensemble des catalogues du ciel profond
                                    (Messier, Caldwell, NGC, IC, Sharpless, Barnard, Arp, vdB, RCW, HCG, Cederblad, OCL,
                                    PN, Abell, GC…). Seuil minimum de hauteur locale : 30°.
                                </p>
                            </div>
                        )}
                    </div>
                )}
            </ObservabilityModal>

            <EntryListView<EvaluatedRecommendation>
                entries={displayedRecommendations}
                columns={columns}
                defaultSort={{ col: 'score', dir: 'desc' }}
                total={filtered.length}
                hasMore={displayedRecommendations.length < filtered.length}
                onLoadMore={() => setDisplayLimit((prev) => prev + PAGE_SIZE)}
                pageSize={PAGE_SIZE}
                loading={loading}
                error={error}
                view={viewMode}
                onViewChange={setViewMode}
                hideViewToggle
            />
        </div>
    );
}
