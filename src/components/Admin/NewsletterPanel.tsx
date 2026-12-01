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
import SegmentedTabs from './SegmentedTabs';
import { useToast } from './Toast';
import { PUBLICATION_KIND_LABELS, type PublicationKind } from '@/lib/newsletter/publication-kinds';
import type { Publication } from '@/lib/newsletter/publications';
import type { Dispatch } from '@/lib/newsletter/store';

type Mode = 'test' | 'broadcast';
type Filter = 'all' | PublicationKind;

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
    const [shownCount, setShownCount] = useState(PAGE_SIZE);

    const changeFilter = (next: Filter) => {
        setFilter(next);
        setShownCount(PAGE_SIZE);
    };
    const [busyKey, setBusyKey] = useState<string | null>(null);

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

    useEffect(() => {
        let cancelled = false;
        fetchNewsletterData().then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [applyResult]);

    const counts = useMemo(() => {
        const list = data?.publications ?? [];
        const byKind = (kind: PublicationKind) => list.filter((item) => item.kind === kind).length;
        return {
            all: list.length,
            blog: byKind('blog'),
            voyage: byKind('voyage'),
            astrophoto: byKind('astrophoto'),
            video: byKind('video'),
        };
    }, [data]);

    const visible = (data?.publications ?? []).filter((item) => filter === 'all' || item.kind === filter);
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
              !config.apiKey && 'NEWSLETTER_RESEND_API_KEY ou RESEND_API_KEY (aucun e-mail ne part)',
              !config.testRecipient && 'NEWSLETTER_TEST_EMAIL (destinataire des tests)',
              data.mode === 'broadcast' && !config.segmentId && 'NEWSLETTER_SEGMENT_ID (segment des abonnés)',
              data.mode === 'broadcast' &&
                  !config.sender &&
                  'NEWSLETTER_EMAIL_FROM (expéditeur sur le domaine vérifié)',
          ].filter((item): item is string => Boolean(item))
        : [];

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title="Diffusion aux abonnés"
                actions={
                    <button
                        type="button"
                        onClick={() => void load()}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        Actualiser
                    </button>
                }
            />

            {data && (
                <p className="text-sm text-mp-text-body">
                    {data.mode === 'test' ? (
                        <>
                            En local, le bouton envoie l’annonce uniquement à l’adresse de test
                            {config?.testRecipient ? ` (${config.testRecipient})` : ''}. La diffusion aux abonnés se
                            fait depuis l’admin distant, une fois la publication en production.
                        </>
                    ) : (
                        <>
                            Mettez d’abord la publication en production, puis diffusez-la : l’e-mail part chez tous les
                            abonnés confirmés. Le flux RSS, lui, se met à jour tout seul à chaque mise en production.
                        </>
                    )}
                </p>
            )}

            {missingConfig.length > 0 && (
                <section className="rounded-xl border border-mp-accent/30 bg-mp-accent/5 p-4 text-sm text-mp-text-body">
                    <p className="font-semibold text-mp-text-heading">Configuration incomplète sur ce déploiement</p>
                    <ul className="mt-2 list-disc pl-5 text-mp-text-secondary">
                        {missingConfig.map((item) => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                    <p className="mt-2 text-xs text-mp-text-muted">Voir docs/newsletter.md.</p>
                </section>
            )}

            <NewsletterSubscribers />

            {data?.historyError && <p className="text-sm text-mp-astro-red">{data.historyError}</p>}

            <SegmentedTabs<Filter>
                value={filter}
                onChange={changeFilter}
                options={[
                    { value: 'all', label: 'Tout', count: counts.all },
                    { value: 'blog', label: 'Blog', count: counts.blog },
                    { value: 'voyage', label: 'Voyages', count: counts.voyage },
                    { value: 'astrophoto', label: 'Astrophotos', count: counts.astrophoto },
                    { value: 'video', label: 'Vidéos', count: counts.video },
                ]}
            />

            {loadError ? (
                <p className="text-mp-astro-red">{loadError}</p>
            ) : data === null ? (
                <p className="text-mp-text-muted">Chargement…</p>
            ) : visible.length === 0 ? (
                <p className="text-mp-text-muted">Aucune publication dans cette catégorie.</p>
            ) : (
                <>
                    <ul className="flex flex-col gap-3">
                        {displayed.map((publication) => (
                            <li
                                key={publication.key}
                                className="flex flex-col gap-3 rounded-xl border border-mp-glass-border p-4 sm:flex-row sm:items-start sm:justify-between"
                            >
                                <div className="space-y-1 min-w-0 flex-1 text-sm">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded-full border border-mp-glass-border px-2 py-0.5 text-[11px] text-mp-text-secondary">
                                            {PUBLICATION_KIND_LABELS[publication.kind]}
                                        </span>
                                        <span className="text-xs text-mp-text-muted">
                                            {dateFormat.format(new Date(`${publication.date}T12:00:00Z`))}
                                        </span>
                                        {publication.broadcast && (
                                            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                                                {publication.broadcast.status === 'sending'
                                                    ? 'Diffusion en cours'
                                                    : `Diffusé le ${dateTimeFormat.format(new Date(publication.broadcast.createdAt))}`}
                                            </span>
                                        )}
                                    </div>
                                    <a
                                        href={publication.url}
                                        className="block font-semibold text-mp-text-heading hover:text-mp-accent"
                                    >
                                        {publication.title}
                                    </a>
                                    {publication.lastTest && (
                                        <p className="text-xs text-mp-text-muted">
                                            Dernier test {publication.lastTest.status === 'failed' ? 'en échec ' : ''}le{' '}
                                            {dateTimeFormat.format(new Date(publication.lastTest.createdAt))}
                                        </p>
                                    )}
                                </div>
                                <div className="flex shrink-0 flex-wrap gap-2">
                                    <ActionButton
                                        label={data.mode === 'test' ? 'Envoyer le test' : 'Tester'}
                                        primary={data.mode === 'test'}
                                        disabled={busyKey !== null}
                                        onClick={() => void send(publication, 'test')}
                                    />
                                    {data.mode === 'broadcast' && (
                                        <ActionButton
                                            label={publication.broadcast ? 'Déjà diffusé' : 'Diffuser'}
                                            primary
                                            disabled={busyKey !== null || publication.broadcast !== null}
                                            onClick={() => void send(publication, 'broadcast')}
                                        />
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                    {visible.length > displayed.length && (
                        <button
                            type="button"
                            onClick={() => setShownCount((count) => count + PAGE_SIZE)}
                            className="min-h-touch self-center rounded-md border border-mp-glass-border px-4 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                        >
                            Afficher les {Math.min(PAGE_SIZE, visible.length - displayed.length)} suivantes (
                            {visible.length - displayed.length} restantes)
                        </button>
                    )}
                </>
            )}
        </div>
    );
}

function ActionButton({
    label,
    onClick,
    disabled,
    primary = false,
}: {
    label: string;
    onClick: () => void;
    disabled: boolean;
    primary?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={`min-h-touch rounded-md border px-4 text-sm font-semibold disabled:opacity-50 ${
                primary
                    ? 'border-mp-border-accent bg-mp-accent/15 text-mp-accent'
                    : 'border-mp-glass-border text-mp-text-secondary hover:text-mp-text-primary'
            }`}
        >
            {label}
        </button>
    );
}
