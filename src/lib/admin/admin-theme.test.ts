import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_THEME_STORAGE_KEY, toggleAdminTheme } from './admin-theme';

afterEach(() => {
    document.documentElement.classList.remove('dark');
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('toggleAdminTheme', () => {
    it('bascule la classe dark et mémorise le choix sous la clé de l’admin, sans toucher à celle du site', () => {
        localStorage.setItem('theme', 'light');
        document.documentElement.classList.add('dark');

        expect(toggleAdminTheme()).toBe('light');
        expect(document.documentElement.classList.contains('dark')).toBe(false);
        expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('light');

        expect(toggleAdminTheme()).toBe('dark');
        expect(localStorage.getItem(ADMIN_THEME_STORAGE_KEY)).toBe('dark');
        expect(localStorage.getItem('theme')).toBe('light');
    });

    it('prévient les graphiques par l’événement theme-change', () => {
        const listener = vi.fn();
        window.addEventListener('theme-change', listener);
        toggleAdminTheme();
        window.removeEventListener('theme-change', listener);
        expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ theme: 'dark' });
    });

    it('applique le thème même si localStorage est inaccessible', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('quota');
        });
        expect(toggleAdminTheme()).toBe('dark');
        expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
});
