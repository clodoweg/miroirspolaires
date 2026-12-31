/**
 * Page Audience de l'admin : toutes les statistiques d'Umami pour une période.
 *
 * Responsabilité : afficher ce que renvoie `/api/admin/audience?periode=` (`fetchAudienceReport`) : visiteurs en
 * ligne, chiffres clés comparés à la période précédente, visiteurs et pages vues dans le temps, puis chaque
 * répartition (pages, sources, lieux, technique, événements). Réutilise les graphiques du tableau de bord
 * (`dashboard/`), en teinte « audience », lisibles dans les deux thèmes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
    AUDIENCE_PERIODS,
    parseDashboardPeriod,
    type DashboardPeriod,
    type PeriodTotal,
    type PeriodUnit,
    type SeriesPoint,
} from '@/lib/admin/dashboard-period';
import { formatDecimal, formatInteger, pluralize } from '@/lib/admin/formats';
import type { AudienceBreakdown, AudienceBreakdownGroup, AudienceReport } from '@/lib/admin/umami-client';
import ConfigurationNotice from './ConfigurationNotice';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import Callout from './ui/Callout';
import FilterBar from './ui/FilterBar';
import HelpText from './ui/HelpText';
import StatusBadge from './ui/StatusBadge';
import { AUDIENCE_COLORS, describeComparison, type DashboardDomain } from './dashboard/chart-format';
import { RankingBars, Sparkline, TimeBarChart } from './dashboard/charts';
import { BOT_COUNTRIES_NOTE, DeltaText, DomainCard, formatDuration, formatPercent } from './dashboard/DashboardCards';

const DEFAULT_PERIOD: DashboardPeriod = '30d';
/** Lignes visibles d'une répartition avant « Tout afficher ». */
const VISIBLE_ROWS = 8;

const GROUPS: { id: AudienceBreakdownGroup; title: string; empty?: string }[] = [
    { id: 'pages', title: 'Pages' },
    { id: 'sources', title: 'Sources' },
    { id: 'lieux', title: 'Lieux et langues' },
    { id: 'technique', title: 'Appareils et navigateurs' },
    {
        id: 'evenements',
        title: 'Événements',
        empty: 'Aucun clic suivi sur la période.',
    },
];

// POURQUOI : classes écrites en entier pour que Tailwind les génère ; au-delà de 4, la grille passe à la ligne.
const GRID_COLUMNS = ['', '', 'sm:grid-cols-2', 'sm:grid-cols-2 xl:grid-cols-3', 'sm:grid-cols-2 xl:grid-cols-4'];

/**
 * Répartitions à afficher dans une carte : on retire les vides (une erreur reste visible).
 * Si tout est vide, la carte disparaît, sauf si son groupe a un message à montrer.
 */
export function visibleBreakdowns(breakdowns: AudienceBreakdown[], hasEmptyMessage: boolean): AudienceBreakdown[] {
    const withData = breakdowns.filter((breakdown) => breakdown.items.length > 0 || breakdown.error);
    if (withData.length > 0) return withData;
    return hasEmptyMessage ? breakdowns.slice(0, 1) : [];
}

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; value: AudienceReport };

function readPeriodFromUrl(): DashboardPeriod {
    return parseDashboardPeriod(
        new URLSearchParams(window.location.search).get('periode'),
        AUDIENCE_PERIODS,
        DEFAULT_PERIOD,
    );
}

/** Chiffre clé : valeur, écart avec la période précédente et courbe de tendance. */
function AudienceFigure({
    label,
    value,
    total,
    unit,
    period,
    series,
    domain = AUDIENCE_COLORS.visitors,
}: {
    label: string;
    value: ReactNode;
    total: { value: number | null; previous: number | null };
    unit: PeriodUnit;
    period: DashboardPeriod;
    series?: SeriesPoint[];
    domain?: DashboardDomain;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-mp-border bg-mp-bg-secondary px-4 pt-3 pb-2">
            <dt className="truncate text-xs text-mp-text-muted">{label}</dt>
            <dd className="font-mono text-2xl leading-tight text-mp-text-heading">{value}</dd>
            <dd className="min-h-4">
                <DeltaText total={total} unit={unit} period={period} />
            </dd>
            {series && (
                <dd>
                    <Sparkline points={series.map((point) => point.value)} domain={domain} className="h-8 w-full" />
                </dd>
            )}
        </div>
    );
}

