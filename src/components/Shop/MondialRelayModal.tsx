/**
 * @file src/components/Shop/MondialRelayModal.tsx
 * @description Modale de sélection interactive d'un point relais Mondial Relay.
 * Intègre le widget officiel Mondial Relay avec un mode de secours manuel élégant
 * en cas de blocage réseau ou ad-blocker.
 *
 * POURQUOI :
 * Permet au client de choisir précisément son commerce partenaire sans quitter la boutique,
 * tout en garantissant un parcours fluide même si les scripts tiers sont ralentis.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, X, AlertCircle } from 'lucide-react';

export interface RelayPoint {
    id: string;
    name: string;
    address: string;
    zipCode: string;
    city: string;
    country: string;
}

const JQUERY_URL = 'https://ajax.googleapis.com/ajax/libs/jquery/3.6.0/jquery.min.js';
const WIDGET_URL =
    'https://widget.mondialrelay.com/parcelshop-picker/jquery.plugin.mondialrelay.parcelshoppicker.min.js';

// POURQUOI : promesses partagées au niveau du module, pour que le préchargement (survol du bouton) et
// l'ouverture de la modale réutilisent le même chargement au lieu de recommencer.
let widgetScriptsRequest: Promise<void> | null = null;
let positionRequest: Promise<boolean> | null = null;

function loadScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`Erreur de chargement ${src}`));
        document.head.appendChild(script);
    });
}

/** Charge jQuery puis le plugin Mondial Relay, une seule fois par page (nouvel essai après un échec). */
function loadWidgetScripts(): Promise<void> {
    widgetScriptsRequest ??= (async () => {
        if (!(window as any).jQuery) await loadScript(JQUERY_URL);
        if (!(window as any).$?.fn?.MR_ParcelShopPicker) await loadScript(WIDGET_URL);
    })().catch((error: unknown) => {
        widgetScriptsRequest = null;
        throw error;
    });
    return widgetScriptsRequest;
}

/** Demande la position au navigateur ; une demande en cours est partagée. Résout `true` si elle est obtenue. */
function requestBrowserPosition(): Promise<boolean> {
    positionRequest ??= new Promise<boolean>((resolve) => {
        // POURQUOI : `navigator.geolocation` manque hors HTTPS et dans certains environnements de test.
        if (!navigator.geolocation) return resolve(false);
        navigator.geolocation.getCurrentPosition(
            () => resolve(true),
            () => resolve(false),
            { maximumAge: 120000, timeout: 10000 },
        );
    }).finally(() => {
        positionRequest = null;
    });
    return positionRequest;
}

/**
 * Prépare le choix du point relais avant le clic (survol, focus ou toucher du bouton) : charge le widget
 * et, si le visiteur a déjà autorisé la géolocalisation, obtient sa position sans rien lui demander.
 */
export function preloadRelayPicker(): void {
    loadWidgetScripts().catch(() => undefined);
    // POURQUOI : seulement si l'autorisation est déjà accordée ; sinon la fenêtre du navigateur s'ouvrirait
    // au simple survol du bouton.
    navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((status) => {
            if (status.state === 'granted') void requestBrowserPosition();
        })
        .catch(() => undefined);
}

interface MondialRelayModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSelectRelay: (relay: RelayPoint) => void;
    currentRelay?: RelayPoint | null;
    /** Code postal déduit de l'IP du visiteur ; Paris (75001) à défaut. */
    defaultPostCode?: string | null;
    brandId?: string;
}

