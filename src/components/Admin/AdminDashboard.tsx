/**
 * Tableau de bord de l'admin, identique en local et à distance.
 *
 * Responsabilité : une rangée de chiffres qui appellent une action (commandes, remises, alertes, à faire), puis le
 * sélecteur de période, les chiffres clés et les cartes à graphiques (par défaut Boutique et Astrophotos d'abord, puis
 * À faire, Système, Audience, Qualité, Publications et Lettre ; chaque carte se déplace et se replie, disposition
 * rangée dans Turso par `useDashboardLayout`). Trois lectures indépendantes, chacune affichée dès qu'elle
 * arrive : `/api/admin/dashboard` (rapide, tuiles d'action et dernières publications), `/api/admin/todo` (audit SEO,
 * plus lent) et `/api/admin/dashboard/metrics?periode=` (séries de la période, Umami compris).
 */
import { Fragment, useEffect, useState, type DragEvent, type ReactNode } from 'react';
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
import {
    DEFAULT_DASHBOARD_LAYOUT,
    isDefaultDashboardLayout,
    mobileDashboardOrder,
    moveDashboardCard,
    stepDashboardCard,
    toggleDashboardCard,
    type DashboardCardId,
} from '@/lib/admin/dashboard-layout';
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
import DashboardBlock, { type BlockDirection } from './dashboard/DashboardBlock';
import { useDashboardLayout } from './dashboard/useDashboardLayout';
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

const CARD_LABELS: Record<DashboardCardId, string> = {
    shop: 'Boutique',
    astro: 'Astrophotos',
    todo: 'À faire',
    system: 'Système',
    audience: 'Statistiques',
    quality: 'Qualité',
    publications: 'Publications',
    newsletter: 'Newsletter',
};

