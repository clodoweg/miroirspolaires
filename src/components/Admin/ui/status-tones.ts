/**
 * Couleurs des états de l'admin (succès, avertissement, erreur), en un seul endroit.
 *
 * Responsabilité : la palette n'a pas de jetons `mp-*` pour le vert et l'orangé ; ces classes Tailwind sont les seules
 * admises hors des jetons, et seulement ici. `StatusBadge`, `Callout` et les rares textes d'état des panneaux s'en
 * servent (`admin-consistency.test.ts` refuse ailleurs les couleurs Tailwind brutes).
 *
 * POURQUOI ces nuances : 700 en clair et 300 en sombre passent 4,5:1 sur `bg-mp-bg-secondary` dans les deux thèmes
 * (contrôle axe de l'admin).
 */
export type StatusColor = 'success' | 'warning' | 'danger';

/** Texte d'un état. */
export const STATUS_TEXT_CLASSES: Record<StatusColor, string> = {
    success: 'text-emerald-700 dark:text-emerald-300',
    warning: 'text-amber-800 dark:text-amber-300',
    danger: 'text-red-700 dark:text-red-300',
};

/** Bordure et fond léger d'une pastille. */
export const STATUS_SURFACE_CLASSES: Record<StatusColor, string> = {
    success: 'border-emerald-500/40 bg-emerald-500/10',
    warning: 'border-amber-500/40 bg-amber-500/10',
    danger: 'border-mp-astro-red/40 bg-mp-astro-red/10',
};

/** Bordure seule (pastille cliquable de la barre du haut). */
export const STATUS_BORDER_CLASSES: Record<StatusColor, string> = {
    success: 'border-emerald-500/40',
    warning: 'border-amber-500/40',
    danger: 'border-mp-astro-red/50',
};

/** Remplissage plein d'un bouton actif (sélecteur « Boutique : Réel / Test » de la barre du haut). */
export const STATUS_FILL_CLASSES: Record<StatusColor, string> = {
    success: 'bg-emerald-700 text-white dark:bg-emerald-300 dark:text-mp-deep-space',
    warning: 'bg-amber-700 text-white dark:bg-amber-300 dark:text-mp-deep-space',
    danger: 'bg-red-700 text-white dark:bg-red-300 dark:text-mp-deep-space',
};

/** Bordure gauche épaisse d'un encadré (`Callout`). */
export const STATUS_CALLOUT_CLASSES: Record<Exclude<StatusColor, 'success'>, string> = {
    warning: 'border-amber-500/50 border-l-4 border-l-amber-500',
    danger: 'border-mp-astro-red/50 border-l-4 border-l-mp-astro-red',
};
