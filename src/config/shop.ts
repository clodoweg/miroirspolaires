/**
 * @file src/config/shop.ts
 * @description Configuration centralisée de la boutique Miroirs Polaires.
 * Définit la fiche produit du livre, les spécifications techniques et la matrice
 * des transporteurs activables.
 *
 * POURQUOI :
 * Permet de modifier les prix, les textes de présentation, et d'activer/désactiver
 * des modes de livraison (ex: désactiver temporairement un transporteur en grève
 * ou en rupture d'étiquettes) sans modifier le code de l'interface ou des API.
 *
 * OPTIONS ET EXEMPLES :
 * - Activer/Désactiver un transporteur :
 *   `enabled: true` (affiché et sélectionnable) ou `enabled: false` (masqué instantanément).
 * - Modifier le prix du livre :
 *   `price: 39.00` (valeur en euros TTC).
 * - Ajouter un nouveau transporteur (ex: Chronopost) :
 *   Ajouter un objet conforme à `ShippingCarrier` dans le tableau `shippingCarriers`.
 */

/**
 * URL de la page du livre (le menu « Boutique » est une liste déroulante de produits).
 * `/boutique` redirige vers elle tant que le livre est le seul produit.
 */
export const BOOK_PAGE_PATH = '/boutique/parmi-les-etoiles';

/**
 * Apparence de la page Stripe Checkout, envoyée avec chaque session (`branding_settings`).
 *
 * POURQUOI : versionner le style ici plutôt que dans le tableau de bord Stripe, pour qu'il reste aligné sur
 * le site. Le logo et l'icône restent ceux du tableau de bord (non surchargés ici).
 * Les couleurs recopient le thème clair de `src/styles/base.css` (`--color-mp-bg`, `--color-mp-accent`) : Checkout
 * n'a pas de mode sombre et le logo est noir. Playfair Display n'est pas proposée par Stripe, d'où Inter (police du texte).
 * Boutons en pilule comme ceux de la boutique (`rounded-full`).
 */
export const CHECKOUT_BRANDING = {
    background_color: '#f8f9fa',
    button_color: '#9a6a15',
    font_family: 'inter',
    border_style: 'pill',
} as const;

/** Sous ce stock, la page du livre affiche « Plus que N exemplaires avant réapprovisionnement ». */
export const LOW_STOCK_THRESHOLD = 5;

/** Ce que la page du livre sait du stock (lu dans Turso par `getShopAvailability`). */
export interface BookAvailability {
    stock: number;
    preorderEnabled: boolean;
    /** Mois de livraison estimé des précommandes, déjà mis en forme (« janvier 2027 »). */
    preorderMonth: string | null;
    /** Exemplaires encore commandables : stock, plus les places de précommande restantes (`getOrderableQuantity`). */
    orderable: number;
    /** Précommande activée avec un maximum de 0 et sans stock : paiement fermé, ouverture annoncée (`isPreorderOpeningSoon`). */
    preorderOpeningSoon: boolean;
}

export interface ShippingCarrier {
    /** Identifiant technique du transporteur (utilisé dans les métadonnées Stripe) */
    id: 'mondial_relay' | 'remise_main_propre' | string;
    /** Nom public affiché à l'acheteur */
    name: string;
    /** Description du délai et des conditions de livraison */
    description: string;
    /** Tarif de livraison en Euros TTC */
    price: number;
    /** Interrupteur d'activation : true pour afficher, false pour masquer */
    enabled: boolean;
    /** Type de livraison : point relais interactif ou remise en main propre */
    type: 'relay' | 'pickup';
    /** Réservé aux acheteurs munis d'un code délivré par l'auteur (`/admin/boutique`, vérifié au paiement) */
    requiresPriorAgreement?: boolean;
    /** Délai indicatif en jours ouvrés */
    estimatedDays?: string;
}

export interface BookSpec {
    label: string;
    value: string;
}

export interface BookProduct {
    id: string;
    title: string;
    subtitle: string;
    author: string;
    price: number; // en Euros TTC
    currency: 'EUR';
    /** Poids réel du colis, pour l'expédition ; n'est plus affiché sur la page. */
    weightGrams: number;
    /** Texte de présentation du livre, un paragraphe par élément. */
    description: string[];
    /** Caractéristiques ; la page n'en affiche plus la liste, seulement la pagination dans son en-tête. */
    specs: BookSpec[];
    images: {
        src: string;
        alt: string;
        isCover?: boolean;
    }[];
    /** Doubles pages montrées dans la section « À l'intérieur » de la page du livre. */
    interiorSpreads: BookSpread[];
    /** Double page d'illustration présentée avec le crédit de l'illustratrice. */
    illustrationSpread: BookSpread;
    /** Auteurs des photographies et des illustrations, affichés sous le sous-titre. */
    credits: {
        photographer: BookCredit;
        illustrator: BookCredit & { handle: string };
    };
}

