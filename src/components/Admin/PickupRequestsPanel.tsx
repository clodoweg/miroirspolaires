/**
 * Tableau de bord des remises en main propre (`/admin/boutique`).
 *
 * Responsabilité : lister les demandes lues dans Turso (`GET /api/admin/shop/pickup-requests`), séparées entre
 * ventes réelles et paiements de test (`ShopModeToggle`), les filtrer par statut dans un tableau, et, depuis le tiroir de
 * détail, les accepter (code tiré et envoyé à l'acheteur), refuser, révoquer ou renvoyer le code
 * (`POST /api/admin/shop/pickup-requests/:id`). Signale aussi la configuration e-mail manquante.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import PageHeader from './PageHeader';
import ShopModeToggle from './ShopModeToggle';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import EffectHint from './ui/EffectHint';
import FilterTabs from './ui/FilterTabs';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import { formatDateTime, formatRelative } from '@/lib/admin/formats';
import type { ShopMode } from '@/lib/shop/shop-mode';
import type { PickupRequest, PickupRequestStatus } from '@/lib/shop/pickup-codes';

type Filter = 'pending' | 'approved' | 'closed' | 'all';
type Action = 'approve' | 'reject' | 'revoke' | 'resend';

interface EmailStatus {
    apiKey: boolean;
    notifyAddress: boolean;
    sender: boolean;
    webhook: boolean;
}

const STATUS: Record<PickupRequestStatus, { label: string; tone: StatusTone }> = {
    pending: { label: 'En attente', tone: 'pending' },
    approved: { label: 'Code envoyé', tone: 'success' },
    used: { label: 'Commandé', tone: 'neutral' },
    rejected: { label: 'Refusée', tone: 'muted' },
    revoked: { label: 'Code révoqué', tone: 'muted' },
};

const FILTER_MATCHES: Record<Filter, (status: PickupRequestStatus) => boolean> = {
    pending: (status) => status === 'pending',
    approved: (status) => status === 'approved' || status === 'used',
    closed: (status) => status === 'rejected' || status === 'revoked',
    all: () => true,
};

type LoadResult = { requests: PickupRequest[]; email: EmailStatus | null; mode: ShopMode } | { error: string };

/**
 * @param mode - Mode demandé ; `null` au premier chargement, pour recevoir celui du déploiement.
 */
