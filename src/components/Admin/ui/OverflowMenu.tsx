/**
 * Menu « … » de l'admin : actions rares ou destructives, rangées loin de l'action principale.
 *
 * Responsabilité : un bouton qui ouvre une liste d'actions (motif ARIA « menu button ») : flèches haut et bas pour
 * passer d'une action à l'autre, Échap ou un clic à côté pour fermer, le focus revenant au bouton. Une action
 * destructive passe toujours par `ConfirmDialog` dans son `onSelect`.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { adminButtonClasses } from './AdminButton';

export interface OverflowMenuItem {
    label: string;
    onSelect: () => void;
    /** Action destructive : texte rouge. */
    tone?: 'danger';
    disabled?: boolean;
    /** Précision affichée au survol. */
    hint?: string;
}

interface Props {
    /** Nom du bouton pour les lecteurs d'écran (« Autres actions »). */
    label: string;
    items: OverflowMenuItem[];
}

/**
 * Bouton « … » et son menu.
 *
 * @param props.label - Nom accessible du bouton.
 * @param props.items - Actions.
 * @returns Le menu.
 */
export default function OverflowMenu({ label, items }: Props) {
    const [open, setOpen] = useState(false);
    const menuId = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

    useEffect(() => {
        if (!open) return;
        itemRefs.current.find((item) => item && !item.disabled)?.focus();
        const onPointerDown = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [open]);

    const close = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const enabled = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
        const current = enabled.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        enabled[(current + step + enabled.length) % enabled.length]?.focus();
    };

    return (
        <div ref={rootRef} className="relative">
            <button
                ref={triggerRef}
                type="button"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((value) => !value)}
                className={adminButtonClasses('ghost')}
            >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            {open && (
                <div
                    id={menuId}
                    role="menu"
                    tabIndex={-1}
                    aria-label={label}
                    onKeyDown={onMenuKeyDown}
                    className="absolute right-0 z-30 mt-1 flex min-w-56 flex-col rounded-lg border border-mp-border bg-mp-bg-secondary p-1 shadow-xl"
                >
                    {items.map((item, index) => (
                        <button
                            key={item.label}
                            ref={(element) => {
                                itemRefs.current[index] = element;
                            }}
                            type="button"
                            role="menuitem"
                            disabled={item.disabled}
                            title={item.hint}
                            onClick={() => {
                                close();
                                item.onSelect();
                            }}
                            className={`flex min-h-touch items-center rounded-md px-3 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-9 mouse:hover:bg-mp-surface ${
                                item.tone === 'danger' ? 'text-mp-astro-red' : 'text-mp-text-body'
                            }`}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