/** Capture d'une double page du livre, servie depuis `public/` en deux largeurs (`src` et `srcSmall`). */
export interface BookSpread {
    src: string;
    /** Version de 800 px de large, pour les colonnes étroites et les mobiles. */
    srcSmall: string;
    width: number;
    height: number;
    alt: string;
    caption: string;
}

export interface BookCredit {
    name: string;
    href: string;
}

export interface ShopConfig {
    book: BookProduct;
    shippingCarriers: ShippingCarrier[];
    /** Offre affichée en pastille en tête de la carte de commande ; absente ou vide = pas de pastille. */
    promoBadge?: string;
    /** Renvoi de l'astérisque de `promoBadge`, affiché sous le total de la commande. */
    promoFootnote?: string;
}

export const SHOP_CONFIG: ShopConfig = {
    book: {
        id: 'livre-miroirs-polaires-vol1',
        title: 'Parmi les étoiles',
        subtitle: 'Un voyage dans le ciel profond',
        author: 'Miroirs Polaires',
        price: 39.0,
        currency: 'EUR',
        weightGrams: 850,
        description: [
            'Depuis l’Île-de-France, où j’ai commencé l’astrophotographie il y a plus de dix ans, les nuits claires sont trop rares et la pollution lumineuse trop importante. Alors je suis allé peu à peu chercher le ciel ailleurs : en Haute-Provence, puis dans le sud de l’Espagne, et enfin au Chili, dans le désert d’Atacama, à 1 700 mètres d’altitude, où j’ai cofondé l’observatoire Atria.',
            'De ces années d’observation sont nées ces 55 photographies des ciels boréal et austral. Elles racontent l’histoire des étoiles et des galaxies, de leur éveil dans de sombres nuages de poussière aux vestiges flamboyants d’une vie parfois très mouvementée.',
        ],
        specs: [
            { label: 'Format', value: '21 × 29,7 cm (A4 à la française, relié)' },
            { label: 'Pagination', value: '110 pages et 55 astrophotographies' },
            { label: 'Papier intérieur', value: 'Couché demi-mat 170 g/m²' },
            { label: 'Finition couverture', value: 'Rigide rembordée, pelliculage soft-touch et dorure or à chaud' },
            { label: 'Impression', value: 'Quadrichromie haute trame anti-reflet' },
            { label: 'Langue', value: 'Français' },
        ],
        images: [
            {
                src: '/images/shop/livre-miroirs-polaires.jpg',
                alt: "Couverture du livre d'art Parmi les étoiles",
                isCover: true,
            },
        ],
        interiorSpreads: [
            {
                src: '/images/shop/parmi-les-etoiles-carene.jpg',
                srcSmall: '/images/shop/parmi-les-etoiles-carene-800.jpg',
                width: 1368,
                height: 958,
                alt: 'Double page du livre : la nébuleuse de la Carène, photographiée sur toute la largeur des deux pages',
                caption: 'Nébuleuse de la Carène (NGC 3372), en double page',
            },
            {
                src: '/images/shop/parmi-les-etoiles-trompe-elephant.jpg',
                srcSmall: '/images/shop/parmi-les-etoiles-trompe-elephant-800.jpg',
                width: 1366,
                height: 958,
                alt: 'Double page du livre : la nébuleuse de la Trompe d’Éléphant en pleine page à gauche, son texte de présentation à droite',
                caption: 'La Trompe d’Éléphant (IC 1396), chapitre « Embrasement »',
            },
            {
                src: '/images/shop/parmi-les-etoiles-galaxies.jpg',
                srcSmall: '/images/shop/parmi-les-etoiles-galaxies-800.jpg',
                width: 1366,
                height: 957,
                alt: 'Double page du livre : la galaxie Bulle en grand format et la galaxie du Chas de l’Aiguille, accompagnées de leurs textes',
                caption: 'Galaxie Bulle (NGC 3521) et Chas de l’Aiguille (NGC 247), chapitre « Cicatrices »',
            },
        ],
        illustrationSpread: {
            src: '/images/shop/parmi-les-etoiles-collision.jpg',
            srcSmall: '/images/shop/parmi-les-etoiles-collision-800.jpg',
            width: 1366,
            height: 957,
            alt: 'Double page du livre : deux galaxies spirales dessinées en points blancs sur fond noir, face au titre « Collision »',
            caption: '« Collision », illustration de Ness',
        },
        credits: {
            photographer: { name: 'Julien Bourdette', href: '/a-propos' },
            illustrator: {
                name: 'Ness (Estelle Blandureau)',
                href: 'https://www.instagram.com/untidy_ness/',
                handle: '@untidy_ness',
            },
        },
    },
    // WARNING: Mondial Relay coûte 0,01 € (plancher légal de la loi Darcos, voir le transporteur) : l'astérisque
    // et son renvoi évitent d'annoncer une gratuité totale. Les garder cohérents avec `shippingCarriers`.
    promoBadge: 'Frais de port offerts*',
    promoFootnote: '*0,01 €, minimum légal pour un livre.',
    shippingCarriers: [
        {
            id: 'mondial_relay',
            name: 'Mondial Relay',
            description: 'Livraison en point relais commerçant, environ 3 à 5 jours ouvrés après l’expédition',
            // WARNING: plancher légal des livres neufs expédiés (loi Darcos) : 0,01 € dès 35 € de commande,
            // 3 € en dessous. Si le prix du livre passe sous 35 €, ce tarif devient illégal.
            // POURQUOI 0,01 € : offre de lancement, le coût réel de l'envoi reste à la charge du vendeur.
            price: 0.01,
            enabled: true,
            type: 'relay',
        },
        {
            id: 'remise_main_propre',
            name: 'Remise en main propre',
            description:
                "Sur demande, avec le code envoyé par l'auteur une fois la demande acceptée. Lieu et date à convenir ensemble.",
            price: 0,
            enabled: true,
            type: 'pickup',
            requiresPriorAgreement: true,
        },
    ],
};

