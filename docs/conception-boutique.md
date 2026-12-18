# Conception Technique et Fonctionnelle — Boutique & Vente du Livre
> **Site :** Miroirs Polaires (`www.miroirspolaires.fr`)  
> **Auteur / Projet :** Vente en ligne du livre d'art et d'astrophotographie  
> **Date de conception :** Octobre 2026  
> **Statut :** Implémenté & Validé — Prêt pour le déploiement  

---

## 1. Vision et Objectifs

### 1.1 Objectif principal
Mettre en place une expérience d'achat directe, élégante et sans friction pour la vente d'un livre d'auteur (estimé à **39,00 € TTC**), parfaitement intégrée à l'univers visuel de *Miroirs Polaires* (thème sombre, accents or champagne, typographie d'art).

### 1.2 Principes directeurs de conception
1. **Légèreté & Zéro maintenance d'infrastructure :** Pas de base de données dédiée obligatoire pour démarrer. Les transactions, le suivi des commandes, les coordonnées clients et le stock sont administrés directement via le tableau de bord et l'application mobile **Stripe**.
2. **Choix du transporteur & Flexibilité totale :** Proposer à l'acheteur le choix entre **Mondial Relay** (sélection du point relais sur carte interactive avant paiement) et la **remise en main propre** (gratuite, sur demande : l'auteur accepte depuis l'admin et l'acheteur reçoit un code à usage unique, voir § 4.5). Tous les transporteurs et leurs tarifs sont centralisés dans un fichier de configuration et peuvent être activés/désactivés en modifiant un simple booléen.
3. **Paiement unifié & Sécurisé :** Utilisation de **Stripe Checkout** hébergé, permettant d'accepter simultanément la Carte Bancaire, Apple Pay, Google Pay et **PayPal** sous un même tunnel certifié PCI-DSS.
4. **Évolutivité :** L'architecture est pensée dès le départ pour accueillir ultérieurement des tirages photos d'art (formats, supports, séries limitées).

---

## 2. Architecture Technique

### 2.1 Stack logicielle existante
- **Framework :** Astro 7 (en mode `output: 'static'` avec adaptateur `@astrojs/vercel`).
- **Composants dynamiques :** React 19.
- **Styling :** Tailwind CSS 3.4 avec design tokens stricts (`STYLE-GUIDE.md`).
- **Hébergement :** Vercel (Edge & Serverless Functions).

### 2.2 Mode Hybride (SSR ciblé)
Astro compile l'intégralité du site en statique pour des performances maximales. Les nouvelles routes de la boutique adoptent le mode hybride :
- Les pages vitrines (`/boutique`, `/boutique/confirmation`, `/cgv`) sont **pré-rendues en statique** (chargement instantané, SEO optimal).
- L'endpoint de création de session (`/api/shop/create-checkout-session.ts`) utilise `export const prerender = false;` pour s'exécuter en tant que fonction Serverless Vercel sécurisée.

```
                      PARCOURS TECHNIQUE GLOBAL
                      
[ Visiteur sur /boutique/parmi-les-etoiles ]
           │
           ├─ 1. Sélectionne un mode de livraison (Mondial Relay ou remise en main propre)
           ├─ 2. Si Mondial Relay : sélectionne son point relais sur la carte
           └─ 3. Clique sur "Commander le livre — XX,XX €"
           │
           ▼
[ POST /api/shop/create-checkout-session ]  (Serverless Astro / Vercel)
           │
           ├─ Vérifie côté serveur le prix du livre et les frais de port réels
           ├─ Injecte les métadonnées (ID et adresse du point relais si applicable)
           └─ Initialise la session Stripe Checkout
           │
           ▼
[ Redirection Stripe Checkout ]  (Page sécurisée Stripe)
           │
           ├─ Choix : CB / Apple Pay / Google Pay / PayPal
           ├─ Saisie de l'adresse de facturation
           └─ Validation du paiement
           │
           ▼
[ Redirection vers /boutique/confirmation ]
           │
           ├─ Affichage du récapitulatif chaleureux et consignes d'expédition
           ├─ Email automatique avec reçu / facture PDF envoyé au client
           └─ Notification push + email envoyée à l'auteur (avec adresse/relais)
```

---

## 3. Configuration Centralisée du Catalogue & Transporteurs

Tous les paramètres de vente résident dans un fichier unique : `src/config/shop.ts`.

