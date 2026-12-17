/**
 * Textes manquants du blog ou des voyages (alts, descriptions SEO), article par article.
 *
 * Responsabilité : lire `/api/admin/content-gaps` (disque en local, branche dev à distance), dire s'il reste des
 * textes à écrire, donner la commande Claude Code à lancer et le détail par contenu. Le panneau se relit quand une
 * mise à jour des images se termine (`WEB_IMAGES_CHANGED_EVENT`).
 *
 * POURQUOI rien n'est généré ici : sans le récit, un modèle se trompe de lieu ou de sujet ; ces textes s'écrivent
 * dans Claude Code (`/generate-alts`, `/generate-seo`).
 */
import { pluralize } from '@/lib/admin/formats';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import ClaudeCodeNotice from './ClaudeCodeNotice';
import Callout from './ui/Callout';
import Card from './ui/Card';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import StatusBadge from './ui/StatusBadge';
import { WEB_IMAGES_CHANGED_EVENT } from './WebImagesReminder';
import type { ContentGaps, ContentGapsScope } from '@/lib/admin/content-gaps-reader';

/**
 * Décrit les textes manquants.
 *
 * @param gaps - Textes manquants du domaine.
 * @returns La phrase à afficher, vide si rien ne manque.
 */
export function describeGaps({
    missingAltCount,
    missingSeo,
}: Pick<ContentGaps, 'missingAltCount' | 'missingSeo'>): string {
    const parts = [];
    if (missingSeo.length > 0) {
        parts.push(pluralize(missingSeo.length, 'description SEO manquante', 'descriptions SEO manquantes'));
    }
    if (missingAltCount > 0) parts.push(`${pluralize(missingAltCount, 'image')} sans alt`);
    return parts.join(' et ');
}

type LoadState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; gaps: ContentGaps };

/**
 * Panneau des textes manquants d'un domaine.
 *
 * @param props.scope - Domaine de la page.
 * @returns Le panneau.
 */
export default function ContentGapsPanel({ scope }: { scope: ContentGapsScope }) {
    const [state, setState] = useState<LoadState>({ kind: 'loading' });
    const [version, setVersion] = useState(0);

    useEffect(() => {
        const reload = () => setVersion((current) => current + 1);
        window.addEventListener(WEB_IMAGES_CHANGED_EVENT, reload);
        return () => window.removeEventListener(WEB_IMAGES_CHANGED_EVENT, reload);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetch(`/api/admin/content-gaps?scope=${scope}`)
            .then(async (response) => {
                const body = (await response.json().catch(() => ({}))) as ContentGaps & { error?: string };
                if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
                return body;
            })
            .then((gaps) => {
                if (!cancelled) setState({ kind: 'ready', gaps });
            })
            .catch((error: unknown) => {
                if (!cancelled) setState({ kind: 'error', message: String((error as Error).message ?? error) });
            });
        return () => {
            cancelled = true;
        };
    }, [scope, version]);

    if (state.kind === 'loading') {
        return (
            <p className="flex items-center gap-2 text-sm text-mp-text-muted">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> Recherche des textes
                manquants…
            </p>
        );
    }
    if (state.kind === 'error') {
        return (
            <Callout tone="danger" title="Textes manquants illisibles">
                {state.message}
            </Callout>
        );
    }

    const { gaps } = state;
    const message = describeGaps(gaps);
    if (!message) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-mp-text-body">
                <StatusBadge tone="success">complet</StatusBadge> Tous les alts et descriptions SEO sont écrits.
            </p>
        );
    }

    const commands = [
        ...(gaps.missingAltCount > 0 ? [`/generate-alts ${scope}`] : []),
        ...(gaps.missingSeo.length > 0 ? [`/generate-seo ${scope}`] : []),
    ];
    const entries = [...new Set([...Object.keys(gaps.missingAltsByEntry), ...gaps.missingSeo])].sort().reverse();

    const columns: DataTableColumn<string>[] = [
        {
            id: 'entry',
            header: 'Contenu',
            sortValue: (entry) => entry,
            cell: (entry) => <span className="font-mono text-xs text-mp-text-heading">{entry}</span>,
        },
        {
            id: 'alts',
            header: 'Images sans alt',
            align: 'right',
            className: 'w-40',
            sortValue: (entry) => gaps.missingAltsByEntry[entry] ?? 0,
            cell: (entry) => <span className="font-mono">{gaps.missingAltsByEntry[entry] ?? 0}</span>,
        },
        ...(scope === 'voyages'
            ? [
                  {
                      id: 'seo',
                      header: 'Description SEO',
                      className: 'w-44',
                      cell: (entry: string) =>
                          gaps.missingSeo.includes(entry) ? (
                              <StatusBadge tone="warning">manquante</StatusBadge>
                          ) : (
                              <StatusBadge tone="success">écrite</StatusBadge>
                          ),
                  },
              ]
            : []),
    ];

    return (
        <section className="flex flex-col gap-3">
            <ClaudeCodeNotice message={message} commands={commands} />
            <Card title="Détail par contenu">
                <DataTable
                    caption="Textes manquants par contenu"
                    columns={columns}
                    rows={entries}
                    getRowId={(entry) => entry}
                />
            </Card>
        </section>
    );
}
