/**
 * Fiche « Réglages » d'un article de blog ou d'un récit de voyage (métadonnées), ouverte depuis l'éditeur.
 *
 * Responsabilité : afficher les champs du frontmatter (titre, slug, catégories ou pays, couverture, description,
 * brouillon) en plein écran, comme la fiche d'une astrophoto, avec l'avertissement des champs obligatoires en tête.
 *
 * POURQUOI le `Drawer` partagé en `size="full"` : le panneau étroit à droite obligeait à défiler ; le `<dialog>`
 * natif apporte en plus le piège de focus, la touche Échap, le retour du focus et le blocage du défilement de la page.
 */
import type { ReactNode } from 'react';
import Callout from '../ui/Callout';
import Drawer from '../ui/Drawer';

interface SettingsDrawerProps {
    open: boolean;
    onClose: () => void;
    title?: string;
    /** Message affiché en tête quand des champs obligatoires manquent. */
    warning?: string | null;
    children: ReactNode;
}

export default function SettingsDrawer({
    open,
    onClose,
    title = "Réglages de l'article",
    warning,
    children,
}: SettingsDrawerProps) {
    return (
        <Drawer open={open} onClose={onClose} title={title} size="full">
            <div className="mx-auto flex w-full max-w-container flex-col gap-4">
                {warning && <Callout tone="warning" title={warning} />}
                {children}
            </div>
        </Drawer>
    );
}
