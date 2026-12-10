/**
 * Abonnés de la lettre d'information, dans la page Newsletter de l'admin.
 *
 * Responsabilité : lire le segment Resend (`GET /api/admin/newsletter/subscribers`), afficher le nombre d'abonnés
 * actifs dans une carte, la liste des adresses dans un tiroir, et supprimer un abonné après confirmation
 * (`DELETE /api/admin/newsletter/subscribers`). Doit être rendu sous `AdminProviders` (toast, confirmation).
 */
import { useCallback, useEffect, useState } from 'react';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import Drawer from './ui/Drawer';
import StatusBadge from './ui/StatusBadge';
import { pluralize } from '@/lib/admin/formats';
import type { SegmentContact } from '@/lib/newsletter/resend-client';

type LoadResult = { subscribers: SegmentContact[] } | { error: string; isMissingConfig: boolean };

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' });

async function fetchSubscribers(): Promise<LoadResult> {
    try {
        const response = await fetch('/api/admin/newsletter/subscribers');
        const body = (await response.json()) as { subscribers?: SegmentContact[]; error?: string };
        if (!response.ok || !body.subscribers) {
            // POURQUOI : 503 = variables absentes, déjà nommées par l'encadré « Configuration incomplète » de la page.
            return { error: body.error ?? `HTTP ${response.status}`, isMissingConfig: response.status === 503 };
        }
        return { subscribers: body.subscribers };
    } catch (error) {
        return { error: String((error as Error).message ?? error), isMissingConfig: false };
    }
}

function formatDate(value: string): string {
    const date = new Date(value.replace(' ', 'T').replace(/\+00$/, 'Z'));
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

/**
 * Carte des abonnés : compteur, tiroir de la liste et suppression.
 *
 * @returns La carte.
 */
export default function NewsletterSubscribers() {
    const toast = useToast();
    const confirm = useConfirm();
    const [subscribers, setSubscribers] = useState<SegmentContact[] | null>(null);
    const [loadError, setLoadError] = useState<{ message: string; isMissingConfig: boolean } | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const applyResult = useCallback((result: LoadResult) => {
        if ('error' in result) {
            setLoadError({ message: result.error, isMissingConfig: result.isMissingConfig });
            return;
        }
        setSubscribers(result.subscribers);
        setLoadError(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchSubscribers().then((result) => {
            if (!cancelled) applyResult(result);
        });
        return () => {
            cancelled = true;
        };
    }, [applyResult]);

    const remove = async (subscriber: SegmentContact) => {
        const ok = await confirm({
            title: `Supprimer ${subscriber.email} ?`,
            message:
                'L’adresse est effacée de Resend et ne recevra plus aucune diffusion. La personne pourra se réinscrire depuis le site.',
            confirmLabel: 'Supprimer',
            tone: 'danger',
        });
        if (!ok) return;
        setBusyId(subscriber.id);
        try {
            const response = await fetch('/api/admin/newsletter/subscribers', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: subscriber.id }),
            });
            const body = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            setSubscribers((list) => (list ?? []).filter((item) => item.id !== subscriber.id));
            toast.success(`${subscriber.email} supprimé.`);
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Suppression impossible' });
        } finally {
            setBusyId(null);
        }
    };

    const activeCount = (subscribers ?? []).filter((item) => !item.unsubscribed).length;
    const unsubscribedCount = (subscribers ?? []).length - activeCount;

    const columns: DataTableColumn<SegmentContact>[] = [
        {
            id: 'email',
            header: 'Adresse',
            sortValue: (subscriber) => subscriber.email,
            className: 'max-w-xs',
            cell: (subscriber) => <span className="break-all text-mp-text-heading">{subscriber.email}</span>,
        },
        {
            id: 'createdAt',
            header: 'Inscrit le',
            sortValue: (subscriber) => subscriber.createdAt,
            className: 'whitespace-nowrap',
            cell: (subscriber) => <span className="text-mp-text-muted">{formatDate(subscriber.createdAt) || '–'}</span>,
        },
        {
            id: 'status',
            header: 'État',
            cell: (subscriber) =>
                subscriber.unsubscribed ? (
                    <StatusBadge tone="muted">désinscrit</StatusBadge>
                ) : (
                    <StatusBadge tone="success">actif</StatusBadge>
                ),
        },
        {
            id: 'actions',
            header: 'Actions',
            align: 'right',
            cell: (subscriber) => (
                <AdminButton
                    variant="ghost"
                    onClick={() => void remove(subscriber)}
                    disabled={busyId !== null}
                    aria-label={`Supprimer ${subscriber.email}`}
                >
                    Supprimer
                </AdminButton>
            ),
        },
    ];

    return (
        <Card
            title="Abonnés"
            titleId="newsletter-subscribers"
            action={
                subscribers && subscribers.length > 0 ? (
                    <AdminButton variant="ghost" onClick={() => setIsOpen(true)}>
                        Voir la liste
                    </AdminButton>
                ) : null
            }
        >
            {loadError ? (
                loadError.isMissingConfig ? (
                    <p className="text-sm text-mp-text-muted">Indisponible : configuration incomplète.</p>
                ) : (
                    <p className="text-sm text-mp-text-muted">
                        Liste illisible. <span className="font-mono text-xs break-all">{loadError.message}</span>
                    </p>
                )
            ) : subscribers === null ? (
                <p className="text-sm text-mp-text-muted">Chargement…</p>
            ) : (
                <p className="flex items-baseline gap-2">
                    <span className="font-mono text-2xl text-mp-text-heading">{activeCount}</span>
                    <span className="text-sm text-mp-text-muted">
                        {activeCount >= 2 ? 'actifs' : 'actif'}
                        {unsubscribedCount > 0 && ` · ${pluralize(unsubscribedCount, 'désinscrit')}`}
                    </span>
                </p>
            )}
            <Drawer
                open={isOpen}
                onClose={() => setIsOpen(false)}
                size="lg"
                title="Abonnés"
                subtitle={`${pluralize(activeCount, 'actif')} · segment Resend`}
            >
                <DataTable
                    caption="Abonnés de la lettre d’information"
                    columns={columns}
                    rows={subscribers ?? []}
                    getRowId={(subscriber) => subscriber.id}
                    empty="Aucun abonné."
                />
            </Drawer>
        </Card>
    );
}
