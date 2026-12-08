/**
 * Choix du jeu de données de la boutique dans l'admin : paiements de test (Preview, clés `sk_test_`) ou ventes
 * réelles (production, clés `sk_live_`).
 *
 * POURQUOI : la Preview et la production partagent la même base Turso ; chaque ligne du stock et des commandes porte
 * son mode (`src/lib/shop/inventory.ts`). L'admin tourne sur la Preview, avec des clés de test : il doit quand même
 * pouvoir afficher et gérer le stock réel.
 */
import SegmentedTabs from './SegmentedTabs';
import type { ShopMode } from '@/lib/shop/shop-mode';

/**
 * Bascule test / réel. Le mode Stripe du déploiement est affiché une fois pour toutes dans la barre du haut
 * (`AdminLayout.astro`).
 *
 * @param props.value - Mode affiché.
 * @param props.onChange - Appelé avec le nouveau mode.
 * @returns La bascule.
 */
export default function ShopModeToggle({ value, onChange }: { value: ShopMode; onChange: (mode: ShopMode) => void }) {
    return (
        <SegmentedTabs<ShopMode>
            value={value}
            onChange={onChange}
            size="sm"
            options={[
                { value: 'live', label: 'Ventes réelles' },
                { value: 'test', label: 'Paiements de test' },
            ]}
        />
    );
}