/**
 * Récupère un transporteur actif à partir de son identifiant technique.
 * @param carrierId - Identifiant unique du transporteur ('mondial_relay', etc.)
 * @returns Le transporteur correspondant s'il est actif, sinon undefined.
 */
export function getActiveCarrier(carrierId: string): ShippingCarrier | undefined {
    return SHOP_CONFIG.shippingCarriers.find((carrier) => carrier.id === carrierId && carrier.enabled);
}

/**
 * Calcule le montant total TTC d'une commande (livre + frais de port).
 * @param carrierId - Identifiant du transporteur choisi
 * @returns Montant total en euros, ou null si le transporteur est invalide ou désactivé
 */
export function calculateOrderTotal(carrierId: string): number | null {
    const carrier = getActiveCarrier(carrierId);
    if (!carrier) return null;
    return Number((SHOP_CONFIG.book.price + carrier.price).toFixed(2));
}

/**
 * Vérifie si la boutique est activée via la variable d'environnement ENABLE_BOUTIQUE.
 *
 * POURQUOI :
 * Permet de masquer entièrement la boutique (menus, pages et API de paiement)
 * tant qu'elle n'est pas officiellement lancée, ou pour des périodes de maintenance.
 *
 * OPTIONS ET EXEMPLES :
 * - Activer la boutique dans le fichier `.env` :
 *   `ENABLE_BOUTIQUE=true` (ou `enable_boutique=true` ou `PUBLIC_ENABLE_BOUTIQUE=true`)
 * - Désactiver la boutique :
 *   Supprimer la variable du `.env`, ou lui affecter `ENABLE_BOUTIQUE=false`.
 *
 * @returns true si la variable est explicitement définie à 'true' (insensible à la casse), false sinon.
 */
export function isBoutiqueEnabled(): boolean {
    const envVal =
        (typeof process !== 'undefined' && process.env
            ? (process.env.ENABLE_BOUTIQUE ?? process.env.enable_boutique ?? process.env.PUBLIC_ENABLE_BOUTIQUE)
            : undefined) ??
        import.meta.env?.ENABLE_BOUTIQUE ??
        import.meta.env?.enable_boutique ??
        import.meta.env?.PUBLIC_ENABLE_BOUTIQUE;

    return (
        String(envVal ?? '')
            .trim()
            .toLowerCase() === 'true'
    );
}
