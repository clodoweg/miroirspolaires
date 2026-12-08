/**
 * Encadré d'information, d'avertissement ou d'erreur, avec un titre court et un détail facultatif.
 *
 * Responsabilité : remplacer les blocs colorés recopiés dans les panneaux. Le rôle `alert` n'est posé que sur les
 * erreurs, pour ne pas faire parler le lecteur d'écran à chaque chargement.
 */
import type { ReactNode } from 'react';

export type CalloutTone = 'info' | 'warning' | 'danger';

const TONE_CLASSES: Record<CalloutTone, string> = {
    info: 'border-mp-border bg-mp-bg-secondary',
    warning: 'border-amber-500/40 bg-amber-500/5',
    danger: 'border-mp-astro-red/40 bg-mp-astro-red/5',
};

interface Props {
    tone?: CalloutTone;
    title: ReactNode;
    children?: ReactNode;
    /** Action à droite (bouton ou lien). */
    action?: ReactNode;
}

export default function Callout({ tone = 'info', title, children, action }: Props) {
    return (
        <section
            role={tone === 'danger' ? 'alert' : undefined}
            className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${TONE_CLASSES[tone]}`}
        >
            <div className="min-w-0 flex-1">
                <p className="font-medium text-mp-text-heading">{title}</p>
                {children && <div className="mt-1 text-mp-text-body">{children}</div>}
            </div>
            {action && <div className="shrink-0">{action}</div>}
        </section>
    );
}
