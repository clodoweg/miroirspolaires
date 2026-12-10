/**
 * Rechargement automatique des données d'un panneau de l'admin.
 *
 * Responsabilité : remplacer les boutons « Actualiser ». Le panneau relit ses données quand on revient sur l'onglet
 * du navigateur (au plus une fois par `minIntervalMs`) et quand un script local ou un job distant vient de finir
 * (`DATA_CHANGED_EVENT`, émis par `ScriptConsole` et le centre d'activité).
 *
 * WARNING: ne jamais l'activer sur un formulaire en cours d'édition (`enabled: false`) : le rechargement écraserait
 * la saisie.
 */
import { useEffect, useRef } from 'react';
import { DATA_CHANGED_EVENT } from '@/lib/admin/activity-log';

/** Délai minimal entre deux rechargements au retour sur l'onglet. */
export const AUTO_REFRESH_MIN_INTERVAL_MS = 30_000;

interface Options {
    /** Désactive le rechargement (formulaire modifié, action en cours). */
    enabled?: boolean;
    /** Délai minimal entre deux rechargements au retour sur l'onglet. */
    minIntervalMs?: number;
}

/**
 * Relit les données d'un panneau au retour sur l'onglet et à la fin d'un traitement.
 *
 * @param reload - Fonction qui relit les données ; elle ne doit pas vider l'affichage pendant la lecture.
 * @param options.enabled - `false` pour suspendre le rechargement.
 * @param options.minIntervalMs - Délai minimal entre deux rechargements au retour sur l'onglet.
 */
export function useAutoRefresh(
    reload: () => unknown,
    { enabled = true, minIntervalMs = AUTO_REFRESH_MIN_INTERVAL_MS }: Options = {},
): void {
    const reloadRef = useRef(reload);
    const enabledRef = useRef(enabled);
    const lastRunRef = useRef(Date.now());
    reloadRef.current = reload;
    enabledRef.current = enabled;

    useEffect(() => {
        const run = () => {
            if (!enabledRef.current) return;
            lastRunRef.current = Date.now();
            void reloadRef.current();
        };
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            if (Date.now() - lastRunRef.current < minIntervalMs) return;
            run();
        };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener(DATA_CHANGED_EVENT, run);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener(DATA_CHANGED_EVENT, run);
        };
    }, [minIntervalMs]);
}
