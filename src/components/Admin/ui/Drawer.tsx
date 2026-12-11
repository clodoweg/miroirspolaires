/**
 * Tiroir latéral de l'admin (détail d'une ligne, mode d'emploi).
 *
 * Responsabilité : panneau ancré à droite, modal, avec titre, contenu défilant et pied facultatif (actions).
 *
 * POURQUOI `<dialog>` natif et `showModal()` : piège de focus, touche Échap, retour du focus à l'élément d'origine et
 * couche supérieure (au-dessus de la barre du haut) sans dépendance. Un clic sur le fond ferme aussi.
 *
 * POURQUOI le tiroir s'efface pendant une confirmation (`useConfirm()`) : la boîte de confirmation n'est pas dans la
 * couche supérieure, elle restait donc sous le tiroir, et `showModal()` rendait ses boutons inertes. Le tiroir se ferme
 * le temps de la question sans prévenir le parent (son contenu et sa saisie restent montés), puis revient après la
 * réponse s'il est toujours ouvert.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useIsConfirmPending } from '../ConfirmDialog';

interface Props {
    open: boolean;
    onClose: () => void;
    title: ReactNode;
    /** Ligne sous le titre (statut, montant…). */
    subtitle?: ReactNode;
    children: ReactNode;
    /** Actions collées en bas du tiroir. */
    footer?: ReactNode;
    /** Largeur : `md` pour un détail, `lg` pour un texte long, `full` pour une fiche à éditer sur tout l'écran. */
    size?: 'md' | 'lg' | 'full';
}

const SIZE_CLASSES: Record<NonNullable<Props['size']>, string> = {
    md: 'max-w-md border-l border-mp-border-light',
    lg: 'max-w-2xl border-l border-mp-border-light',
    full: 'max-w-none',
};

export default function Drawer({ open, onClose, title, subtitle, children, footer, size = 'md' }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const isConfirmPending = useIsConfirmPending();
    const isSteppedAsideRef = useRef(false);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        isSteppedAsideRef.current = open && isConfirmPending;
        const isShown = open && !isConfirmPending;
        if (isShown && !dialog.open) dialog.showModal();
        if (!isShown && dialog.open) dialog.close();
    }, [open, isConfirmPending]);

    useEffect(() => {
        if (!open) return;
        // POURQUOI : `showModal()` couvre la page mais laisse sa barre de défilement à droite (le tiroir plein
        // écran en montrait deux). On bloque le défilement du document tant que le tiroir est ouvert.
        const root = document.documentElement;
        const previousOverflow = root.style.overflow;
        root.style.overflow = 'hidden';
        return () => {
            root.style.overflow = previousOverflow;
        };
    }, [open]);

    useEffect(() => {
        const dialog = dialogRef.current;
        // POURQUOI : un clic sur le fond atteint le <dialog> lui-même ; au clavier, Échap ferme (natif).
        const onBackdropClick = (event: MouseEvent) => event.target === dialog && onClose();
        dialog?.addEventListener('click', onBackdropClick);
        return () => dialog?.removeEventListener('click', onBackdropClick);
    }, [onClose]);

    return (
        // POURQUOI `m-0!` : placé dans un conteneur `space-y-*`, le <dialog> recevait une marge haute qui décalait
        // le tiroir et rognait son pied.
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            // POURQUOI : `close()` émet aussi `close` quand le tiroir s'efface pour une confirmation ; le parent ne doit
            // pas le prendre pour une fermeture demandée.
            onClose={() => !isSteppedAsideRef.current && onClose()}
            className={`fixed inset-y-0 right-0 left-auto m-0! h-full max-h-none w-full ${SIZE_CLASSES[size]} bg-mp-bg-secondary p-0 text-mp-text-body shadow-2xl backdrop:bg-black/50`}
        >
            {open && (
                <div className="flex h-full flex-col">
                    <header className="flex items-start gap-3 border-b border-mp-border px-5 py-4">
                        <div className="min-w-0 flex-1">
                            <h2 id={titleId} className="font-sans text-base font-semibold text-mp-text-heading">
                                {title}
                            </h2>
                            {subtitle && <div className="mt-1 text-sm text-mp-text-muted">{subtitle}</div>}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Fermer"
                            className="inline-flex h-touch-icon w-touch-icon shrink-0 items-center justify-center rounded-md text-mp-text-muted lg:h-8 lg:w-8 mouse:hover:bg-mp-accent/10 mouse:hover:text-mp-text-heading"
                        >
                            <span aria-hidden="true">×</span>
                        </button>
                    </header>
                    <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">{children}</div>
                    {footer && <footer className="border-t border-mp-border px-5 py-4">{footer}</footer>}
                </div>
            )}
        </dialog>
    );
}
