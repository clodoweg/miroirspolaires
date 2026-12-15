/**
 * Validation des entrées de la création de session Stripe Checkout
 *
 * Responsabilité : vérifier et nettoyer côté serveur ce que le client envoie à
 * `src/pages/api/shop/create-checkout-session.ts` (quantité, point relais) avant que ces
 * valeurs n'entrent dans la session et les métadonnées Stripe.
 */

export const MAX_QUANTITY = 10;

/** Point relais tel que validé côté serveur avant d'entrer dans les métadonnées Stripe. */
export interface ValidatedRelayPoint {
    id: string;
    name: string;
    address: string;
    zipCode: string;
    city: string;
    country: string;
}

// POURQUOI : les métadonnées Stripe sont limitées à 500 caractères par valeur ; on borne bien
// en dessous et on refuse tout ce qui n'est pas une chaîne pour qu'un client ne puisse ni faire
// échouer l'appel Stripe ni y glisser autre chose qu'une adresse.
const RELAY_FIELD_LIMITS = { id: 40, name: 100, address: 200, city: 100 } as const;
const ZIP_CODE_PATTERN = /^[A-Za-z0-9 -]{2,10}$/;
const COUNTRY_PATTERN = /^[A-Z]{2}$/;

function cleanString(value: unknown, maxLength: number): string | null {
    if (typeof value !== 'string') return null;
    // POURQUOI : les caractères de contrôle (retours ligne, NUL…) n'ont rien à faire dans une adresse.
    const cleaned = Array.from(value, (character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127 ? ' ' : character;
    })
        .join('')
        .trim();
    if (cleaned.length === 0 || cleaned.length > maxLength) return null;
    return cleaned;
}

/**
 * Valide le point relais envoyé par le client (widget Mondial Relay ou saisie manuelle).
 *
 * @param raw - Valeur brute du corps JSON.
 * @returns Le point relais nettoyé, ou `null` s'il est absent, incomplet ou mal typé.
 */
export function validateRelayPoint(raw: unknown): ValidatedRelayPoint | null {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Record<string, unknown>;
    const name = cleanString(candidate.name, RELAY_FIELD_LIMITS.name);
    const address = cleanString(candidate.address, RELAY_FIELD_LIMITS.address);
    const city = cleanString(candidate.city, RELAY_FIELD_LIMITS.city);
    const zipCode =
        typeof candidate.zipCode === 'string' || typeof candidate.zipCode === 'number'
            ? String(candidate.zipCode).trim()
            : '';
    if (!name || !address || !city || !ZIP_CODE_PATTERN.test(zipCode)) return null;

    // POURQUOI : le widget Mondial Relay peut renvoyer l'identifiant sous forme numérique.
    const rawId = typeof candidate.id === 'number' ? String(candidate.id) : candidate.id;
    const id = rawId == null || rawId === '' ? 'N/A' : cleanString(rawId, RELAY_FIELD_LIMITS.id);
    if (!id) return null;
    const country = candidate.country == null ? 'FR' : String(candidate.country).trim().toUpperCase();
    if (!COUNTRY_PATTERN.test(country)) return null;

    return { id, name, address, zipCode, city, country };
}

/**
 * Lit la quantité demandée : un entier entre 1 et MAX_QUANTITY.
 *
 * @param raw - Valeur brute du corps JSON (absente = 1).
 * @returns La quantité, ou `null` si elle n'est pas un entier dans les bornes.
 */
export function parseQuantity(raw: unknown): number | null {
    if (raw == null) return 1;
    const quantity = Number(raw);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null;
    return quantity;
}

/** Demande de remise en main propre telle que validée côté serveur. */
export interface ValidatedPickupRequestInput {
    name: string;
    /** E-mail en minuscules : la clé de la limite de débit et l'adresse imposée dans Stripe Checkout. */
    email: string;
    /** Message obligatoire : c'est là que l'acheteur présente sa demande (lieu, disponibilités…). */
    message: string;
}

const PICKUP_FIELD_LIMITS = { name: 100, email: 254, message: 1000 } as const;
// POURQUOI un motif simple : la vraie vérification est la réception du code ; on écarte seulement les
// saisies qui ne peuvent pas être une adresse (espaces, absence de domaine).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Valide le formulaire de demande de remise en main propre.
 *
 * @param raw - Corps JSON brut.
 * @returns Les champs nettoyés, ou `null` si le nom, l'e-mail ou le message manque ou est invalide.
 */