/** Une répartition, repliée à quelques lignes. */
function Breakdown({
    breakdown,
    empty,
    domain,
}: {
    breakdown: AudienceBreakdown;
    empty?: string;
    domain: DashboardDomain;
}) {
    const [isExpanded, setIsExpanded] = useState(false);
    const hidden = breakdown.items.length - VISIBLE_ROWS;
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <RankingBars
                title={breakdown.title}
                items={isExpanded ? breakdown.items : breakdown.items.slice(0, VISIBLE_ROWS)}
                domain={domain}
                empty={breakdown.error ? `Indisponible : ${breakdown.error}` : (empty ?? 'Rien sur la période.')}
            />
            {hidden > 0 && (
                <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setIsExpanded((current) => !current)}
                    className="self-start text-xs text-mp-accent-strong mouse:hover:underline"
                >
                    {isExpanded ? 'Réduire' : `Afficher ${pluralize(hidden, 'ligne')} de plus`}
                </button>
            )}
        </div>
    );
}

/**
 * Page Audience.
 *
 * @returns Le panneau, avec son en-tête.
 */
export default function AudiencePanel() {
    const [period, setPeriod] = useState<DashboardPeriod>(readPeriodFromUrl);
    const [version, setVersion] = useState(0);
    const [load, setLoad] = useState<Load>({ kind: 'loading' });
    useAutoRefresh(() => setVersion((current) => current + 1));

    useEffect(() => {
        let cancelled = false;
        // POURQUOI : au changement de période, l'affichage précédent reste visible jusqu'à la réponse.
        fetch(`/api/admin/audience?periode=${period}`)
            .then(async (response) => {
                const body = (await response.json().catch(() => ({}))) as AudienceReport & { error?: string };
                if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
                return body;
            })
            .then((value) => {
                if (!cancelled) setLoad({ kind: 'ready', value });
            })
            .catch((error: unknown) => {
                if (!cancelled)
                    setLoad({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
            });
        return () => {
            cancelled = true;
        };
    }, [period, version]);

    const changePeriod = (next: DashboardPeriod) => {
        setPeriod(next);
        const url = new URL(window.location.href);
        url.searchParams.set('periode', next);
        window.history.replaceState(window.history.state, '', url);
    };

    const report = load.kind === 'ready' && load.value.configured ? load.value : null;
    // POURQUOI : tant que la réponse de la nouvelle période n'est pas là, le pas reste celui des données affichées.
    const unit = report?.window.unit ?? 'day';
    const shownPeriod = report?.window.period ?? period;
    const overview = report?.overview;
    const pagesPerVisit: PeriodTotal | null = overview
        ? {
              value: overview.visits.value > 0 ? overview.pageviews.value / overview.visits.value : 0,
              previous:
                  overview.visits.previous && overview.pageviews.previous !== null
                      ? overview.pageviews.previous / overview.visits.previous
                      : null,
          }
        : null;

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="audience"
                meta={
                    report && report.activeVisitors !== null ? (
                        <StatusBadge
                            tone={report.activeVisitors > 0 ? 'success' : 'neutral'}
                            title="Visiteurs des 5 dernières minutes"
                        >
                            {pluralize(report.activeVisitors, 'visiteur')} en ligne
                        </StatusBadge>
                    ) : undefined
                }
                help={
                    <HelpText>
                        <p>
                            Les chiffres viennent de l’instance Umami du site, lue par son API avec une clé en lecture
                            seule (<code>UMAMI_API_KEY</code>). Les navigateurs qui envoient « Do Not Track » et les
                            visiteurs qui ont refusé la mesure sur <code>/confidentialite</code> ne sont pas comptés.
                        </p>
                        <p>
                            Un visiteur est un navigateur distinct sur la période ; une visite, une suite de pages vues
                            sans pause de plus de 30 minutes. Le rebond est la part des visites d’une seule page.
                        </p>
                        <p>
                            Les barres sont découpées en UTC. L’écart sous chaque chiffre compare à la période
                            précédente de même durée (pas d’écart pour « Tout »).
                        </p>
                        <p>
                            Les événements n’apparaissent que si le site en envoie : un attribut{' '}
                            <code>data-umami-event="nom"</code> sur un bouton ou un lien suffit.
                        </p>
                        <p>
                            Les robots hébergés en Chine, à Singapour et à Hong Kong sont bloqués depuis le 31 décembre
                            2026. Avant cette date, Umami les a comptés : une période qui commence plus tôt, ou dont la
                            période de comparaison commence plus tôt, est affichée sans ces trois pays, vrais visiteurs
                            compris. Rien n’est effacé dans Umami.
                        </p>
                    </HelpText>
                }
            />

            <FilterBar<DashboardPeriod>
                tabs={{
                    value: period,
                    onChange: changePeriod,
                    tabs: AUDIENCE_PERIODS.map(({ id, label }) => ({ value: id, label })),
                    label: 'Période',
                }}
            >
                <span className="text-xs text-mp-text-muted">
                    {load.kind === 'loading'
                        ? 'Lecture d’Umami…'
                        : shownPeriod === 'all'
                          ? 'Depuis la création du site'
                          : `Évolution ${describeComparison(unit, shownPeriod)}`}
                </span>
            </FilterBar>

            {load.kind === 'error' && (
                <Callout tone="danger" title="Umami illisible">
                    <span className="font-mono text-xs break-all">{load.message}</span>
                </Callout>
            )}

            {load.kind === 'ready' && !load.value.configured && (
                <ConfigurationNotice
                    missingVariables={load.value.missingVariables}
                    effect="pas de mesure d’audience ici"
                />
            )}

            {report && overview && pagesPerVisit && (
                <>
                    {overview.excludesBotCountries && (
                        <p className="text-xs text-mp-text-muted">{BOT_COUNTRIES_NOTE}</p>
                    )}
                    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                        <AudienceFigure
                            label="Visiteurs"
                            value={formatInteger(overview.visitors.value)}
                            total={overview.visitors}
                            unit={unit}
                            period={shownPeriod}
                            series={overview.visitorsSeries}
                        />
                        <AudienceFigure
                            label="Visites"
                            value={formatInteger(overview.visits.value)}
                            total={overview.visits}
                            unit={unit}
                            period={shownPeriod}
                        />
                        <AudienceFigure
                            label="Pages vues"
                            value={formatInteger(overview.pageviews.value)}
                            total={overview.pageviews}
                            unit={unit}
                            period={shownPeriod}
                            series={overview.pageviewsSeries}
                            domain={AUDIENCE_COLORS.pageviews}
                        />
                        <AudienceFigure
                            label="Pages par visite"
                            value={formatDecimal(pagesPerVisit.value, 1)}
                            total={pagesPerVisit}
                            unit={unit}
                            period={shownPeriod}
                        />
                        <AudienceFigure
                            label="Rebond"
                            value={overview.bounceRate.value === null ? '–' : formatPercent(overview.bounceRate.value)}
                            total={overview.bounceRate}
                            unit={unit}
                            period={shownPeriod}
                        />
                        <AudienceFigure
                            label="Durée par visite"
                            value={
                                overview.averageVisitSeconds.value === null
                                    ? '–'
                                    : formatDuration(overview.averageVisitSeconds.value)
                            }
                            total={overview.averageVisitSeconds}
                            unit={unit}
                            period={shownPeriod}
                        />
                    </dl>

                    <DomainCard domain="audience" title="Dans le temps" titleId="audience-temps">
                        <div className="grid gap-6 lg:grid-cols-2">
                            <TimeBarChart
                                title="Visiteurs"
                                unit={unit}
                                height={200}
                                series={[
                                    {
                                        id: 'visitors',
                                        label: 'Visiteurs',
                                        domain: AUDIENCE_COLORS.visitors,
                                        points: overview.visitorsSeries,
                                    },
                                ]}
                            />
                            <TimeBarChart
                                title="Pages vues"
                                unit={unit}
                                height={200}
                                series={[
                                    {
                                        id: 'pageviews',
                                        label: 'Pages vues',
                                        domain: AUDIENCE_COLORS.pageviews,
                                        points: overview.pageviewsSeries,
                                    },
                                ]}
                            />
                        </div>
                    </DomainCard>

                    {GROUPS.map((group) => {
                        const breakdowns = visibleBreakdowns(
                            report.breakdowns.filter((breakdown) => breakdown.group === group.id),
                            Boolean(group.empty),
                        );
                        if (breakdowns.length === 0) return null;
                        return (
                            <DomainCard
                                key={group.id}
                                domain={AUDIENCE_COLORS[group.id]}
                                title={group.title}
                                titleId={`audience-${group.id}`}
                            >
                                <div className={`grid gap-6 ${GRID_COLUMNS[Math.min(breakdowns.length, 4)]}`}>
                                    {breakdowns.map((breakdown) => (
                                        <Breakdown
                                            key={breakdown.type}
                                            breakdown={breakdown}
                                            empty={group.empty}
                                            domain={AUDIENCE_COLORS[group.id]}
                                        />
                                    ))}
                                </div>
                            </DomainCard>
                        );
                    })}
                </>
            )}
        </div>
    );
}
