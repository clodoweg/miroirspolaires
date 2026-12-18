/**
 * Graphiques du tableau de bord de l'admin : barres dans le temps, courbe de tendance, classements, progression et
 * jauges de score.
 *
 * Responsabilité : des marques fines et lisibles dans les deux thèmes (couleurs de domaine `--color-mp-domain-*`,
 * encre et grille en jetons `mp-*`), une infobulle au survol et, pour chaque graphique, le tableau de ses données
 * (« Données ») : la couleur ne porte jamais seule l'information.
 */
import { useId, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PeriodUnit, RankingItem, SeriesPoint } from '@/lib/admin/dashboard-period';
import { formatInteger } from '@/lib/admin/formats';
import { STATUS_TEXT_CLASSES } from '../ui/status-tones';
import { formatBucketLabel, formatBucketTick, scoreTone, type DashboardDomain, DOMAIN_COLORS } from './chart-format';

/** Une série d'un graphique en barres. */
export interface BarSeries {
    id: string;
    label: string;
    domain: DashboardDomain;
    points: SeriesPoint[];
}

const AXIS_TICK = { fill: 'var(--color-mp-text-muted)', fontSize: 11 };

/**
 * Pastille de légende : la couleur de la série à côté de son nom.
 */
export function LegendSwatch({ domain, label }: { domain: DashboardDomain; label: ReactNode }) {
    return (
        <span className="inline-flex items-center gap-1.5 text-xs text-mp-text-body">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-sm ${DOMAIN_COLORS[domain].fill}`} />
            {label}
        </span>
    );
}

/**
 * Tableau dépliable des données d'un graphique, pour la lecture d'écran, le daltonisme et la copie des valeurs.
 */
function ChartData({
    caption,
    columns,
    rows,
}: {
    caption: string;
    columns: string[];
    rows: { key: string; cells: ReactNode[] }[];
}) {
    return (
        <details className="text-xs text-mp-text-muted">
            <summary className="cursor-pointer select-none mouse:hover:text-mp-text-heading">Données</summary>
            <div className="mt-2 max-h-56 overflow-auto">
                <table className="w-full border-collapse">
                    <caption className="sr-only">{caption}</caption>
                    <thead>
                        <tr>
                            {columns.map((column, index) => (
                                <th
                                    key={column}
                                    scope="col"
                                    className={`border-b border-mp-border py-1 font-medium text-mp-text-body ${index === 0 ? 'text-left' : 'text-right'}`}
                                >
                                    {column}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr key={row.key}>
                                {row.cells.map((cell, index) => (
                                    <td
                                        key={columns[index]}
                                        className={`py-0.5 tabular-nums ${index === 0 ? 'text-left' : 'text-right'}`}
                                    >
                                        {cell}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    );
}

interface TooltipEntry {
    dataKey?: string | number;
    name?: string | number;
    value?: number | string;
    color?: string;
}

function ChartTooltip({
    active,
    payload,
    label,
    unit,
    format,
}: {
    active?: boolean;
    payload?: TooltipEntry[];
    label?: string | number;
    unit: PeriodUnit;
    format: (value: number) => string;
}) {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-md border border-mp-border bg-mp-bg-secondary px-3 py-2 text-xs shadow-lg">
            <p className="mb-1 font-medium text-mp-text-heading">{formatBucketLabel(String(label), unit)}</p>
            <ul className="flex flex-col gap-0.5">
                {payload.map((entry) => (
                    <li key={String(entry.dataKey)} className="flex items-center gap-2 text-mp-text-body">
                        <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ background: entry.color }} />
                        <span>{entry.name}</span>
                        <span className="ml-auto pl-3 font-mono text-mp-text-heading">
                            {format(Number(entry.value))}
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * Barres dans le temps : une série, ou deux empilées (articles et voyages).
 *
 * @param props.title - Ce que montre le graphique (titre accessible et légende du tableau).
 * @param props.series - Séries, de même longueur et mêmes clés.
 * @param props.unit - Pas des barres (libellés de l'axe).
 * @param props.format - Mise en forme des valeurs (infobulle, tableau).
 * @returns Le graphique, sa légende (dès deux séries) et ses données.
 */
export function TimeBarChart({
    title,
    series,
    unit,
    format = formatInteger,
    axisFormat = format,
    height = 160,
}: {
    title: string;
    series: BarSeries[];
    unit: PeriodUnit;
    format?: (value: number) => string;
    /** Mise en forme des graduations, plus courte que celle des valeurs (euros sans centimes). */
    axisFormat?: (value: number) => string;
    height?: number;
}) {
    const keys = series[0]?.points.map((point) => point.key) ?? [];
    const data = keys.map((key, index) => ({
        key,
        ...Object.fromEntries(series.map((entry) => [entry.id, entry.points[index]?.value ?? 0])),
    }));
    const isStacked = series.length > 1;
    const highest = Math.max(
        0,
        ...data.map((row) => series.reduce((sum, entry) => sum + Number(row[entry.id as keyof typeof row]), 0)),
    );
    // POURQUOI : la largeur de l'axe suit sa plus longue graduation (« 1 000 », « 420 € »), sinon Recharts la coupe ;
    // un caractère de plus pour la graduation arrondie au-dessus du maximum (« 600 € » pour 420 €).
    const axisWidth = Math.max(28, (axisFormat(highest).length + 1) * 7 + 8);
    return (
        <figure className="flex min-w-0 flex-col gap-2">
            <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-mp-text-muted">
                <span>{title}</span>
                {isStacked && (
                    <span className="flex gap-3">
                        {series.map((entry) => (
                            <LegendSwatch key={entry.id} domain={entry.domain} label={entry.label} />
                        ))}
                    </span>
                )}
            </figcaption>
            <div style={{ height }} aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                    {/* POURQUOI `accessibilityLayer={false}` : sinon Recharts rend le SVG focusable (tabindex) dans un bloc
                        masqué aux lecteurs d'écran ; les valeurs leur sont données par le tableau `ChartData`. */}
                    <BarChart
                        data={data}
                        margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                        barCategoryGap="20%"
                        accessibilityLayer={false}
                    >
                        <CartesianGrid vertical={false} stroke="var(--color-mp-border)" />
                        <XAxis
                            dataKey="key"
                            tickFormatter={(key: string) => formatBucketTick(key, unit)}
                            tick={AXIS_TICK}
                            tickLine={false}
                            axisLine={{ stroke: 'var(--color-mp-border-light)' }}
                            interval="preserveStartEnd"
                            minTickGap={12}
                        />
                        <YAxis
                            tick={AXIS_TICK}
                            tickLine={false}
                            axisLine={false}
                            allowDecimals={false}
                            width={axisWidth}
                            tickFormatter={(value: number) => axisFormat(value)}
                        />
                        <Tooltip
                            cursor={{ fill: 'var(--color-mp-surface)' }}
                            content={<ChartTooltip unit={unit} format={format} />}
                        />
                        {series.map((entry, index) => (
                            <Bar
                                key={entry.id}
                                dataKey={entry.id}
                                name={entry.label}
                                stackId={isStacked ? 'stack' : undefined}
                                fill={DOMAIN_COLORS[entry.domain].css}
                                // POURQUOI : coins arrondis seulement en bout de barre (segment du haut d'une pile).
                                radius={!isStacked || index === series.length - 1 ? [4, 4, 0, 0] : 0}
                                // POURQUOI : un liseré de la couleur du fond sépare les segments empilés.
                                stroke={isStacked ? 'var(--color-mp-bg-secondary)' : undefined}
                                strokeWidth={isStacked ? 1 : 0}
                                maxBarSize={28}
                                isAnimationActive={false}
                            />
                        ))}
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <ChartData
                caption={title}
                columns={['Période', ...series.map((entry) => entry.label)]}
                rows={data
                    .filter((row) => series.some((entry) => Number(row[entry.id as keyof typeof row]) !== 0))
                    .map((row) => ({
                        key: row.key,
                        cells: [
                            formatBucketLabel(row.key, unit),
                            ...series.map((entry) => format(Number(row[entry.id as keyof typeof row]))),
                        ],
                    }))}
            />
        </figure>
    );
}

/**
 * Petite courbe de tendance, sans axe (tuiles de chiffres clés, historique des scores).
 *
 * @param props.points - Série.
 * @param props.domain - Couleur de la courbe.
 * @returns Le SVG, décoratif : la valeur est écrite à côté.
 */
export function Sparkline({
    points,
    domain,
    className = 'h-8 w-full',
    range,
    area = true,
}: {
    points: number[];
    domain: DashboardDomain;
    className?: string;
    /** Échelle fixe (0 à 100 pour un score) ; sinon de zéro au plus haut point. */
    range?: [number, number];
    /** Remplissage sous la courbe (désactivé pour une ligne de score proche du plafond). */
    area?: boolean;
}) {
    const gradientId = useId();
    if (points.length < 2) return <div className={className} aria-hidden="true" />;
    const max = range ? range[1] : Math.max(...points);
    const min = range ? range[0] : Math.min(0, ...points);
    const span = max - min || 1;
    const coordinates = points.map((value, index) => [
        (index / (points.length - 1)) * 100,
        30 - ((value - min) / span) * 28,
    ]);
    const line = coordinates.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
    const color = DOMAIN_COLORS[domain].css;
    return (
        <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={className} aria-hidden="true">
            <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
            </defs>
            {area && <polygon points={`0,32 ${line} 100,32`} fill={`url(#${gradientId})`} />}
            <polyline
                points={line}
                fill="none"
                stroke={color}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
            />
        </svg>
    );
}

/**
 * Classement en barres horizontales (types d'objets, matériel, pages vues…).
 *
 * @param props.title - Ce que montre le classement.
 * @param props.items - Entrées, déjà triées.
 * @param props.domain - Couleur des barres.
 * @param props.format - Mise en forme des valeurs.
 * @returns La liste, ou un texte quand elle est vide.
 */
export function RankingBars({
    title,
    items,
    domain,
    format = formatInteger,
    empty = 'Rien sur la période.',
}: {
    title: string;
    items: RankingItem[];
    domain: DashboardDomain;
    format?: (value: number) => string;
    empty?: string;
}) {
    const max = Math.max(1, ...items.map((item) => item.value));
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <h3 className="font-sans text-xs font-semibold tracking-wide text-mp-text-muted uppercase">{title}</h3>
            {items.length === 0 ? (
                <p className="text-xs text-mp-text-muted">{empty}</p>
            ) : (
                <ul className="flex flex-col gap-1.5">
                    {items.map((item) => (
                        <li key={item.label} className="flex flex-col items-stretch gap-0.5">
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                                <span className="truncate text-mp-text-body" title={item.label}>
                                    {item.label}
                                </span>
                                <span className="font-mono text-mp-text-heading">{format(item.value)}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-mp-border-light" aria-hidden="true">
                                <div
                                    className={`h-full rounded-full ${DOMAIN_COLORS[domain].fill}`}
                                    style={{ width: `${Math.max(2, (item.value / max) * 100)}%` }}
                                />
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/**
 * Progression vers un total (complétude des fiches).
 *
 * @param props.items - Libellé, fait et total.
 * @returns Une barre par entrée, avec « fait / total » écrit.
 */
export function ProgressList({
    title,
    items,
    domain,
}: {
    title: string;
    items: { id: string; label: string; done: number; total: number }[];
    domain: DashboardDomain;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <h3 className="font-sans text-xs font-semibold tracking-wide text-mp-text-muted uppercase">{title}</h3>
            <ul className="flex flex-col gap-1.5">
                {items.map((item) => {
                    const ratio = item.total > 0 ? item.done / item.total : 0;
                    const isComplete = item.total > 0 && item.done === item.total;
                    return (
                        <li key={item.id} className="flex flex-col items-stretch gap-0.5">
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                                <span className="truncate text-mp-text-body">{item.label}</span>
                                <span
                                    className={`font-mono ${isComplete ? STATUS_TEXT_CLASSES.success : 'text-mp-text-heading'}`}
                                >
                                    {isComplete ? '✓ ' : ''}
                                    {formatInteger(item.done)} / {formatInteger(item.total)}
                                </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-mp-border-light" aria-hidden="true">
                                <div
                                    className={`h-full rounded-full ${DOMAIN_COLORS[domain].fill}`}
                                    style={{ width: `${ratio * 100}%` }}
                                />
                            </div>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/**
 * Jauge circulaire d'un score de 0 à 100, colorée selon les seuils de Lighthouse (et le symbole de l'état).
 *
 * @param props.label - Nom du score.
 * @param props.score - Valeur, `null` si inconnue.
 * @returns La jauge et son libellé.
 */
export function ScoreRing({ label, score }: { label: string; score: number | null }) {
    const tone = score === null ? null : scoreTone(score);
    const toneClass =
        tone && tone !== 'neutral' && tone !== 'pending' && tone !== 'muted'
            ? STATUS_TEXT_CLASSES[tone]
            : 'text-mp-text-muted';
    const circumference = 2 * Math.PI * 16;
    const symbol = tone === 'success' ? '✓' : tone === 'warning' ? '!' : tone === 'danger' ? '×' : '';
    return (
        <div className="flex flex-col items-center gap-1 text-center">
            <div className={`relative h-14 w-14 ${toneClass}`}>
                <svg viewBox="0 0 40 40" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle cx="20" cy="20" r="16" fill="none" stroke="var(--color-mp-border-light)" strokeWidth="3" />
                    {score !== null && (
                        <circle
                            cx="20"
                            cy="20"
                            r="16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeDasharray={`${(score / 100) * circumference} ${circumference}`}
                        />
                    )}
                </svg>
                <span className="absolute inset-0 flex items-center justify-center font-mono text-sm text-mp-text-heading">
                    {score ?? '–'}
                </span>
            </div>
            <span className="text-xs text-mp-text-muted">
                {symbol && (
                    <span className={`${toneClass} mr-0.5`} aria-hidden="true">
                        {symbol}
                    </span>
                )}
                {label}
            </span>
        </div>
    );
}
