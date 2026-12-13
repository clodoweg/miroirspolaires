/**
 * Bouton « Synchroniser Notion » (admin distant).
 *
 * Responsabilité : lancer sans attendre la synchronisation des bases de suivi Notion (`POST /api/admin/notion/sync`,
 * workflow `notion-sync.yml` sur la branche de production), avec la réécriture forcée en option, et renvoyer vers
 * les runs GitHub pour suivre son avancement.
 */
import { useId, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import AdminProviders from './AdminProviders';
import { useToast } from './Toast';
import AdminButton from './ui/AdminButton';
import Card from './ui/Card';
import EffectHint from './ui/EffectHint';

/**
 * Panneau de synchronisation Notion, avec ses propres fournisseurs (îlot autonome).
 *
 * @returns Le panneau.
 */
export default function NotionSyncPanel() {
    return (
        <AdminProviders>
            <NotionSyncInner />
        </AdminProviders>
    );
}

function NotionSyncInner() {
    const toast = useToast();
    const forceId = useId();
    const [force, setForce] = useState(false);
    const [busy, setBusy] = useState(false);
    const [runsUrl, setRunsUrl] = useState<string | null>(null);

    const launch = async () => {
        setBusy(true);
        try {
            const response = await fetch('/api/admin/notion/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ force }),
            });
            const body = (await response.json().catch(() => ({}))) as { error?: string; runsUrl?: string };
            if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
            setRunsUrl(body.runsUrl ?? null);
            toast.success(
                force
                    ? 'Toutes les fiches seront réécrites : comptez 20 à 30 minutes.'
                    : 'Notion sera à jour dans quelques minutes.',
                { title: 'Synchronisation Notion lancée' },
            );
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Synchronisation impossible' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card title="Synchroniser Notion">
            <p className="text-sm text-mp-text-muted">
                Notion se met à jour seul à chaque mise en production et une fois par jour. Ce bouton lance la
                synchronisation tout de suite, à partir du site en production (pas de <code>dev</code>).
            </p>
            <label htmlFor={forceId} className="flex items-center gap-2">
                <input
                    id={forceId}
                    type="checkbox"
                    checked={force}
                    onChange={(event) => setForce(event.target.checked)}
                    className="h-4 w-4 accent-mp-accent"
                />
                <code className="font-mono text-sm text-mp-accent-strong">--force</code>
                <span className="text-sm text-mp-text-heading">Réécrire toutes les fiches, même inchangées</span>
            </label>
            <div className="flex flex-col items-start gap-1.5">
                <AdminButton onClick={() => void launch()} disabled={busy}>
                    <RefreshCw className={`h-4 w-4 ${busy ? 'motion-safe:animate-spin' : ''}`} aria-hidden />
                    {busy ? 'Lancement…' : 'Synchroniser Notion'}
                </AdminButton>
                <EffectHint effects={force ? ['Notion', '20 à 30 minutes'] : ['Notion', 'quelques minutes']} />
                {runsUrl && (
                    <a
                        href={runsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm text-mp-accent-strong underline underline-offset-2"
                    >
                        Suivre la synchronisation sur GitHub
                    </a>
                )}
            </div>
        </Card>
    );
}