### 3.1 Structure du fichier (`src/config/shop.ts`)
```typescript
/**
 * @file src/config/shop.ts
 * @description Configuration centralisée de la boutique Miroirs Polaires.
 * Définit les caractéristiques du livre et la grille tarifaire des transporteurs.
 *
 * POURQUOI : Centraliser les données marchandes permet de modifier les prix,
 * descriptions et transporteurs sans toucher aux composants graphiques ni aux routes d'API.
 *
 * OPTIONS DISPONIBLES :
 * - Pour désactiver un transporteur : passer `enabled: false`.
 * - Pour modifier le tarif de livraison : modifier `price` (en euros).
 * - Pour changer le prix de vente du livre : modifier `price` dans l'objet `book`.
 */

export interface ShippingCarrier {
  /** Identifiant unique interne */
  id: 'mondial_relay' | 'remise_main_propre' | string;
  /** Nom affiché à l'acheteur */
  name: string;
  /** Description du délai et des conditions */
  description: string;
  /** Tarif de livraison en Euros */
  price: number;
  /** Interrupteur d'activation : true pour afficher, false pour masquer */
  enabled: boolean;
  /** Type de livraison : en point relais ou remise en main propre */
  type: 'relay' | 'pickup';
}

export interface BookProduct {
  id: string;
  title: string;
  subtitle: string;
  price: number; // en Euros TTC
  currency: 'EUR';
  weightGrams: number;
  description: string;
  specs: { label: string; value: string }[];
  images: { src: string; alt: string; isCover?: boolean }[];
}

export const SHOP_CONFIG: {
  book: BookProduct;
  shippingCarriers: ShippingCarrier[];
} = {
  book: {
    id: 'livre-miroirs-polaires-vol1',
    title: "Parmi les étoiles",
    subtitle: "Un voyage dans le ciel profond",
    price: 39.00,
    currency: 'EUR',
    weightGrams: 850,
    description: `À travers plus de 190 pages de photographies haute définition capturées lors de nuits d'observation sous des ciels d'exception, découvrez les nébuleuses lointaines, les galaxies et la poésie du cosmos. Ouvrage imprimé sur papier d'art à fort grammage avec couverture rigide toilée et dorure à chaud.`,
    specs: [
      { label: "Format", value: "21 × 29,7 cm (A4 relié)" },
      { label: "Pagination", value: "192 pages d'art" },
      { label: "Papier", value: "Couché demi-mat 170g" },
      { label: "Finition", value: "Couverture cartonnée rigide, dorure or à chaud" },
      { label: "Impression", value: "Quadrichromie haute fidélité trame fine" },
      { label: "Langue", value: "Français" },
    ],
    images: [
      { src: "/images/shop/livre-couverture.webp", alt: "Couverture du livre Miroirs Polaires", isCover: true },
      { src: "/images/shop/livre-interieur-1.webp", alt: "Double page intérieure du livre" },
      { src: "/images/shop/livre-interieur-2.webp", alt: "Détail de la reliure et de la dorure" },
    ],
  },
  shippingCarriers: [
    {
      id: 'mondial_relay',
      name: "Mondial Relay",
      description: "Livraison en point relais sous 3 à 5 jours ouvrés",
      price: 4.50,
      enabled: true, // POURQUOI: Option la plus économique pour les acheteurs
      type: 'relay',
    },
    {
      id: 'remise_main_propre',
      name: "Remise en main propre",
      description: "Uniquement après accord préalable de l'auteur. Lieu et date à convenir ensemble.",
      price: 0,
      enabled: true,
      type: 'pickup',
      requiresPriorAgreement: true, // POURQUOI: l'acheteur confirme l'accord, contrôlé aussi côté API
    },
  ],
};
```

---

## 4. Parcours Utilisateur & Détail des Composants

### 4.1 Page `/boutique/parmi-les-etoiles` (`src/pages/boutique/parmi-les-etoiles.astro`)

Le menu « Boutique » est une liste déroulante de produits (`src/config/navigation.ts`), pour l'instant le seul livre « Parmi les étoiles ». `/boutique` redirige (302) vers la page du livre (`src/pages/boutique/index.astro`), en attendant une page de catalogue.
- **Hero / Showcase du livre :**
  - Galerie de photos ou mockup 3D du livre avec zoom et aperçu double page.
  - Résumé éditorial, caractéristiques techniques sous forme de badges élégants.
  - Présentation de la démarche artistique de l'auteur.
- **Bloc interactif d'achat (`BookPurchaseCard.tsx`) :**
  - Affichage clair du prix : **39,00 €**.
  - Sélecteur radio des transporteurs disponibles (filtré sur `enabled === true`).
  - Si l'utilisateur clique sur **Mondial Relay** :
    - Un bouton bien visible apparaît : *« Choisir mon point relais »*.
    - Un clic ouvre la carte modale officielle Mondial Relay.
    - Une fois le relais sélectionné, son nom et son adresse complète s'affichent avec une pastille verte de confirmation.
  - Si l'utilisateur clique sur **Remise en main propre** (`PickupCodeSection.tsx`) :
    - Un champ lui demande le code reçu par e-mail (`MP-XXXX-XXXX`).
    - Sans code, un lien ouvre le formulaire de demande (nom, e-mail, message obligatoire), voir § 4.5.
  - Bouton d'action principal (CTA avec le composant de style du site) :
    - Libellé dynamique : **« Commander · [Total] € »** (ex: *39 € + 4,50 € = 43,50 €*).
    - État de chargement (spinner) lors de la redirection vers Stripe.

### 4.2 Intégration du Widget Mondial Relay
Le widget utilise l'API de sélection officielle Mondial Relay (Parcelshop Picker) intégrée via un composant React :
- **Clé enseigne de test par défaut :** `BDTEST13` (permet de tester immédiatement la recherche de code postal et la sélection de relais).
- **Données capturées à la sélection :**
  ```typescript
  interface SelectedRelayPoint {
    id: string;        // ex: "FR-12345"
    name: string;      // ex: "TABAC PRESSE DES ETOILES"
    address: string;   // ex: "14 RUE DE LA REPUBLIQUE"
    zipCode: string;   // ex: "75001"
    city: string;      // ex: "PARIS"
    country: string;   // ex: "FR"
  }
  ```

### 4.3 Endpoint de Paiement (`/api/shop/create-checkout-session.ts`)
- **Méthode :** `POST`
- **Sécurité & Contrôle :**
  - L'API ne fait **jamais confiance** au montant envoyé par le client.
  - Elle relit `SHOP_CONFIG` côté serveur pour récupérer le vrai prix du livre et le vrai tarif du transporteur sélectionné.
  - Si le transporteur est `mondial_relay`, elle vérifie qu'un point relais a bien été transmis.
- **Session Stripe Checkout générée :**
  - `mode: 'payment'`
  - `payment_method_types: ['card', 'paypal', 'link']` (selon les méthodes actives sur le compte Stripe).
  - Ligne d'article 1 : Le livre (39,00 €).
  - Ligne d'article 2 : Les frais de port du transporteur choisi.
  - `metadata` Stripe enregistrées :
    - `carrier_id`: `mondial_relay` ou `remise_main_propre`
    - `relay_id`, `relay_name`, `relay_address`, `relay_city`, `relay_zipcode` (si Mondial Relay).
  - `pickup_request_id`, `pickup_code` (si remise en main propre) ; `customer_email` est imposé à l'e-mail de la demande.
  - URLs de redirection :
    - Succès : `https://www.miroirspolaires.fr/boutique/confirmation?session_id={CHECKOUT_SESSION_ID}`
    - Annulation : `https://www.miroirspolaires.fr/boutique/parmi-les-etoiles`

