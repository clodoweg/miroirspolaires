import { afterEach, describe, expect, it } from 'vitest';
import { preloadRelayPicker } from './MondialRelayModal';

describe('preloadRelayPicker', () => {
    afterEach(() => {
        document.head.querySelectorAll('script').forEach((script) => script.remove());
    });

    it('ne charge jQuery qu’une fois malgré plusieurs survols ou touchers du bouton', () => {
        preloadRelayPicker();
        preloadRelayPicker();
        const jqueryScripts = document.head.querySelectorAll('script[src*="jquery.min.js"]');
        expect(jqueryScripts).toHaveLength(1);
    });
});
