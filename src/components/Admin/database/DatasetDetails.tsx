/**
 * Contenu d'une page de table Turso : chiffres clés, valeurs extrêmes, répartitions et sources.
 *
 * Responsabilité : décrire chaque jeu de données (libellés, unités, précisions, sources) ; la mise en forme est
 * dans `DatasetCards.tsx` et les actions de mise à jour restent dans `DatabasePanel.tsx`, qui les passe ici.
 */
import type { ReactNode } from 'react';
import Card from '../ui/Card';
import StatTile from '../ui/StatTile';
import { formatBytes } from '@/lib/admin/format-bytes';
import { formatDate, formatDecimal, formatInteger, formatRelative } from '@/lib/admin/formats';
import { ExtremesCard, ShareCard, SourcesCard, type DataSource, type ExtremeRow, type ShareItem } from './DatasetCards';
import type { ActiveTab, DBStats } from './types';

const TYPE_LABELS: Record<string, string> = {
    eclipsing: 'Binaires à éclipses',
    cepheid: 'Céphéides',
    mira: 'Miras (longue période)',
    semiregular: 'Semi-régulières',
    cataclysmique: 'Cataclysmiques (UG)',
    other: 'Autres ou non classées',
};

const EXOPLANET_SOURCES: DataSource[] = [
    {
        name: 'NASA Exoplanet Archive',
        description:
            'Référence pour les exoplanètes confirmées : paramètres physiques, magnitude de l’étoile hôte, méthode de découverte et coordonnées.',
        detail: 'Filtre : confirmées et candidates TESS',
    },
    {
        name: 'Profils Miroirs Polaires',
        description:
            'Planètes clés (51 Peg b, HD 189733 b…) avec une description rédigée en français et un nom d’usage.',
        detail: 'Fusionnés par identifiant',
    },
];

const variableStarSources = (maxMag: number): DataSource[] => [
    {
        name: 'AAVSO VSX (B/vsx)',
        description:
            'Index international des étoiles variables : type de variabilité, amplitudes, époques et périodes.',
        detail: `Filtre : magnitude ≤ ${formatDecimal(maxMag, 1)}`,
    },
    {
        name: 'Gaia DR3 (I/355)',
        description:
            'Astrométrie de l’ESA : le cross-match CDS XMatch associe chaque étoile à sa parallaxe pour en tirer la distance.',
        detail: 'Cross-match spatial, rayon 3″',
    },
    {
        name: 'ASAS-SN, ZTF, AAVSO LCG',
        description: 'Relevés photométriques : les fiches du site pointent vers leurs courbes de lumière.',
        detail: 'Liens générés à partir des coordonnées',
    },
];

const COMET_SOURCES: DataSource[] = [
    {
        name: 'Minor Planet Center (UAI)',
        description: 'CometEls.txt fournit les éléments képlériens qui servent à calculer les orbites.',
        detail: 'Éléments orbitaux sur une ligne',
    },
    {
        name: 'JPL Small-Body Database (NASA)',
        description: 'Base des petits corps du JPL, liée depuis chaque comète pour vérification.',
        detail: 'Liens de référence',
    },
];

const ASTEROID_SOURCES: DataSource[] = [
    {
        name: 'Minor Planet Center (UAI)',
        description: 'PHA.txt fournit les éléments orbitaux de référence des petites planètes.',
        detail: 'Éléments orbitaux sur une ligne',
    },
    {
        name: 'JPL Small-Body Database (NASA)',
        description: 'Liée depuis chaque astéroïde vers ses éphémérides et sa vue 3D.',
        detail: 'Liens de référence',
    },
];

const toShareItems = (constellations: { name: string; count: number }[]): ShareItem[] =>
    constellations.map(({ name, count }) => ({ label: name, count }));

interface Props {
    dataset: ActiveTab;
    stats: DBStats;
    /** Carte « Mise à jour », construite par le panneau qui sait lancer les scripts. */
    updateCard: ReactNode;
}

/**
 * Corps d'une page de table.
 *
 * @param props.dataset - Table affichée.
 * @param props.stats - Réponse de `/api/admin/database/stats`.
 * @param props.updateCard - Actions de mise à jour, en tête de la colonne de droite.
 * @returns Le contenu de la page.
 */
