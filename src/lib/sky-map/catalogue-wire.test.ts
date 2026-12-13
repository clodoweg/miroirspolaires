import { describe, it, expect } from 'vitest';
import { catalogueEntryToPhoto } from './catalogue-to-photo';
import { fromCatalogueWire, toCatalogueWire } from './catalogue-wire';

describe('catalogue-wire', () => {
    it('reconstruit exactement le Photo produit par catalogueEntryToPhoto', () => {
        const photo = catalogueEntryToPhoto({
            id: 'NGC 7000',
            label: 'NGC 7000',
            commonName: 'Nébuleuse North America',
            ra: 314.75,
            dec: 44.33,
            type: 'HII',
            constellation: 'Cyg',
            mag: 4,
        });
        photo.catalogue = ['NGC', 'Caldwell'];
        const wire = toCatalogueWire(photo);

        expect(wire).not.toHaveProperty('telescope');
        expect(wire).not.toHaveProperty('href');
        expect(JSON.parse(JSON.stringify(fromCatalogueWire(wire)))).toEqual(JSON.parse(JSON.stringify(photo)));
    });
});
