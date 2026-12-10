/**
 * Panneau « Routes amont » de `/admin/donnees/routes-cds`.
 *
 * Responsabilité : tester les routes vers le CDS et ses miroirs, les réordonner, les activer ou les couper,
 * et appliquer le préréglage de panne. Chaque action écrit `src/data/upstream-priority.json`.
 *
 * WARNING: ce fichier n'atteint la production qu'une fois committé et déployé. Le panneau doit le rappeler
 * en permanence, car rien d'autre ne signale qu'un choix fait ici reste sans effet sur le site public.
 */

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import HelpText from './ui/HelpText';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import EffectHint from './ui/EffectHint';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import { formatDateTime } from '@/lib/admin/formats';
import { CDS_DOWN_PRESET, type UpstreamPriorityFile, type UpstreamServiceId } from '@/config/upstream-routes';
import type { ProbeResult, UpstreamServiceState } from '@/lib/admin/upstream-routes';

const PRIORITY_FILE = 'src/data/upstream-priority.json';

type RouteTestState = ProbeResult | 'pending';

interface UpstreamState {
    updatedAt: string | null;
    services: UpstreamServiceState[];
}

const routeKey = (serviceId: string, routeId: string) => `${serviceId}:${routeId}`;

/** Décrit un résultat de test, avec le ton de sa pastille. */
function describeTestState(state: RouteTestState | undefined): { label: string; tone: StatusTone } {
    if (!state) return { label: 'Non testée', tone: 'muted' };
    if (state === 'pending') return { label: 'Test en cours…', tone: 'pending' };

    const latency = `${state.latencyMs} ms`;
    switch (state.status) {
        case 'ok':
            return { label: `OK, ${latency}`, tone: 'success' };
        case 'timeout':
            return { label: `Expirée après ${latency}`, tone: 'warning' };
        case 'http-error':
            return { label: `Erreur HTTP ${state.httpStatus}, ${latency}`, tone: 'danger' };
        case 'invalid-response':
            return { label: state.detail ?? 'Réponse invalide', tone: 'danger' };
        case 'network-error':
            return { label: 'Injoignable', tone: 'danger' };
    }
}

/** Traduit l'état affiché en fichier de priorité, pour que le préréglage et les routes modifiées soient conservés. */
function toPriorityServices(services: UpstreamServiceState[]): UpstreamPriorityFile['services'] {
    return Object.fromEntries(
        services.map(({ id, routes }) => [
            id,
            {
                order: routes.map((route) => route.id),
                disabled: routes.filter((route) => !route.enabled).map((route) => route.id),
            },
        ]),
    );
}

/**
 * Panneau enveloppé dans les fournisseurs de l'admin.
 *
 * @returns Le panneau des routes amont.
 */
export default function UpstreamRoutesPanel() {
    return (
        <AdminProviders>
            <UpstreamRoutesPanelInner />
        </AdminProviders>
    );
}

