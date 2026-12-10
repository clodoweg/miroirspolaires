/**
 * Onglets soulignés qui filtrent le contenu d'une page (« À traiter », « Terminées »…), avec leur compte.
 *
 * Responsabilité : un seul style d'onglets dans le contenu, le même que celui des onglets de groupe de la coque.
 * Flèches gauche et droite pour changer d'onglet au clavier (motif ARIA « tabs », activation automatique).
 */
import { useRef, type KeyboardEvent } from 'react';
import { formatInteger } from '@/lib/admin/formats';

export interface FilterTab<T extends string> {
    value: T;
    label: string;
    count?: number;
}

interface Props<T extends string> {
    value: T;
    onChange: (value: T) => void;
    tabs: FilterTab<T>[];
    /** Nom de la liste pour les lecteurs d'écran. */
    label: string;
    /** Sans ligne de base propre : `FilterBar` la porte. */
    bare?: boolean;
}

export default function FilterTabs<T extends string>({ value, onChange, tabs, label, bare = false }: Props<T>) {
    const listRef = useRef<HTMLDivElement>(null);

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const nextIndex = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        onChange(tabs[nextIndex].value);
        listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
    };

    return (
        <div
            ref={listRef}
            role="tablist"
            aria-label={label}
            className={`flex flex-wrap gap-x-1 ${bare ? '' : 'border-b border-mp-border'}`}
        >
            {tabs.map((tab, index) => {
                const isActive = tab.value === value;
                return (
                    <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => onChange(tab.value)}
                        onKeyDown={(event) => onKeyDown(event, index)}
                        className={`-mb-px inline-flex min-h-touch items-center gap-2 border-b-2 px-3 text-sm whitespace-nowrap transition-colors duration-200 lg:min-h-9 ${
                            isActive
                                ? 'border-mp-accent font-medium text-mp-text-heading'
                                : 'border-transparent text-mp-text-muted mouse:hover:text-mp-text-heading'
                        }`}
                    >
                        {tab.label}
                        {tab.count !== undefined && (
                            <span className="rounded-full bg-mp-border px-1.5 font-mono text-xs text-mp-text-body">
                                {formatInteger(tab.count)}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