export function validatePickupRequestInput(raw: unknown): ValidatedPickupRequestInput | null {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Record<string, unknown>;
    const name = cleanString(candidate.name, PICKUP_FIELD_LIMITS.name);
    const email = cleanString(candidate.email, PICKUP_FIELD_LIMITS.email)?.toLowerCase() ?? null;
    const message = cleanString(candidate.message, PICKUP_FIELD_LIMITS.message);
    if (!name || !email || !message || !EMAIL_PATTERN.test(email)) return null;
    return { name, email, message };
}

export interface ValidatedWithdrawalInput {
    name: string;
    /** E-mail en minuscules : sert à retrouver la commande et à envoyer l'accusé de réception. */
    email: string;
    /** Date approximative de la commande (`AAAA-MM-JJ`), ou `null` si l'acheteur ne l'a pas indiquée. */
    orderDate: string | null;
    /** Motif facultatif (la rétractation n'a pas à être motivée). */
    reason: string;
}

const WITHDRAWAL_FIELD_LIMITS = { name: 100, email: 254, reason: 1000 } as const;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseOrderDate(raw: unknown, now: Date): string | null | undefined {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string') return undefined;
    const match = ISO_DATE_PATTERN.exec(raw.trim());
    if (!match) return undefined;
    const date = new Date(`${match[0]}T12:00:00Z`);
    // POURQUOI la vérification aller-retour : `new Date('2026-02-31')` passe sans erreur au 3 mars.
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== match[0]) return undefined;
    // POURQUOI une marge d'un jour : l'acheteur saisit sa date locale, le serveur compte en UTC.
    const latestAllowed = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (match[0] > latestAllowed) return undefined;
    return match[0];
}

/**
 * Valide le formulaire de rétractation (`/boutique/retractation`).
 *
 * @param raw - Corps JSON brut.
 * @param now - Instant de la demande (une date de commande future est refusée).
 * @returns Les champs nettoyés, ou `null` si le nom ou l'e-mail manque, si la date est invalide ou le motif trop long.
 */
export function validateWithdrawalInput(raw: unknown, now: Date = new Date()): ValidatedWithdrawalInput | null {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Record<string, unknown>;
    const name = cleanString(candidate.name, WITHDRAWAL_FIELD_LIMITS.name);
    const email = cleanString(candidate.email, WITHDRAWAL_FIELD_LIMITS.email)?.toLowerCase() ?? null;
    const orderDate = parseOrderDate(candidate.orderDate, now);
    if (!name || !email || !EMAIL_PATTERN.test(email) || orderDate === undefined) return null;
    const hasReason = typeof candidate.reason === 'string' && candidate.reason.trim() !== '';
    const reason = hasReason ? cleanString(candidate.reason, WITHDRAWAL_FIELD_LIMITS.reason) : '';
    // POURQUOI un refus plutôt qu'une coupe : l'acheteur doit savoir que son motif n'a pas été transmis en entier.
    if (reason === null) return null;
    return { name, email, orderDate, reason };
}

const GENERIC_CITY_POST_CODES: Record<string, string> = { '75000': '75001', '69000': '69001', '13000': '13001' };

/**
 * Code postal approximatif du visiteur, déduit de son adresse IP par Vercel, pour centrer d'office
 * le choix du point relais sans demander l'autorisation de géolocalisation du navigateur.
 *
 * @param headers En-têtes de la requête (Vercel ajoute `x-vercel-ip-country` et `x-vercel-ip-postal-code`).
 * @returns Un code postal français à 5 chiffres, ou `null` hors de France, en local ou si l'en-tête manque.
 */
export function getVisitorPostCode(headers: Headers): string | null {
    // POURQUOI : le widget cherche en France (`Country: 'FR'`) ; un code étranger ne donnerait aucun résultat.
    if (headers.get('x-vercel-ip-country') !== 'FR') return null;
    const postCode = headers.get('x-vercel-ip-postal-code')?.trim() ?? '';
    if (!/^\d{5}$/.test(postCode)) return null;
    // POURQUOI : pour Paris, Lyon et Marseille, la géolocalisation IP renvoie un code de ville générique
    // (75000, 69000, 13000) qui n'existe pas : Mondial Relay ne trouve alors aucun point relais.
    return GENERIC_CITY_POST_CODES[postCode] ?? postCode;
}