### 4.4 Page de confirmation (`/boutique/confirmation.astro`)
- Message de remerciement personnalisé et poétique.
- Récapitulatif : confirmation que la commande est enregistrée et sera expédiée dans les meilleurs délais (aucun délai garanti, 30 jours maximum dans les CGV).
- Rappel du mode de livraison choisi.
- Invitation à explorer la galerie d'astrophotographies en attendant la réception.

### 4.5 Remise en main propre sur demande (codes à usage unique)

1. **Demande** : le formulaire de la page du livre envoie `POST /api/shop/pickup-request`. La demande est rangée dans Turso (table `shop_pickup_requests`, créée au premier usage, `src/lib/shop/pickup-codes.ts`). Anti-spam : champ piège `website`, 3 demandes par e-mail sur 24 h, 5 par client (empreinte SHA-256 de l'IP, jamais l'IP) par heure.
2. **Notification** : un e-mail part vers `SHOP_NOTIFY_EMAIL` par l'API Resend (`src/lib/shop/pickup-mailer.ts`), avec un lien vers `SHOP_ADMIN_URL` + `/admin/boutique`. Sans Resend configuré, la demande reste visible dans l'admin.
3. **Décision** : `/admin/boutique` (section « Boutique », admin local et distant) liste les demandes. « Accepter » tire un code `MP-XXXX-XXXX` (alphabet sans 0/O/1/I/L, environ 40 bits), valable 30 jours, et l'envoie automatiquement à l'acheteur, avec un message libre facultatif de l'auteur (encadré « Un mot de l'auteur » dans l'e-mail, gardé dans la colonne `author_note` et affiché dans la fiche de la demande ; « Renvoyer le code » le reprend). Le lien de l'e-mail mène à la production (`site` d'`astro.config.mjs`), sauf pour une demande faite hors production (Preview de `dev` ou `npm run dev`) : son origine est retenue (colonne `site_url`, jamais remplie en production) et l'e-mail y renvoie, pour tester avec les clés Stripe de test. « Refuser » n'envoie rien. « Révoquer » annule un code non utilisé, « Renvoyer le code » le renvoie.
4. **Paiement** : `create-checkout-session` vérifie le code dans Turso (accepté, non expiré), impose l'e-mail de la demande dans Stripe Checkout et rattache la session au code. Si une session précédente du même code est encore ouverte, elle est expirée ; si elle est déjà payée, le code est refusé. Le code ne sert donc qu'à une commande, même sans webhook.
5. **Suivi** : le webhook `POST /api/shop/stripe-webhook` (`checkout.session.completed` et `checkout.session.async_payment_succeeded`, signature vérifiée par `STRIPE_WEBHOOK_SECRET`) passe le code en « Commandé ». Facultatif.

Prérequis : en production, le jeton Turso (`TURSO_AUTH_TOKEN`) doit autoriser l'écriture, puisque les demandes et les sessions sont enregistrées depuis le site public.

### 4.6 Stock, commandes et précommande

- **Registre** (`src/lib/shop/inventory.ts`, table Turso `shop_stock_movements`) : le stock est la somme des mouvements. Arrivées de livres, dons (avec destinataire), retours et corrections (raison obligatoire) se saisissent dans `/admin/boutique/stock` ; les ventes et les annulations s'ajoutent seules. On ne supprime jamais un mouvement : une erreur se corrige par une correction.
- **Commandes** (`shop_orders`) : enregistrées au paiement par le webhook Stripe et, en secours, par `/boutique/confirmation` (relecture de la session, `src/lib/shop/confirm-order.ts`). La clé primaire est l'identifiant de session Stripe : une vente n'est comptée qu'une fois. `/admin/boutique/commandes` les fait avancer : point relais « À envoyer » → « Envoyé » (numéro de suivi ; le premier numéro saisi part par e-mail à l'acheteur avec le point relais et le lien de suivi Mondial Relay, `sendShippingNotification`, une correction n'envoie rien), remise en main propre « À remettre » → « Remis », ou « Annulée » (les exemplaires reviennent en stock ; le remboursement se fait dans Stripe).
- **Vente** : `create-checkout-session` lit le stock. Quantité disponible → commande normale. Sinon, précommande active → précommande (`is_preorder`, `preorder_month` dans les métadonnées, « Précommande · … » et mois estimé sur la ligne Stripe). Sinon → refus 409 (« épuisé », « les précommandes ouvrent bientôt » ou « il ne reste que N exemplaires »). Une précommande fait passer le stock sous zéro : la valeur négative est le nombre d'exemplaires à servir à la prochaine arrivée.
- **Page du livre** : pastille de disponibilité sous « Commander votre exemplaire » (vert « En stock », orange « Plus que N exemplaires avant réapprovisionnement », doré « En précommande », rouge « Épuisé ») ; en rupture, étiquette « Épuisé » sur la photo, prix en gris, et le bloc « Me prévenir du retour en stock » remplace quantité, livraison, total et bouton. Seuil du « Plus que N » : `LOW_STOCK_THRESHOLD` (5, `src/config/shop.ts`). En précommande, encadré « Précommande · livraison estimée en … » et bouton « Précommander ». Le nombre d'exemplaires choisi est plafonné à ce qui reste commandable.
- **Précommande** : case, mois de livraison estimé (`AAAA-MM`) et maximum (tirage commandé à l'imprimeur) dans `/admin/boutique/stock` (table `shop_settings`) ; mois et maximum sont obligatoires pour l'activer. On peut commander tant que la quantité tient dans stock + maximum (`getOrderableQuantity`) : le stock négatif compte les précommandes déjà prises. À l'arrivée du tirage, l'enregistrer comme une arrivée de livres, puis mettre à jour le maximum pour le tirage suivant ou couper la précommande. La page affiche « Plus que N exemplaires en précommande » sous 5 places. Une date complète enregistrée auparavant est ramenée à son mois. **Maximum à 0** (précommande annoncée, tirage pas encore commandé) et stock vide : paiement fermé comme en rupture, mais pastille dorée « Précommandes bientôt ouvertes », pas d'étiquette « Épuisé », et le bloc d'alerte devient « Me prévenir de l'ouverture » (`isPreorderOpeningSoon`, `src/lib/shop/inventory.ts`). L'e-mail de confirmation parle alors de l'ouverture des précommandes ; « Prévenir tout le monde » (`/admin/boutique/alertes`) annonce « précommandes ouvertes » (avec le mois estimé) s'il n'y a pas de stock mais des places de précommande, sinon « de retour ».
- **Alertes de retour en stock** (`src/lib/shop/restock-alerts.ts`, table `shop_restock_alerts`) : double opt-in : `POST /api/shop/restock-alert` envoie un lien de confirmation signé (`restock-confirmation.ts`, secret `NEWSLETTER_SECRET`, 7 jours ; plafonds de `registerSignupAttempt` partagés en table avec la newsletter mais préfixés `restock:`, champ piège) ; `/boutique/alerte-stock` enregistre l'adresse à l'ouverture du lien (une fois par adresse et par mode). Sans `NEWSLETTER_SECRET`, la route répond 503. `/admin/boutique/alertes` liste les inscrits et « Prévenir tout le monde » envoie l'e-mail de retour par Resend (envoi groupé, un e-mail par personne, lots de 100), puis efface les adresses prévenues. Mentions légales : section `#alertes-stock`.
- **Test et réel** : chaque ligne porte un `mode` (`test` ou `live`, d'après la clé Stripe ou `livemode` de la session), car la Preview et la production partagent Turso. L'admin choisit le jeu affiché avec le sélecteur « Boutique : Réel / Test » de sa barre du haut (`AdminShopModeSwitch.tsx`, cookie `admin-shop-mode`, `src/lib/admin/shop-mode-preference.ts`), qui vaut pour le tableau de bord et toutes les pages Boutique ; sans choix, les ventes réelles. Il ne suit pas la clé Stripe du déploiement : l'admin tourne sur la Preview de `dev`, toujours en clé de test.
- Limite connue : le stock est vérifié à la création de la session, pas réservé. Deux acheteurs qui paient le dernier exemplaire en même temps sont acceptés tous les deux ; le stock passe alors à −1 dans l'admin.

---

## 5. Modèle Économique & Analyse des Coûts

### 5.1 Frais Stripe (Sans abonnement fixe)
En France, les frais de transaction Stripe standard sont de **1,5 % + 0,25 €** pour les cartes européennes grand public.

| Cas concret : Vente d'un livre | Montant |
| :--- | :--- |
| Prix du livre | 39,00 € |
| Frais de livraison (Mondial Relay) | 4,50 € |
| **Total débité à l'acheteur** | **43,50 €** |
| Commission Stripe (1,5 % de 43,50 € = 0,65 € + 0,25 €) | - 0,90 € |
| **Montant net versé sur votre compte bancaire** | **42,60 €** |

### 5.2 Frais d'outillage & infrastructure
- **Hébergement Vercel :** 0 € (inclus dans le quota gratuit des fonctions serverless).
- **Widget Mondial Relay :** 0 € (libre d'usage pour la sélection).
- **Factures & reçus Stripe :** Reçus par email gratuits et illimités ; 25 factures officielles PDF gratuites par mois.
- **Aucune vente réalisée un mois donné :** Coût total = **0,00 €**.

---

## 6. Démarches Hors-Site & Checklist de Lancement

### 6.1 Logistique & Préparation physique
1. **Emballage :** carton d'expédition standard ; aucun emballage particulier n'est annoncé aux acheteurs.
2. **Affranchissement :**
   - Ouvrir un compte sur [Mondial Relay](https://www.mondialrelay.fr/) ou sur une plateforme d'expédition multi-transporteurs comme [Boxtal](https://www.boxtal.com/) / [Sendcloud](https://www.sendcloud.com/).
   - Lors d'une commande Mondial Relay, copier-coller l'ID et l'adresse du point relais reçus par notification Stripe pour générer l'étiquette d'envoi.
3. **Expédition :** Déposer les colis dans le relais commerçant ou bureau de poste local.

### 6.2 Cadre Juridique et Administratif
1. **Statut & SIRET :** Renseigner votre numéro SIRET d'auto-entrepreneur ou d'artiste-auteur dans les paramètres publics de Stripe.
2. **Prix unique du livre (Loi Lang) :** Respecter le prix public fixé de 39,00 €.
3. **ISBN & Dépôt légal :**
   - Demander l'attribution de l'ISBN auprès de l'[AFNIL](https://www.afnil.org/) (gratuit pour les auto-éditeurs).
   - Réaliser le dépôt légal auprès de la Bibliothèque Nationale de France (BNF) à la parution (affranchissement postal gratuit).
4. **Conditions Générales de Vente (CGV) :** page `/cgv` (vendeur Julien Bourdette EI, RCS Versailles 131 071 136, rétractation de 14 jours et formulaire type en annexe, garanties légales, données personnelles, médiateur CM2C). Le texte du médiateur est dans `src/components/Shop/ConsumerMediationNotice.astro`, repris par les CGV et les mentions légales (l'article L. 616-1 demande le site ou les CGV, pas chaque bon de commande : `/boutique/confirmation` renvoie seulement aux CGV par leur lien en pied de page).
5. **Acceptation des CGV au paiement :** `create-checkout-session.ts` impose la case `consent_collection.terms_of_service` de Stripe Checkout, avec un texte qui renvoie vers `/cgv`. Stripe refuse de créer la session si l'URL des conditions n'est pas renseignée dans le compte (voir § 6.3).
6. **Fonction de rétractation en ligne** (directive (UE) 2023/2673, applicable depuis le 19 juin 2026) : lien « Se rétracter du contrat ici » seulement à l'article 5 des CGV (`#retractation`), vers `/boutique/retractation` (`WithdrawalForm.tsx`, deux étapes : saisie puis « Confirmer la rétractation »). `POST /api/shop/withdrawal` enregistre la déclaration dans `shop_withdrawals` (`src/lib/shop/withdrawals.ts`), la rattache à la commande de la même adresse de moins de 120 jours (`withdrawal_requested_at`, badge dans `/admin/boutique/commandes`), envoie à l'acheteur un accusé de réception daté avec une référence `RT-…` et prévient `SHOP_NOTIFY_EMAIL`. La réponse est identique qu'une commande soit retrouvée ou non ; une demande sans commande n'arrive que par l'e-mail à l'auteur, à traiter à la main. Anti-spam : champ piège et plafonds (`WITHDRAWAL_LIMITS`), plus la règle du pare-feu Vercel.

### 6.3 Configuration technique restant à faire

Tant que la boutique est en test, tout se fait en **mode test Stripe** (`sk_test_…`, cartes de test `4242 4242 4242 4242`, `4000 0000 0000 0002` refusée, `4000 0027 6000 3184` 3D Secure).

**Pendant les tests**

- [ ] **Webhook Stripe de test** : Stripe (mode test) › Développeurs › Webhooks, endpoint `<URL du déploiement testé>/api/shop/stripe-webhook`, événements `checkout.session.completed` et `checkout.session.async_payment_succeeded` ; secret `whsec_…` dans `STRIPE_WEBHOOK_SECRET` de l'environnement Vercel correspondant (Production si le test se fait sur www, Preview pour la Preview de `dev`, qui doit alors laisser passer Stripe malgré la Deployment Protection). En local : `stripe listen --forward-to localhost:4321/api/shop/stripe-webhook`. Désormais **recommandé** : il enregistre les ventes et sorties de stock (§ 4.6). Sans lui, une vente n'est comptée que si l'acheteur revient sur la page de confirmation après le paiement, et un code payé reste affiché « Code envoyé » au lieu de « Commandé ». Voir § 4.5.
- [ ] **Resend** : domaine `miroirspolaires.fr` « Verified », clé `Sending access` limitée au domaine, variables `RESEND_API_KEY`, `SHOP_EMAIL_FROM` (Production + Preview), `SHOP_NOTIFY_EMAIL`, `SHOP_ADMIN_URL` (Production).
- [ ] **Turso** : jeton en écriture pour la Production (le site public enregistre les demandes de remise en main propre).
- [ ] **Informations publiques Stripe (mode test)** : *Paramètres › Informations publiques*, URL des conditions d'utilisation `https://www.miroirspolaires.fr/cgv` et de la politique de confidentialité `https://www.miroirspolaires.fr/cgv#donnees-personnelles`. Sans l'URL des conditions, toute création de session Checkout échoue (502 « Impossible de créer la session de paiement »).

**Au passage en production (paiements réels)**

1. [ ] Activer le compte Stripe (identité, SIRET ou statut, IBAN) et les moyens de paiement (*Paramètres › Moyens de paiement*).
2. [ ] Remplacer dans Vercel (Production) `STRIPE_SECRET_KEY` par `sk_live_…` (et `PUBLIC_STRIPE_PUBLISHABLE_KEY` par `pk_live_…`).
3. [ ] Créer un **nouveau webhook en mode live** (les webhooks de test ne reçoivent rien en live) vers `https://www.miroirspolaires.fr/api/shop/stripe-webhook`, événements `checkout.session.completed` et `checkout.session.async_payment_succeeded` (paiements différés : une vente payée par prélèvement SEPA n'est comptée qu'au second événement), et remplacer `STRIPE_WEBHOOK_SECRET` par son `whsec_…`.
4. [ ] Remplacer `PUBLIC_MONDIAL_RELAY_BRAND_ID` (`BDTEST13`) par le code enseigne réel.
5. [ ] Vérifier `ENABLE_BOUTIQUE=true` en Production, puis redéployer.
6. [ ] Enregistrer le stock réel dans `/admin/boutique/stock` (sélecteur « Boutique : Réel » de la barre du haut : arrivée de livres) et régler la précommande en mode réel.
7. [ ] Supprimer les données de test : panneau « Données de test » en bas de `/admin/boutique`. Il supprime les commandes, mouvements de stock, alertes et demandes de remise en main propre du mode test (jamais le mode réel), puis archive les fiches correspondantes dans Notion (job `notion-archive-shop-orphans`). Sauvegarder la base avant. Les codes de test ne marchent de toute façon pas en production.
8. [ ] **Informations publiques Stripe en mode live** (elles ne sont pas reprises du mode test) : nom commercial Miroirs Polaires, e-mail `boutique@miroirspolaires.fr`, téléphone, URL des conditions `https://www.miroirspolaires.fr/cgv` (obligatoire, sinon le paiement échoue) et de confidentialité `https://www.miroirspolaires.fr/cgv#donnees-personnelles`. Dans *Paramètres › Reçus* (ou *Personnalisation des e-mails*), ajouter si possible un lien vers `/cgv` et la mention du médiateur CM2C au reçu, qui fait office de bon de commande.
9. [ ] **Mentions légales et CGV complètes** : l'adresse postale complète n'est publiée qu'une fois, dans les mentions légales (`#vendeur`) ; les CGV et le formulaire de rétractation y renvoient. En cas de domiciliation, ne modifier que `src/pages/mentions-legales.astro` (et le Kbis). Vérifier que la date « Dernière mise à jour » des CGV est à jour, et que l'adhésion CM2C est active.
10. [ ] **Pages publiées** : `ENABLE_BOUTIQUE=true` affiche `/cgv`, le lien « CGV » du pied de page et la section « Commandes de la boutique » des mentions légales ; vérifier les trois en production.
11. [ ] Faire **un achat réel** avec sa propre carte, si possible en remise en main propre avec un code : vérifier la case « J'accepte les CGV » sur la page Stripe (et `consent.terms_of_service = accepted` sur la session), le reçu Stripe, l'e-mail du code, la section « Réclamations et médiation » de `/boutique/confirmation`, le passage en « Commandé » ; puis rembourser depuis Stripe (les frais, environ 0,85 €, ne sont pas rendus).

---

## 7. Variables d'Environnement Requises (`.env`)

```ini
# Clés API Stripe (disponibles sur dashboard.stripe.com/apikeys)
# En phase de développement, utiliser les clés de test (préfixe sk_test_ et pk_test_)
STRIPE_SECRET_KEY=sk_test_...
PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...

# Identifiant Enseigne Mondial Relay pour le widget
# En test, utiliser le code officiel : BDTEST13
PUBLIC_MONDIAL_RELAY_BRAND_ID=BDTEST13

# Remise en main propre (§ 4.5)
# Resend (resend.com) : clé d'API. Sans elle, aucun e-mail ne part.
RESEND_API_KEY=re_...
# Adresse qui reçoit les demandes (production)
SHOP_NOTIFY_EMAIL=vous@example.org
# Expéditeur sur un domaine vérifié dans Resend. Absent : onboarding@resend.dev, qui n'écrit
# qu'à l'adresse du compte Resend (suffisant pour tester la notification, pas l'envoi du code).
SHOP_EMAIL_FROM="Miroirs Polaires <boutique@miroirspolaires.fr>"
# URL de l'admin distant (Preview de dev), pour le lien de l'e-mail
SHOP_ADMIN_URL=https://<preview-dev>.vercel.app
# Secret de signature du webhook Stripe (facultatif)
STRIPE_WEBHOOK_SECRET=whsec_...
# Compta (/admin/boutique/compta) : clé restreinte rk_live_… en lecture seule (Balance, Charges,
# Checkout Sessions, Payouts) pour lire les frais réels, remboursements et virements des ventes réelles.
STRIPE_ACCOUNTING_KEY=rk_live_...
```

Où les définir : `SHOP_NOTIFY_EMAIL`, `SHOP_ADMIN_URL` et `STRIPE_WEBHOOK_SECRET` en **Production** (demande et webhook) ; `RESEND_API_KEY` et `SHOP_EMAIL_FROM` en **Production** et en **Preview** (l'envoi du code part de l'admin distant) ; `STRIPE_ACCOUNTING_KEY` en **Preview**, limitée à la branche `dev` (seule l'admin la lit, jamais la production).

---

## 8. Plan de Réalisation Technique par Étapes

- [x] **Étape 1 :** Création du fichier de données [src/config/shop.ts](../src/config/shop.ts) avec le produit livre et la matrice des transporteurs activables.
- [x] **Étape 2 :** Création des composants React [src/components/Shop/MondialRelayModal.tsx](../src/components/Shop/MondialRelayModal.tsx) et [src/components/Shop/BookPurchaseCard.tsx](../src/components/Shop/BookPurchaseCard.tsx) (sélecteur de livraison et widget).
- [x] **Étape 3 :** Création de la route API Serverless [src/pages/api/shop/create-checkout-session.ts](../src/pages/api/shop/create-checkout-session.ts) pour Stripe Checkout.
- [x] **Étape 4 :** Création de la page vitrine [src/pages/boutique.astro](../src/pages/boutique.astro) et de la page post-paiement [src/pages/boutique/confirmation.astro](../src/pages/boutique/confirmation.astro).
- [x] **Étape 5 :** Rédaction de la page légale [src/pages/cgv.astro](../src/pages/cgv.astro) et ajout du lien dans le [Footer](../src/components/Footer.astro).
- [x] **Étape 6 :** Ajout du lien « Boutique » dans le menu de navigation [src/config/navigation.ts](../src/config/navigation.ts).
- [x] **Étape 7 :** Écriture des tests unitaires [src/config/shop.test.ts](../src/config/shop.test.ts) et validation `npm run test` + `npm run build`.

---

## 9. Bilan de l'Implémentation & Guide d'Utilisation

### 9.1 Répertoire des fichiers implémentés
1. **Configuration métier :**
   - [src/config/shop.ts](../src/config/shop.ts) : Source unique de vérité du catalogue et des transporteurs.
   - [src/config/shop.test.ts](../src/config/shop.test.ts) : Suite de tests automatisés Vitest.
2. **Interface & Expérience utilisateur :**
   - [src/components/Shop/BookPurchaseCard.tsx](../src/components/Shop/BookPurchaseCard.tsx) : Sélecteur interactif, calcul en temps réel du total et routage Stripe.
   - [src/components/Shop/MondialRelayModal.tsx](../src/components/Shop/MondialRelayModal.tsx) : Intégration du sélecteur Mondial Relay (carte interactive + saisie manuelle de secours).
   - [src/pages/boutique/parmi-les-etoiles.astro](../src/pages/boutique/parmi-les-etoiles.astro) : Page vitrine complète du livre d'art ; [src/pages/boutique/index.astro](../src/pages/boutique/index.astro) redirige `/boutique` vers elle.
   - [src/pages/boutique/confirmation.astro](../src/pages/boutique/confirmation.astro) : Page de succès et d'instructions post-commande.
   - [src/pages/cgv.astro](../src/pages/cgv.astro) : Conditions Générales de Vente conformes au droit français.
3. **Backend & Paiement :**
   - [src/pages/api/shop/create-checkout-session.ts](../src/pages/api/shop/create-checkout-session.ts) : Endpoint serverless créant la session Stripe avec validation côté serveur, conservation des métadonnées du relais et vérification du code de remise en main propre.
   - [src/pages/api/shop/pickup-request.ts](../src/pages/api/shop/pickup-request.ts), [src/pages/api/shop/stripe-webhook.ts](../src/pages/api/shop/stripe-webhook.ts) : demande de remise en main propre et webhook Stripe.
   - [src/lib/shop/pickup-codes.ts](../src/lib/shop/pickup-codes.ts), [src/lib/shop/pickup-mailer.ts](../src/lib/shop/pickup-mailer.ts) : stockage Turso des demandes et des codes, e-mails Resend.
   - [src/pages/admin/boutique/index.astro](../src/pages/admin/boutique/index.astro), [src/components/Admin/PickupRequestsPanel.tsx](../src/components/Admin/PickupRequestsPanel.tsx), `src/pages/api/admin/shop/pickup-requests/` : tableau de bord des demandes.
4. **Actifs visuels :**
   - `public/images/shop/livre-miroirs-polaires.jpg` : Photo du livre posé sur une table en bois (1200 × 900, 4/3).

### 9.2 Guide pratique : Tester et activer Stripe en production

#### A. En développement local
1. Lancer le serveur de développement :
   ```bash
   npm run dev
   ```
2. Ouvrir la boutique : [`http://localhost:4321/boutique/parmi-les-etoiles`](http://localhost:4321/boutique/parmi-les-etoiles).
3. Sélectionner un mode de livraison (tester Mondial Relay et le sélecteur de point relais).
4. Remise en main propre : envoyer une demande depuis `/boutique/parmi-les-etoiles`, l'accepter dans [`http://localhost:4321/admin/boutique`](http://localhost:4321/admin/boutique), puis saisir le code (affiché dans l'admin si l'e-mail ne part pas). Pour le webhook : `stripe listen --forward-to localhost:4321/api/shop/stripe-webhook`.

#### B. Activer les paiements réels
Checklist complète : § 6.3 « Au passage en production ».
1. Se connecter sur [dashboard.stripe.com](https://dashboard.stripe.com/).
2. Activer les moyens de paiement souhaités dans les paramètres (*Paramètres > Moyens de paiement* : Carte bancaire, Apple Pay, Google Pay, PayPal).
3. Renseigner vos clés de production dans les variables d'environnement de votre projet sur **Vercel** :
   - `STRIPE_SECRET_KEY = sk_live_...`
   - `PUBLIC_STRIPE_PUBLISHABLE_KEY = pk_live_...`
   - `PUBLIC_MONDIAL_RELAY_BRAND_ID = [Votre code enseigne ou BDTEST13]`

