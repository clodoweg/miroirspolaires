/**
 * Sélecteur « ventes réelles / paiements de test » de la barre du haut de l'admin.
 *
 * Responsabilité : enregistrer le choix dans le cookie `admin-shop-mode` (`shop-mode-preference.ts`) puis recharger la
 * page, pour que le tableau de bord et toutes les pages Boutique relisent le même jeu de données. Remplace l'ancienne
 * pastille « Stripe : test », qui disait toujours « test » sur la Preview de `dev`, et les bascules de chaque page.
 */
import { saveAdminShopModeChoice } from '@/lib/admin/shop-mode-preference';
import type { ShopMode } from '@/lib/shop/shop-mode';

interface Props {
    /** Mode lu dans le cookie au rendu de la page. */
    mode: ShopMode;
    /** Mode de la clé Stripe de ce déploiement, rappelé dans l'infobulle. */
    deploymentMode: ShopMode;
}

const OPTIONS: { value: ShopMode; label: string; title: string }[] = [
    { value: 'live', label: 'Réel', title: 'Ventes réelles, reçues par le site en production' },
    { value: 'test', label: 'Test', title: 'Paiements de test (Preview, npm run dev)' },
];

/**
 * Bascule du jeu de données de la boutique, commune à toute l'admin.
 *
 * @param props.mode - Mode affiché.
 * @param props.deploymentMode - Mode de la clé Stripe du déploiement.
 * @returns Le groupe de deux boutons.
 */
export default function AdminShopModeSwitch({ mode, deploymentMode }: Props) {
    const choose = (next: ShopMode) => {
        if (next === mode) return;
        saveAdminShopModeChoice(next);
        window.location.reload();
    };

    return (
        <div
            role="group"
            aria-label="Données de la boutique"
            title={`Données de la boutique affichées dans l’admin. Clé Stripe de ce déploiement : ${
                deploymentMode === 'live' ? 'réelle' : 'test'
            }.`}
            className="inline-flex items-center gap-1 rounded-full border border-mp-border py-0.5 pr-0.5 pl-2.5 font-mono text-xs"
        >
            <span className="text-mp-text-muted">Boutique</span>
            {OPTIONS.map((option) => {
                const isActive = option.value === mode;
                return (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={isActive}
                        title={option.title}
                        onClick={() => choose(option.value)}
                        className={`rounded-full px-2 py-px transition-colors duration-200 ${
                            isActive
                                ? 'bg-mp-accent-strong font-semibold text-mp-deep-space'
                                : 'text-mp-text-muted mouse:hover:text-mp-text-heading'
                        }`}
                    >
                        {option.label}
                    </button>
                );
            })}
        </div>
    );
}
