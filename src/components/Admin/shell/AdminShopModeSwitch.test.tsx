import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { saveAdminShopModeChoice } = vi.hoisted(() => ({ saveAdminShopModeChoice: vi.fn() }));
vi.mock('@/lib/admin/shop-mode-preference', () => ({ saveAdminShopModeChoice }));

import AdminShopModeSwitch from './AdminShopModeSwitch';

describe('AdminShopModeSwitch', () => {
    const reload = vi.fn();

    beforeEach(() => {
        vi.stubGlobal('location', { ...window.location, reload, protocol: 'https:' });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('signale le mode affiché autrement que par la couleur', () => {
        render(<AdminShopModeSwitch mode="live" deploymentMode="test" />);
        expect(screen.getByRole('group', { name: 'Données de la boutique' })).toHaveAttribute(
            'title',
            expect.stringContaining('Clé Stripe de ce déploiement : test'),
        );
        expect(screen.getByRole('button', { name: 'Réel' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Test' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('enregistre le nouveau choix puis recharge la page', () => {
        render(<AdminShopModeSwitch mode="live" deploymentMode="test" />);
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        expect(saveAdminShopModeChoice).toHaveBeenCalledWith('test');
        expect(reload).toHaveBeenCalledOnce();
    });

    it('ne fait rien sur le mode déjà affiché', () => {
        render(<AdminShopModeSwitch mode="test" deploymentMode="test" />);
        fireEvent.click(screen.getByRole('button', { name: 'Test' }));
        expect(saveAdminShopModeChoice).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
    });
});
