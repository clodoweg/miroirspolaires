import { beforeEach, describe, expect, it } from 'vitest';
import { UMAMI_OPT_OUT_KEY, initAnalyticsOptOut, isAnalyticsOptedOut, setAnalyticsOptOut } from './analytics-opt-out';

function renderOptOut(): HTMLElement {
    document.body.innerHTML = `
        <div data-analytics-opt-out>
            <p data-analytics-opt-out-status>JS requis</p>
            <button type="button" hidden data-analytics-opt-out-toggle></button>
        </div>`;
    return document.querySelector<HTMLElement>('[data-analytics-opt-out]')!;
}

const failingStorage = {
    getItem: () => {
        throw new Error('bloqué');
    },
    setItem: () => {
        throw new Error('bloqué');
    },
    removeItem: () => {
        throw new Error('bloqué');
    },
};

describe('analytics-opt-out', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('utilise la clé lue par le script Umami', () => {
        expect(UMAMI_OPT_OUT_KEY).toBe('umami.disabled');
    });

    it('enregistre puis retire le refus', () => {
        expect(isAnalyticsOptedOut(window.localStorage)).toBe(false);
        expect(setAnalyticsOptOut(window.localStorage, true)).toBe(true);
        expect(window.localStorage.getItem('umami.disabled')).toBe('1');
        expect(isAnalyticsOptedOut(window.localStorage)).toBe(true);
        setAnalyticsOptOut(window.localStorage, false);
        expect(isAnalyticsOptedOut(window.localStorage)).toBe(false);
    });

    it('signale un stockage indisponible sans lever d’erreur', () => {
        expect(isAnalyticsOptedOut(failingStorage)).toBe(false);
        expect(setAnalyticsOptOut(failingStorage, true)).toBe(false);
    });

    it('affiche l’état et bascule au clic', () => {
        const root = renderOptOut();
        initAnalyticsOptOut(root);
        const button = root.querySelector('button')!;
        const status = root.querySelector('p')!;
        expect(button.hidden).toBe(false);
        expect(status.textContent).toContain('comptées de façon anonyme');
        expect(button.textContent).toBe('Refuser la mesure d’audience');

        button.click();
        expect(window.localStorage.getItem('umami.disabled')).toBe('1');
        expect(status.textContent).toContain('ne sont pas mesurées');
        expect(button.textContent).toBe('Accepter la mesure d’audience');
    });

    it('ne branche pas deux fois le même bloc', () => {
        const root = renderOptOut();
        initAnalyticsOptOut(root);
        initAnalyticsOptOut(root);
        root.querySelector('button')!.click();
        expect(isAnalyticsOptedOut(window.localStorage)).toBe(true);
    });
});
