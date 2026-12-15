/**
 * @file src/components/Shop/BookPurchaseCard.tsx
 * @description Carte interactive de commande du livre d'art.
 * Gère le choix du mode de livraison (Mondial Relay / remise en main propre), la quantité,
 * la sélection du point relais, le code de remise en main propre (`PickupCodeSection`)
 * et la redirection vers Stripe Checkout.
 *
 * POURQUOI :
 * Offre un tunnel d'achat instantané et sans rechargement de page, avec vérification
 * immédiate que le point relais est bien renseigné avant de rediriger vers Stripe.
 */

import React, { useState } from 'react';
import {
    ShoppingBag,
    MapPin,
    CheckCircle2,
    AlertCircle,
    ShieldCheck,
    ChevronRight,
    Loader2,
    Truck,
} from 'lucide-react';
import { LOW_STOCK_THRESHOLD, SHOP_CONFIG, type BookAvailability, type ShippingCarrier } from '../../config/shop';
import { MondialRelayModal, preloadRelayPicker, type RelayPoint } from './MondialRelayModal';
import { PickupCodeSection } from './PickupCodeSection';
import { RestockAlertForm } from './RestockAlertForm';

interface BookPurchaseCardProps {
    brandId?: string;
    /** Stock et précommande ; `null` si Turso n'a pas répondu (le serveur tranchera au paiement). */
    availability?: BookAvailability | null;
    /** Code postal déduit de l'IP du visiteur, pour centrer d'office le choix du point relais. */
    defaultPostCode?: string | null;
}

const MAX_QUANTITY = 10;

