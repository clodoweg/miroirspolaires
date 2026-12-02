/**
 * Tests de l'analyse des fiches techniques des astrophotos (choix de la page Wikipédia, lecture des nombres).
 */
import { describe, expect, it } from 'vitest';
import {
    candidatePageTitles,
    extractCatalogueIdentifiers,
    isDisambiguationText,
    normalizeIdentifier,
    pageMatchesPhoto,
    parseDistance,
    parseLocalizedNumber,
    parseMagnitude,
    wikipediaUrl,
} from './astro-details-parse.mjs';

describe('normalizeIdentifier', () => {
    it("rend comparables les écritures d'un même objet", () => {
        expect(normalizeIdentifier('Sh2-274')).toBe('sh2274');
        expect(normalizeIdentifier('SH 2-274')).toBe('sh2274');
        expect(normalizeIdentifier('Sharpless 2-274')).toBe('sh2274');
        expect(normalizeIdentifier('Messier 42')).toBe('m42');
        expect(normalizeIdentifier('Barnard 150')).toBe('b150');
    });
});

describe('extractCatalogueIdentifiers', () => {
    it('sépare les identifiants du titre et ceux du champ', () => {
        expect(extractCatalogueIdentifiers('ARP 271', 'NGC 5426, NGC 5427')).toEqual({
            fromTitle: ['arp271'],
            fromField: ['ngc5426', 'ngc5427'],
        });
    });

    it('ne voit aucun identifiant dans un titre en langage courant', () => {
        expect(extractCatalogueIdentifiers('Le récif cosmique', '').fromTitle).toEqual([]);
    });
});

describe('pageMatchesPhoto', () => {
    it('refuse une page qui décrit un autre objet du catalogue', () => {
        const photo = { title: 'Nébuleuse RCW 75', objectsInField: '' };
        expect(pageMatchesPhoto(photo, 'NGC 5112', 'NGC 5112 est une galaxie spirale barrée.')).toBe(false);
    });

    it('refuse IC 443 pour la nébuleuse de la Méduse Sh2-274', () => {
        const photo = { title: 'Nébuleuse de la Méduse (SH2-274)', objectsInField: 'SH2-274' };
        expect(pageMatchesPhoto(photo, 'IC 443', 'IC 443, la nébuleuse de la Méduse, est un rémanent.')).toBe(false);
    });

    it("accepte une page qui cite l'objet sous un autre nom de catalogue écrit autrement", () => {
        const photo = { title: 'Nébuleuse de la tulipe (SH2-101)', objectsInField: 'SH2-101' };
        expect(pageMatchesPhoto(photo, 'Nébuleuse de la Tulipe', 'Sharpless 101 (Sh 2-101) est une région HII.')).toBe(
            true,
        );
    });

    it("se rabat sur les objets du champ quand le titre n'a pas d'identifiant", () => {
        const photo = { title: 'La nébuleuse de la patte de chat', objectsInField: 'NGC 6334' };
        expect(pageMatchesPhoto(photo, 'NGC 6334', 'NGC 6334 est une nébuleuse.')).toBe(true);
        expect(pageMatchesPhoto(photo, 'NGC 6357', 'NGC 6357 est une nébuleuse.')).toBe(false);
    });

    it('accepte toute page quand la photo ne cite aucun identifiant', () => {
        expect(pageMatchesPhoto({ title: 'Le récif cosmique' }, 'Le récif cosmique', 'Texte.')).toBe(true);
    });
});

describe('isDisambiguationText', () => {
    it("reconnaît les pages d'homonymie françaises et anglaises", () => {
        expect(isDisambiguationText('Plusieurs objets célestes sont appelés nébuleuse de la Méduse :')).toBe(true);
        expect(isDisambiguationText('Cette page d’homonymie répertorie…')).toBe(true);
        expect(isDisambiguationText('Medusa may refer to:')).toBe(true);
        expect(isDisambiguationText('Abell 31 est une nébuleuse planétaire.')).toBe(false);
    });
});

describe('candidatePageTitles', () => {
    it('essaie le titre, le titre sans mot générique puis les identifiants', () => {
        expect(candidatePageTitles('Nébuleuse RCW 75')).toEqual(['Nébuleuse RCW 75', 'RCW 75']);
        expect(candidatePageTitles('Nébuleuse de la Méduse (SH2-274)', 'SH2-274')).toEqual([
            'Nébuleuse de la Méduse',
            'SH2-274',
        ]);
    });

    it('ajoute la forme « Messier » des objets M', () => {
        expect(candidatePageTitles('Galaxie du sombrero (M104)')).toEqual([
            'Galaxie du sombrero',
            'Messier 104',
            'M104',
        ]);
    });
});

describe('wikipediaUrl', () => {
    it('encode le titre avec des soulignés', () => {
        expect(wikipediaUrl('nébuleuse de la Tulipe')).toBe(
            'https://fr.wikipedia.org/wiki/N%C3%A9buleuse_de_la_Tulipe',
        );
        expect(wikipediaUrl('Arp 271', 'en')).toBe('https://en.wikipedia.org/wiki/Arp_271');
    });
});

describe('parseLocalizedNumber', () => {
    it('distingue séparateur de milliers et virgule décimale', () => {
        expect(parseLocalizedNumber('20,900')).toBe(20900);
        expect(parseLocalizedNumber('6 400')).toBe(6400);
        expect(parseLocalizedNumber('6 400')).toBe(6400);
        expect(parseLocalizedNumber('42,1')).toBe(42.1);
        expect(parseLocalizedNumber('1.5')).toBe(1.5);
        expect(parseLocalizedNumber('1 234,5')).toBe(1234.5);
        expect(parseLocalizedNumber('abc')).toBeNull();
    });
});

describe('parseDistance', () => {
    it('lit les unités anglaises des infobox', () => {
        expect(parseDistance('130 Mly (40 Mpc)')).toBe(130_000_000);
        expect(parseDistance('20,900 ly')).toBe(20_900);
        expect(parseDistance('6,000 light-years')).toBe(6_000);
        expect(parseDistance('1.3 kly')).toBe(1_300);
        expect(parseDistance('5,000 ± 500 ly[1]')).toBe(5_000);
    });

    it('convertit les parsecs', () => {
        expect(Math.round(parseDistance('6 400 pc (∼20 900 al)'))).toBe(20_874);
        expect(Math.round(parseDistance('40 Mpc'))).toBe(130_464_000);
        expect(Math.round(parseDistance('2000 parsecs'))).toBe(6_523);
    });

    it('lit les écritures françaises', () => {
        expect(parseDistance('environ 1 350 années-lumière')).toBe(1_350);
        expect(parseDistance("s'étend sur 41 a.l.")).toBe(41);
        expect(parseDistance("à 130 millions d'années-lumière")).toBe(130_000_000);
        expect(parseDistance("près de 5 milliards d'années-lumière")).toBe(5_000_000_000);
    });

    it('renvoie null sans unité reconnue', () => {
        expect(parseDistance('environ 6 400')).toBeNull();
        expect(parseDistance(null)).toBeNull();
    });
});

describe('parseMagnitude', () => {
    it("lit la première valeur et rejette l'absurde", () => {
        expect(parseMagnitude('+11,4 (V)[2]')).toBe(11.4);
        expect(parseMagnitude('−1.46')).toBe(-1.46);
        expect(parseMagnitude('—')).toBeNull();
    });
});
