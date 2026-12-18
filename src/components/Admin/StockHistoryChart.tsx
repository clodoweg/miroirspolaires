/**
 * Évolution du stock du livre dans le temps (`/admin/boutique/stock`).
 *
 * Responsabilité : reconstituer le niveau du stock après chaque mouvement du registre et le tracer en escalier.
 * Sous zéro, ce sont des précommandes à servir. Le détail des valeurs est dans le registre, juste en dessous.
 */
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatDateTime, formatInteger } from '@/lib/admin/formats';
import type { StockMovement } from '@/lib/shop/inventory';
import { DOMAIN_COLORS } from './dashboard/chart-format';

/** Niveau du stock juste après un mouvement (ou au début du registre chargé, ou maintenant). */
export interface StockHistoryPoint {
    time: number;
    stock: number;
    /** Mouvement qui a fait passer à ce niveau ; absent pour le point de départ et celui d'aujourd'hui. */
    movement?: Pick<StockMovement, 'kind' | 'quantity'>;
}

/**
 * Reconstitue le stock après chaque mouvement, du plus ancien au plus récent.
 *
 * POURQUOI à rebours depuis le stock actuel : l'API ne renvoie que les derniers mouvements ; partir de la somme
 * complète garde la courbe juste même quand le registre est tronqué.
 *
 * @param movements - Mouvements du registre, les plus récents en premier (ordre de l'API).
 * @param currentStock - Stock actuel (somme de tous les mouvements).
 * @param now - Instant du dernier point, pour prolonger le palier jusqu'à aujourd'hui.
 * @returns Les points dans l'ordre chronologique, vide sans mouvement.
 */
export function buildStockHistory(
    movements: readonly StockMovement[],
    currentStock: number,
    now: number = Date.now(),
): StockHistoryPoint[] {
    if (movements.length === 0) return [];
    const points: StockHistoryPoint[] = [];
    let stock = currentStock;
    for (const movement of movements) {
        points.push({
            time: Date.parse(movement.createdAt),
            stock,
            movement: { kind: movement.kind, quantity: movement.quantity },
        });
        stock -= movement.quantity;
    }
    const oldest = points[points.length - 1];
    points.push({ time: oldest.time, stock });
    points.reverse();
    points.push({ time: Math.max(now, points[points.length - 1].time), stock: currentStock });
    return points;
}

const AXIS_TICK = { fill: 'var(--color-mp-text-muted)', fontSize: 11 };
const TICK_DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
const X_TICK_COUNT = 6;

/**
 * Graduations régulières de l'axe du temps.
 *
 * POURQUOI : sur un axe numérique, Recharts gradue sinon à chaque mouvement et les dates se chevauchent.
 */
function evenTimeTicks(start: number, end: number): number[] {
    if (end <= start) return [start];
    return Array.from({ length: X_TICK_COUNT }, (_, index) => start + ((end - start) * index) / (X_TICK_COUNT - 1));
}

function HistoryTooltip({
    active,
    payload,
    kindLabels,
}: {
    active?: boolean;
    payload?: { payload: StockHistoryPoint }[];
    kindLabels: Record<StockMovement['kind'], string>;
}) {
    const point = payload?.[0]?.payload;
    if (!active || !point) return null;
    return (
        <div className="rounded-md border border-mp-border bg-mp-bg-secondary px-3 py-2 text-xs shadow-lg">
            <p className="mb-1 font-medium text-mp-text-heading">
                {formatDateTime(new Date(point.time).toISOString())}
            </p>
            {point.movement && (
                <p className="text-mp-text-body">
                    {kindLabels[point.movement.kind]} : {point.movement.quantity > 0 ? '+' : ''}
                    {formatInteger(point.movement.quantity)}
                </p>
            )}
            <p className="text-mp-text-body">
                Stock : <span className="font-mono text-mp-text-heading">{formatInteger(point.stock)}</span>
            </p>
        </div>
    );
}

/**
 * Courbe en escalier du stock. Rien quand le registre a moins d'un mouvement.
 *
 * @param props.movements - Mouvements du registre, les plus récents en premier.
 * @param props.currentStock - Stock actuel.
 * @param props.kindLabels - Libellés des mouvements (infobulle).
 * @returns Le graphique, ou `null`.
 */
export default function StockHistoryChart({
    movements,
    currentStock,
    kindLabels,
    height = 200,
}: {
    movements: readonly StockMovement[];
    currentStock: number;
    kindLabels: Record<StockMovement['kind'], string>;
    height?: number;
}) {
    const points = buildStockHistory(movements, currentStock);
    if (points.length === 0) return null;
    const lowest = Math.min(...points.map((point) => point.stock));
    const highest = Math.max(...points.map((point) => point.stock));
    const color = DOMAIN_COLORS.shop.css;
    return (
        <figure className="flex min-w-0 flex-col gap-2 rounded-lg border border-mp-border bg-mp-bg-secondary p-4">
            <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-sans text-base font-semibold text-mp-text-heading">Évolution du stock</h2>
                <span className="text-xs text-mp-text-muted">
                    De {formatInteger(points[0].stock)} à {formatInteger(currentStock)} exemplaires depuis le{' '}
                    {formatDate(new Date(points[0].time).toISOString())}
                    {lowest < 0 ? ' · sous 0 : précommandes à servir' : ''}
                </span>
            </figcaption>
            {/* POURQUOI masqué aux lecteurs d'écran : chaque valeur est dans le registre, juste en dessous. */}
            <div style={{ height }} aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                        data={points}
                        margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
                        accessibilityLayer={false}
                    >
                        <CartesianGrid vertical={false} stroke="var(--color-mp-border)" />
                        <XAxis
                            dataKey="time"
                            type="number"
                            scale="time"
                            domain={['dataMin', 'dataMax']}
                            ticks={evenTimeTicks(points[0].time, points[points.length - 1].time)}
                            tickFormatter={(time: number) => TICK_DATE_FORMAT.format(time)}
                            tick={AXIS_TICK}
                            tickLine={false}
                            axisLine={{ stroke: 'var(--color-mp-border-light)' }}
                            minTickGap={24}
                        />
                        <YAxis
                            tick={AXIS_TICK}
                            tickLine={false}
                            axisLine={false}
                            allowDecimals={false}
                            domain={[Math.min(0, lowest), 'auto']}
                            width={Math.max(28, (formatInteger(highest).length + 1) * 7 + 8)}
                            tickFormatter={(value: number) => formatInteger(value)}
                        />
                        {lowest < 0 && (
                            <ReferenceLine y={0} stroke="var(--color-mp-text-muted)" strokeDasharray="4 3" />
                        )}
                        <Tooltip
                            cursor={{ stroke: 'var(--color-mp-border-light)' }}
                            content={<HistoryTooltip kindLabels={kindLabels} />}
                        />
                        <Area
                            type="stepAfter"
                            dataKey="stock"
                            stroke={color}
                            strokeWidth={2}
                            fill={color}
                            fillOpacity={0.15}
                            baseValue={0}
                            isAnimationActive={false}
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </figure>
    );
}
