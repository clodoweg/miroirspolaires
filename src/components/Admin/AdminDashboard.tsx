/**
 * Tableau de bord de l'admin, identique en local et à distance.
 *
 * Responsabilité : une rangée de chiffres qui appellent une action (commandes, remises, alertes, à faire), la liste
 * « À faire » groupée par section suivie de la carte Publications, et à côté les cartes Boutique et Qualité. Deux lectures indépendantes :
 * `/api/admin/dashboard` (rapide) et `/api/admin/todo` (audit SEO, plus lent) ; chacune s'affiche dès qu'elle arrive.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { AdminTodo, AdminTodoReport } from '@/lib/admin/admin-todo';
import type { DashboardSnapshot, LighthouseSnapshot, RecentContent } from '@/lib/admin/dashboard';
import { formatDate, formatEuros, formatInteger, formatRelative, pluralize } from '@/lib/admin/formats';
import PageHeader from './PageHeader';
import { useAutoRefresh } from './useAutoRefresh';
import { adminButtonClasses } from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import StatTile from './ui/StatTile';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';

type Load<T> = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; value: T };

/** Âge (jours) au-delà duquel le rapport Lighthouse est signalé, comme dans la liste « À faire ». */
const LIGHTHOUSE_STALE_DAYS = 30;

const KIND_LABELS: Record<RecentContent['kind'], string> = {
    blog: 'Article',
    voyage: 'Voyage',
    astrophoto: 'Astrophoto',
};

