/**
 * Liste des abonnés de la lettre d'information, dans la page Diffusion de l'admin.
 *
 * Responsabilité : lire le segment Resend (`GET /api/admin/newsletter/subscribers`), afficher le nombre d'abonnés
 * actifs et la liste repliable des adresses, et supprimer un abonné après confirmation
 * (`DELETE /api/admin/newsletter/subscribers`). Doit être rendu sous `AdminProviders` (toast, confirmation).
 */
import { useCallback, useEffect, useState } from 'react';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import type { SegmentContact } from '@/lib/newsletter/resend-client';

type LoadResult = { subscribers: SegmentContact[] } | { error: string };

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' });

async function fetchSubscribers(): Promise<LoadResult> {
    try {
        const response = await fetch('/api/admin/newsletter/subscribers');
        const body = (await response.json()) as { subscribers?: SegmentContact[]; error?: string };
        if (!response.ok || !body.subscribers) return { error: body.error ?? `HTTP ${response.status}` };
        return { subscribers: body.subscribers };
    } catch (error) {
        return { error: String((error as Error).message ?? error) };
    }
}

function formatDate(value: string): string {
    // POURQUOI : Resend renvoie « 2026-10-06 23:47:56.678+00 », que `Date` ne lit qu'avec un « T ».
    const date = new Date(value.replace(' ', 'T').replace(/\+00$/, 'Z'));
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

/**
 * Encart des abonnés : compteur, liste et suppression.
 *
 * @returns L'encart.
 */
export default function NewsletterSubscribers() {
    const toast = useToast();
    const confirm = useConfirm();
    const [subscribers, setSubscribers] = useState<SegmentContact[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const applyResult = useCallback((result: LoadResult) => {
        if ('error' in result) {
            setLoadError(result.error);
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

    return (
        <section className="rounded-xl border border-mp-glass-border p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="font-semibold text-mp-text-heading">Abonnés</p>
                    {loadError ? (
                        <p className="text-mp-astro-red">{loadError}</p>
                    ) : subscribers === null ? (
                        <p className="text-mp-text-muted">Chargement…</p>
                    ) : (
                        <p className="text-mp-text-body">
                            {activeCount} abonné{activeCount > 1 ? 's' : ''} actif{activeCount > 1 ? 's' : ''}
                            {unsubscribedCount > 0 && (
                                <span className="text-mp-text-muted">
                                    {' '}
                                    · {unsubscribedCount} désinscrit{unsubscribedCount > 1 ? 's' : ''}
                                </span>
                            )}
                        </p>
                    )}
                </div>
                {subscribers && subscribers.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setIsOpen((open) => !open)}
                        aria-expanded={isOpen}
                        className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-text-primary"
                    >
                        {isOpen ? 'Masquer la liste' : 'Voir la liste'}
                    </button>
                )}
            </div>

            {isOpen && subscribers && (
                <ul className="mt-4 divide-y divide-mp-glass-border border-t border-mp-glass-border">
                    {subscribers.map((subscriber) => (
                        <li key={subscriber.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                            <div className="min-w-0">
                                <p className="break-all text-mp-text-heading">{subscriber.email}</p>
                                <p className="text-xs text-mp-text-muted">
                                    {formatDate(subscriber.createdAt) &&
                                        `Inscrit le ${formatDate(subscriber.createdAt)}`}
                                    {subscriber.unsubscribed && ' · désinscrit'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => void remove(subscriber)}
                                disabled={busyId !== null}
                                className="min-h-touch rounded-md border border-mp-glass-border px-3 text-sm text-mp-text-secondary hover:text-mp-astro-red disabled:opacity-50"
                            >
                                Supprimer
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
