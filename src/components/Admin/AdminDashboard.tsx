/**
 * Tableau de bord de l'admin, identique en local et à distance.
 *
 * Responsabilité : une rangée de chiffres qui appellent une action (commandes, remises, alertes, à faire), puis le
 * sélecteur de période, les chiffres clés et les cartes à graphiques (Boutique et Astrophotos d'abord, puis À faire,
 * Système, Audience, Qualité, Publications et Lettre). Trois lectures indépendantes, chacune affichée dès qu'elle
 * arrive : `/api/admin/dashboard` (rapide, tuiles d'action et dernières publications), `/api/admin/todo` (audit SEO,
 * plus lent) et `/api/admin/dashboard/metrics?periode=` (séries de la période, Umami compris).
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { AdminTodo, AdminTodoReport } from '@/lib/admin/admin-todo';
import type { DashboardSnapshot } from '@/lib/admin/dashboard';
import type { DashboardMetrics, DashboardSection } from '@/lib/admin/dashboard-metrics';
import {
    DASHBOARD_PERIODS,
    parseDashboardPeriod,
    type DashboardPeriod,
    type PeriodTotal,
    type SeriesPoint,
} from '@/lib/admin/dashboard-period';
import { formatEuros, formatInteger, pluralize } from '@/lib/admin/formats';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import { adminButtonClasses } from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import FilterBar from './ui/FilterBar';
import StatTile from './ui/StatTile';
import StatusBadge from './ui/StatusBadge';
import { describeComparison } from './dashboard/chart-format';
import {
    AstroCard,
    AudienceCard,
    formatHours,
    KpiTile,
    NewsletterCard,
    PublicationsCard,
    QualityCard,
    ShopCard,
    SystemCard,
} from './dashboard/DashboardCards';

type Load<T> = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; value: T };

function useJson<T>(url: string, version: number): Load<T> {
    const [state, setState] = useState<Load<T>>({ kind: 'loading' });
    // POURQUOI : un rechargement (`version`) ou un changement de période garde l'affichage précédent jusqu'à la
    // réponse, sans repasser par « … ».
    useEffect(() => {
        let cancelled = false;
        fetch(url)
            .then(async (response) => {
                const body = (await response.json().catch(() => ({}))) as T & { error?: string };
                if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
                return body;
            })
            .then((value) => {
                if (!cancelled) setState({ kind: 'ready', value });
            })
            .catch((error: unknown) => {
                if (!cancelled)
                    setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
            });
        return () => {
            cancelled = true;
        };
    }, [url, version]);
    return state;
}

/**
 * Source illisible du tableau de bord (« boutique : SERVER_ERROR… ») : le nom de la source d'abord, le détail
 * technique ensuite, en petit.
 */
function describeSourceError(sourceError: string): ReactNode {
    const [label, ...detail] = sourceError.split(' : ');
    return (
        <>
            <span className="text-mp-text-heading">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
            {detail.length > 0 && (
                <span className="ml-2 font-mono text-xs break-all text-mp-text-muted">{detail.join(' : ')}</span>
            )}
        </>
    );
}

/** Période lue dans l'URL (`?periode=`), pour qu'un lien ou un rechargement garde le choix. */
function readPeriodFromUrl(): DashboardPeriod {
    return parseDashboardPeriod(new URLSearchParams(window.location.search).get('periode'));
}

function sumSeries(all: SeriesPoint[][]): SeriesPoint[] {
    return all[0].map((point, index) => ({
        key: point.key,
        value: all.reduce((sum, series) => sum + (series[index]?.value ?? 0), 0),
    }));
}

function sumTotals(all: PeriodTotal[]): PeriodTotal {
    return {
        value: all.reduce((sum, total) => sum + total.value, 0),
        previous: all.some((total) => total.previous === null)
            ? null
            : all.reduce((sum, total) => sum + (total.previous ?? 0), 0),
    };
}

const placeholder = <span className="text-mp-text-muted">…</span>;

/**
 * Page d'accueil de l'admin.
 *
 * @param props.notices - Rappels placés sous l'en-tête (versions web manquantes…).
 * @returns Le tableau de bord.
 */