function useJson<T>(url: string, version: number): Load<T> {
    const [state, setState] = useState<Load<T>>({ kind: 'loading' });
    // POURQUOI : un rechargement (`version`) garde l'affichage précédent jusqu'à la réponse, sans repasser par « … ».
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

function scoreTone(score: number): StatusTone {
    if (score >= 90) return 'success';
    if (score >= 50) return 'warning';
    return 'danger';
}

const placeholder = <span className="text-mp-text-muted">…</span>;

/**
 * Page d'accueil de l'admin.
 *
 * @returns Le tableau de bord.
 */
export default function AdminDashboard({ notices }: { notices?: ReactNode }) {
    const [version, setVersion] = useState(0);
    useAutoRefresh(() => setVersion((current) => current + 1));
    const dashboard = useJson<DashboardSnapshot>('/api/admin/dashboard', version);
    const todo = useJson<AdminTodoReport>('/api/admin/todo', version);
    // POURQUOI : l'âge du rapport Lighthouse se calcule par rapport à l'ouverture de la page, pas à chaque rendu.
    const [openedAt] = useState(() => Date.now());
    const snapshot = dashboard.kind === 'ready' ? dashboard.value : null;
    const shop = snapshot?.shop ?? null;
    const report = todo.kind === 'ready' ? todo.value : null;
    const ordersToProcess = shop ? shop.ordersToShip + shop.ordersToHand : 0;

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

            <div className="grid items-start gap-4 lg:grid-cols-3">
                <div className="flex flex-col gap-4 lg:col-span-2">
                    <Card title="À faire" titleId="a-faire">
                        <TodoList state={todo} />
                    </Card>
                    <Card title="Publications" titleId="carte-publications">
                        {snapshot?.content ? (
                            <>
                                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                                    <dt className="text-mp-text-muted">Astrophotos</dt>
                                    <dd className="text-right font-mono text-mp-text-heading">
                                        {formatInteger(snapshot.content.astrophotos)}
                                    </dd>
                                    <dt className="text-mp-text-muted">Articles</dt>
                                    <dd className="text-right font-mono text-mp-text-heading">
                                        {formatInteger(snapshot.content.blog)}
                                    </dd>
                                    <dt className="text-mp-text-muted">Voyages</dt>
                                    <dd className="text-right font-mono text-mp-text-heading">
                                        {formatInteger(snapshot.content.voyages)}
                                    </dd>
                                    <dt className="text-mp-text-muted">Brouillons</dt>
                                    <dd className="text-right font-mono text-mp-text-heading">
                                        {formatInteger(snapshot.content.drafts)}
                                    </dd>
                                </dl>
                                <h3 className="font-sans text-xs font-semibold tracking-wide text-mp-text-muted uppercase">
                                    Dernières publications
                                </h3>
                                <ul className="flex flex-col gap-2 text-sm">
                                    {snapshot.content.recent.map((entry) => (
                                        <li
                                            key={`${entry.kind}-${entry.href}-${entry.title}`}
                                            className="flex flex-col items-start"
                                        >
                                            <a
                                                href={entry.href}
                                                className="truncate text-mp-text-heading mouse:hover:text-mp-accent-strong"
                                            >
                                                {entry.title}
                                            </a>
                                            <span className="text-xs text-mp-text-muted">
                                                {KIND_LABELS[entry.kind]} · {formatDate(entry.date)}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        ) : (
                            <p className="text-sm text-mp-text-muted">
                                {dashboard.kind === 'loading' ? 'Lecture des contenus…' : 'Contenus illisibles.'}
                            </p>
                        )}
                    </Card>
                </div>
                <div className="flex flex-col gap-4">
                    {shop && (
                        <Card
                            title="Boutique"
                            titleId="carte-boutique"
                            action={
                                shop.mode === 'test' ? (
                                    <StatusBadge tone="muted" title="Données des paiements de test">
                                        test
                                    </StatusBadge>
                                ) : undefined
                            }
                        >
                            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                                <dt className="text-mp-text-muted">Encaissé ce mois</dt>
                                <dd className="text-right font-mono text-mp-text-heading">
                                    {formatEuros(shop.revenueThisMonth)}
                                </dd>
                                <dt className="text-mp-text-muted">Commandes ce mois</dt>
                                <dd className="text-right font-mono text-mp-text-heading">
                                    {formatInteger(shop.ordersThisMonth)}
                                </dd>
                                <dt className="text-mp-text-muted">En stock</dt>
                                <dd className="text-right font-mono text-mp-text-heading">
                                    {formatInteger(shop.stock)}
                                </dd>
                            </dl>
                            <a
                                href="/admin/boutique/stock"
                                className="text-sm text-mp-accent-strong mouse:hover:underline"
                            >
                                Stock & précommande
                            </a>
                        </Card>
                    )}
                    <Card
                        title="Qualité"
                        titleId="carte-qualite"
                        action={
                            <a
                                href="/admin/qualite/performance"
                                className="text-sm text-mp-accent-strong mouse:hover:underline"
                            >
                                Performance
                            </a>
                        }
                    >
                        <QualitySummary
                            seoScore={report?.seoScore ?? null}
                            lighthouse={snapshot?.lighthouse ?? null}
                            loading={dashboard.kind === 'loading'}
                            now={openedAt}
                        />
                    </Card>
                </div>
            </div>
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

function QualitySummary({
    seoScore,
    lighthouse,
    loading,
    now,
}: {
    seoScore: number | null;
    lighthouse: LighthouseSnapshot | null;
    loading: boolean;
    now: number;
}) {
    const scores: [string, number | null][] = [
        ['SEO (audit du dépôt)', seoScore],
        ['Performance', lighthouse?.performance ?? null],
        ['Accessibilité', lighthouse?.accessibility ?? null],
        ['Bonnes pratiques', lighthouse?.bestPractices ?? null],
    ];
    const ageDays = lighthouse ? (now - new Date(lighthouse.auditedAt).getTime()) / 86_400_000 : null;
    return (
        <>
            <ul className="flex flex-col gap-2 text-sm">
                {scores.map(([label, score]) => (
                    <li key={label} className="flex items-center justify-between gap-2">
                        <span className="text-mp-text-muted">{label}</span>
                        {score === null ? (
                            <span className="font-mono text-mp-text-muted">{loading ? '…' : '–'}</span>
                        ) : (
                            <StatusBadge tone={scoreTone(score)}>{score}</StatusBadge>
                        )}
                    </li>
                ))}
            </ul>
            {lighthouse ? (
                <p className="text-xs text-mp-text-muted">
                    Lighthouse sur {pluralize(lighthouse.pages, 'page')}, {formatRelative(lighthouse.auditedAt)}
                    {ageDays !== null && ageDays > LIGHTHOUSE_STALE_DAYS ? ' : à relancer.' : '.'}
                </p>
            ) : (
                !loading && <p className="text-xs text-mp-text-muted">Aucun rapport Lighthouse.</p>
            )}
        </>
    );
}
