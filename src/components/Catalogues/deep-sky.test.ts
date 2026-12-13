/**
 * Tests des briques partagées par les listes du ciel profond (verdict, visibilité, recherche).
 */
import { describe, expect, it } from 'vitest';
import {
    deepSkyPhotoLimitMagnitude,
    evaluateDeepSkyFeasibility,
    matchesDeepSkyQuery,
    matchesDeepSkyVisibility,
} from './deep-sky';

describe('evaluateDeepSkyFeasibility', () => {
    it('classe selon la hauteur puis la magnitude', () => {
        expect(evaluateDeepSkyFeasibility(10, 5, 14).status).toBe('inobservable');
        expect(evaluateDeepSkyFeasibility(50, 5, 14, true).status).toBe('inobservable');
        expect(evaluateDeepSkyFeasibility(50, 15, 14).status).toBe('hors_portee');
        expect(evaluateDeepSkyFeasibility(25, 5, 14).status).toBe('delicat');
        expect(evaluateDeepSkyFeasibility(50, 13, 14).status).toBe('delicat');
        expect(evaluateDeepSkyFeasibility(50, undefined, 14).status).toBe('gerable');
    });
});

describe('matchesDeepSkyVisibility', () => {
    it('applique les seuils 60°, 30° et 15°', () => {
        expect(matchesDeepSkyVisibility(65, 'parfaite')).toBe(true);
        expect(matchesDeepSkyVisibility(45, 'parfaite')).toBe(false);
        expect(matchesDeepSkyVisibility(20, 'basse')).toBe(true);
        expect(matchesDeepSkyVisibility(10, 'basse')).toBe(false);
        expect(matchesDeepSkyVisibility(10, 'invisible')).toBe(true);
        expect(matchesDeepSkyVisibility(10, 'all')).toBe(true);
    });
});

describe('matchesDeepSkyQuery', () => {
    const m42 = { id: 'M 42', label: 'M 42', commonName: "Nébuleuse d'Orion", type: 'nebula', constellation: 'Ori' };

    it('cherche sans accents dans le nom et le texte supplémentaire', () => {
        expect(matchesDeepSkyQuery(m42, 'nebuleuse', 'all')).toBe(true);
        expect(matchesDeepSkyQuery(m42, 'trapeze', 'all', 'Trapèze')).toBe(true);
        expect(matchesDeepSkyQuery(m42, 'andromede', 'all')).toBe(false);
    });

    it('filtre par catégorie', () => {
        expect(matchesDeepSkyQuery(m42, '', 'Galaxie')).toBe(false);
    });
});

describe('deepSkyPhotoLimitMagnitude', () => {
    it('reste entre 10 et 24, même sans réglages', () => {
        const limit = deepSkyPhotoLimitMagnitude(undefined);
        expect(limit).toBeGreaterThanOrEqual(10);
        expect(limit).toBeLessThanOrEqual(24);
    });
});