export default function AdminDashboard({ notices }: { notices?: ReactNode }) {
    const [version, setVersion] = useState(0);
    useAutoRefresh(() => setVersion((current) => current + 1));
    const [period, setPeriod] = useState<DashboardPeriod>(readPeriodFromUrl);
    const dashboard = useJson<DashboardSnapshot>('/api/admin/dashboard', version);
    const todo = useJson<AdminTodoReport>('/api/admin/todo', version);
    const metricsLoad = useJson<DashboardMetrics>(`/api/admin/dashboard/metrics?periode=${period}`, version);
    // POURQUOI : les âges (sauvegarde, rapport Lighthouse) se calculent par rapport à l'ouverture de la page, pas à
    // chaque rendu.
    const [openedAt] = useState(() => Date.now());
    const snapshot = dashboard.kind === 'ready' ? dashboard.value : null;
    const shop = snapshot?.shop ?? null;
    const report = todo.kind === 'ready' ? todo.value : null;
    const metrics = metricsLoad.kind === 'ready' ? metricsLoad.value : null;
    const metricsLoading = metricsLoad.kind === 'loading';
    const unit = metrics?.window.unit ?? (period === '30d' ? 'day' : period === '12m' ? 'month' : 'year');
    const ordersToProcess = shop ? shop.ordersToShip + shop.ordersToHand : 0;

    const changePeriod = (next: DashboardPeriod) => {
        setPeriod(next);
        const url = new URL(window.location.href);
        url.searchParams.set('periode', next);
        window.history.replaceState(window.history.state, '', url);
    };

    const errorOf = (section: DashboardSection): string | undefined =>
        metricsLoad.kind === 'error' ? metricsLoad.message : metrics?.errors[section];
    // POURQUOI : une source absente (boutique non configurée sur ce déploiement) fait disparaître sa carte ; pendant
    // la lecture ou en cas d'erreur, la carte reste pour annoncer son état.
    const showsCard = (section: DashboardSection) =>
        metricsLoading || metricsLoad.kind === 'error' || metrics?.[section] != null || Boolean(errorOf(section));

    const audience = metrics?.audience?.configured ? metrics.audience : null;
    const newsletter = metrics?.newsletter?.configured ? metrics.newsletter : null;
    const publications = metrics?.publications ?? null;

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="dashboard"
                actions={
                    <>
                        <a href="/admin/astrophotos/importer" className={adminButtonClasses('secondary')}>
                            Importer des astrophotos
                        </a>
                        <a href="/admin/voyages?new=true" className={adminButtonClasses('secondary')}>
                            Nouveau voyage
                        </a>
                        <a href="/admin/blog?new=true" className={adminButtonClasses('primary')}>
                            Nouvel article
                        </a>
                    </>
                }
            />
            {notices}

            {dashboard.kind === 'error' && (
                <Callout tone="danger" title="Chiffres indisponibles">
                    {dashboard.message}
                </Callout>
            )}
            {snapshot && snapshot.errors.length > 0 && (
                <Callout tone="warning" title="Une partie du tableau de bord n’a pas pu être lue">
                    <ul className="space-y-0.5 list-disc pl-5">
                        {snapshot.errors.map((sourceError) => (
                            <li key={sourceError} className="list-item">
                                {describeSourceError(sourceError)}
                            </li>
                        ))}
                    </ul>
                </Callout>
            )}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {(dashboard.kind === 'loading' || shop) && (
                    <>
                        <StatTile
                            label="Commandes à traiter"
                            value={shop ? formatInteger(ordersToProcess) : placeholder}
                            hint={
                                shop
                                    ? shop.preordersWaiting > 0
                                        ? `dont ${pluralize(shop.preordersWaiting, 'précommande')}`
                                        : `${shop.ordersToShip} à envoyer · ${shop.ordersToHand} à remettre`
                                    : undefined
                            }
                            highlight={ordersToProcess > 0}
                            href="/admin/boutique/commandes"
                        />
                        <StatTile
                            label="Remises à valider"
                            value={shop ? formatInteger(shop.pickupsPending) : placeholder}
                            hint="Demandes de remise en main propre"
                            highlight={(shop?.pickupsPending ?? 0) > 0}
                            href="/admin/boutique"
                        />
                        <StatTile
                            label="Alertes de retour"
                            value={shop ? formatInteger(shop.restockAlerts) : placeholder}
                            hint={shop ? `${pluralize(shop.stock, 'exemplaire')} en stock` : undefined}
                            highlight={(shop?.restockAlerts ?? 0) > 0 && (shop?.stock ?? 0) > 0}
                            href="/admin/boutique/alertes"
                        />
                    </>
                )}
                <StatTile
                    label="À faire"
                    value={report ? formatInteger(report.todos.length) : todo.kind === 'error' ? '?' : placeholder}
                    hint={report?.seoScore !== null && report ? `Score SEO ${report.seoScore}/100` : undefined}
                    href="#a-faire"
                />
            </div>

            <section aria-labelledby="titre-periode" className="flex flex-col gap-4">
                <h2 id="titre-periode" className="sr-only">
                    Évolution sur la période
                </h2>
                <FilterBar<DashboardPeriod>
                    tabs={{
                        value: period,
                        onChange: changePeriod,
                        tabs: DASHBOARD_PERIODS.map(({ id, label }) => ({ value: id, label })),
                        label: 'Période',
                    }}
                >
                    <span className="text-xs text-mp-text-muted">
                        {metricsLoading && metrics === null
                            ? 'Calcul des graphiques…'
                            : unit === 'year'
                              ? 'Depuis le début, par année'
                              : `Évolution ${describeComparison(unit)}`}
                    </span>
                </FilterBar>

                {metricsLoad.kind === 'error' && (
                    <Callout tone="danger" title="Graphiques indisponibles">
                        {metricsLoad.message}
                    </Callout>
                )}

                {metrics && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                        {metrics.shop && (
                            <KpiTile
                                label="Encaissé"
                                value={formatEuros(metrics.shop.revenue.value)}
                                total={metrics.shop.revenue}
                                unit={unit}
                                domain="shop"
                                series={metrics.shop.revenueSeries}
                                href="#carte-boutique"
                            />
                        )}
                        {metrics.astro && (
                            <>
                                <KpiTile
                                    label="Astrophotos"
                                    value={formatInteger(metrics.astro.photos.value)}
                                    total={metrics.astro.photos}
                                    unit={unit}
                                    domain="astro"
                                    series={metrics.astro.photosSeries}
                                    href="#carte-astrophotos"
                                />
                                <KpiTile
                                    label="Heures d’intégration"
                                    value={formatHours(metrics.astro.hours.value)}
                                    total={metrics.astro.hours}
                                    unit={unit}
                                    domain="astro"
                                    series={metrics.astro.hoursSeries}
                                    href="#carte-astrophotos"
                                />
                            </>
                        )}
                        {audience && (
                            <KpiTile
                                label="Visiteurs"
                                value={formatInteger(audience.visitors.value)}
                                total={audience.visitors}
                                unit={unit}
                                domain="audience"
                                series={audience.visitorsSeries}
                                href="#carte-audience"
                            />
                        )}
                        {newsletter && (
                            <KpiTile
                                label="Abonnés"
                                value={formatInteger(newsletter.subscribers.value)}
                                total={newsletter.subscribers}
                                unit={unit}
                                domain="newsletter"
                                series={newsletter.subscribersSeries}
                                href="#carte-lettre"
                            />
                        )}
                        {publications && (
                            <KpiTile
                                label="Publications"
                                value={formatInteger(sumTotals(Object.values(publications.totals)).value)}
                                total={sumTotals(Object.values(publications.totals))}
                                unit={unit}
                                domain="blog"
                                series={sumSeries(Object.values(publications.series))}
                                href="#carte-publications"
                            />
                        )}
                    </div>
                )}

                {/* POURQUOI deux colonnes indépendantes : la carte Astrophotos, longue, laissait un grand vide sous
                    la Boutique dans une grille. Sur mobile, les colonnes s'effacent (`contents`) et `order` rétablit
                    l'ordre de lecture : Boutique, Astrophotos, À faire, Système, Audience, Qualité, Publications,
                    Lettre. */}
                <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
                    <div className="contents lg:flex lg:flex-col lg:gap-4">
                        {showsCard('shop') && (
                            <div className="order-1 lg:order-none">
                                <ShopCard metrics={metrics?.shop ?? null} unit={unit} error={errorOf('shop')} />
                            </div>
                        )}
                        <div className="order-3 lg:order-none">
                            <Card title="À faire" titleId="a-faire">
                                <TodoList state={todo} />
                            </Card>
                        </div>
                        {showsCard('audience') && (
                            <div className="order-5 lg:order-none">
                                <AudienceCard
                                    metrics={metrics?.audience ?? null}
                                    unit={unit}
                                    error={errorOf('audience')}
                                />
                            </div>
                        )}
                        {showsCard('publications') && (
                            <div className="order-7 lg:order-none">
                                <PublicationsCard
                                    metrics={publications}
                                    unit={unit}
                                    error={errorOf('publications')}
                                    totals={snapshot?.content ?? null}
                                    recent={snapshot?.content?.recent ?? []}
                                />
                            </div>
                        )}
                    </div>
                    <div className="contents lg:flex lg:flex-col lg:gap-4">
                        {showsCard('astro') && (
                            <div className="order-2 lg:order-none">
                                <AstroCard metrics={metrics?.astro ?? null} unit={unit} error={errorOf('astro')} />
                            </div>
                        )}
                        {showsCard('system') && (
                            <div className="order-4 lg:order-none">
                                <SystemCard
                                    metrics={metrics?.system ?? null}
                                    error={errorOf('system')}
                                    now={openedAt}
                                />
                            </div>
                        )}
                        {showsCard('quality') && (
                            <div className="order-6 lg:order-none">
                                <QualityCard
                                    metrics={metrics?.quality ?? null}
                                    seoScore={report?.seoScore ?? null}
                                    error={errorOf('quality')}
                                    now={openedAt}
                                />
                            </div>
                        )}
                        {showsCard('newsletter') && (
                            <div className="order-8 lg:order-none">
                                <NewsletterCard
                                    metrics={metrics?.newsletter ?? null}
                                    unit={unit}
                                    error={errorOf('newsletter')}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </section>
        </div>
    );
}

