import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyAdminDataChanged } from '@/lib/admin/activity-log';
import { useAutoRefresh } from './useAutoRefresh';

function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
}

describe('useAutoRefresh', () => {
    afterEach(() => {
        vi.useRealTimers();
        setVisibility('visible');
    });

    it('recharge à la fin d’un traitement', () => {
        const reload = vi.fn();
        renderHook(() => useAutoRefresh(reload));
        notifyAdminDataChanged();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('recharge au retour sur l’onglet, au plus une fois par intervalle', () => {
        vi.useFakeTimers();
        const reload = vi.fn();
        renderHook(() => useAutoRefresh(reload, { minIntervalMs: 1000 }));
        setVisibility('visible');
        expect(reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1500);
        setVisibility('hidden');
        setVisibility('visible');
        expect(reload).toHaveBeenCalledTimes(1);
        setVisibility('visible');
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('ne recharge pas quand il est désactivé (formulaire en cours d’édition)', () => {
        const reload = vi.fn();
        renderHook(() => useAutoRefresh(reload, { enabled: false }));
        notifyAdminDataChanged();
        expect(reload).not.toHaveBeenCalled();
    });
});
