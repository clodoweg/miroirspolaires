/**
 * Choix du jeu de données de la boutique dans l'admin : paiements de test (Preview, clés `sk_test_`) ou ventes
 * réelles (production, clés `sk_live_`).
 *
 * POURQUOI : la Preview et la production partagent la même base Turso ; chaque ligne du stock et des commandes porte
 * son mode (`src/lib/shop/inventory.ts`). L'admin tourne sur la Preview, avec des clés de test : il doit quand même
 * pouvoir afficher et gérer le stock réel.
 */
import SegmentedTabs from './SegmentedTabs';
import type { ShopMode } from '@/lib/shop/inventory';

/**
 * Bascule test / réel, avec un rappel du mode de ce déploiement.
 *
 * @param props.value - Mode affiché.
 * @param props.environmentMode - Mode de la clé Stripe du déploiement, s'il est connu.
 * @param props.onChange - Appelé avec le nouveau mode.
 * @returns La bascule.
 */
export default function ShopModeToggle({
    value,
    environmentMode,
    onChange,
}: {
    value: ShopMode;
    environmentMode: ShopMode | null;
    onChange: (mode: ShopMode) => void;
}) {
    return (
        <div className="flex flex-wrap items-center gap-3 text-xs text-mp-text-muted">
            <SegmentedTabs<ShopMode>
                value={value}
                onChange={onChange}
                size="sm"
                options={[
                    { value: 'live', label: 'Ventes réelles' },
                    { value: 'test', label: 'Paiements de test' },
                ]}
            />
            {environmentMode && (
                <span>Ce déploiement encaisse en mode {environmentMode === 'live' ? 'réel' : 'test'}.</span>
            )}
        </div>
    );
}
