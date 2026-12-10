/**
 * Palette de commandes de l'admin (⌘K ou Ctrl+K).
 *
 * Responsabilité : ouvrir une recherche au clavier sur toutes les pages de l'admin et quelques actions de la coque
 * (thème, site public). Les entrées viennent de `buildPalettePageItems()` (`src/lib/admin/command-palette.ts`),
 * calculées côté serveur par `AdminLayout.astro`. Tout élément portant `data-admin-palette-open` l'ouvre aussi.
 *
 * POURQUOI `<dialog>` natif plutôt que `Command.Dialog` de cmdk : `showModal()` donne le piège de focus, la touche
 * Échap et la couche supérieure (au-dessus de tout z-index) sans dépendre de Radix Dialog.
 */
import { Command } from 'cmdk';
import { navigate } from 'astro:transitions/client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toggleAdminTheme } from '@/lib/admin/admin-theme';
import { scorePaletteEntry, type PalettePageItem } from '@/lib/admin/command-palette';

interface Props {
    items: PalettePageItem[];
}

const itemClass =
    'flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-mp-text-body ' +
    'data-[selected=true]:bg-mp-accent/15 data-[selected=true]:text-mp-text-heading ' +
    'data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-mp-text-muted';

/**
 * Indique si l'événement clavier est le raccourci d'ouverture (⌘K sur macOS, Ctrl+K ailleurs).
 *
 * @param event - Événement `keydown`.
 * @returns `true` pour ⌘K ou Ctrl+K, sans Alt ni Maj.
 */
export function isPaletteShortcut(event: KeyboardEvent): boolean {
    return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
}

export default function AdminCommandPalette({ items }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');

    const sections = useMemo(() => {
        const bySection = new Map<string, PalettePageItem[]>();
        for (const item of items) bySection.set(item.section, [...(bySection.get(item.section) ?? []), item]);
        return [...bySection.entries()];
    }, [items]);

    const open = useCallback(() => {
        setSearch('');
        setIsOpen(true);
    }, []);
    const close = useCallback(() => setIsOpen(false), []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (isOpen && !dialog.open) {
            dialog.showModal();
            // POURQUOI : `showModal()` donne le focus au <dialog> lui-même (l'`autoFocus` de React passe par
            // focus() au montage, avant l'ouverture, et ne pose pas l'attribut) ; on le rend au champ de recherche.
            dialog.querySelector<HTMLInputElement>('[cmdk-input]')?.focus();
        }
        if (!isOpen && dialog.open) dialog.close();
    }, [isOpen]);

    useEffect(() => {
        const dialog = dialogRef.current;
        // POURQUOI : un clic sur le fond (hors du contenu) atteint le <dialog> lui-même et ferme la palette ; au
        // clavier, Échap fait de même (comportement natif de `showModal()`).
        const onBackdropClick = (event: MouseEvent) => event.target === dialog && close();
        dialog?.addEventListener('click', onBackdropClick);
        return () => dialog?.removeEventListener('click', onBackdropClick);
    }, [close]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (!isPaletteShortcut(event)) return;
            event.preventDefault();
            setSearch('');
            setIsOpen((current) => !current);
        }
        function onClick(event: MouseEvent) {
            const target = event.target as Element | null;
            if (!target?.closest?.('[data-admin-palette-open]')) return;
            event.preventDefault();
            open();
        }
        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('click', onClick);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('click', onClick);
        };
    }, [open]);

    const goTo = (href: string) => {
        close();
        void navigate(href);
    };

    return (
        <dialog
            ref={dialogRef}
            aria-label="Palette de commandes"
            onClose={close}
            className="mx-auto mt-24 w-full max-w-xl overflow-hidden rounded-xl border border-mp-border bg-mp-bg-secondary p-0 text-mp-text-body shadow-2xl backdrop:bg-black/60"
        >
            {isOpen && (
                <Command label="Palette de commandes" filter={scorePaletteEntry} loop>
                    {/* POURQUOI : l'anneau de focus global (`:focus-visible` de base.css, décalé de 2 px) dépasserait du
                        champ et serait coupé par `overflow-hidden` du dialogue ; le focus se signale ici par la ligne
                        dorée sous le champ. */}
                    <div className="flex items-center gap-3 border-b border-mp-border px-4 focus-within:border-mp-accent-strong">
                        <svg
                            className="h-4 w-4 shrink-0 text-mp-text-muted"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="11" cy="11" r="7" />
                            <path d="m20 20-3.5-3.5" />
                        </svg>
                        <Command.Input
                            value={search}
                            onValueChange={setSearch}
                            placeholder="Aller à une page ou lancer une action…"
                            className="h-12 flex-1 bg-transparent text-sm text-mp-text-heading outline-hidden placeholder:text-mp-text-muted focus-visible:ring-0 focus-visible:ring-offset-0"
                        />
                        <kbd className="rounded border border-mp-border px-1.5 font-mono text-xs text-mp-text-muted">
                            Échap
                        </kbd>
                    </div>
                    <Command.List className="max-h-96 overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-mp-text-muted [&_[cmdk-group-heading]]:uppercase">
                        <Command.Empty className="px-3 py-6 text-center text-sm text-mp-text-muted">
                            Rien ne correspond à « {search} ».
                        </Command.Empty>
                        {sections.map(([section, sectionItems]) => (
                            <Command.Group key={section} heading={section}>
                                {sectionItems.map((item) => (
                                    <Command.Item
                                        key={item.id}
                                        value={item.id}
                                        keywords={[item.label, item.section, item.description]}
                                        disabled={!item.available}
                                        onSelect={() => goTo(item.href)}
                                        className={itemClass}
                                    >
                                        <span className="flex-1 truncate">{item.label}</span>
                                        {item.badge && (
                                            <span className="rounded border border-mp-border-light px-1.5 font-mono text-xs text-mp-text-muted">
                                                {item.badge}
                                            </span>
                                        )}
                                    </Command.Item>
                                ))}
                            </Command.Group>
                        ))}
                        <Command.Group heading="Actions">
                            <Command.Item
                                value="action-theme"
                                keywords={['Basculer le thème clair / sombre', 'theme dark light']}
                                onSelect={() => {
                                    toggleAdminTheme();
                                    close();
                                }}
                                className={itemClass}
                            >
                                Basculer le thème clair / sombre
                            </Command.Item>
                            <Command.Item
                                value="action-site"
                                keywords={['Voir le site', 'public accueil']}
                                onSelect={() => {
                                    close();
                                    window.open('/', '_blank', 'noopener');
                                }}
                                className={itemClass}
                            >
                                Voir le site (nouvel onglet)
                            </Command.Item>
                        </Command.Group>
                    </Command.List>
                    <div className="flex gap-4 border-t border-mp-border px-4 py-2 text-xs text-mp-text-muted">
                        <span>↑↓ choisir</span>
                        <span>↵ ouvrir</span>
                        <span>Échap fermer</span>
                    </div>
                </Command>
            )}
        </dialog>
    );
}
