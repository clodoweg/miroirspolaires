/**
 * Format compact des objets de catalogue envoyés à la carte du ciel (`/carte-du-ciel/catalogue.json`).
 *
 * POURQUOI : `catalogueEntryToPhoto()` remplit les 30 champs d'une astrophoto, la plupart vides pour un
 * objet de catalogue. Dans les props de l'îlot, ces 5 000 objets pesaient 8,5 Mo de HTML. On n'envoie que les
 * champs non vides et non déductibles, puis le navigateur reconstruit le `Photo` complet.
 * Module sans dépendance serveur : importé par l'îlot `StellariumMapContainer`.
 */

import type { Photo } from '@/lib/photos';

/** Valeurs que `catalogueEntryToPhoto()` donne à tous les objets de catalogue. */
const CATALOGUE_PHOTO_DEFAULTS = {
    observatories: [],
    locations: '',
    telescope: '',
    camera: '',
    mount: '',
    integrationTime: '',
    integrationSeconds: 0,
    uploaded: '',
    year: 0,
    objectsInField: [],
    astrobinUrl: '',
    acquisitionDetails: [],
    filters: [],
    filterString: '',
    imagePath: '',
    version: 'catalogue',
} satisfies Partial<Photo>;

/** Champs recalculés par `fromCatalogueWire()` à partir de `slug`, `raVal` et `decVal`. */
const DERIVED_KEYS = ['ra', 'dec', 'href'] as const;

export type CatalogueWireEntry = Partial<Photo> & Pick<Photo, 'id' | 'slug' | 'title'>;

/**
 * Retire d'un objet de catalogue les champs par défaut et ceux qui se déduisent des autres.
 *
 * @param photo - Objet produit par `catalogueEntryToPhoto()`.
 * @returns L'objet allégé, à sérialiser.
 */
export function toCatalogueWire(photo: Photo): CatalogueWireEntry {
    const entry: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(photo)) {
        if (value === undefined || (DERIVED_KEYS as readonly string[]).includes(key)) continue;
        const fallback = CATALOGUE_PHOTO_DEFAULTS[key as keyof typeof CATALOGUE_PHOTO_DEFAULTS];
        if (fallback !== undefined && JSON.stringify(value) === JSON.stringify(fallback)) continue;
        entry[key] = value;
    }
    return entry as CatalogueWireEntry;
}

/**
 * Reconstruit le `Photo` complet d'un objet reçu au format compact.
 *
 * @param entry - Objet allégé par `toCatalogueWire()`.
 * @returns Le même objet que `catalogueEntryToPhoto()` avait produit.
 */
export function fromCatalogueWire(entry: CatalogueWireEntry): Photo {
    return {
        ...CATALOGUE_PHOTO_DEFAULTS,
        type: '',
        constellation: '',
        description: '',
        ra: String(entry.raVal),
        dec: String(entry.decVal),
        href: `/objets?q=${encodeURIComponent(entry.slug)}`,
        ...entry,
    };
}