function DropIndicator() {
    return <div aria-hidden="true" className="hidden h-1 rounded-full bg-mp-accent-strong lg:-my-2.5 lg:block" />;
}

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
    const { layout, updateLayout, syncError } = useDashboardLayout();
    const [draggedId, setDraggedId] = useState<DashboardCardId | null>(null);
    const [dropTarget, setDropTarget] = useState<{ column: 0 | 1; beforeId: DashboardCardId | null } | null>(null);
    const [announcement, setAnnouncement] = useState('');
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

    const cards: Record<DashboardCardId, ReactNode> = {
        shop: showsCard('shop') && <ShopCard metrics={metrics?.shop ?? null} unit={unit} error={errorOf('shop')} />,
        astro: showsCard('astro') && (
            <AstroCard metrics={metrics?.astro ?? null} unit={unit} error={errorOf('astro')} />
        ),
        todo: (
            <Card title="À faire" titleId="a-faire">
                <TodoList state={todo} />
            </Card>
        ),
        system: showsCard('system') && (
            <SystemCard metrics={metrics?.system ?? null} error={errorOf('system')} now={openedAt} />
        ),
        audience: showsCard('audience') && (
            <AudienceCard metrics={metrics?.audience ?? null} unit={unit} error={errorOf('audience')} />
        ),
        quality: showsCard('quality') && (
            <QualityCard
                metrics={metrics?.quality ?? null}
                seoScore={report?.seoScore ?? null}
                error={errorOf('quality')}
                now={openedAt}
            />
        ),
        publications: showsCard('publications') && (
            <PublicationsCard
                metrics={publications}
                unit={unit}
                error={errorOf('publications')}
                totals={snapshot?.content ?? null}
                recent={snapshot?.content?.recent ?? []}
            />
        ),
        newsletter: showsCard('newsletter') && (
            <NewsletterCard metrics={metrics?.newsletter ?? null} unit={unit} error={errorOf('newsletter')} />
        ),
    };
    const mobileOrder = mobileDashboardOrder(layout);

    const stepCard = (id: DashboardCardId, direction: BlockDirection) => {
        const next = stepDashboardCard(layout, id, direction);
        if (next === layout) return;
        updateLayout(next);
        const column = next.columns[0].includes(id) ? 0 : 1;
        setAnnouncement(`${CARD_LABELS[id]} : colonne ${column + 1}, position ${next.columns[column].indexOf(id) + 1}`);
        // POURQUOI : passer d'une colonne à l'autre remonte le bloc, la poignée perdrait le focus.
        requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-card-handle="${id}"]`)?.focus());
    };

    const dragOverColumn = (event: DragEvent<HTMLDivElement>, column: 0 | 1) => {
        if (!draggedId) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        // POURQUOI : le point de dépôt est le premier bloc dont le milieu est sous le pointeur, l'indicateur
        // s'insère juste avant lui (ou en fin de colonne).
        const blocks = [...event.currentTarget.querySelectorAll<HTMLElement>(':scope > [data-card-id]')];
        const before = blocks.find((block) => {
            if (block.dataset.cardId === draggedId) return false;
            const box = block.getBoundingClientRect();
            return event.clientY < box.top + box.height / 2;
        });
        const beforeId = (before?.dataset.cardId as DashboardCardId | undefined) ?? null;
        if (dropTarget?.column !== column || dropTarget.beforeId !== beforeId) setDropTarget({ column, beforeId });
    };

    const dropOnColumn = (event: DragEvent<HTMLDivElement>, column: 0 | 1) => {
        if (!draggedId || !dropTarget) return;
        event.preventDefault();
        const remaining = layout.columns[column].filter((id) => id !== draggedId);
        const index = dropTarget.beforeId === null ? remaining.length : remaining.indexOf(dropTarget.beforeId);
        updateLayout(moveDashboardCard(layout, draggedId, column, index));
        endDrag();
    };

    const endDrag = () => {
        setDraggedId(null);
        setDropTarget(null);
    };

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

            {/* POURQUOI « À faire » avec la boutique : seule, la tuile restait isolée sur une ligne, en doublon de la carte
                « À faire » (et du score SEO, déjà dans la carte Qualité). */}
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
                        <StatTile
                            label="À faire"
                            value={
                                report ? formatInteger(report.todos.length) : todo.kind === 'error' ? '?' : placeholder
                            }
                            hint="Voir la liste"
                            href="#a-faire"
                        />
                    </>
                )}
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
                    {!isDefaultDashboardLayout(layout) && (
                        <button
                            type="button"
                            onClick={() => updateLayout(DEFAULT_DASHBOARD_LAYOUT)}
                            className={adminButtonClasses('ghost')}
                        >
                            Disposition d’origine
                        </button>
                    )}
                </FilterBar>

                {syncError && (
                    <Callout tone="warning" title="Disposition non partagée avec tes autres appareils">
                        {syncError}
                    </Callout>
                )}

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
                    la Boutique dans une grille. Sur mobile, les colonnes s'effacent (`contents`) et l'ordre de
                    chaque bloc (`mobileDashboardOrder`) entrelace les deux colonnes, rang par rang. */}
                <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
                    {layout.columns.map((ids, columnIndex) => (
                        <div
                            key={columnIndex}
                            onDragOver={(event) => dragOverColumn(event, columnIndex as 0 | 1)}
                            onDrop={(event) => dropOnColumn(event, columnIndex as 0 | 1)}
                            className="contents lg:flex lg:min-h-24 lg:flex-col lg:gap-4"
                        >
                            {ids.map((id) => {
                                const card = cards[id];
                                if (!card) return null;
                                return (
                                    <Fragment key={id}>
                                        {dropTarget?.column === columnIndex && dropTarget.beforeId === id && (
                                            <DropIndicator />
                                        )}
                                        <DashboardBlock
                                            id={id}
                                            label={CARD_LABELS[id]}
                                            collapsed={layout.collapsed.includes(id)}
                                            dragging={draggedId === id}
                                            mobileOrder={mobileOrder[id]}
                                            onToggle={() => updateLayout(toggleDashboardCard(layout, id))}
                                            onStep={(direction) => stepCard(id, direction)}
                                            onDragStart={() => setDraggedId(id)}
                                            onDragEnd={endDrag}
                                        >
                                            {card}
                                        </DashboardBlock>
                                    </Fragment>
                                );
                            })}
                            {dropTarget?.column === columnIndex && dropTarget.beforeId === null && <DropIndicator />}
                        </div>
                    ))}
                </div>
                <p role="status" className="sr-only">
                    {announcement}
                </p>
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
