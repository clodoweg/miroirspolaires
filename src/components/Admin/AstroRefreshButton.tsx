/**
 * Bouton « Retraiter la photo » du tiroir de détail des astrophotos (`AstroPhotosPanel.tsx`).
 *
 * Responsabilité : à distance, lancer directement le job GitHub Actions `update-photos-ci` avec
 * `--refresh-ids=<id>` (scrape de ses médias depuis la révision finale d'AstroBin, calque d'annotations,
 * miniature, versions web, dimensions, envoi sur R2), après confirmation. En local, le scrape se lance à la
 * main dans le dépôt astrobin : le bouton reste un lien vers la page Importer, pré-remplie avec l'ID.
 */
import { useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import { notifyJobsChanged } from '@/lib/admin/activity-log';
import AdminButton, { adminButtonClasses } from './ui/AdminButton';

interface Props {
    photoId: string;
    title: string;
    remote: boolean;
}

export default function AstroRefreshButton({ photoId, title, remote }: Props) {
    const confirm = useConfirm();
    const toast = useToast();
    const [launching, setLaunching] = useState(false);
    const importerHref = `/admin/astrophotos/importer?refresh=${encodeURIComponent(photoId)}`;

    if (!remote) {
        return (
            <a href={importerHref} className={adminButtonClasses('secondary')}>
                <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Retraiter la photo
            </a>
        );
    }

    const launch = async () => {
        const accepted = await confirm({
            title: `Retraiter « ${title} » ?`,
            message:
                'Le job retélécharge les médias de cette photo depuis AstroBin (révision finale), redessine son calque d’annotations, régénère sa miniature, ses versions web et ses dimensions, envoie ce qui a changé sur R2 puis committe sur dev. Quelques minutes.',
            tone: 'danger',
            confirmLabel: 'Lancer',
        });
        if (!accepted) return;
        setLaunching(true);
        try {
            const response = await fetch('/api/admin/jobs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scriptId: 'update-photos-ci', options: { refreshIds: [photoId] } }),
            });
            const payload = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
            notifyJobsChanged();
            toast.success(`Job lancé pour ${photoId} : suis-le dans le centre d’activité ou sur la page Importer.`);
        } catch (error) {
            toast.error(String((error as Error).message ?? error), { title: 'Lancement impossible' });
        } finally {
            setLaunching(false);
        }
    };

    return (
        <AdminButton onClick={() => void launch()} disabled={launching}>
            {launching ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
                <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            Retraiter la photo
        </AdminButton>
    );
}
