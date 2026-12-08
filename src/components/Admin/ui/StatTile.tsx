/**
 * Chiffre clé d'une page (stock, commandes à traiter…) : libellé, valeur, précision facultative.
 *
 * Responsabilité : la rangée de chiffres en tête des pages, à la manière des cartes de Stripe.
 */
import type { ReactNode } from 'react';

interface Props {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    /** Met le chiffre en avant (celui qui appelle une action). */
    highlight?: boolean;
    /** Rend la tuile cliquable (tableau de bord : renvoie vers la page qui traite le chiffre). */
    href?: string;
}

export default function StatTile({ label, value, hint, highlight = false, href }: Props) {
    const className = `flex min-w-0 flex-col gap-1 rounded-lg border px-4 py-3 ${highlight ? 'border-mp-border-accent bg-mp-accent/5' : 'border-mp-border bg-mp-bg-secondary'}`;
    const content = (
        <>
            <span className="truncate text-xs text-mp-text-muted">{label}</span>
            <span
                className={`font-mono text-2xl leading-tight ${highlight ? 'text-mp-accent' : 'text-mp-text-heading'}`}
            >
                {value}
            </span>
            {hint && <span className="text-xs text-mp-text-muted">{hint}</span>}
        </>
    );
    if (href) {
        return (
            <a
                href={href}
                className={`${className} transition-colors focus-visible:outline-2 focus-visible:outline-mp-accent mouse:hover:border-mp-border-accent`}
            >
                {content}
            </a>
        );
    }
    return <div className={className}>{content}</div>;
}
