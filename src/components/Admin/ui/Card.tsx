/**
 * Carte de l'admin : titre, lien ou action à droite, contenu.
 *
 * Responsabilité : le cadre commun des blocs du tableau de bord et des pages (bordure, fond, en-tête).
 */
import type { ReactNode } from 'react';

interface Props {
    title: ReactNode;
    /** Identifiant du titre, pour `aria-labelledby`. */
    titleId?: string;
    /** Lien ou bouton aligné à droite du titre. */
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}

/**
 * Carte titrée.
 *
 * @param props.title - Titre de la carte (rendu en `h2`).
 * @param props.action - Élément à droite du titre.
 * @returns La section.
 */
export default function Card({ title, titleId, action, children, className = '' }: Props) {
    return (
        <section
            aria-labelledby={titleId}
            className={`flex min-w-0 flex-col gap-3 rounded-lg border border-mp-border bg-mp-bg-secondary p-4 ${className}`}
        >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={titleId} className="font-sans text-base font-semibold text-mp-text-heading">
                    {title}
                </h2>
                {action}
            </div>
            {children}
        </section>
    );
}
