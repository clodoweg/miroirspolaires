/**
 * Disposition du tableau de bord, partagée entre navigateurs et appareils.
 *
 * Responsabilité : afficher tout de suite la copie du `localStorage`, la remplacer par celle de Turso
 * (`/api/admin/dashboard/layout`) dès qu'elle arrive, et enregistrer chaque changement aux deux endroits.
 * Une disposition faite avant l'enregistrement dans Turso (copie locale seule) y est recopiée à la première visite.
 */
import { useEffect, useRef, useState } from 'react';
import {
    isDefaultDashboardLayout,
    normalizeDashboardLayout,
    readDashboardLayout,
    writeDashboardLayout,
    type DashboardLayout,
} from '@/lib/admin/dashboard-layout';

const LAYOUT_URL = '/api/admin/dashboard/layout';

async function requestLayout(init?: RequestInit): Promise<unknown> {
    const response = await fetch(LAYOUT_URL, init);
    const body = (await response.json().catch(() => ({}))) as { layout?: unknown; error?: string };
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    return body.layout ?? null;
}

function describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Disposition des cartes et sa mise à jour.
 *
 * @returns La disposition, la fonction qui la change et l'enregistre, et l'erreur d'enregistrement éventuelle.
 */
export function useDashboardLayout(): {
    layout: DashboardLayout;
    updateLayout: (next: DashboardLayout) => void;
    syncError: string | null;
} {
    const [layout, setLayout] = useState<DashboardLayout>(() => readDashboardLayout());
    const [syncError, setSyncError] = useState<string | null>(null);
    // POURQUOI : un changement fait avant la réponse du serveur ne doit pas être écrasé par elle.
    const touched = useRef(false);
    // POURQUOI une file : deux déplacements rapides ne doivent pas arriver au serveur dans le désordre.
    const pendingSave = useRef<Promise<void>>(Promise.resolve());

    const save = (next: DashboardLayout) => {
        pendingSave.current = pendingSave.current
            .then(() =>
                requestLayout({
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ layout: next }),
                }),
            )
            .then(
                () => setSyncError(null),
                (error: unknown) => setSyncError(describeError(error)),
            );
    };

    useEffect(() => {
        let cancelled = false;
        requestLayout()
            .then((stored) => {
                if (cancelled || touched.current) return;
                if (stored) {
                    const serverLayout = normalizeDashboardLayout(stored);
                    setLayout(serverLayout);
                    writeDashboardLayout(serverLayout);
                    return;
                }
                const localLayout = readDashboardLayout();
                if (!isDefaultDashboardLayout(localLayout)) save(localLayout);
            })
            .catch((error: unknown) => {
                if (!cancelled) setSyncError(describeError(error));
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const updateLayout = (next: DashboardLayout) => {
        touched.current = true;
        setLayout(next);
        writeDashboardLayout(next);
        save(next);
    };

    return { layout, updateLayout, syncError };
}
