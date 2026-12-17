import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { adminButtonClasses } from './ui/AdminButton';

export interface ConfirmOptions {
    title: string;
    message?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'default' | 'danger';
}

interface PendingConfirm extends ConfirmOptions {
    resolve: (value: boolean) => void;
}

interface ConfirmContextValue {
    /**
     * Replacement for the native `window.confirm()`.
     *
     * Example:
     *   const ok = await confirm({
     *       title: 'Supprimer l\'article ?',
     *       message: 'Cette action est définitive.',
     *       tone: 'danger',
     *       confirmLabel: 'Supprimer',
     *   });
     */
    confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function useConfirm(): ConfirmContextValue['confirm'] {
    const ctx = useContext(ConfirmContext);
    if (!ctx) throw new Error('useConfirm() must be used inside <ConfirmProvider>');
    return ctx.confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
    const [pending, setPending] = useState<PendingConfirm | null>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);
    const confirmBtnRef = useRef<HTMLButtonElement>(null);
    const returnFocusRef = useRef<HTMLElement | null>(null);

    const confirm = useCallback((opts: ConfirmOptions) => {
        // POURQUOI : à la fermeture, le focus revient sur l'élément qui a ouvert la boîte (WCAG 2.4.3), sinon le
        // clavier repart du début de la page.
        returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        return new Promise<boolean>((resolve) => {
            setPending({ ...opts, resolve });
        });
    }, []);

    const decide = useCallback(
        (value: boolean) => {
            if (!pending) return;
            pending.resolve(value);
            setPending(null);
            const returnTarget = returnFocusRef.current;
            returnFocusRef.current = null;
            if (returnTarget?.isConnected) setTimeout(() => returnTarget.focus(), 0);
        },
        [pending],
    );

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!pending || !dialog) return;
        if (!dialog.open) dialog.showModal();
        // POURQUOI : un clic sur le fond atteint le <dialog> lui-même et vaut « Annuler ».
        const onBackdropClick = (event: MouseEvent) => event.target === dialog && decide(false);
        dialog.addEventListener('click', onBackdropClick);
        const t = setTimeout(() => confirmBtnRef.current?.focus(), 30);
        return () => {
            dialog.removeEventListener('click', onBackdropClick);
            clearTimeout(t);
        };
    }, [pending, decide]);

    // POURQUOI: Mémoïser la valeur de contexte évite de créer un nouvel objet à chaque rendu.
    const contextValue = useMemo(() => ({ confirm }), [confirm]);

    return (
        <ConfirmContext.Provider value={contextValue}>
            {children}
            {pending && (
                // POURQUOI `<dialog>` natif et `showModal()`, comme `Drawer` : piège de focus (Tab ne sort plus vers la
                // page derrière), couche supérieure et touche Échap. Entrée active le bouton qui a le focus, la
                // confirmation par défaut.
                <dialog
                    ref={dialogRef}
                    aria-labelledby="admin-confirm-title"
                    onCancel={(event) => {
                        event.preventDefault();
                        decide(false);
                    }}
                    className="m-auto w-full max-w-md bg-transparent p-4 text-mp-text-body backdrop:bg-black/70 backdrop:backdrop-blur-xs"
                >
                    <div
                        className={`w-full rounded-lg border bg-mp-bg-secondary shadow-xl ${
                            pending.tone === 'danger' ? 'border-mp-astro-red/40' : 'border-mp-border'
                        }`}
                    >
                        <div className="border-b border-mp-border px-5 py-3.5">
                            <h2
                                id="admin-confirm-title"
                                className={`font-sans text-base font-semibold ${pending.tone === 'danger' ? 'text-mp-astro-red' : 'text-mp-text-heading'}`}
                            >
                                {pending.title}
                            </h2>
                        </div>
                        {pending.message && (
                            <div className="px-5 py-4 text-sm text-mp-text-secondary">{pending.message}</div>
                        )}
                        <div className="flex items-center justify-end gap-2 border-t border-mp-border px-5 py-3">
                            <button
                                type="button"
                                onClick={() => decide(false)}
                                className={adminButtonClasses('secondary')}
                            >
                                {pending.cancelLabel ?? 'Annuler'}
                            </button>
                            <button
                                ref={confirmBtnRef}
                                type="button"
                                onClick={() => decide(true)}
                                className={adminButtonClasses(pending.tone === 'danger' ? 'danger' : 'primary')}
                            >
                                {pending.confirmLabel ?? 'Confirmer'}
                            </button>
                        </div>
                    </div>
                </dialog>
            )}
        </ConfirmContext.Provider>
    );
}
