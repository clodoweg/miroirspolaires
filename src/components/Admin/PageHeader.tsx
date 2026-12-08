/**
 * En-tête d'une page de l'admin (gabarit commun, phase 2 de la refonte).
 *
 * Responsabilité : titre identique à l'entrée du menu et phrase de description, tirés du registre
 * (`src/config/admin-sections.ts`) quand `page` est donné ; actions à droite, l'action principale en dernier ;
 * « Mode d'emploi » dans un tiroir au lieu d'un encadré permanent.
 *
 * TODO: [Phase 6] passer `page` dans les panneaux restants, qui donnent encore `title` et dont la `description`
 * n'est pas affichée.
 */
import { useState, type ReactNode } from 'react';
import { getAdminPage, type AdminPageId } from '@/config/admin-sections';
import AdminButton from './ui/AdminButton';
import Drawer from './ui/Drawer';

interface Crumb {
    label: string;
    href?: string;
}

interface Props {
    /** Page du registre : fournit le titre et la description. */
    page?: AdminPageId;
    /** Titre, pour les panneaux pas encore rattachés au registre. */
    title?: string;
    /** Ancienne prop, ignorée (le fil d'Ariane est dans la barre du haut). */
    breadcrumb?: Crumb[];
    /** Ancienne prop, affichée seulement avec `page` (qui la remplace par celle du registre). */
    description?: ReactNode;
    /** Pastilles d'état à droite. */
    meta?: ReactNode;
    /** Boutons à droite ; l'action principale en dernier. */
    actions?: ReactNode;
    /** Mode d'emploi, ouvert dans un tiroir par le bouton « Mode d'emploi ». */
    help?: ReactNode;
    className?: string;
}

export default function PageHeader({ page, title, meta, actions, help, className = '' }: Props) {
    const [isHelpOpen, setIsHelpOpen] = useState(false);
    const registered = page ? getAdminPage(page) : null;
    const heading = title ?? registered?.label ?? '';

    return (
        <header className={`flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${className}`}>
            <div className="min-w-0 flex-1">
                <h1 className="font-serif text-2xl leading-tight font-light tracking-tight text-mp-text-heading md:text-3xl">
                    {heading}
                </h1>
                {registered && <p className="mt-1 text-sm text-mp-text-muted">{registered.description}</p>}
            </div>
            {(actions || meta || help) && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {meta}
                    {help && (
                        <AdminButton variant="ghost" onClick={() => setIsHelpOpen(true)}>
                            Mode d'emploi
                        </AdminButton>
                    )}
                    {actions}
                </div>
            )}
            {help && (
                <Drawer
                    open={isHelpOpen}
                    onClose={() => setIsHelpOpen(false)}
                    title={`Mode d'emploi · ${heading}`}
                    size="lg"
                >
                    {help}
                </Drawer>
            )}
        </header>
    );
}
