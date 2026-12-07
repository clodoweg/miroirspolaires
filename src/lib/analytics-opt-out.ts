/**
 * Refus de la mesure d'audience Umami, mémorisé dans le navigateur (`AnalyticsOptOut.astro`).
 */

/** Clé lue par le script de suivi Umami : définie, aucune visite n'est mesurée. */
export const UMAMI_OPT_OUT_KEY = 'umami.disabled';

/**
 * Indique si le visiteur a refusé la mesure d'audience.
 * @param storage - Stockage du navigateur (`localStorage`).
 * @returns `true` si le refus est enregistré.
 */
export function isAnalyticsOptedOut(storage: Pick<Storage, 'getItem'>): boolean {
    try {
        return storage.getItem(UMAMI_OPT_OUT_KEY) !== null;
    } catch {
        return false;
    }
}

/**
 * Enregistre ou retire le refus de la mesure d'audience.
 * @param storage - Stockage du navigateur (`localStorage`).
 * @param optedOut - `true` pour refuser la mesure.
 * @returns `false` si le stockage est indisponible (navigation privée stricte, stockage bloqué).
 */
export function setAnalyticsOptOut(storage: Pick<Storage, 'setItem' | 'removeItem'>, optedOut: boolean): boolean {
    try {
        if (optedOut) storage.setItem(UMAMI_OPT_OUT_KEY, '1');
        else storage.removeItem(UMAMI_OPT_OUT_KEY);
        return true;
    } catch {
        return false;
    }
}

/**
 * Branche le bouton et le texte d'état d'un bloc `[data-analytics-opt-out]`.
 * @param root - Élément racine du composant.
 */
export function initAnalyticsOptOut(root: HTMLElement): void {
    if (root.dataset.analyticsOptOutReady === 'true') return;
    const status = root.querySelector<HTMLElement>('[data-analytics-opt-out-status]');
    const toggle = root.querySelector<HTMLButtonElement>('[data-analytics-opt-out-toggle]');
    if (!status || !toggle) return;
    root.dataset.analyticsOptOutReady = 'true';

    const render = (message?: string) => {
        const optedOut = isAnalyticsOptedOut(window.localStorage);
        status.textContent =
            message ??
            (optedOut
                ? 'Vos visites ne sont pas mesurées sur ce navigateur.'
                : 'Vos visites sont comptées de façon anonyme sur ce navigateur.');
        toggle.textContent = optedOut ? 'Accepter la mesure d’audience' : 'Refuser la mesure d’audience';
        toggle.hidden = false;
    };

    toggle.addEventListener('click', () => {
        const saved = setAnalyticsOptOut(window.localStorage, !isAnalyticsOptedOut(window.localStorage));
        render(saved ? undefined : 'Votre navigateur bloque le stockage local : le choix n’a pas pu être enregistré.');
    });
    render();
}