function UpstreamRoutesPanelInner() {
    const toast = useToast();
    const [state, setState] = useState<UpstreamState | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [hasUncommittedChoice, setHasUncommittedChoice] = useState(false);
    const [testStates, setTestStates] = useState<Record<string, RouteTestState>>({});

    useEffect(() => {
        let isCancelled = false;
        fetch('/api/admin/upstream')
            .then(async (response) => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return (await response.json()) as UpstreamState;
            })
            .then((loaded) => {
                if (!isCancelled) setState(loaded);
            })
            .catch((error: Error) => {
                if (!isCancelled) setLoadError(error.message);
            });
        return () => {
            isCancelled = true;
        };
    }, []);

    const savePriority = useCallback(
        async (services: UpstreamPriorityFile['services'], successMessage: string) => {
            setIsSaving(true);
            try {
                const response = await fetch('/api/admin/upstream', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ services }),
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                setState((await response.json()) as UpstreamState);
                setHasUncommittedChoice(true);
                toast.success(successMessage);
            } catch (error) {
                toast.error(`Enregistrement impossible : ${(error as Error).message}`);
            } finally {
                setIsSaving(false);
            }
        },
        [toast],
    );

    const testRoute = useCallback(async (serviceId: string, routeId: string) => {
        const key = routeKey(serviceId, routeId);
        setTestStates((current) => ({ ...current, [key]: 'pending' }));
        try {
            const response = await fetch('/api/admin/upstream/probe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ serviceId, routeId }),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const result = (await response.json()) as ProbeResult;
            setTestStates((current) => ({ ...current, [key]: result }));
        } catch {
            setTestStates((current) => ({ ...current, [key]: { status: 'network-error', latencyMs: 0 } }));
        }
    }, []);

    if (loadError) {
        return (
            <div className="flex flex-col gap-6">
                <PageHeader page="upstream" />
                <Callout tone="danger" title={`Chargement impossible : ${loadError}`} />
            </div>
        );
    }
    if (!state) {
        return (
            <div className="flex flex-col gap-6">
                <PageHeader page="upstream" />
                <p role="status" className="text-sm text-mp-text-muted">
                    Chargement des routes…
                </p>
            </div>
        );
    }

    const { services } = state;

    const updateService = (serviceId: UpstreamServiceId, routes: UpstreamServiceState['routes'], message: string) => {
        const nextServices = services.map((service) => (service.id === serviceId ? { ...service, routes } : service));
        void savePriority(toPriorityServices(nextServices), message);
    };

    const moveRoute = (service: UpstreamServiceState, index: number, offset: -1 | 1) => {
        const routes = [...service.routes];
        [routes[index], routes[index + offset]] = [routes[index + offset], routes[index]];
        updateService(service.id, routes, `${service.label} : ordre enregistré.`);
    };

    const toggleRoute = (service: UpstreamServiceState, routeId: string) => {
        const routes = service.routes.map((route) =>
            route.id === routeId ? { ...route, enabled: !route.enabled } : route,
        );
        updateService(service.id, routes, `${service.label} : état enregistré.`);
    };

    const testAllRoutes = () => {
        for (const service of services) {
            for (const route of service.routes) void testRoute(service.id, route.id);
        }
    };

    const isAnyTestPending = Object.values(testStates).includes('pending');

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="upstream"
                help={
                    <HelpText>
                        <p>
                            La production lit la version déployée de <code>{PRIORITY_FILE}</code>. Ici, un choix ne
                            s’applique qu’au serveur de dev et à <code>npm run update-catalogues</code> : committe et
                            déploie le fichier pour l’appliquer au site public.
                        </p>
                        <p>Dernière écriture : {state.updatedAt ? formatDateTime(state.updatedAt) : 'jamais'}.</p>
                    </HelpText>
                }
                meta={
                    hasUncommittedChoice ? (
                        <StatusBadge tone="warning">pas encore en production</StatusBadge>
                    ) : undefined
                }
                actions={
                    <AdminButton variant="primary" disabled={isAnyTestPending} onClick={testAllRoutes}>
                        Tester toutes les routes
                    </AdminButton>
                }
            />

            {/* POURQUOI role=status toujours présent : le lecteur d'écran annonce l'encadré quand un choix l'ouvre. */}
            <div role="status">
                {hasUncommittedChoice && (
                    <Callout tone="warning" title="Choix enregistré, pas encore en production.">
                        Committe et déploie <code className="font-mono text-mp-accent-strong">{PRIORITY_FILE}</code>{' '}
                        pour l’appliquer au site public.
                    </Callout>
                )}
            </div>

            <Card title="Préréglages">
                <div className="flex flex-wrap items-start gap-6">
                    <div className="flex flex-col items-start gap-1.5">
                        <AdminButton
                            disabled={isSaving}
                            onClick={() => savePriority(CDS_DOWN_PRESET, 'Préréglage appliqué : miroirs en premier.')}
                        >
                            CDS indisponible : Harvard en premier
                        </AdminButton>
                        <EffectHint effects={['miroirs en premier pour chaque service', `écrit ${PRIORITY_FILE}`]} />
                    </div>
                    <div className="flex flex-col items-start gap-1.5">
                        <AdminButton
                            variant="ghost"
                            disabled={isSaving}
                            onClick={() => savePriority({}, 'Ordre par défaut rétabli : CDS en premier.')}
                        >
                            Ordre par défaut
                        </AdminButton>
                        <EffectHint effects={['CDS en premier, toutes les routes actives']} />
                    </div>
                </div>
            </Card>

            {services.map((service) => {
                const hasActiveRoute = service.routes.some((route) => route.enabled);
                const titleId = `upstream-${service.id}`;
                return (
                    <Card
                        key={service.id}
                        title={service.label}
                        titleId={titleId}
                        action={
                            hasActiveRoute ? undefined : <StatusBadge tone="danger">aucune route active</StatusBadge>
                        }
                    >
                        <p className="-mt-2 text-sm text-mp-text-muted">{service.description}</p>
                        {!hasActiveRoute && (
                            <p className="text-sm text-mp-astro-red">
                                Aucune route active : ce service échouera immédiatement.
                            </p>
                        )}
                        <ol className="flex flex-col divide-y divide-mp-border rounded-lg border border-mp-border">
                            {service.routes.map((route, index) => {
                                const key = routeKey(service.id, route.id);
                                const testState = describeTestState(testStates[key]);
                                return (
                                    <li
                                        key={route.id}
                                        className="flex flex-col items-stretch gap-2 px-3 py-2 md:flex-row md:items-center md:justify-between"
                                    >
                                        <div className={`min-w-0 flex-1 ${route.enabled ? '' : 'opacity-60'}`}>
                                            <p className="flex flex-wrap items-center gap-2 text-sm text-mp-text-heading">
                                                <span className="font-mono text-xs text-mp-text-muted">
                                                    {index + 1}.
                                                </span>
                                                {route.label}
                                                {route.isInsecure && (
                                                    <StatusBadge tone="warning">HTTP sans TLS</StatusBadge>
                                                )}
                                                {/* POURQUOI à côté du nom : dans la rangée des boutons, il la faisait
                                                    passer sur deux lignes sur un téléphone. */}
                                                <StatusBadge tone={testState.tone} title={testState.label}>
                                                    {testState.label}
                                                </StatusBadge>
                                            </p>
                                            <p className="truncate font-mono text-xs text-mp-text-muted">
                                                {route.baseUrl}
                                            </p>
                                            {route.note && <p className="text-xs text-mp-text-body">{route.note}</p>}
                                        </div>
                                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                                            <AdminButton
                                                variant="ghost"
                                                disabled={testStates[key] === 'pending'}
                                                onClick={() => testRoute(service.id, route.id)}
                                                aria-label={`Tester ${route.label}`}
                                            >
                                                Tester
                                            </AdminButton>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={route.enabled}
                                                aria-label={`Activer ${route.label}`}
                                                disabled={isSaving}
                                                onClick={() => toggleRoute(service, route.id)}
                                                className={`inline-flex min-h-touch items-center gap-2 rounded-md border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${
                                                    route.enabled
                                                        ? 'border-mp-border-accent text-mp-text-heading'
                                                        : 'border-mp-border text-mp-text-muted'
                                                }`}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={`h-2 w-2 rounded-full ${route.enabled ? 'bg-mp-accent-strong' : 'border border-mp-text-muted'}`}
                                                />
                                                {route.enabled ? 'Active' : 'Inactive'}
                                            </button>
                                            <div className="ml-auto flex items-center gap-1">
                                                <AdminButton
                                                    variant="ghost"
                                                    className="px-2"
                                                    disabled={isSaving || index === 0}
                                                    onClick={() => moveRoute(service, index, -1)}
                                                    aria-label={`Monter ${route.label}`}
                                                >
                                                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                                                </AdminButton>
                                                <AdminButton
                                                    variant="ghost"
                                                    className="px-2"
                                                    disabled={isSaving || index === service.routes.length - 1}
                                                    onClick={() => moveRoute(service, index, 1)}
                                                    aria-label={`Descendre ${route.label}`}
                                                >
                                                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                                </AdminButton>
                                            </div>
                                        </div>
                                    </li>
                                );
                            })}
                        </ol>
                    </Card>
                );
            })}
        </div>
    );
}
