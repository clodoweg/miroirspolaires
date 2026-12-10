/**
 * Diffusion des nouvelles publications aux abonnés (`/admin/publication/diffusion`).
 *
 * Responsabilité : lister les publications récentes (`GET /api/admin/newsletter`) avec leur dernier test et leur
 * diffusion, et lancer l'envoi (`POST /api/admin/newsletter`). En local (`mode: 'test'`), le seul bouton envoie
 * l'annonce à l'adresse de test. À distance (`mode: 'broadcast'`), un second bouton diffuse à tous les abonnés,
 * après confirmation, une seule fois par publication.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import AdminProviders from './AdminProviders';
import { useConfirm } from './ConfirmDialog';
import NewsletterSubscribers from './NewsletterSubscribers';
import PageHeader from './PageHeader';
import HelpText from './ui/HelpText';
import { useToast } from './Toast';
import { useAutoRefresh } from './useAutoRefresh';
import AdminButton from './ui/AdminButton';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import FilterBar, { FilterSelect } from './ui/FilterBar';
import StatusBadge, { type StatusTone } from './ui/StatusBadge';
import { PUBLICATION_KIND_LABELS, type PublicationKind } from '@/lib/newsletter/publication-kinds';
import type { Publication } from '@/lib/newsletter/publications';
import type { Dispatch } from '@/lib/newsletter/store';

type Mode = 'test' | 'broadcast';
type Filter = 'all' | PublicationKind;
type StatusFilter = 'all' | 'pending' | 'sent';

interface ListedPublication extends Publication {
    url: string;
    broadcast: Dispatch | null;
    lastTest: Dispatch | null;
}

interface ConfigStatus {
    apiKey: boolean;
    segmentId: boolean;
    secret: boolean;
    sender: boolean;
    testRecipient: string | null;
}

interface PanelData {
    mode: Mode;
    config: ConfigStatus;
    historyError: string | null;
    publications: ListedPublication[];
}

/** Publications affichées à la fois ; « Afficher les suivantes » en ajoute autant. */
const PAGE_SIZE = 40;

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' });
const dateTimeFormat = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});

