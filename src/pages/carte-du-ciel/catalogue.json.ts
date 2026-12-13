/**
 * Objets de catalogue de la carte du ciel, au format compact de `catalogue-wire.ts`.
 *
 * Prérendu au build (fichier statique) et chargé par l'îlot `StellariumMapContainer` après hydratation,
 * au lieu d'être sérialisé dans les props de la page (8,5 Mo de HTML).
 */

import type { APIRoute } from 'astro';
import { fetchAllCataloguesAsPhotos } from '@/lib/sky-map/all-catalogues';
import { toCatalogueWire } from '@/lib/sky-map/catalogue-wire';

export const GET: APIRoute = async () => {
    const { photos } = await fetchAllCataloguesAsPhotos();
    return new Response(JSON.stringify(photos.map(toCatalogueWire)), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
};
