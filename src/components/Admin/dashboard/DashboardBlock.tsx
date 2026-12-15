/**
 * Bloc déplaçable et repliable du tableau de bord.
 *
 * Responsabilité : la poignée (glisser, ou flèches du clavier) et le bouton replier/déplier d'une carte. Ils passent
 * par un contexte que lisent `Card` et `DomainCard` : chaque carte les place dans son en-tête et masque son contenu
 * une fois repliée, sans que leurs signatures changent. Hors du tableau de bord, le contexte est vide et les cartes
 * restent telles quelles.
 */
import {
    createContext,
    useContext,
    type CSSProperties,
    type DragEvent,
    type KeyboardEvent,
    type ReactNode,
} from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';

export interface DashboardBlockState {
    collapsed: boolean;
    controls: ReactNode;
}

const DashboardBlockContext = createContext<DashboardBlockState | null>(null);

/**
 * Commandes du bloc qui entoure la carte, `null` hors du tableau de bord.
 *
 * @returns L'état replié et les boutons à placer dans l'en-tête.
 */
export function useDashboardBlock(): DashboardBlockState | null {
    return useContext(DashboardBlockContext);
}

export type BlockDirection = 'up' | 'down' | 'left' | 'right';

const KEY_DIRECTIONS: Record<string, BlockDirection> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
};

const ICON_BUTTON =
    'inline-flex min-h-touch min-w-touch items-center justify-center rounded-md text-mp-text-muted lg:min-h-8 lg:min-w-8 mouse:hover:bg-mp-accent/10 mouse:hover:text-mp-text-heading';

/**
 * Enveloppe d'une carte du tableau de bord.
 *
 * @param props.id - Identifiant de la carte (repris par `data-card-id` pour le calcul du point de dépôt).
 * @param props.label - Nom de la carte, pour les libellés des boutons.
 * @param props.collapsed - Carte repliée.
 * @param props.dragging - Carte en cours de glissement (affichée en retrait).
 * @param props.mobileOrder - Rang de lecture sur mobile, quand les colonnes s'effacent.
 * @param props.onToggle - Replie ou déplie.
 * @param props.onStep - Déplacement d'un cran au clavier.
 * @param props.onDragStart - Début du glissement par la poignée.
 * @param props.onDragEnd - Fin du glissement, déposé ou non.
 * @returns Le bloc.
 */
export default function DashboardBlock({
    id,
    label,
    collapsed,
    dragging,
    mobileOrder,
    onToggle,
    onStep,
    onDragStart,
    onDragEnd,
    children,
}: {
    id: string;
    label: string;
    collapsed: boolean;
    dragging: boolean;
    mobileOrder: number;
    onToggle: () => void;
    onStep: (direction: BlockDirection) => void;
    onDragStart: () => void;
    onDragEnd: () => void;
    children: ReactNode;
}) {
    const startDrag = (event: DragEvent<HTMLButtonElement>) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', id);
        // POURQUOI : sans image explicite, le navigateur ne montre que la poignée sous le pointeur.
        const block = event.currentTarget.closest<HTMLElement>('[data-card-id]');
        if (block) event.dataTransfer.setDragImage(block, 24, 24);
        onDragStart();
    };
    const stepWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
        const direction = KEY_DIRECTIONS[event.key];
        if (!direction) return;
        event.preventDefault();
        onStep(direction);
    };

    const controls = (
        <div className="flex items-center">
            <button
                type="button"
                draggable
                data-card-handle={id}
                onDragStart={startDrag}
                onDragEnd={onDragEnd}
                onKeyDown={stepWithKeyboard}
                aria-label={`Déplacer le bloc ${label}`}
                title="Glisser pour déplacer (ou flèches du clavier)"
                className={`${ICON_BUTTON} cursor-grab active:cursor-grabbing`}
            >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? 'Déplier' : 'Replier'} le bloc ${label}`}
                title={collapsed ? 'Déplier' : 'Replier'}
                className={ICON_BUTTON}
            >
                {collapsed ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                ) : (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                )}
            </button>
        </div>
    );

    return (
        <div
            data-card-id={id}
            // POURQUOI une variable : le rang mobile se calcule à l'exécution, une classe `order-N` écrite en JS ne
            // serait pas générée par Tailwind.
            style={{ '--mobile-order': mobileOrder } as CSSProperties}
            className={`order-(--mobile-order) transition-opacity lg:order-none ${dragging ? 'opacity-40' : ''}`}
        >
            <DashboardBlockContext.Provider value={{ collapsed, controls }}>{children}</DashboardBlockContext.Provider>
        </div>
    );
}
