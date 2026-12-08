/**
 * Thème de l'administration : préférence propre à `/admin`, distincte de celle du site public.
 *
 * Responsabilité : basculer clair/sombre dans l'admin et mémoriser le choix sous `admin-theme`. L'application au
 * chargement (sombre par défaut) est faite avant le rendu par le script inline de `BaseLayout.astro`, qui lit la même
 * clé : les deux doivent rester d'accord.
 */

/** Clé localStorage de la préférence de l'admin (le site public utilise `theme`). */
export const ADMIN_THEME_STORAGE_KEY = 'admin-theme';

export type AdminTheme = 'light' | 'dark';

/**
 * Bascule le thème de l'admin et mémorise le choix.
 *
 * @param root - Élément qui porte la classe `dark` (par défaut `<html>`).
 * @returns Le thème appliqué.
 */
export function toggleAdminTheme(root: HTMLElement = document.documentElement): AdminTheme {
    const nextTheme: AdminTheme = root.classList.contains('dark') ? 'light' : 'dark';
    root.classList.toggle('dark', nextTheme === 'dark');
    try {
        localStorage.setItem(ADMIN_THEME_STORAGE_KEY, nextTheme);
    } catch {
        // POURQUOI : localStorage peut être inaccessible (navigation privée) ; le thème vaut pour la page seulement.
    }
    // POURQUOI : même événement que le bouton du site, écouté par les graphiques qui relisent leurs couleurs.
    window.dispatchEvent(new CustomEvent('theme-change', { detail: { theme: nextTheme } }));
    return nextTheme;
}
