import { describe, expect, it } from 'vitest';
import { getVisitorPostCode, validatePickupRequestInput, validateWithdrawalInput } from './checkout-validation';

const VALID = { name: 'Camille', email: 'Camille@Example.org', message: 'Possible à Lyon ?' };

describe('validatePickupRequestInput', () => {
    it('nettoie une demande valide et met l’e-mail en minuscules', () => {
        expect(validatePickupRequestInput({ ...VALID, name: '  Camille\n' })).toEqual({
            name: 'Camille',
            email: 'camille@example.org',
            message: 'Possible à Lyon ?',
        });
    });

    it('ignore un champ lieu envoyé par un ancien formulaire', () => {
        expect(validatePickupRequestInput({ ...VALID, place: 'Lyon' })).not.toHaveProperty('place');
    });

    it.each([
        ['corps absent', null],
        ['nom manquant', { ...VALID, name: '' }],
        ['e-mail invalide', { ...VALID, email: 'pas un mail' }],
        ['e-mail sans domaine', { ...VALID, email: 'a@b' }],
        ['message absent', { ...VALID, message: undefined }],
        ['message vide', { ...VALID, message: '   ' }],
        ['message trop long', { ...VALID, message: 'x'.repeat(1001) }],
        ['message non textuel', { ...VALID, message: 42 }],
    ])('refuse : %s', (_label, raw) => {
        expect(validatePickupRequestInput(raw)).toBeNull();
    });
});

describe('validateWithdrawalInput', () => {
    const NOW = new Date('2026-12-07T10:00:00Z');
    const WITHDRAWAL = { name: ' Camille ', email: 'Camille@Example.org', orderDate: '2026-12-01', reason: '' };

    it('nettoie une demande valide, date et motif facultatifs', () => {
        expect(validateWithdrawalInput(WITHDRAWAL, NOW)).toEqual({
            name: 'Camille',
            email: 'camille@example.org',
            orderDate: '2026-12-01',
            reason: '',
        });
        expect(validateWithdrawalInput({ name: 'Camille', email: 'c@example.org' }, NOW)).toEqual({
            name: 'Camille',
            email: 'c@example.org',
            orderDate: null,
            reason: '',
        });
        expect(validateWithdrawalInput({ ...WITHDRAWAL, reason: ' Cadeau en double\n' }, NOW)?.reason).toBe(
            'Cadeau en double',
        );
    });

    it('refuse un nom ou un e-mail manquant', () => {
        expect(validateWithdrawalInput({ ...WITHDRAWAL, name: '  ' }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, email: 'pas-une-adresse' }, NOW)).toBeNull();
        expect(validateWithdrawalInput(null, NOW)).toBeNull();
        expect(validateWithdrawalInput('texte', NOW)).toBeNull();
    });

    it('refuse une date invalide, impossible ou future', () => {
        expect(validateWithdrawalInput({ ...WITHDRAWAL, orderDate: '01/12/2026' }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, orderDate: '2026-02-31' }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, orderDate: '2026-12-10' }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, orderDate: 20261201 }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, orderDate: '2026-12-08' }, NOW)?.orderDate).toBe('2026-12-08');
    });

    it('refuse un motif trop long plutôt que de le couper', () => {
        expect(validateWithdrawalInput({ ...WITHDRAWAL, reason: 'x'.repeat(1001) }, NOW)).toBeNull();
        expect(validateWithdrawalInput({ ...WITHDRAWAL, reason: 'x'.repeat(1000) }, NOW)?.reason).toHaveLength(1000);
    });
});

describe('getVisitorPostCode', () => {
    const headersOf = (country: string | null, postCode: string | null) => {
        const headers = new Headers();
        if (country) headers.set('x-vercel-ip-country', country);
        if (postCode) headers.set('x-vercel-ip-postal-code', postCode);
        return headers;
    };

    it('renvoie le code postal français déduit de l’IP', () => {
        expect(getVisitorPostCode(headersOf('FR', '69003'))).toBe('69003');
    });

    it('remplace le code générique de Paris, Lyon ou Marseille par celui du 1er arrondissement', () => {
        expect(getVisitorPostCode(headersOf('FR', '75000'))).toBe('75001');
        expect(getVisitorPostCode(headersOf('FR', '69000'))).toBe('69001');
        expect(getVisitorPostCode(headersOf('FR', '13000'))).toBe('13001');
    });

    it('ignore un visiteur hors de France, un code invalide ou un en-tête absent', () => {
        expect(getVisitorPostCode(headersOf('BE', '1000'))).toBeNull();
        expect(getVisitorPostCode(headersOf('FR', '75<x>'))).toBeNull();
        expect(getVisitorPostCode(headersOf(null, null))).toBeNull();
    });
});