async function fetchPickupRequests(mode: ShopMode | null): Promise<LoadResult> {
    try {
        const response = await fetch(`/api/admin/shop/pickup-requests${mode ? `?mode=${mode}` : ''}`);
        const body = (await response.json()) as {
            requests?: PickupRequest[];
            email?: EmailStatus;
            mode?: ShopMode;
            error?: string;
        };
        if (!response.ok || !body.requests) return { error: body.error ?? `HTTP ${response.status}` };
        return {
            requests: body.requests,
            email: body.email ?? null,
            mode: body.mode ?? mode ?? 'live',
        };
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau des demandes, avec ses propres fournisseurs (îlot autonome).
 *
 * @param props.children - Mode d'emploi de la page, ouvert dans un tiroir depuis l'en-tête.
 * @returns Le panneau.
 */
export default function PickupRequestsPanel({ children }: { children?: ReactNode }) {
    return (
        <AdminProviders>
            <PickupRequestsInner>{children}</PickupRequestsInner>
        </AdminProviders>
    );
}

function PickupRequestsInner({ children }: { children?: ReactNode }) {
    const toast = useToast();
    const confirm = useConfirm();
    const [requests, setRequests] = useState<PickupRequest[] | null>(null);
    const [emailStatus, setEmailStatus] = useState<EmailStatus | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>('pending');
    const [busyId, setBusyId] = useState<string | null>(null);
    const [mode, setMode] = useState<ShopMode | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);

    const applyResult = useCallback((result: LoadResult) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setRequests(result.requests);
        setEmailStatus(result.email);
        setMode(result.mode);
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchPickupRequests(mode).then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [mode, applyResult]);

    const reload = () => {
        void fetchPickupRequests(mode).then(applyResult);
    };

    const changeMode = (next: ShopMode) => {
        setRequests(null);
        setMode(next);
    };

    const counts = useMemo(() => {
        const list = requests ?? [];
        return Object.fromEntries(
            (Object.keys(FILTER_MATCHES) as Filter[]).map((key) => [
                key,
                list.filter((request) => FILTER_MATCHES[key](request.status)).length,
            ]),
        ) as Record<Filter, number>;
    }, [requests]);

    const visible = (requests ?? []).filter((request) => FILTER_MATCHES[filter](request.status));

    const runAction = async (request: PickupRequest, action: Action) => {
        if (action !== 'resend') {
            const texts = {
                approve: {
                    title: `Accepter la demande de ${request.name} ?`,
                    message: `Un code à usage unique est envoyé à ${request.email}. Il ouvre la remise en main propre gratuite sur le site.`,
                    confirmLabel: 'Accepter et envoyer le code',
                    tone: 'default' as const,
                },
                reject: {
                    title: `Refuser la demande de ${request.name} ?`,
                    message: 'Aucun e-mail ne part : préviens la personne toi-même si besoin.',
                    confirmLabel: 'Refuser',
                    tone: 'danger' as const,
                },
                revoke: {
                    title: `Révoquer le code ${request.code ?? ''} ?`,
                    message:
                        'Le code ne pourra plus servir à commander. Une session de paiement déjà ouverte reste payable.',
                    confirmLabel: 'Révoquer',
                    tone: 'danger' as const,
                },
            }[action];
            if (!(await confirm(texts))) return;
        }
        setBusyId(request.id);
        try {
            const response = await fetch(`/api/admin/shop/pickup-requests/${request.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action }),
            });
            const body = (await response.json().catch(() => ({}))) as {
                request?: PickupRequest;
                emailSent?: boolean;
                error?: string;
            };
            if (!response.ok || !body.request) throw new Error(body.error ?? `HTTP ${response.status}`);
            const updated = body.request;
            setRequests((list) => (list ?? []).map((item) => (item.id === updated.id ? updated : item)));
            if (updated.status === 'approved') {
                if (body.emailSent) toast.success(`Code ${updated.code} envoyé à ${updated.email}.`);
                else
                    toast.error(`E-mail non envoyé : transmettez le code ${updated.code} vous-même.`, {
                        title: 'Code créé',
                    });
            } else {
                toast.success(STATUS[updated.status].label);
            }
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Action impossible' });
        } finally {
            setBusyId(null);
        }
    };

    const missingConfig = emailStatus
        ? [
              !emailStatus.apiKey && 'RESEND_API_KEY (aucun e-mail ne part)',
              !emailStatus.notifyAddress && 'SHOP_NOTIFY_EMAIL (tu ne reçois pas les demandes)',
              !emailStatus.sender && 'SHOP_EMAIL_FROM (expéditeur de test Resend, qui n’écrit qu’à ton adresse)',
              !emailStatus.webhook && 'STRIPE_WEBHOOK_SECRET (les codes utilisés ne passent pas en « Commandé »)',
          ].filter((item): item is string => Boolean(item))
        : [];

    const selected = (requests ?? []).find((request) => request.id === selectedId) ?? null;

    const columns: DataTableColumn<PickupRequest>[] = [
        {
            id: 'name',
            header: 'Nom',
            cell: (request) => <span className="font-medium text-mp-text-heading">{request.name}</span>,
            sortValue: (request) => request.name,
            className: 'max-w-48 truncate',
        },
        {
            id: 'status',
            header: 'Statut',
            cell: (request) => (
                <StatusBadge tone={STATUS[request.status].tone}>{STATUS[request.status].label}</StatusBadge>
            ),
        },
        {
            id: 'message',
            header: 'Message',
            cell: (request) => <span className="text-mp-text-muted">{request.message}</span>,
            className: 'max-w-md truncate',
        },
        {
            id: 'date',
            header: 'Reçue',
            cell: (request) => (
                <span title={formatDateTime(request.createdAt)}>{formatRelative(request.createdAt)}</span>
            ),
            sortValue: (request) => request.createdAt,
            className: 'w-36 whitespace-nowrap',
        },
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="shop-pickup"
                help={children}
                meta={mode && <ShopModeToggle value={mode} onChange={changeMode} />}
                actions={<AdminButton onClick={reload}>Actualiser</AdminButton>}
            />

            {missingConfig.length > 0 && (
                <Callout tone="warning" title="Configuration e-mail incomplète sur ce déploiement">
                    <ul className="list-disc pl-5">
                        {missingConfig.map((item) => (
                            <li key={item} className="list-item">
                                {item}
                            </li>
                        ))}
                    </ul>
                    <p className="mt-1 text-xs text-mp-text-muted">
                        Les e-mails partent de l’environnement qui traite l’action : production pour les demandes, admin
                        pour les codes. Voir docs/conception-boutique.md.
                    </p>
                </Callout>
            )}

            {loadError && (
                <Callout tone="danger" title="Demandes illisibles">
                    {loadError}
                </Callout>
            )}

            <FilterTabs<Filter>
                label="Filtrer les demandes"
                value={filter}
                onChange={setFilter}
                tabs={[
                    { value: 'pending', label: 'En attente', count: counts.pending },
                    { value: 'approved', label: 'Acceptées', count: counts.approved },
                    { value: 'closed', label: 'Refusées ou révoquées', count: counts.closed },
                    { value: 'all', label: 'Toutes', count: counts.all },
                ]}
            />

            {requests === null && !loadError ? (
                <p className="text-sm text-mp-text-muted">Chargement…</p>
            ) : (
                requests && (
                    <DataTable
                        caption="Demandes de remise en main propre"
                        columns={columns}
                        rows={visible}
                        getRowId={(request) => request.id}
                        onRowSelect={(request) => setSelectedId(request.id)}
                        selectedId={selectedId}
                        rowLabel={(request) => `Ouvrir la demande de ${request.name}`}
                        empty={<p className="text-sm text-mp-text-muted">Aucune demande dans cet onglet.</p>}
                    />
                )
            )}

            <Drawer
                open={selected !== null}
                onClose={() => setSelectedId(null)}
                title={selected?.name ?? ''}
                subtitle={
                    selected && (
                        <StatusBadge tone={STATUS[selected.status].tone}>{STATUS[selected.status].label}</StatusBadge>
                    )
                }
                footer={selected && renderRequestActions(selected)}
            >
                {selected && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                        <dt className="text-mp-text-muted">Reçue</dt>
                        <dd>{formatDateTime(selected.createdAt)}</dd>
                        <dt className="text-mp-text-muted">E-mail</dt>
                        <dd className="min-w-0 break-all">
                            <a href={`mailto:${selected.email}`} className="text-mp-accent-strong">
                                {selected.email}
                            </a>
                        </dd>
                        {selected.message && (
                            <>
                                <dt className="text-mp-text-muted">Message</dt>
                                <dd className="whitespace-pre-line">{selected.message}</dd>
                            </>
                        )}
                        {selected.code && (
                            <>
                                <dt className="text-mp-text-muted">Code</dt>
                                <dd className="font-mono">{selected.code}</dd>
                            </>
                        )}
                        {selected.expiresAt && selected.status === 'approved' && (
                            <>
                                <dt className="text-mp-text-muted">Valable jusqu’au</dt>
                                <dd>{formatDateTime(selected.expiresAt)}</dd>
                            </>
                        )}
                        {selected.usedAt && (
                            <>
                                <dt className="text-mp-text-muted">Utilisé le</dt>
                                <dd>{formatDateTime(selected.usedAt)}</dd>
                            </>
                        )}
                    </dl>
                )}
            </Drawer>
        </div>
    );

    function renderRequestActions(request: PickupRequest) {
        if (request.status === 'pending') {
            return (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <AdminButton
                            variant="primary"
                            disabled={busyId !== null}
                            onClick={() => void runAction(request, 'approve')}
                        >
                            Accepter et envoyer le code
                        </AdminButton>
                        <EffectHint effects={['Turso', 'e-mail à la personne', 'code valable 30 jours']} />
                    </div>
                    <div className="flex flex-col gap-2 border-t border-mp-border pt-4">
                        <AdminButton
                            variant="danger"
                            disabled={busyId !== null}
                            onClick={() => void runAction(request, 'reject')}
                        >
                            Refuser…
                        </AdminButton>
                        <EffectHint effects={['Turso', 'aucun e-mail']} />
                    </div>
                </div>
            );
        }
        if (request.status === 'approved') {
            return (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-2">
                        <AdminButton disabled={busyId !== null} onClick={() => void runAction(request, 'resend')}>
                            Renvoyer le code
                        </AdminButton>
                        <EffectHint effects={['e-mail à la personne']} />
                    </div>
                    <div className="flex flex-col gap-2 border-t border-mp-border pt-4">
                        <AdminButton
                            variant="danger"
                            disabled={busyId !== null}
                            onClick={() => void runAction(request, 'revoke')}
                        >
                            Révoquer le code…
                        </AdminButton>
                        <EffectHint
                            effects={['Turso', 'le code ne sert plus', 'un paiement déjà ouvert reste payable']}
                        />
                    </div>
                </div>
            );
        }
        return null;
    }
}
