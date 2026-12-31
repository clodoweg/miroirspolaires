/**
 * Cartes à graphiques du tableau de bord de l'admin : chiffres clés, Boutique, Astrophotos, Audience, Qualité,
 * Publications, Newsletter et Système.
 *
 * Responsabilité : afficher pour la période choisie ce que renvoie `/api/admin/dashboard/metrics`
 * (`src/lib/admin/dashboard-metrics.ts`). Chaque carte porte la teinte de son domaine (pastille du titre, séries) ;
 * les états (score, sauvegarde) gardent les couleurs d'état avec leur symbole.
 */
import { useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { getStripeDashboardUrl, STRIPE_DASHBOARD_LINK } from '@/config/admin-sections';
import type {
    AstroMetrics,
    LighthouseDetail,
    NewsletterMetrics,
    PublicationKind,
    PublicationMetrics,
    QualityMetrics,
    ShopMetrics,
    SystemMetrics,
} from '@/lib/admin/dashboard-metrics';
import type { DashboardPeriod, PeriodTotal, PeriodUnit, SeriesPoint } from '@/lib/admin/dashboard-period';
import type { RecentContent } from '@/lib/admin/dashboard';
import { formatBytes } from '@/lib/admin/format-bytes';
import { formatDate, formatDecimal, formatEuros, formatInteger, formatRelative, pluralize } from '@/lib/admin/formats';
import type { AudienceMetrics } from '@/lib/admin/umami-client';
import ConfigurationNotice from '../ConfigurationNotice';
import Callout from '../ui/Callout';
import StatusBadge from '../ui/StatusBadge';
import {
    AUDIENCE_COLORS,
    backupTone,
    describeComparison,
    describeDelta,
    DOMAIN_COLORS,
    scoreTone,
    vitalTone,
    type DashboardDomain,
} from './chart-format';
import { ProgressList, RankingBars, ScoreRing, Sparkline, TimeBarChart } from './charts';
import { useDashboardBlock } from './DashboardBlock';

export const formatHours = (value: number) => `${formatDecimal(value, value >= 100 ? 0 : 1)} h`;
export const formatPercent = (value: number) => `${formatDecimal(value * 100, 0)} %`;
export const formatDuration = (seconds: number) =>
    seconds >= 60
        ? `${Math.floor(seconds / 60)} min ${String(Math.round(seconds % 60)).padStart(2, '0')} s`
        : `${Math.round(seconds)} s`;

const sectionTitleClass = 'font-sans text-xs font-semibold tracking-wide text-mp-text-muted uppercase';

/**
 * Écart avec la période précédente (« ▲ +12 % vs 12 mois précédents »), en encre de texte : une hausse n'est pas
 * toujours une bonne nouvelle (taux de rebond), la flèche et le signe portent le sens.
 */
export function DeltaText({
    total,
    unit,
    period,
}: {
    total: { value: number | null; previous: number | null };
    unit: PeriodUnit;
    /** Période, quand le pas ne suffit pas à nommer la comparaison (7 ou 30 jours). */
    period?: DashboardPeriod;
}) {
    const delta = describeDelta(total);
    if (!delta) return null;
    const arrow = delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '';
    return (
        <span className="text-xs text-mp-text-muted" title={describeComparison(unit, period)}>
            {arrow && (
                <span aria-hidden="true" className="mr-0.5">
                    {arrow}
                </span>
            )}
            <span className="text-mp-text-body">{delta.text}</span>
            <span className="sr-only"> {describeComparison(unit, period)}</span>
        </span>
    );
}

/** Chiffre clé d'une carte : libellé, valeur, écart. */
function Figure({
    label,
    value,
    total,
    unit,
}: {
    label: string;
    value: ReactNode;
    total?: { value: number | null; previous: number | null };
    unit: PeriodUnit;
}) {
    return (
        <div className="flex min-w-0 flex-col">
            <dt className="truncate text-xs text-mp-text-muted">{label}</dt>
            <dd className="font-mono text-lg leading-tight text-mp-text-heading">{value}</dd>
            {total && (
                <dd>
                    <DeltaText total={total} unit={unit} />
                </dd>
            )}
        </div>
    );
}

function FigureRow({ children }: { children: ReactNode }) {
    return <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">{children}</dl>;
}

/**
 * Carte d'un domaine : pastille de couleur devant le titre, lien vers la page détaillée, erreur de la source.
 */
export function DomainCard({
    domain,
    title,
    titleId,
    href,
    hrefLabel,
    externalLink,
    badge,
    error,
    children,
    className = '',
}: {
    domain: DashboardDomain;
    title: string;
    titleId: string;
    href?: string;
    hrefLabel?: string;
    /** Service extérieur lié à la carte (Stripe pour la Boutique), ouvert dans un nouvel onglet. */
    externalLink?: { href: string; label: string };
    badge?: ReactNode;
    error?: string;
    children?: ReactNode;
    className?: string;
}) {
    const block = useDashboardBlock();
    return (
        <section
            aria-labelledby={titleId}
            className={`flex min-w-0 flex-col gap-4 rounded-lg border border-mp-border bg-mp-bg-secondary p-4 ${className}`}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                    id={titleId}
                    className="flex items-center gap-2 font-sans text-base font-semibold text-mp-text-heading"
                >
                    <span aria-hidden="true" className={`h-3 w-1.5 rounded-full ${DOMAIN_COLORS[domain].fill}`} />
                    {title}
                    {badge}
                </h2>
                {(href || externalLink || block) && (
                    <div className="flex items-center gap-4">
                        {externalLink && (
                            <a
                                href={externalLink.href}
                                target="_blank"
                                rel="noopener"
                                className="inline-flex items-center gap-1 text-sm text-mp-accent-strong mouse:hover:underline"
                            >
                                {externalLink.label}
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="sr-only">(nouvel onglet)</span>
                            </a>
                        )}
                        {href && (
                            <a href={href} className="text-sm text-mp-accent-strong mouse:hover:underline">
                                {hrefLabel}
                            </a>
                        )}
                        {block?.controls}
                    </div>
                )}
            </div>
            {block?.collapsed ? null : error ? (
                <Callout tone="danger" title="Source illisible">
                    <span className="font-mono text-xs break-all">{error}</span>
                </Callout>
            ) : (
                children
            )}
        </section>
    );
}

/** Bascule entre deux mesures d'un même graphique (jamais deux échelles sur un axe). */
function MeasureSwitch<T extends string>({
    value,
    onChange,
    options,
    label,
}: {
    value: T;
    onChange: (value: T) => void;
    options: { id: T; label: string }[];
    label: string;
}) {
    return (
        <div role="group" aria-label={label} className="inline-flex rounded-md border border-mp-border p-0.5 text-xs">
            {options.map((option) => (
                <button
                    key={option.id}
                    type="button"
                    aria-pressed={value === option.id}
                    onClick={() => onChange(option.id)}
                    className={`rounded px-2 py-1 ${value === option.id ? 'bg-mp-surface text-mp-text-heading' : 'text-mp-text-muted mouse:hover:text-mp-text-heading'}`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

/**
 * Tuile de chiffre clé avec sa courbe de tendance.
 */
export function KpiTile({
    label,
    value,
    total,
    unit,
    domain,
    series,
    href,
}: {
    label: string;
    value: ReactNode;
    total: PeriodTotal;
    unit: PeriodUnit;
    domain: DashboardDomain;
    series: SeriesPoint[];
    href: string;
}) {
    return (
        <a
            href={href}
            className="flex min-w-0 flex-col gap-1 rounded-lg border border-mp-border bg-mp-bg-secondary px-4 pt-3 pb-2 transition-colors focus-visible:outline-2 focus-visible:outline-mp-accent mouse:hover:border-mp-border-accent"
        >
            <span className="flex items-center gap-1.5 truncate text-xs text-mp-text-muted">
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOMAIN_COLORS[domain].fill}`} />
                {label}
            </span>
            <span className="font-mono text-2xl leading-tight text-mp-text-heading">{value}</span>
            <DeltaText total={total} unit={unit} />
            <Sparkline points={series.map((point) => point.value)} domain={domain} className="mt-1 h-8 w-full" />
        </a>
    );
}

/** Carte Boutique : encaissé et commandes dans le temps, états, livraison et stock. */
export function ShopCard({ metrics, unit, error }: { metrics: ShopMetrics | null; unit: PeriodUnit; error?: string }) {
    const [measure, setMeasure] = useState<'revenue' | 'orders'>('revenue');
    return (
        <DomainCard
            domain="shop"
            title="Boutique"
            titleId="carte-boutique"
            href="/admin/boutique/commandes"
            hrefLabel="Commandes"
            externalLink={{
                href: getStripeDashboardUrl(metrics?.mode ?? 'live'),
                label: STRIPE_DASHBOARD_LINK.label,
            }}
            badge={
                metrics?.mode === 'test' ? (
                    <StatusBadge tone="muted" title="Données des paiements de test">
                        test
                    </StatusBadge>
                ) : undefined
            }
            error={error}
        >
            {metrics ? (
                <>
                    <FigureRow>
                        <Figure
                            label="Encaissé"
                            value={formatEuros(metrics.revenue.value)}
                            total={metrics.revenue}
                            unit={unit}
                        />
                        <Figure
                            label="Commandes"
                            value={formatInteger(metrics.orders.value)}
                            total={metrics.orders}
                            unit={unit}
                        />
                        <Figure
                            label="Exemplaires"
                            value={formatInteger(metrics.copies.value)}
                            total={metrics.copies}
                            unit={unit}
                        />
                        <Figure
                            label="Panier moyen"
                            value={metrics.averageBasket === null ? '–' : formatEuros(metrics.averageBasket)}
                            unit={unit}
                        />
                    </FigureRow>
                    <div className="flex justify-end">
                        <MeasureSwitch
                            label="Mesure du graphique de la boutique"
                            value={measure}
                            onChange={setMeasure}
                            options={[
                                { id: 'revenue', label: 'Encaissé' },
                                { id: 'orders', label: 'Commandes' },
                            ]}
                        />
                    </div>
                    {measure === 'revenue' ? (
                        <TimeBarChart
                            title="Encaissé, hors commandes annulées"
                            unit={unit}
                            format={(cents) => formatEuros(cents)}
                            axisFormat={(cents) => `${formatInteger(Math.round(cents / 100))} €`}
                            series={[
                                { id: 'revenue', label: 'Encaissé', domain: 'shop', points: metrics.revenueSeries },
                            ]}
                        />
                    ) : (
                        <TimeBarChart
                            title="Commandes, hors annulées"
                            unit={unit}
                            series={[
                                { id: 'orders', label: 'Commandes', domain: 'shop', points: metrics.ordersSeries },
                            ]}
                        />
                    )}
                    <div className="grid gap-4 sm:grid-cols-2">
                        <RankingBars title="Commandes par état" items={metrics.byStatus} domain="shop" />
                        <RankingBars title="Livraison" items={metrics.byCarrier} domain="shop" />
                    </div>
                    <p className="text-xs text-mp-text-muted">
                        Stock :{' '}
                        <span className="text-mp-text-heading">{pluralize(metrics.stock.available, 'exemplaire')}</span>
                        {metrics.stock.pendingPreorders > 0 &&
                            ` · ${pluralize(metrics.stock.pendingPreorders, 'précommande')} à servir`}
                        {` · ${formatInteger(metrics.stock.sold)} vendus depuis l’ouverture`}
                        {metrics.stock.gifted > 0 && ` · ${formatInteger(metrics.stock.gifted)} offerts`}
                    </p>
                </>
            ) : (
                <p className="text-sm text-mp-text-muted">Lecture de la boutique…</p>
            )}
        </DomainCard>
    );
}

/** Carte Astrophotos : photos et heures dans le temps, part de bande étroite et complétude. */
export function AstroCard({
    metrics,
    unit,
    error,
}: {
    metrics: AstroMetrics | null;
    unit: PeriodUnit;
    error?: string;
}) {
    const [measure, setMeasure] = useState<'photos' | 'hours'>('photos');
    return (
        <DomainCard
            domain="astro"
            title="Astrophotos"
            titleId="carte-astrophotos"
            href="/admin/astrophotos"
            hrefLabel="Catalogue"
            error={error}
        >
            {metrics ? (
                <>
                    <FigureRow>
                        <Figure
                            label="Photos publiées"
                            value={formatInteger(metrics.photos.value)}
                            total={metrics.photos}
                            unit={unit}
                        />
                        <Figure
                            label="Intégration"
                            value={formatHours(metrics.hours.value)}
                            total={metrics.hours}
                            unit={unit}
                        />
                        <Figure
                            label="Par photo"
                            value={
                                metrics.photos.value > 0 ? formatHours(metrics.hours.value / metrics.photos.value) : '–'
                            }
                            unit={unit}
                        />
                        <Figure
                            label="Bande étroite"
                            value={metrics.narrowbandShare === null ? '–' : formatPercent(metrics.narrowbandShare)}
                            unit={unit}
                        />
                    </FigureRow>
                    <div className="flex justify-end">
                        <MeasureSwitch
                            label="Mesure du graphique des astrophotos"
                            value={measure}
                            onChange={setMeasure}
                            options={[
                                { id: 'photos', label: 'Photos' },
                                { id: 'hours', label: 'Heures' },
                            ]}
                        />
                    </div>
                    {measure === 'photos' ? (
                        <TimeBarChart
                            title="Photos envoyées sur AstroBin"
                            unit={unit}
                            series={[{ id: 'photos', label: 'Photos', domain: 'astro', points: metrics.photosSeries }]}
                        />
                    ) : (
                        <TimeBarChart
                            title="Heures d’intégration des photos envoyées"
                            unit={unit}
                            format={formatHours}
                            series={[{ id: 'hours', label: 'Heures', domain: 'astro', points: metrics.hoursSeries }]}
                        />
                    )}
                    {metrics.completeness ? (
                        <ProgressList title="Complétude du catalogue" items={metrics.completeness} domain="astro" />
                    ) : (
                        <p className="text-xs text-mp-text-muted">
                            Complétude indisponible : inventaire des fichiers illisible.
                        </p>
                    )}
                </>
            ) : (
                <p className="text-sm text-mp-text-muted">Lecture du catalogue…</p>
            )}
        </DomainCard>
    );
}

/** Mention affichée quand les pays des robots sont retirés de la période (`excludesBotCountries`). */
export const BOT_COUNTRIES_NOTE =
    'Sans la Chine, Singapour et Hong Kong : presque toutes leurs visites d’avant le 31 décembre 2026 venaient de robots.';

/** Carte Audience (Umami) : visiteurs et pages vues, pages, sources, pays et appareils. */
export function AudienceCard({
    metrics,
    unit,
    error,
}: {
    metrics: AudienceMetrics | null;
    unit: PeriodUnit;
    error?: string;
}) {
    const [measure, setMeasure] = useState<'visitors' | 'pageviews'>('visitors');
    return (
        <DomainCard
            domain="audience"
            title="Statistiques"
            titleId="carte-audience"
            href="/admin/audience"
            hrefLabel="Détail"
            error={error}
        >
            {!metrics ? (
                <p className="text-sm text-mp-text-muted">Lecture d’Umami…</p>
            ) : !metrics.configured ? (
                <ConfigurationNotice
                    missingVariables={metrics.missingVariables}
                    effect="pas de mesure d’audience ici"
                />
            ) : (
                <>
                    <FigureRow>
                        <Figure
                            label="Visiteurs"
                            value={formatInteger(metrics.visitors.value)}
                            total={metrics.visitors}
                            unit={unit}
                        />
                        <Figure
                            label="Pages vues"
                            value={formatInteger(metrics.pageviews.value)}
                            total={metrics.pageviews}
                            unit={unit}
                        />
                        <Figure
                            label="Rebond"
                            value={metrics.bounceRate.value === null ? '–' : formatPercent(metrics.bounceRate.value)}
                            total={metrics.bounceRate}
                            unit={unit}
                        />
                        <Figure
                            label="Durée moyenne"
                            value={
                                metrics.averageVisitSeconds.value === null
                                    ? '–'
                                    : formatDuration(metrics.averageVisitSeconds.value)
                            }
                            total={metrics.averageVisitSeconds}
                            unit={unit}
                        />
                    </FigureRow>
                    {metrics.excludesBotCountries && <p className="text-xs text-mp-text-muted">{BOT_COUNTRIES_NOTE}</p>}
                    <div className="flex justify-end">
                        <MeasureSwitch
                            label="Mesure du graphique d’audience"
                            value={measure}
                            onChange={setMeasure}
                            options={[
                                { id: 'visitors', label: 'Visiteurs' },
                                { id: 'pageviews', label: 'Pages vues' },
                            ]}
                        />
                    </div>
                    <TimeBarChart
                        title={measure === 'visitors' ? 'Visiteurs' : 'Pages vues'}
                        unit={unit}
                        series={[
                            {
                                id: measure,
                                label: measure === 'visitors' ? 'Visiteurs' : 'Pages vues',
                                domain: AUDIENCE_COLORS[measure],
                                points: measure === 'visitors' ? metrics.visitorsSeries : metrics.pageviewsSeries,
                            },
                        ]}
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                        <RankingBars
                            title="Pages les plus vues"
                            items={metrics.topPages}
                            domain={AUDIENCE_COLORS.pages}
                        />
                        <RankingBars title="Sources" items={metrics.referrers} domain={AUDIENCE_COLORS.sources} />
                        <RankingBars title="Pays" items={metrics.countries} domain={AUDIENCE_COLORS.lieux} />
                        <RankingBars title="Appareils" items={metrics.devices} domain={AUDIENCE_COLORS.technique} />
                    </div>
                </>
            )}
        </DomainCard>
    );
}

const VITALS: { id: 'lcp' | 'cls' | 'tbt'; label: string; format: (value: number) => string }[] = [
    { id: 'lcp', label: 'Affichage du contenu (LCP)', format: (value) => `${formatDecimal(value / 1000, 1)} s` },
    { id: 'cls', label: 'Stabilité de la mise en page (CLS)', format: (value) => formatDecimal(value, 2) },
    { id: 'tbt', label: 'Blocage du navigateur (TBT)', format: (value) => `${formatInteger(Math.round(value))} ms` },
];

const HISTORY_ROWS: { id: 'performance' | 'accessibility' | 'bestPractices' | 'seo' | 'seoAudit'; label: string }[] = [
    { id: 'performance', label: 'Performance' },
    { id: 'accessibility', label: 'Accessibilité' },
    { id: 'bestPractices', label: 'Bonnes pratiques' },
    { id: 'seo', label: 'SEO (Lighthouse)' },
    { id: 'seoAudit', label: 'SEO (audit du dépôt)' },
];

function historyPoints(history: QualityMetrics['history'], id: (typeof HISTORY_ROWS)[number]['id']): number[] {
    if (id === 'seoAudit')
        return history.filter((entry) => entry.source === 'seo' && entry.seo !== null).map((entry) => entry.seo!);
    return history
        .filter((entry) => entry.source === 'lighthouse' && entry[id] !== null)
        .map((entry) => entry[id] as number);
}

/** Carte Qualité : scores Lighthouse, Core Web Vitals, pages lentes et évolution des audits. */
export function QualityCard({
    metrics,
    seoScore,
    error,
    now,
}: {
    metrics: QualityMetrics | null;
    seoScore: number | null;
    error?: string;
    now: number;
}) {
    const lighthouse: LighthouseDetail | null = metrics?.lighthouse ?? null;
    const isStale = lighthouse ? (now - Date.parse(lighthouse.auditedAt)) / 86_400_000 > 30 : false;
    return (
        <DomainCard
            domain="system"
            title="Qualité"
            titleId="carte-qualite"
            href="/admin/qualite/performance"
            hrefLabel="Performance"
            error={error}
        >
            {!metrics ? (
                <p className="text-sm text-mp-text-muted">Lecture des audits…</p>
            ) : (
                <>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        <ScoreRing label="Performance" score={lighthouse?.scores.performance ?? null} />
                        <ScoreRing label="Accessibilité" score={lighthouse?.scores.accessibility ?? null} />
                        <ScoreRing label="Bonnes pratiques" score={lighthouse?.scores.bestPractices ?? null} />
                        <ScoreRing label="SEO" score={lighthouse?.scores.seo ?? null} />
                        <ScoreRing label="Audit SEO" score={seoScore} />
                    </div>
                    {lighthouse ? (
                        <>
                            <p className="text-xs text-mp-text-muted">
                                Lighthouse sur {pluralize(lighthouse.pages, 'page')},{' '}
                                {formatRelative(lighthouse.auditedAt)}
                                {isStale ? ' : à relancer.' : '.'} Médianes des pages :
                            </p>
                            <ul className="flex flex-col gap-1.5 text-sm">
                                {VITALS.map((vital) => {
                                    const value = lighthouse.vitals[vital.id];
                                    return (
                                        <li key={vital.id} className="flex items-center justify-between gap-2">
                                            <span className="text-mp-text-muted">{vital.label}</span>
                                            {value === null ? (
                                                <span className="font-mono text-mp-text-muted">–</span>
                                            ) : (
                                                <StatusBadge tone={vitalTone(vital.id, value)}>
                                                    {vital.format(value)}
                                                </StatusBadge>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                            {lighthouse.slowest.length > 0 && (
                                <div className="flex flex-col gap-1">
                                    <h3 className={sectionTitleClass}>Pages les plus lentes</h3>
                                    <ul className="flex flex-col gap-1 text-xs">
                                        {lighthouse.slowest.map((page) => (
                                            <li key={page.path} className="flex items-center justify-between gap-2">
                                                <span className="truncate text-mp-text-body" title={page.path}>
                                                    {page.name}
                                                </span>
                                                <span className="flex items-center gap-2">
                                                    <span className="font-mono text-mp-text-heading">
                                                        {formatDecimal(page.lcp / 1000, 1)} s
                                                    </span>
                                                    <StatusBadge tone={scoreTone(page.performance)}>
                                                        {page.performance}
                                                    </StatusBadge>
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </>
                    ) : (
                        <p className="text-xs text-mp-text-muted">Aucun rapport Lighthouse.</p>
                    )}
                    <div className="flex flex-col gap-1">
                        <h3 className={sectionTitleClass}>Évolution sur la période</h3>
                        {/* POURQUOI une phrase : sans aucun audit, cinq lignes « aucun audit » ne disaient rien de plus. */}
                        {!HISTORY_ROWS.some((row) => historyPoints(metrics.history, row.id).length > 0) ? (
                            <p className="text-xs text-mp-text-muted">
                                Aucun audit sur la période. L’historique se remplit à chaque nouveau rapport Lighthouse
                                et une fois par jour pour l’audit SEO.
                            </p>
                        ) : (
                            <>
                                <ul className="flex flex-col gap-1">
                                    {HISTORY_ROWS.map((row) => {
                                        const points = historyPoints(metrics.history, row.id);
                                        return (
                                            <li key={row.id} className="flex items-center gap-2 text-xs">
                                                <span className="w-36 shrink-0 truncate text-mp-text-muted">
                                                    {row.label}
                                                </span>
                                                {points.length >= 2 ? (
                                                    <Sparkline
                                                        points={points}
                                                        domain="system"
                                                        range={[0, 100]}
                                                        area={false}
                                                        className="h-5 min-w-0 flex-1"
                                                    />
                                                ) : (
                                                    <span className="min-w-0 flex-1 text-mp-text-muted">
                                                        {points.length === 1 ? 'un seul audit' : 'aucun audit'}
                                                    </span>
                                                )}
                                                <span className="w-10 shrink-0 text-right font-mono text-mp-text-heading">
                                                    {points.at(-1) ?? '–'}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                                <p className="text-xs text-mp-text-muted">
                                    L’historique se remplit à chaque nouveau rapport Lighthouse et une fois par jour
                                    pour l’audit SEO.
                                </p>
                            </>
                        )}
                    </div>
                </>
            )}
        </DomainCard>
    );
}

const KIND_LABELS: Record<RecentContent['kind'], string> = {
    blog: 'Article',
    voyage: 'Voyage',
    astrophoto: 'Astrophoto',
    video: 'Vidéo',
};
const KIND_DOMAINS: Record<RecentContent['kind'], DashboardDomain> = {
    blog: 'blog',
    voyage: 'voyages',
    astrophoto: 'astro',
    // POURQUOI la teinte de l'audience : les vidéos n'ont pas de carte, et le rose est la seule teinte de domaine
    // bien distincte de celles des astrophotos, articles et voyages qu'elles côtoient ici.
    video: 'audience',
};
const PUBLICATION_SERIES: Record<PublicationKind, { label: string; domain: DashboardDomain }> = {
    astrophotos: { label: 'Astrophotos', domain: 'astro' },
    blog: { label: 'Articles', domain: 'blog' },
    voyages: { label: 'Voyages', domain: 'voyages' },
    videos: { label: 'Vidéos', domain: KIND_DOMAINS.video },
};
const PUBLICATION_KINDS = Object.keys(PUBLICATION_SERIES) as PublicationKind[];

/**
 * Carte Publications : astrophotos, articles, voyages et vidéos sur un même graphique, à la date de leur première
 * publication, totaux du site et dernières publications.
 */
export function PublicationsCard({
    metrics,
    unit,
    error,
    totals,
    recent,
}: {
    metrics: PublicationMetrics | null;
    unit: PeriodUnit;
    error?: string;
    totals: { blog: number; voyages: number; astrophotos: number; videos: number; drafts: number } | null;
    recent: RecentContent[];
}) {
    return (
        <DomainCard
            domain="blog"
            title="Publications"
            titleId="carte-publications"
            href="/admin/blog"
            hrefLabel="Blog"
            error={error}
        >
            {metrics ? (
                <>
                    <FigureRow>
                        {PUBLICATION_KINDS.map((kind) => (
                            <Figure
                                key={kind}
                                label={PUBLICATION_SERIES[kind].label}
                                value={formatInteger(metrics.totals[kind].value)}
                                total={metrics.totals[kind]}
                                unit={unit}
                            />
                        ))}
                    </FigureRow>
                    <TimeBarChart
                        title="Publications sur le site"
                        unit={unit}
                        series={PUBLICATION_KINDS.map((kind) => ({
                            id: kind,
                            ...PUBLICATION_SERIES[kind],
                            points: metrics.series[kind],
                        }))}
                    />
                    <p className="text-xs text-mp-text-muted">
                        {totals
                            ? `${formatInteger(totals.blog + totals.voyages + totals.astrophotos + totals.videos)} contenus sur le site`
                            : 'Contenus sur le site : …'}
                        {metrics.drafts > 0 && ` · ${pluralize(metrics.drafts, 'brouillon')}`}
                    </p>
                    {metrics.undatedAstrophotos > 0 && (
                        <p className="text-xs text-mp-text-muted">
                            {pluralize(metrics.undatedAstrophotos, 'astrophoto')} sans date de premier import : hors du
                            graphique.
                        </p>
                    )}
                    {recent.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <h3 className={sectionTitleClass}>Dernières publications</h3>
                            <ul className="flex flex-col gap-2 text-sm">
                                {recent.map((entry) => (
                                    <li
                                        key={`${entry.kind}-${entry.href}-${entry.title}`}
                                        className="flex items-start gap-2"
                                    >
                                        <span
                                            aria-hidden="true"
                                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOMAIN_COLORS[KIND_DOMAINS[entry.kind]].fill}`}
                                        />
                                        <span className="flex min-w-0 flex-col">
                                            <a
                                                href={entry.href}
                                                className="truncate text-mp-text-heading mouse:hover:text-mp-accent-strong"
                                            >
                                                {entry.title}
                                            </a>
                                            <span className="text-xs text-mp-text-muted">
                                                {KIND_LABELS[entry.kind]} · {formatDate(entry.date)}
                                            </span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </>
            ) : (
                <p className="text-sm text-mp-text-muted">Lecture des contenus…</p>
            )}
        </DomainCard>
    );
}

/** Carte Newsletter : abonnés actifs dans le temps, nouveaux, désinscrits et diffusions. */
export function NewsletterCard({
    metrics,
    unit,
    error,
}: {
    metrics: NewsletterMetrics | null;
    unit: PeriodUnit;
    error?: string;
}) {
    return (
        <DomainCard
            domain="newsletter"
            title="Newsletter"
            titleId="carte-lettre"
            href="/admin/newsletter"
            hrefLabel="Détail"
            error={error}
        >
            {!metrics ? (
                <p className="text-sm text-mp-text-muted">Lecture des abonnés…</p>
            ) : !metrics.configured ? (
                <ConfigurationNotice missingVariables={metrics.missingVariables} effect="pas de chiffres des abonnés" />
            ) : (
                <>
                    <FigureRow>
                        <Figure
                            label="Abonnés"
                            value={formatInteger(metrics.subscribers.value)}
                            total={metrics.subscribers}
                            unit={unit}
                        />
                        <Figure
                            label="Nouveaux"
                            value={formatInteger(metrics.newSubscribers.value)}
                            total={metrics.newSubscribers}
                            unit={unit}
                        />
                        <Figure label="Désinscrits" value={formatInteger(metrics.unsubscribed)} unit={unit} />
                        <Figure
                            label="Diffusions"
                            value={formatInteger(metrics.broadcasts.value)}
                            total={metrics.broadcasts}
                            unit={unit}
                        />
                    </FigureRow>
                    <TimeBarChart
                        title="Abonnés actifs en fin de période"
                        unit={unit}
                        series={[
                            {
                                id: 'subscribers',
                                label: 'Abonnés',
                                domain: 'newsletter',
                                points: metrics.subscribersSeries,
                            },
                        ]}
                    />
                </>
            )}
        </DomainCard>
    );
}

/** Carte Système : sauvegardes, jobs distants et fraîcheur des données astronomiques. */
export function SystemCard({ metrics, error, now }: { metrics: SystemMetrics | null; error?: string; now: number }) {
    return (
        <DomainCard
            domain="system"
            title="Système"
            titleId="carte-systeme"
            href="/admin/infra/sauvegardes"
            hrefLabel="Sauvegardes"
            error={error}
        >
            {!metrics ? (
                <p className="text-sm text-mp-text-muted">Lecture de l’infrastructure…</p>
            ) : (
                <>
                    <div className="flex flex-col gap-1">
                        <h3 className={sectionTitleClass}>Sauvegardes de la base</h3>
                        {metrics.backups.configured ? (
                            <p className="flex flex-wrap items-center gap-2 text-sm text-mp-text-body">
                                <StatusBadge tone={backupTone(metrics.backups.latestAgeHours, metrics.backups.isStale)}>
                                    {metrics.backups.latestAt
                                        ? formatRelative(metrics.backups.latestAt, new Date(now))
                                        : 'aucune'}
                                </StatusBadge>
                                <span className="text-xs text-mp-text-muted">
                                    {pluralize(metrics.backups.count, 'sauvegarde')} ·{' '}
                                    {formatBytes(metrics.backups.totalBytes)}
                                </span>
                            </p>
                        ) : (
                            <ConfigurationNotice
                                missingVariables={metrics.backups.missingVariables}
                                effect="état des sauvegardes invisible"
                            />
                        )}
                    </div>
                    <RankingBars
                        title="Jobs distants sur la période"
                        items={metrics.jobs.totals}
                        domain="system"
                        empty="Aucun job distant sur la période."
                    />
                    <div className="flex flex-col gap-1">
                        <h3 className={sectionTitleClass}>Données astronomiques</h3>
                        <ul className="flex flex-col gap-1 text-xs">
                            {metrics.data.map((table) => (
                                <li key={table.id} className="flex items-center justify-between gap-2">
                                    <span className="text-mp-text-body">{table.label}</span>
                                    <span className="text-mp-text-muted">
                                        {table.syncedAt
                                            ? formatRelative(table.syncedAt, new Date(now))
                                            : 'jamais mise à jour'}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </>
            )}
        </DomainCard>
    );
}