export const BookPurchaseCard: React.FC<BookPurchaseCardProps> = ({
    brandId = 'BDTEST13',
    availability = null,
    defaultPostCode = null,
}) => {
    const activeCarriers = SHOP_CONFIG.shippingCarriers.filter((c) => c.enabled);
    const [selectedCarrierId, setSelectedCarrierId] = useState<string>(activeCarriers[0]?.id ?? 'mondial_relay');
    const [quantity, setQuantity] = useState<number>(1);
    const [selectedRelay, setSelectedRelay] = useState<RelayPoint | null>(null);
    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [pickupCode, setPickupCode] = useState<string>('');
    // WARNING: RGPD. Décochée par défaut : une case pré-cochée ne vaut pas consentement (CJUE, Planet49, 2019).
    const [newsletterOptIn, setNewsletterOptIn] = useState<boolean>(false);

    const selectedCarrier = activeCarriers.find((c) => c.id === selectedCarrierId);
    const unitPrice = SHOP_CONFIG.book.price;
    const shippingPrice = selectedCarrier?.price ?? 0;
    const subtotal = unitPrice * quantity;
    const grandTotal = (subtotal + shippingPrice).toFixed(2);

    const stock = availability?.stock ?? null;
    const preorderEnabled = availability?.preorderEnabled ?? false;
    // POURQUOI : stock, plus les places de précommande restantes ; on ne laisse pas choisir au-delà.
    const orderable = availability?.orderable ?? MAX_QUANTITY;
    // POURQUOI `isClosed` : paiement fermé. Soit épuisé, soit précommande annoncée mais pas encore ouverte, qui ne
    // doit pas s'afficher en rouge « Épuisé ».
    const isClosed = availability !== null && orderable <= 0;
    const isOpeningSoon = isClosed && (availability?.preorderOpeningSoon ?? false);
    const isSoldOut = isClosed && !isOpeningSoon;
    const maxQuantity = Math.max(1, Math.min(MAX_QUANTITY, orderable));
    const isPreorder = stock !== null && preorderEnabled && !isClosed && quantity > stock;
    const isLowStock = stock !== null && stock > 0 && stock <= LOW_STOCK_THRESHOLD;
    const preorderPlacesLeft = stock !== null ? orderable - Math.max(stock, 0) : 0;
    const isLastPreorderPlaces = isPreorder && preorderPlacesLeft <= LOW_STOCK_THRESHOLD;
    // POURQUOI : pastille de disponibilité façon e-commerce (vert, orange, rouge), lisible d'un coup d'œil.
    const stockStatus =
        stock === null
            ? null
            : isOpeningSoon
              ? { label: 'Précommandes bientôt ouvertes', dot: 'bg-mp-accent', text: 'text-mp-accent' }
              : isSoldOut
                ? { label: 'Épuisé', dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400' }
                : isPreorder
                  ? { label: 'En précommande', dot: 'bg-mp-accent', text: 'text-mp-accent' }
                  : isLowStock
                    ? {
                          label: `Plus que ${stock} exemplaire${stock > 1 ? 's' : ''} avant réapprovisionnement`,
                          dot: 'bg-amber-500',
                          text: 'text-amber-700 dark:text-amber-400',
                      }
                    : { label: 'En stock', dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' };

    const handleCheckout = async () => {
        setErrorMessage(null);

        // Validation préalable du point relais
        if (selectedCarrier?.type === 'relay' && !selectedRelay) {
            setErrorMessage('Veuillez sélectionner un point relais Mondial Relay avant de poursuivre.');
            setIsModalOpen(true);
            return;
        }

        if (selectedCarrier?.requiresPriorAgreement && pickupCode.trim() === '') {
            setErrorMessage("Saisissez le code envoyé par l'auteur, ou demandez-en un ci-dessous.");
            return;
        }

        setIsLoading(true);

        try {
            const response = await fetch('/api/shop/create-checkout-session', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    carrierId: selectedCarrierId,
                    quantity,
                    relayPoint: selectedCarrier?.type === 'relay' ? selectedRelay : null,
                    pickupCode: selectedCarrier?.requiresPriorAgreement ? pickupCode : undefined,
                    newsletterOptIn,
                }),
            });

            const data = await response.json();

            if (!response.ok || !data.url) {
                throw new Error(data.error || "Impossible d'initialiser la commande.");
            }

            // Redirection sécurisée vers Stripe Checkout
            window.location.href = data.url;
        } catch (err: any) {
            console.error('Erreur lors du checkout :', err);
            setErrorMessage(err.message || 'Une erreur est survenue lors de la redirection vers le paiement.');
            setIsLoading(false);
        }
    };

    return (
        <div className="space-y-6 rounded-2xl border border-mp-accent/30 bg-mp-bg/95 p-6 shadow-2xl backdrop-blur-md md:p-8">
            {/* Titre et Prix unitaire */}
            <div className="border-b border-mp-border-hover pb-3">
                {SHOP_CONFIG.promoBadge && !isClosed && (
                    <div className="mb-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                            <Truck className="h-3.5 w-3.5" /> {SHOP_CONFIG.promoBadge}
                        </span>
                    </div>
                )}
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h2 className="font-serif text-2xl text-mp-text-heading">Commander votre exemplaire</h2>
                        {stockStatus && (
                            <p className={`mt-1.5 flex items-center gap-2 text-xs font-semibold ${stockStatus.text}`}>
                                <span className={`h-2.5 w-2.5 rounded-full ${stockStatus.dot}`} aria-hidden="true" />
                                {stockStatus.label}
                            </p>
                        )}
                    </div>
                    {/* POURQUOI shrink-0 et nowrap : sur mobile, le prix se coupait en « 39.00 / € ». */}
                    <div className="shrink-0 text-right whitespace-nowrap">
                        <div
                            className={`font-serif text-3xl font-light ${isClosed ? 'text-mp-text-muted' : 'text-mp-accent'}`}
                        >
                            {unitPrice.toFixed(2)} €
                        </div>
                        <span className="text-[11px] tracking-wider text-mp-text-muted uppercase">
                            TTC / exemplaire
                        </span>
                    </div>
                </div>
            </div>

            {(isPreorder || (!isPreorder && stock !== null && stock > 0 && preorderEnabled && orderable > stock)) && (
                <div className="space-y-1 mt-3! text-xs">
                    {isPreorder && (
                        <p className="rounded-lg border border-mp-accent/30 bg-mp-accent/10 p-3 text-mp-text-body">
                            <strong className="text-mp-text-heading">Précommande</strong>
                            {availability?.preorderMonth
                                ? ` · livraison estimée en ${availability.preorderMonth}.`
                                : ' · mois de livraison communiqué par e-mail.'}
                            {isLastPreorderPlaces &&
                                ` Plus que ${preorderPlacesLeft} exemplaire${preorderPlacesLeft > 1 ? 's' : ''} en précommande.`}
                        </p>
                    )}
                    {!isPreorder && stock !== null && stock > 0 && preorderEnabled && orderable > stock && (
                        <p className="text-mp-text-muted">
                            Au-delà de {stock} exemplaire{stock > 1 ? 's' : ''}, la commande devient une précommande.
                        </p>
                    )}
                </div>
            )}

            {/* Sélecteur de Quantité */}
            {/* POURQUOI `mt-3!` : `space-y-6` de la carte impose 24 px au-dessus de chaque bloc ; on resserre seulement
                la ligne de quantité et le bloc qui la suit. */}
            <div className={`mt-3! items-center justify-between text-sm ${isClosed ? 'hidden' : 'flex'}`}>
                <span className="font-medium text-mp-text-body">Nombre d'exemplaires</span>
                <div className="flex items-center gap-3 rounded-full border border-mp-border-hover bg-mp-surface p-1">
                    <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        disabled={quantity <= 1}
                        aria-label="Diminuer la quantité"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-mp-text-muted transition-colors hover:bg-mp-surface hover:text-mp-text-heading disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                        -
                    </button>
                    <span className="w-6 text-center font-mono text-base font-semibold text-mp-text-heading">
                        {quantity}
                    </span>
                    <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
                        disabled={quantity >= maxQuantity}
                        aria-label="Augmenter la quantité"
                        className="flex h-8 w-8 items-center justify-center rounded-full text-mp-text-muted transition-colors hover:bg-mp-surface hover:text-mp-text-heading disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                        +
                    </button>
                </div>
            </div>

            {isClosed && <RestockAlertForm variant={isOpeningSoon ? 'opening-soon' : 'restock'} />}

            {/* Choix du mode de livraison */}
            {/* POURQUOI hidden : en rupture, le bloc « Me prévenir » remplace livraison, total et bouton. */}
            <div className={`space-y-3 mt-4! ${isClosed ? 'hidden' : ''}`}>
                <span
                    id="book-shipping-mode-label"
                    className="block text-xs font-medium tracking-wider text-mp-text-muted uppercase"
                >
                    Mode de livraison
                </span>
                <div className="space-y-2.5" role="radiogroup" aria-labelledby="book-shipping-mode-label">
                    {activeCarriers.map((carrier: ShippingCarrier) => {
                        // POURQUOI : en rupture de stock, aucun mode de livraison n'est sélectionnable.
                        const isSelected = !isClosed && selectedCarrierId === carrier.id;
                        return (
                            <label
                                key={carrier.id}
                                aria-disabled={isClosed}
                                className={`relative flex items-start gap-4 rounded-xl border p-4 transition-all duration-200 ${
                                    isClosed
                                        ? 'cursor-not-allowed border-mp-border-hover bg-mp-surface opacity-50'
                                        : isSelected
                                          ? 'cursor-pointer border-mp-accent bg-mp-accent/10 shadow-glow'
                                          : 'cursor-pointer border-mp-border-hover bg-mp-surface hover:border-mp-border-light'
                                }`}
                            >
                                <input
                                    type="radio"
                                    name="carrier"
                                    value={carrier.id}
                                    checked={isSelected}
                                    disabled={isClosed}
                                    onChange={() => setSelectedCarrierId(carrier.id)}
                                    className="mt-1 accent-[#D4B483]"
                                />
                                <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                        <span className="flex items-center gap-2 text-sm font-semibold text-mp-text-heading">
                                            {carrier.name}
                                            {carrier.estimatedDays && (
                                                <span className="rounded-sm bg-mp-surface px-2 py-0.5 text-[10px] font-normal text-mp-text-muted">
                                                    {carrier.estimatedDays}
                                                </span>
                                            )}
                                        </span>
                                        <span className="font-mono text-sm font-medium text-mp-accent">
                                            {carrier.price === 0 ? 'Gratuit' : `+${carrier.price.toFixed(2)} €`}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-xs leading-relaxed text-mp-text-muted">
                                        {carrier.description}
                                    </p>

                                    {/* Section spécifique Mondial Relay avec sélection du point */}
                                    {carrier.type === 'relay' && isSelected && (
                                        <div className="mt-3 border-t border-mp-border-hover pt-3">
                                            {selectedRelay ? (
                                                <div className="flex items-start justify-between gap-3 rounded-lg border border-emerald-500/30 bg-mp-surface p-3">
                                                    <div className="flex items-start gap-2.5">
                                                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                                                        <div className="text-xs">
                                                            <p className="font-semibold text-mp-text-heading">
                                                                {selectedRelay.name}
                                                            </p>
                                                            <p className="text-mp-text-muted">
                                                                {selectedRelay.address}, {selectedRelay.zipCode}{' '}
                                                                {selectedRelay.city}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsModalOpen(true)}
                                                        onPointerEnter={preloadRelayPicker}
                                                        onFocus={preloadRelayPicker}
                                                        onTouchStart={preloadRelayPicker}
                                                        className="shrink-0 text-[11px] text-mp-accent hover:underline"
                                                    >
                                                        Modifier
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsModalOpen(true)}
                                                    onPointerEnter={preloadRelayPicker}
                                                    onFocus={preloadRelayPicker}
                                                    onTouchStart={preloadRelayPicker}
                                                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-mp-accent/40 bg-mp-accent/20 px-4 py-2.5 text-xs font-semibold tracking-wider text-mp-accent uppercase shadow-xs transition-all hover:bg-mp-accent/30"
                                                >
                                                    <MapPin className="h-4 w-4" />
                                                    Choisir mon point relais
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </label>
                        );
                    })}
                </div>

                {/* POURQUOI hors du label du transporteur : le bloc a ses propres champs et labels, qu'on ne peut pas imbriquer. */}
                {selectedCarrier?.requiresPriorAgreement && !isClosed && (
                    <PickupCodeSection
                        code={pickupCode}
                        onCodeChange={(code) => {
                            setPickupCode(code);
                            setErrorMessage(null);
                        }}
                    />
                )}
            </div>

            {/* Message d'erreur éventuel */}
            {errorMessage && (
                <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                    <span>{errorMessage}</span>
                </div>
            )}

            {/* Récapitulatif Total & Bouton de Paiement */}
            <div className="space-y-4 border-t border-mp-border-hover pt-3">
                <div className={`space-y-1.5 text-xs text-mp-text-muted ${isClosed ? 'hidden' : ''}`}>
                    <div className="flex justify-between">
                        <span>
                            Sous-total ({quantity} {quantity > 1 ? 'livres' : 'livre'})
                        </span>
                        <span className="font-mono text-mp-text-body">{subtotal.toFixed(2)} €</span>
                    </div>
                    <div className="flex justify-between">
                        <span>Frais d'expédition ({selectedCarrier?.name})</span>
                        <span className="font-mono text-mp-text-body">{shippingPrice.toFixed(2)} €</span>
                    </div>
                    <div className="flex justify-between border-t border-mp-border pt-2 font-serif text-base text-mp-text-heading">
                        <span>Total TTC</span>
                        <span className="font-mono text-xl font-light text-mp-accent">{grandTotal} €</span>
                    </div>
                    {SHOP_CONFIG.promoBadge && SHOP_CONFIG.promoFootnote && (
                        <p className="pt-1 text-[11px] text-mp-text-muted">{SHOP_CONFIG.promoFootnote}</p>
                    )}
                </div>

                {/* POURQUOI ici et pas sur la page Stripe, à côté de la case des CGV : Checkout n'accepte aucune case à
                    cocher personnalisée (sa case « offres » n'existe que pour les entreprises américaines). */}
                <label
                    className={`min-h-touch cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-mp-text-body ${isClosed ? 'hidden' : 'flex'}`}
                >
                    <input
                        type="checkbox"
                        checked={newsletterOptIn}
                        onChange={(event) => setNewsletterOptIn(event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#D4B483]"
                    />
                    <span>
                        Je souhaite être informé(e) des nouvelles publications de ce site.{' '}
                        {/* POURQUOI ce lien : le RGPD impose d'informer la personne là où l'adresse est collectée.
                            Confirmation et désinscription sont expliquées dans l'e-mail de confirmation. */}
                        <a href="/confidentialite#lettre-information" className="text-mp-accent hover:underline">
                            Confidentialité
                        </a>
                    </span>
                </label>

                {/* Bouton de validation vers Stripe */}
                <button
                    hidden={isClosed}
                    type="button"
                    onClick={handleCheckout}
                    data-umami-event="achat-livre"
                    disabled={isLoading || isClosed}
                    className="btn-primary relative flex w-full gap-3 py-4 active:scale-[0.99]"
                >
                    {isLoading ? (
                        <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Redirection vers le paiement sécurisé...</span>
                        </>
                    ) : (
                        <>
                            <ShoppingBag className="h-4 w-4" />
                            <span>
                                {isSoldOut
                                    ? 'Épuisé'
                                    : isOpeningSoon
                                      ? 'Précommandes bientôt ouvertes'
                                      : `${isPreorder ? 'Précommander' : 'Commander'} · ${grandTotal} €`}
                            </span>
                            <ChevronRight className="h-4 w-4 opacity-75" />
                        </>
                    )}
                </button>

                {/* Rassurance */}
                <div className="flex flex-col items-center justify-center gap-2 pt-1 text-[11px] text-mp-text-muted">
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-mp-accent" />
                        <span>Paiement 100% sécurisé via Stripe</span>
                    </div>
                </div>
            </div>

            {/* Modale de sélection Mondial Relay */}
            <MondialRelayModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSelectRelay={(relay) => {
                    setSelectedRelay(relay);
                    setErrorMessage(null);
                }}
                currentRelay={selectedRelay}
                defaultPostCode={defaultPostCode}
                brandId={brandId}
            />
        </div>
    );
};
