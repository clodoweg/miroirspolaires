---
paths:
  - "src/config/shop.ts"
  - "src/config/shop.test.ts"
  - "src/components/Shop/**"
  - "src/pages/boutique/**"
  - "src/pages/api/shop/**"
  - "src/lib/shop/**"
  - "src/pages/cgv.astro"
---

# Boutique (livre, Stripe Checkout, Mondial Relay)

- `src/config/shop.ts` est la source unique du catalogue (prix TTC en euros) et des transporteurs. Ne jamais recopier un prix ou un transporteur dans un composant ou dans l'API : passer par `SHOP_CONFIG` et `getActiveCarrier()`.
- `create-checkout-session.ts` (`prerender = false`) recalcule le montant côté serveur depuis `SHOP_CONFIG`. Ne jamais faire confiance à un prix envoyé par le client. Les montants Stripe sont en centimes (`Math.round(prix * 100)`).
- Entrées client : passer par `parseQuantity()` et `validateRelayPoint()` (`src/lib/shop/checkout-validation.ts`) ; les métadonnées Stripe sont limitées à 500 caractères par valeur. Réponses via `errorResponse()` (`src/lib/api/http.ts`) : jamais `error.message` ni nom de variable d'environnement dans un message client.
- `isBoutiqueEnabled()` lit `ENABLE_BOUTIQUE` (ou `PUBLIC_ENABLE_BOUTIQUE`) : l'API renvoie 403 si la boutique est désactivée. Garder ce contrôle sur toute nouvelle route de paiement.
- Désactiver un transporteur = `enabled: false` dans `shippingCarriers`, sans toucher à l'UI.
- Le widget Mondial Relay charge jQuery, Leaflet et des tuiles OSM depuis des domaines externes : toute nouvelle ressource doit être ajoutée à `CSP_DIRECTIVES` dans `src/integrations/security-headers.mjs`, sinon elle est bloquée en production. Ses **scripts** vont dans `MONDIAL_RELAY_SCRIPT_HOSTS`, autorisés seulement sur la page du livre (`RELAXED_SCRIPT_SRC_PATHS`) : jamais unpkg ni ajax.googleapis.com dans le `script-src` de tout le site.
- Une vente n'est comptée que si la session est payée (`payment_status` `paid`, `orderFromCheckoutSession`) : un paiement différé (SEPA) arrive par `checkout.session.async_payment_succeeded`, que le webhook doit recevoir.
- Clés : `STRIPE_SECRET_KEY` (serveur uniquement), `PUBLIC_MONDIAL_RELAY_BRAND_ID` (`BDTEST13` en test). `PUBLIC_STRIPE_PUBLISHABLE_KEY` figure dans `docs/conception-boutique.md` mais n'est lue par aucun code (redirection vers Stripe Checkout). Ne jamais exposer la clé secrète côté client.
- Remise en main propre (`requiresPriorAgreement`) : jamais sur simple déclaration de l'acheteur. Le code vient de `/admin/boutique` et se vérifie côté serveur par `findUsablePickupCode()` (`src/lib/shop/pickup-codes.ts`), dans le seul mode de la clé Stripe (chaque demande porte le `mode` du site qui l'a reçue : un code de test est refusé en production) ; la session Checkout impose l'e-mail de la demande et une session précédente ouverte est expirée (un code = une commande). E-mails : `src/lib/shop/pickup-mailer.ts` (Resend, `escapeHtml()` sur tout champ du formulaire) ; `notifyAuthorOfNewOrder` prévient l'auteur de chaque commande payée, une seule fois (seulement quand `recordPaidOrder` vient d'insérer la commande, que ce soit par le webhook ou par `/boutique/confirmation`). Variables : `RESEND_API_KEY`, `SHOP_NOTIFY_EMAIL`, `SHOP_EMAIL_FROM`, `SHOP_ADMIN_URL`, `STRIPE_WEBHOOK_SECRET` (voir `docs/conception-boutique.md` § 4.5 et 7).
- Stock : jamais de compteur modifié directement. Le stock est la somme de `shop_stock_movements` (`src/lib/shop/inventory.ts`) ; une vente passe par `recordPaidOrder()` (idempotent, appelé par le webhook et `/boutique/confirmation`), une saisie par `addStockMovement()`. Toute requête filtre sur le `mode` (`test` / `live`) : la Preview et la production partagent Turso. `create-checkout-session` refuse sans stock (409), sauf précommande active (`decideAvailability()`). Alertes de retour en stock : `src/lib/shop/restock-alerts.ts`, en double opt-in (`restock-confirmation.ts`, page `/boutique/alerte-stock`) : jamais d'enregistrement direct depuis la route publique ; une adresse n'est gardée que jusqu'à l'envoi (mentions légales `#alertes-stock`).
- Rétractation en ligne (`/boutique/retractation`, `POST /api/shop/withdrawal`, `src/lib/shop/withdrawals.ts`) : toujours deux étapes (saisie puis confirmation) et la même réponse qu'une commande soit retrouvée ou non, pour ne pas révéler si une adresse a commandé. L'accusé de réception (`sendWithdrawalAcknowledgement`) ne cite jamais l'identifiant de commande.
- Après modification de `shop.ts` : `npx vitest run src/config/shop.test.ts`.
- Conception, coûts et checklist de lancement : `docs/conception-boutique.md`.
- Compta (`/admin/boutique/compta`) : calculs purs dans `src/lib/shop/accounting-ledger.ts` (taux micro, plafonds, étiquettes, CSV), saisies et réglages dans `accounting.ts` (`shop_accounting_entries` par `mode`, `shop_accounting_settings` sans mode). Les ventes Stripe et les dons sont relus depuis `shop_orders` et `shop_stock_movements`, jamais recopiés. Taux URSSAF, plafond micro et seuil de TVA à revoir chaque janvier (`MICRO_RATES`). Frais réels, remboursements et virements lus chez Stripe à chaque affichage (`accounting-stripe.ts`, rattachés aux commandes par le PaymentIntent des sessions Checkout) avec `STRIPE_ACCOUNTING_KEY` (clé restreinte `rk_live_…` en lecture seule, Preview de `dev`) ou la clé de test du déploiement ; sans clé du mode affiché, frais estimés (`estimateStripeFee`). WARNING: jamais d'écriture chez Stripe depuis la compta, et jamais cette clé côté client.
