/**
 * En-tête d'une page de l'admin (gabarit commun à toutes les pages).
 *
 * Responsabilité : titre et phrase de description tirés du registre (`src/config/admin-sections.ts`), pastilles
 * d'état, puis à droite « Mode d'emploi » et les actions (l'action principale en dernier). Le mode d'emploi s'ouvre
 * dans un tiroir : aucune explication ne reste affichée en permanence dans la page.
 *
 * Règles du gabarit (vérifiées par `admin-consistency.test.ts`) :
 * - toute page de l'admin a cet en-tête, et seulement lui porte le `<h1>` ;
 * - une page d'un groupe (« Blog › Articles ») prend le nom du groupe pour titre : l'onglet actif dit la vue ;
 * - pas de bouton « Actualiser » : les panneaux se rechargent seuls (`useAutoRefresh`) ;
 * - pas de compteur à côté du titre : l'onglet « Tous » le donne déjà.
 *
 * POURQUOI `children` en plus de `help` : depuis une page Astro, le mode d'emploi s'écrit en HTML entre les balises
 * de l'îlot, qu'Astro passe en `children`.
 */
import { useState, type ReactNode } from 'react';
import { getAdminPage, getAdminPageTitle, type AdminPageId } from '@/config/admin-sections';
import AdminButton from './ui/AdminButton';
import Drawer from './ui/Drawer';

interface Props {
    /** Page du registre : fournit le titre et la description. */
    page: AdminPageId;
    /** Pastilles d'état à droite (`StatusBadge`). */
    meta?: ReactNode;
    /** Boutons à droite ; l'action principale en dernier. */
    actions?: ReactNode;
    /** Mode d'emploi, ouvert dans un tiroir par le bouton « Mode d'emploi ». */
    help?: ReactNode;
    /** Mode d'emploi passé par une page Astro (contenu de l'îlot). */
    children?: ReactNode;
    className?: string;
}

/**
 * Titre affiché d'une page : son groupe s'il en a un, sinon son libellé.
 *
 * @param id - Page du registre.
 * @returns Le titre du `<h1>`.
 */
export function getPageHeading(id: AdminPageId): string {
    const page = getAdminPage(id);
    return page.group ?? page.label;
}

/**
 * En-tête de page.
 *
 * @param props.page - Page du registre.
 * @param props.meta - Pastilles d'état.
 * @param props.actions - Boutons, l'action principale en dernier.
 * @param props.help - Mode d'emploi (tiroir).
 * @returns L'en-tête.
 */
export default function PageHeader({ page, meta, actions, help, children, className = '' }: Props) {
    const [isHelpOpen, setIsHelpOpen] = useState(false);
    const registered = getAdminPage(page);
    const heading = getPageHeading(page);
    const helpContent = help ?? children;

    return (
        <header className={`flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${className}`}>
            <div className="min-w-0 flex-1">
                <h1 className="font-serif text-2xl leading-tight font-light tracking-tight text-mp-text-heading md:text-3xl">
                    {heading}
                </h1>
                <p className="mt-1 text-sm text-mp-text-muted">{registered.description}</p>
            </div>
            {(actions || meta || helpContent) && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {meta}
                    {helpContent && (
                        <AdminButton variant="ghost" onClick={() => setIsHelpOpen(true)}>
                            Mode d'emploi
                        </AdminButton>
                    )}
                    {actions}
                </div>
            )}
            {helpContent && (
                <Drawer
                    open={isHelpOpen}
                    onClose={() => setIsHelpOpen(false)}
                    title={`Mode d'emploi · ${getAdminPageTitle(registered)}`}
                    size="lg"
                >
                    {helpContent}
                </Drawer>
            )}
        </header>
    );
}
