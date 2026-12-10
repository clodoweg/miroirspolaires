/**
 * Pastille d'état : un symbole et un texte, jamais la couleur seule (WCAG 1.4.1).
 *
 * Responsabilité : afficher l'état d'une ligne (commande, demande, job…) avec un ton commun à toute l'admin.
 */
import type { ReactNode } from 'react';
import { STATUS_SURFACE_CLASSES, STATUS_TEXT_CLASSES } from './status-tones';

export type StatusTone = 'neutral' | 'pending' | 'success' | 'warning' | 'danger' | 'muted';

const TONE_CLASSES: Record<StatusTone, string> = {
    neutral: 'border-mp-border text-mp-text-body',
    pending: 'border-mp-accent/40 bg-mp-accent/10 text-mp-accent-strong',
    success: `${STATUS_SURFACE_CLASSES.success} ${STATUS_TEXT_CLASSES.success}`,
    warning: `${STATUS_SURFACE_CLASSES.warning} ${STATUS_TEXT_CLASSES.warning}`,
    danger: `${STATUS_SURFACE_CLASSES.danger} ${STATUS_TEXT_CLASSES.danger}`,
    muted: 'border-mp-border text-mp-text-muted',
};

const TONE_SYMBOLS: Record<StatusTone, string> = {
    neutral: '•',
    pending: '◷',
    success: '✓',
    warning: '!',
    danger: '×',
    muted: '–',
};

interface Props {
    tone?: StatusTone;
    children: ReactNode;
    /** Précision affichée au survol. */
    title?: string;
}

export default function StatusBadge({ tone = 'neutral', children, title }: Props) {
    return (
        <span
            title={title}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs whitespace-nowrap ${TONE_CLASSES[tone]}`}
        >
            <span aria-hidden="true">{TONE_SYMBOLS[tone]}</span>
            {children}
        </span>
    );
}