function TodoList({ state }: { state: Load<AdminTodoReport> }) {
    if (state.kind === 'loading') {
        return (
            <p className="text-sm text-mp-text-muted">Recherche de ce qui manque (audit SEO, textes, sauvegardes)…</p>
        );
    }
    if (state.kind === 'error') {
        return (
            <Callout tone="danger" title="Liste indisponible">
                {state.message}
            </Callout>
        );
    }
    const { todos, errors } = state.value;
    const groups = new Map<string, AdminTodo[]>();
    for (const todo of todos) groups.set(todo.section, [...(groups.get(todo.section) ?? []), todo]);
    return (
        <div className="flex flex-col gap-4">
            {todos.length === 0 ? (
                <p role="status" className="flex items-center gap-2 text-sm text-mp-text-body">
                    <StatusBadge tone="success">à jour</StatusBadge> Rien à faire.
                </p>
            ) : (
                [...groups].map(([section, items]) => (
                    <div key={section} className="flex flex-col gap-1">
                        <h3 className="font-sans text-xs font-semibold tracking-wide text-mp-text-muted uppercase">
                            {section}
                        </h3>
                        <ul className="flex flex-col divide-y divide-mp-border-light">
                            {items.map((todo) => (
                                <li key={todo.title} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <span className="text-sm text-mp-text-heading">{todo.title}</span>
                                        <span className="text-xs text-mp-text-muted">{todo.detail}</span>
                                    </div>
                                    <a href={todo.href} className={adminButtonClasses('ghost')}>
                                        Ouvrir<span className="sr-only"> : {todo.title}</span>
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))
            )}
            {errors.length > 0 && <p className="text-xs text-mp-text-muted">Non vérifié : {errors.join(' ; ')}</p>}
        </div>
    );
}
