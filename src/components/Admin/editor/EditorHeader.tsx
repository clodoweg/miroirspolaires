/**
 * En-tête des éditeurs de blog et de voyages : titre de l'entrée, chemin du fichier, retour à la liste, aperçu
 * réel et lien vers la page publiée.
 *
 * Responsabilité : une seule barre d'actions pour les deux éditeurs, avec les boutons de l'admin (`AdminButton`).
 */
import { ArrowLeft, ExternalLink } from 'lucide-react';
import AdminButton, { adminButtonClasses } from '../ui/AdminButton';
import OverflowMenu, { type OverflowMenuItem } from '../ui/OverflowMenu';

interface Props {
    title: string;
    /** Chemin du fichier édité, ou mention d'un brouillon. */
    subtitle: string;
    backLabel: string;
    onBack: () => void;
    onPreview: () => void;
    previewHint: string;
    /** Page publiée ; absente pour un nouveau brouillon. */
    siteHref?: string | null;
    /** Actions rares ou destructives (envoi sur R2, suppression), dans le menu « … », loin de « Sauvegarder ». */
    menuItems?: OverflowMenuItem[];
}

/**
 * Barre d'en-tête d'un éditeur.
 *
 * @param props.onBack - Retour à la liste (l'appelant confirme s'il y a des modifications).
 * @param props.onPreview - Ouvre l'aperçu réel.
 * @returns L'en-tête.
 */
export default function EditorHeader({
    title,
    subtitle,
    backLabel,
    onBack,
    onPreview,
    previewHint,
    siteHref,
    menuItems = [],
}: Props) {
    return (
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
                <h1 className="truncate font-serif text-2xl leading-tight font-light tracking-tight text-mp-text-heading md:text-3xl">
                    {title}
                </h1>
                <p className="mt-1 truncate font-mono text-xs text-mp-text-muted">{subtitle}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
                <AdminButton variant="ghost" onClick={onBack}>
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    {backLabel}
                </AdminButton>
                {siteHref && (
                    <a
                        href={siteHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={adminButtonClasses('ghost')}
                    >
                        Voir sur le site
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                )}
                <AdminButton onClick={onPreview} title={previewHint}>
                    Aperçu réel
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </AdminButton>
                {menuItems.length > 0 && <OverflowMenu label="Autres actions" items={menuItems} />}
            </div>
        </header>
    );
}