async function fetchNewsletterData(): Promise<PanelData | { error: string }> {
    try {
        const response = await fetch('/api/admin/newsletter');
        const body = (await response.json()) as Partial<PanelData> & { error?: string };
        if (!response.ok || !body.publications || !body.config || !body.mode) {
            return { error: body.error ?? `HTTP ${response.status}` };
        }
        return body as PanelData;
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

/**
 * Panneau de diffusion, avec ses propres fournisseurs (îlot autonome).
 *
 * @returns Le panneau.
 */
export default function NewsletterPanel() {
    return (
        <AdminProviders>
            <NewsletterInner />
        </AdminProviders>
    );
}

function NewsletterInner() {
    const toast = useToast();
    const confirm = useConfirm();
    const [data, setData] = useState<PanelData | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>('all');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [shownCount, setShownCount] = useState(PAGE_SIZE);
    const [busyKey, setBusyKey] = useState<string | null>(null);

    const changeFilter = (next: Filter) => {
        setFilter(next);
        setShownCount(PAGE_SIZE);
    };

    const applyResult = useCallback((result: PanelData | { error: string }) => {
        if ('error' in result) {
            setLoadError(result.error);
            return;
        }
        setData(result);
        setLoadError(null);
    }, []);

    const load = useCallback(async () => {
        applyResult(await fetchNewsletterData());
    }, [applyResult]);
    useAutoRefresh(load);

    useEffect(() => {
        let cancelled = false;
        fetchNewsletterData().then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [applyResult]);

    const byStatus = useMemo(
        () =>
            (data?.publications ?? []).filter(
                (item) =>
                    statusFilter === 'all' ||
                    (statusFilter === 'sent' ? item.broadcast !== null : item.broadcast === null),
            ),
        [data, statusFilter],
    );

    const counts = useMemo(() => {
        const byKind = (kind: PublicationKind) => byStatus.filter((item) => item.kind === kind).length;
        return {
            all: byStatus.length,
            blog: byKind('blog'),
            voyage: byKind('voyage'),
            astrophoto: byKind('astrophoto'),
            video: byKind('video'),
        };
    }, [byStatus]);

    const pendingCount = (data?.publications ?? []).filter((item) => item.broadcast === null).length;
    const lastBroadcast = (data?.publications ?? [])
        .map((item) => item.broadcast?.createdAt)
        .filter((value): value is string => Boolean(value))
        .sort()
        .at(-1);

    const visible = byStatus.filter((item) => filter === 'all' || item.kind === filter);
    const displayed = visible.slice(0, shownCount);

    const send = async (publication: ListedPublication, action: Mode) => {
        if (action === 'broadcast') {
            const ok = await confirm({
                title: `Diffuser « ${publication.title} » ?`,
                message:
                    'Tous les abonnés reçoivent l’e-mail d’annonce. Une publication ne peut être diffusée qu’une fois.',
                confirmLabel: 'Diffuser aux abonnés',
                tone: 'danger',
            });
            if (!ok) return;
        }
        setBusyKey(publication.key);
        try {
            const response = await fetch('/api/admin/newsletter', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: publication.key, action }),
            });
            const body = (await response.json().catch(() => ({}))) as { recipient?: string | null; error?: string };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            toast.success(
                action === 'test'
                    ? `E-mail de test envoyé à ${body.recipient ?? 'l’adresse de test'}.`
                    : 'Diffusion envoyée aux abonnés.',
            );
            await load();
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Envoi impossible' });
        } finally {
            setBusyKey(null);
        }
    };

    const config = data?.config;
    const missingConfig = config
        ? [
              !config.apiKey && 'NEWSLETTER_RESEND_API_KEY',
              !config.testRecipient && 'NEWSLETTER_TEST_EMAIL',
              data.mode === 'broadcast' && !config.segmentId && 'NEWSLETTER_SEGMENT_ID',
              data.mode === 'broadcast' && !config.sender && 'NEWSLETTER_EMAIL_FROM',
          ].filter((item): item is string => Boolean(item))
        : [];

    const columns: DataTableColumn<ListedPublication>[] = [
        {
            id: 'title',
            header: 'Publication',
            sortValue: (publication) => publication.title,
            cell: (publication) => (
                <div className="min-w-0">
                    <a
                        href={publication.url}
                        className="block truncate text-mp-text-heading mouse:hover:text-mp-accent-strong"
                    >
                        {publication.title}
                    </a>
                    <span className="text-xs text-mp-text-muted">{PUBLICATION_KIND_LABELS[publication.kind]}</span>
                </div>
            ),
        },
        {
            id: 'date',
            header: 'Date',
            sortValue: (publication) => publication.date,
            className: 'hidden w-32 whitespace-nowrap md:table-cell',
            cell: (publication) => (
                <span className="text-mp-text-muted">
                    {dateFormat.format(new Date(`${publication.date}T12:00:00Z`))}
                </span>
            ),
        },
        {
            id: 'status',
            header: 'État',
            className: 'w-48',
            sortValue: (publication) => (publication.broadcast ? 2 : publication.lastTest ? 1 : 0),
            cell: (publication) => <DispatchStatus publication={publication} />,
        },
        {
            id: 'actions',
            header: 'Actions',
            align: 'right',
            className: 'w-56',
            cell: (publication) => (
                <div className="flex justify-end gap-2 font-sans">
                    <AdminButton
                        variant="secondary"
                        disabled={busyKey !== null}
                        onClick={() => void send(publication, 'test')}
                        aria-label={`Envoyer le test de ${publication.title}`}
                    >
                        {busyKey === publication.key ? 'Envoi…' : data?.mode === 'test' ? 'Envoyer le test' : 'Tester'}
                    </AdminButton>
                    {data?.mode === 'broadcast' && (
                        <AdminButton
                            variant="primary"
                            disabled={busyKey !== null || publication.broadcast !== null}
                            onClick={() => void send(publication, 'broadcast')}
                            aria-label={`Diffuser ${publication.title}`}
                        >
                            {publication.broadcast ? 'Diffusé' : 'Diffuser'}
                        </AdminButton>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                page="newsletter"
                help={<NewsletterHelp mode={data?.mode} testRecipient={config?.testRecipient} />}
                meta={
                    data && (
                        <StatusBadge tone={data.mode === 'test' ? 'muted' : 'success'}>
                            {data.mode === 'test' ? 'tests seulement' : 'diffusion ouverte'}
                        </StatusBadge>
                    )
                }
            />

            {missingConfig.length > 0 && (
                <Callout tone="warning" title="Configuration incomplète sur ce déploiement">
                    Variables absentes :{' '}
                    {missingConfig.map((name, index) => (
                        <span key={name}>
                            {index > 0 && ', '}
                            <code className="font-mono text-xs">{name}</code>
                        </span>
                    ))}
                    . Leur rôle est dans le mode d’emploi.
                </Callout>
            )}

            <div className="grid gap-4 md:grid-cols-3">
                <NewsletterSubscribers />
                <Card title="À diffuser">
                    <p className="flex items-baseline gap-2">
                        <span className="font-mono text-2xl text-mp-text-heading">{data ? pendingCount : '–'}</span>
                        <span className="text-sm text-mp-text-muted">jamais envoyées aux abonnés</span>
                    </p>
                </Card>
                <Card title="Dernière diffusion">
                    <p className="text-sm text-mp-text-body">
                        {lastBroadcast ? dateTimeFormat.format(new Date(lastBroadcast)) : 'Aucune'}
                    </p>
                </Card>
            </div>

            {data?.historyError && (
                <Callout tone="danger" title="Historique des envois illisible">
                    {data.historyError}
                </Callout>
            )}

            <FilterBar<Filter>
                tabs={{
                    label: 'Type de publication',
                    value: filter,
                    onChange: changeFilter,
                    tabs: [
                        { value: 'all', label: 'Tout', count: counts.all },
                        { value: 'blog', label: 'Blog', count: counts.blog },
                        { value: 'voyage', label: 'Voyages', count: counts.voyage },
                        { value: 'astrophoto', label: 'Astrophotos', count: counts.astrophoto },
                        { value: 'video', label: 'Vidéos', count: counts.video },
                    ],
                }}
            >
                <FilterSelect
                    label="État"
                    value={statusFilter}
                    onChange={(value) => {
                        setStatusFilter(value as StatusFilter);
                        setShownCount(PAGE_SIZE);
                    }}
                    options={[
                        { value: 'all', label: 'Tous les états' },
                        { value: 'pending', label: 'À diffuser' },
                        { value: 'sent', label: 'Diffusées' },
                    ]}
                />
            </FilterBar>

            {loadError ? (
                <Callout tone="danger" title="Chargement impossible">
                    {loadError}
                </Callout>
            ) : (
                <>
                    <DataTable
                        caption="Publications à annoncer"
                        columns={columns}
                        rows={displayed}
                        getRowId={(publication) => publication.key}
                        empty={data === null ? 'Chargement…' : 'Aucune publication dans cette catégorie.'}
                    />
                    {visible.length > displayed.length && (
                        <AdminButton
                            className="self-center"
                            onClick={() => setShownCount((count) => count + PAGE_SIZE)}
                        >
                            Afficher les {Math.min(PAGE_SIZE, visible.length - displayed.length)} suivantes (
                            {visible.length - displayed.length} restantes)
                        </AdminButton>
                    )}
                </>
            )}
        </div>
    );
}

function DispatchStatus({ publication }: { publication: ListedPublication }) {
    if (publication.broadcast) {
        const sending = publication.broadcast.status === 'sending';
        return (
            <StatusBadge tone={sending ? 'pending' : 'success'}>
                {sending
                    ? 'diffusion en cours'
                    : `diffusé le ${dateFormat.format(new Date(publication.broadcast.createdAt))}`}
            </StatusBadge>
        );
    }
    if (publication.lastTest) {
        const failed = publication.lastTest.status === 'failed';
        const tone: StatusTone = failed ? 'danger' : 'neutral';
        return (
            <StatusBadge tone={tone}>
                {failed ? 'test en échec' : 'testé'} le {dateFormat.format(new Date(publication.lastTest.createdAt))}
            </StatusBadge>
        );
    }
    return <span className="text-xs text-mp-text-muted">–</span>;
}

function NewsletterHelp({ mode, testRecipient }: { mode?: Mode; testRecipient?: string | null }) {
    return (
        <HelpText>
            {mode === 'test' ? (
                <>
                    <h3>Mode test (local)</h3>
                    <p>
                        Le bouton envoie l’annonce à l’adresse de test{testRecipient ? ` (${testRecipient})` : ''}. La
                        diffusion aux abonnés se fait depuis l’admin distant, une fois la publication en production.
                    </p>
                </>
            ) : (
                <>
                    <h3>Diffusion (admin distant)</h3>
                    <p>
                        Mets d’abord la publication en production, puis diffuse-la : l’e-mail part chez tous les abonnés
                        confirmés, une seule fois. Le flux RSS se met à jour seul à chaque mise en production.
                    </p>
                </>
            )}
            <h3>Configuration</h3>
            <ul>
                <li>
                    <code>NEWSLETTER_RESEND_API_KEY</code> (ou <code>RESEND_API_KEY</code>) : sans elle, aucun e-mail ne
                    part.
                </li>
                <li>
                    <code>NEWSLETTER_TEST_EMAIL</code> : destinataire des tests.
                </li>
                <li>
                    <code>NEWSLETTER_SEGMENT_ID</code> : segment des abonnés (diffusion et liste des abonnés).
                </li>
                <li>
                    <code>NEWSLETTER_EMAIL_FROM</code> : expéditeur sur le domaine vérifié (diffusion).
                </li>
            </ul>
            <p>Détails dans docs/newsletter.md.</p>
        </HelpText>
    );
}
