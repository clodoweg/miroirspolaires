/**
 * Bouton de l'admin : une seule hauteur, quatre variantes (principal, secondaire, discret, destructif).
 *
 * Responsabilité : remplacer les `ActionButton` recopiés dans chaque panneau. 36 px à la souris, 48 px au tactile
 * (règle du site), le reste des attributs passe tel quel au `<button>`.
 */
import type { ButtonHTMLAttributes } from 'react';

export type AdminButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANT_CLASSES: Record<AdminButtonVariant, string> = {
    primary: 'border-mp-accent-strong bg-mp-accent-strong text-mp-deep-space mouse:hover:opacity-90',
    secondary:
        'border-mp-border-light bg-transparent text-mp-text-body mouse:hover:border-mp-border-hover mouse:hover:text-mp-text-heading',
    ghost: 'border-transparent bg-transparent text-mp-text-muted mouse:hover:bg-mp-accent/10 mouse:hover:text-mp-text-heading',
    danger: 'border-mp-astro-red/50 bg-transparent text-mp-astro-red mouse:hover:bg-mp-astro-red/10',
};

/**
 * Classes d'un bouton, pour les liens qui doivent en avoir l'apparence.
 *
 * @param variant - Variante.
 * @returns Les classes Tailwind.
 */
export function adminButtonClasses(variant: AdminButtonVariant = 'secondary'): string {
    return `inline-flex min-h-touch items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 ${VARIANT_CLASSES[variant]}`;
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: AdminButtonVariant;
}

export default function AdminButton({ variant = 'secondary', className = '', type = 'button', ...rest }: Props) {
    return <button type={type} className={`${adminButtonClasses(variant)} ${className}`} {...rest} />;
}