export const MondialRelayModal: React.FC<MondialRelayModalProps> = ({
    isOpen,
    onClose,
    onSelectRelay,
    currentRelay,
    defaultPostCode,
    brandId = 'BDTEST13',
}) => {
    const [isWidgetLoaded, setIsWidgetLoaded] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [manualName, setManualName] = useState('');
    const [manualAddress, setManualAddress] = useState('');
    const [manualZip, setManualZip] = useState('');
    const [manualCity, setManualCity] = useState('');
    const widgetContainerRef = useRef<HTMLDivElement>(null);
    // Position du navigateur accordée (true) ou non (false), demandée dès l'ouverture de la modale.
    const positionRequestRef = useRef<Promise<boolean> | null>(null);

    // Empêcher le défilement de l'arrière-plan lorsque la modale est ouverte
    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isOpen]);

    // POURQUOI : la position (fenêtre d'autorisation, puis plusieurs secondes de localisation) est demandée
    // dès l'ouverture, en même temps que le widget se charge et fait sa première recherche, et pas après.
    // Le widget la relit ensuite du cache du navigateur (`maximumAge`).
    useEffect(() => {
        if (!isOpen || currentRelay || !('geolocation' in navigator)) {
            positionRequestRef.current = null;
            return;
        }
        positionRequestRef.current = requestBrowserPosition();
    }, [isOpen]);

    // Chargement asynchrone du widget officiel Mondial Relay
    useEffect(() => {
        if (!isOpen) return;

        let isMounted = true;

        loadWidgetScripts()
            .then(() => {
                if (isMounted) setIsWidgetLoaded(true);
            })
            .catch((err: unknown) => {
                if (!isMounted) return;
                console.warn(
                    "Le widget officiel Mondial Relay n'a pas pu être chargé (bloqueur de pub ou réseau) :",
                    err,
                );
                setLoadError(true);
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen]);

    // Initialisation du widget dans le conteneur DOM dès qu'il est prêt
    useEffect(() => {
        if (!isWidgetLoaded || !isOpen || !widgetContainerRef.current) return;

        const $ = (window as any).jQuery;
        if (!$ || !$.fn.MR_ParcelShopPicker) return;

        const container = $(widgetContainerRef.current);

        // POURQUOI : le code postal de l'IP ne situe que le fournisseur d'accès (souvent Paris). Une fois la
        // première recherche (par ce code postal) terminée et la position obtenue, on lance la recherche
        // « autour de moi » du widget (bouton `.MRW-BtGeoGo`, par latitude et longitude). Pas quand un point
        // relais est déjà choisi : la carte repart de lui.
        let geolocationStep: 'initial-search' | 'locating' | 'done' = currentRelay ? 'done' : 'initial-search';
        let isActive = true;

        const geolocateAfterInitialSearch = () => {
            if (geolocationStep !== 'initial-search') return;
            geolocationStep = 'done';
            // POURQUOI : le widget n'est sollicité qu'une fois la position accordée, car il affiche une alerte
            // native en cas de refus ; et après la première recherche, pour que les deux ne se croisent pas.
            void positionRequestRef.current?.then((isGranted) => {
                if (!isGranted || !isActive) return;
                geolocationStep = 'locating';
                container.find('.MRW-BtGeoGo').trigger('click');
            });
        };

        try {
            container.MR_ParcelShopPicker({
                Target: '#Zone_Widget',
                Brand: brandId,
                Country: 'FR',
                PostCode: currentRelay?.zipCode ?? defaultPostCode ?? '75001',
                ColLivMod: '24R',
                NbResults: '7',
                // POURQUOI : pas de carte Leaflet sur téléphone. Sur Safari iOS, le widget restait bloqué
                // pendant la création de la carte (indicateur de chargement sans fin, carte non recentrée)
                // et la liste ne répondait plus au toucher. Le mode liste n'utilise pas Leaflet et
                // sélectionne le point relais au premier toucher.
                ShowResultsOnMap: !window.matchMedia('(max-width: 767px)').matches,
                // POURQUOI : sans `Responsive`, le widget a une largeur fixe (680 px) et une liste
                // de 390 px ; en mode responsive il remplit son conteneur, donc toute la fenêtre.
                Responsive: true,
                DisplayMapInfo: true,
                OnNoResultReturned: geolocateAfterInitialSearch,
                OnSearchSuccess: (data: { PRList?: { CP: string; Ville: string }[] }) => {
                    if (geolocationStep === 'locating') {
                        geolocationStep = 'done';
                        // POURQUOI : la recherche par position laisse la ville vide et l'ancien code postal ; on
                        // y met ceux du point relais le plus proche, pour que le visiteur voie où il cherche.
                        const nearest = data.PRList?.[0];
                        if (nearest) {
                            container.find('input.Arg2').val(nearest.CP);
                            container.find('input.iArg0').val(nearest.Ville);
                        }
                        return;
                    }
                    geolocateAfterInitialSearch();
                },
                OnParcelShopSelected: (data: any) => {
                    const selected: RelayPoint = {
                        id: data.ID || data.Num,
                        name: data.Nom,
                        address: data.Adresse1 || data.Adresse,
                        zipCode: data.CP,
                        city: data.Ville,
                        country: data.Pays || 'FR',
                    };
                    onSelectRelay(selected);
                    onClose();
                },
            });
        } catch (e) {
            console.error('Erreur initialisation widget Mondial Relay :', e);
            setLoadError(true);
        }
        return () => {
            isActive = false;
        };
    }, [isWidgetLoaded, isOpen, brandId]);

    if (!isOpen) return null;

    const handleManualSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!manualName.trim() || !manualAddress.trim() || !manualZip.trim() || !manualCity.trim()) {
            return;
        }
        onSelectRelay({
            id: `MANUAL-${manualZip.trim()}`,
            name: manualName.trim(),
            address: manualAddress.trim(),
            zipCode: manualZip.trim(),
            city: manualCity.trim().toUpperCase(),
            country: 'FR',
        });
        onClose();
    };

    // POURQUOI : portail vers <body>. La carte d'achat parente a un backdrop-blur, qui fait
    // d'elle le bloc conteneur des éléments `fixed` : sans portail, la modale reste
    // enfermée dans la carte au lieu de couvrir l'écran.
    return createPortal(
        <div
            className="animate-fade-in fixed inset-0 z-fullscreen flex bg-mp-bg md:bg-black/80 md:p-6 md:backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-mr-title"
        >
            {/* POURQUOI : plein écran sur téléphone (pas de modale, la carte a besoin de toute la
                surface) ; sur ordinateur, la fenêtre occupe tout l'écran à une marge près. */}
            <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-mp-bg md:h-full md:rounded-2xl md:border md:border-mp-accent/30 md:shadow-2xl">
                {/* En-tête de la modale */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-mp-border-hover bg-mp-ui-black/60 px-4 py-3 md:px-6 md:py-4">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full border border-mp-accent/30 bg-mp-accent/10 text-mp-accent">
                            <MapPin className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 id="modal-mr-title" className="font-serif text-lg text-mp-text-heading">
                                Choisir votre point relais Mondial Relay
                            </h2>
                            <p className="text-xs text-mp-text-muted">
                                Votre livre sera livré dans le commerce de votre choix
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full p-2 text-mp-text-muted transition-colors hover:bg-mp-surface hover:text-mp-text-heading"
                        aria-label="Fermer la fenêtre"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Corps de la modale */}
                <div className="space-y-4 flex min-h-0 flex-1 flex-col overflow-y-auto p-2 md:p-6">
                    {/* Si le widget a rencontré une erreur ou est bloqué par un bloqueur de pub */}
                    {loadError ? (
                        <div className="space-y-4">
                            <div className="flex items-start gap-3 rounded-xl border border-mp-accent/30 bg-mp-accent/10 p-4 text-xs text-mp-text-body">
                                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-mp-accent" />
                                <div>
                                    <p className="mb-1 font-semibold">Carte interactive indisponible</p>
                                    <p>
                                        Le service de carte Mondial Relay n'a pas pu être chargé (bloqueur de traceurs
                                        ou problème de connexion). Vous pouvez saisir directement l'adresse ou le nom de
                                        votre commerce / point relais habituel ci-dessous.
                                    </p>
                                </div>
                            </div>

                            <form onSubmit={handleManualSubmit} className="space-y-3 pt-2">
                                <div>
                                    <label
                                        htmlFor="mondial-relay-manual-name"
                                        className="mb-1 block text-xs tracking-wider text-mp-text-muted uppercase"
                                    >
                                        Nom du commerce ou point relais *
                                    </label>
                                    <input
                                        id="mondial-relay-manual-name"
                                        type="text"
                                        required
                                        placeholder="Ex: Tabac Presse des Étoiles"
                                        value={manualName}
                                        onChange={(e) => setManualName(e.target.value)}
                                        className="w-full rounded-lg border border-mp-border-hover bg-mp-surface px-4 py-2.5 text-sm text-mp-text-heading focus:border-mp-accent focus:outline-hidden"
                                    />
                                </div>
                                <div>
                                    <label
                                        htmlFor="mondial-relay-manual-address"
                                        className="mb-1 block text-xs tracking-wider text-mp-text-muted uppercase"
                                    >
                                        Adresse postale *
                                    </label>
                                    <input
                                        id="mondial-relay-manual-address"
                                        type="text"
                                        required
                                        placeholder="Ex: 14 rue de la République"
                                        value={manualAddress}
                                        onChange={(e) => setManualAddress(e.target.value)}
                                        className="w-full rounded-lg border border-mp-border-hover bg-mp-surface px-4 py-2.5 text-sm text-mp-text-heading focus:border-mp-accent focus:outline-hidden"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label
                                            htmlFor="mondial-relay-manual-zip"
                                            className="mb-1 block text-xs tracking-wider text-mp-text-muted uppercase"
                                        >
                                            Code postal *
                                        </label>
                                        <input
                                            id="mondial-relay-manual-zip"
                                            type="text"
                                            required
                                            placeholder="Ex: 75001"
                                            value={manualZip}
                                            onChange={(e) => setManualZip(e.target.value)}
                                            className="w-full rounded-lg border border-mp-border-hover bg-mp-surface px-4 py-2.5 text-sm text-mp-text-heading focus:border-mp-accent focus:outline-hidden"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="mondial-relay-manual-city"
                                            className="mb-1 block text-xs tracking-wider text-mp-text-muted uppercase"
                                        >
                                            Ville *
                                        </label>
                                        <input
                                            id="mondial-relay-manual-city"
                                            type="text"
                                            required
                                            placeholder="Ex: Paris"
                                            value={manualCity}
                                            onChange={(e) => setManualCity(e.target.value)}
                                            className="w-full rounded-lg border border-mp-border-hover bg-mp-surface px-4 py-2.5 text-sm text-mp-text-heading focus:border-mp-accent focus:outline-hidden"
                                        />
                                    </div>
                                </div>
                                <div className="flex justify-end gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={onClose}
                                        className="rounded-full border border-mp-border-light px-5 py-2.5 text-xs tracking-wider text-mp-text-muted uppercase hover:text-mp-text-heading"
                                    >
                                        Annuler
                                    </button>
                                    <button type="submit" className="btn-primary px-6 py-2.5">
                                        Valider ce point relais
                                    </button>
                                </div>
                            </form>
                        </div>
                    ) : (
                        <div className="flex min-h-0 flex-1 flex-col">
                            {/* Conteneur cible pour le widget officiel Mondial Relay */}
                            <div
                                id="Zone_Widget"
                                ref={widgetContainerRef}
                                className="h-full min-h-[400px] w-full flex-1 text-black [&_.MR-Widget]:m-0 [&_.MR-Widget]:h-full [&_.MR-Widget]:w-full [&_.MRW-RList]:max-h-none"
                            >
                                {!isWidgetLoaded && (
                                    <div className="space-y-3 flex flex-col items-center justify-center py-20 text-mp-text-muted">
                                        <div className="h-8 w-8 animate-spin rounded-full border-2 border-mp-accent border-t-transparent" />
                                        <p className="text-xs">Chargement de la carte des points relais...</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Pied de modale informatif */}
                <div className="flex shrink-0 items-center justify-between border-t border-mp-border-hover bg-mp-ui-black/60 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs text-mp-text-muted md:px-6">
                    <span>Réseau officiel Mondial Relay France</span>
                    <button
                        type="button"
                        onClick={() => setLoadError(!loadError)}
                        className="text-[11px] text-mp-accent hover:underline"
                    >
                        {loadError ? 'Réessayer la carte' : 'Saisir manuellement'}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
};
