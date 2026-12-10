/**
 * État vide de l'admin : une liste, un tableau ou une page sans rien à montrer.
 *
 * Responsabilité : une seule présentation de « rien ici » (cadre en pointillés, phrase, action facultative), pour que
 * l'absence de données ne ressemble jamais à une page cassée. `DataTable` l'affiche seul quand il n'a aucune ligne.
 */
import type { ReactNode } from 'react';

interface Props {
    title: ReactNode;
    description?: ReactNode;
    /** Action qui remplit l'état vide (« Nouvel article »…). */
    action?: ReactNode;
    className?: string;
}

/**
 * État vide.
 *
 * @param props.title - Phrase principale (« Aucune commande dans cet onglet. »).
 * @param props.description - Précision facultative.
 * @param props.action - Bouton ou lien qui résout l'état vide.
 * @returns Le bloc.
 */
export default function EmptyState({ title, description, action, className = '' }: Props) {
    return (
        <div
            role="status"
            className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-mp-border px-6 py-10 text-center ${className}`}
        >
            <p className="text-sm font-medium text-mp-text-heading">{title}</p>
            {description && <p className="max-w-md text-sm text-mp-text-muted">{description}</p>}
            {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
        </div>
    );
}