export default function DatasetDetails({ dataset, stats, updateCard }: Props) {
    const table = stats[dataset];
    let tiles: ReactNode;
    let extremesTitle = 'Valeurs extrêmes';
    let extremes: ExtremeRow[];
    let side: ReactNode;
    let sources: DataSource[];

    if (dataset === 'exoplanets') {
        const exoplanets = stats.exoplanets;
        tiles = (
            <>
                <StatTile label="Confirmées" value={formatInteger(exoplanets.confirmedCount ?? 0)} />
                <StatTile label="Candidates TESS" value={formatInteger(exoplanets.candidateCount ?? 0)} />
                <StatTile
                    label="Noms d’usage"
                    value={formatInteger(exoplanets.historicalCount)}
                    hint="profils rédigés à la main"
                />
            </>
        );
        extremes = [
            { id: 'distance', label: 'Distance', range: exoplanets.stats.distance, digits: [1, 0, 1], unit: 'al' },
            { id: 'period', label: 'Période orbitale', range: exoplanets.stats.period, digits: [4, 0, 2], unit: 'j' },
            {
                id: 'mass',
                label: 'Masse',
                range: exoplanets.stats.mass,
                digits: [4, 2, 2],
                unit: (
                    <>
                        M<sub>J</sub>
                    </>
                ),
            },
            {
                id: 'radius',
                label: 'Rayon',
                range: exoplanets.stats.radius,
                digits: [3, 2, 2],
                unit: (
                    <>
                        R<sub>J</sub>
                    </>
                ),
            },
            { id: 'vmag', label: 'Magnitude de l’étoile hôte', range: exoplanets.stats.vMag, digits: [2, 2, 2] },
        ];
        side = (
            <ShareCard
                title="Constellations les plus riches"
                items={toShareItems(exoplanets.topConstellations)}
                unit="cibles"
            />
        );
        sources = EXOPLANET_SOURCES;
    } else if (dataset === 'variableStars') {
        const variableStars = stats.variableStars;
        const families: ShareItem[] = Object.entries(variableStars.typesDistribution)
            .sort((a, b) => b[1] - a[1])
            .map(([type, count]) => ({ label: TYPE_LABELS[type] ?? type, count }));
        tiles = (
            <>
                <StatTile label="Magnitude limite" value={`≤ ${formatDecimal(variableStars.maxMagLimit, 1)}`} />
                <StatTile label="Familles" value={formatInteger(families.length)} />
            </>
        );
        extremes = [
            { id: 'distance', label: 'Distance', range: variableStars.stats.distance, digits: [1, 0, 1], unit: 'al' },
            {
                id: 'period',
                label: 'Période de variabilité',
                range: variableStars.stats.period,
                digits: [4, 0, 2],
                unit: 'j',
            },
            { id: 'bright', label: 'Éclat maximal', range: variableStars.stats.vMagMin, digits: [2, 2, 2], unit: 'V' },
            { id: 'faint', label: 'Éclat minimal', range: variableStars.stats.vMagMax, digits: [2, 2, 2], unit: 'V' },
            {
                id: 'amplitude',
                label: 'Amplitude (Δm)',
                range: variableStars.stats.amplitude,
                digits: [2, 2, 2],
                unit: 'mag',
            },
        ];
        side = (
            <>
                <ShareCard title="Familles" items={families} total={variableStars.count} />
                <ShareCard
                    title="Constellations les plus riches"
                    items={toShareItems(variableStars.topConstellations)}
                    unit="cibles"
                />
            </>
        );
        sources = variableStarSources(variableStars.maxMagLimit);
    } else if (dataset === 'comets') {
        const comets = stats.comets;
        tiles = (
            <>
                <StatTile label="Périodiques" value={formatInteger(comets.periodicCount ?? 0)} />
                <StatTile label="Non périodiques" value={formatInteger(comets.nonPeriodicCount ?? 0)} />
            </>
        );
        extremesTitle = 'Paramètres orbitaux extrêmes';
        extremes = [
            { id: 'q', label: 'Distance au périhélie (q)', range: comets.stats.q, digits: [3, 2, 2], unit: 'UA' },
            { id: 'e', label: 'Excentricité (e)', range: comets.stats.e, digits: [4, 4, 4] },
            { id: 'mag', label: 'Magnitude absolue (g)', range: comets.stats.mag, digits: [1, 1, 1] },
        ];
        side = (
            <ShareCard
                title="Classification"
                total={comets.count}
                items={[
                    { label: 'Périodiques (e < 0,9)', count: comets.periodicCount ?? 0 },
                    { label: 'Non périodiques (e ≥ 0,9)', count: comets.nonPeriodicCount ?? 0 },
                ]}
            />
        );
        sources = COMET_SOURCES;
    } else {
        const asteroids = stats.asteroids;
        extremesTitle = 'Paramètres orbitaux extrêmes';
        extremes = [
            { id: 'a', label: 'Demi-grand axe (a)', range: asteroids.stats.a, digits: [3, 2, 2], unit: 'UA' },
            { id: 'e', label: 'Excentricité (e)', range: asteroids.stats.e, digits: [4, 4, 4] },
            { id: 'h', label: 'Magnitude absolue (H)', range: asteroids.stats.h, digits: [1, 1, 1] },
        ];
        side = (
            <Card title="Périmètre">
                <p className="text-sm text-mp-text-body">
                    Géocroiseurs (NEA), objets distants (centaures, transneptuniens) et orbites inhabituelles référencés
                    par le Minor Planet Center.
                </p>
            </Card>
        );
        sources = ASTEROID_SOURCES;
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">
                <StatTile
                    label="Entrées"
                    value={formatInteger(table.count)}
                    hint={`${formatBytes(table.sizeBytes)} estimés`}
                />
                {tiles}
                <StatTile
                    label="Dernière mise à jour"
                    value={table.mtime ? formatDate(table.mtime) : 'Jamais'}
                    hint={table.mtime ? formatRelative(table.mtime) : undefined}
                />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
                <ExtremesCard title={extremesTitle} rows={extremes} className="self-start lg:col-span-2" />
                <div className="flex min-w-0 flex-col gap-4">
                    {updateCard}
                    {side}
                </div>
                <SourcesCard sources={sources} className="lg:col-span-3" />
            </div>
        </div>
    );
}
