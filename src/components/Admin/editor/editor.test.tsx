/**
 * Tests des composants et hooks partagés par les éditeurs de contenu.
 */
import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import EditorSidebar from './EditorSidebar';
import Field from './Field';
import { useSidebarCollapsed } from './useSidebarCollapsed';
import { withAdminProviders } from './withAdminProviders';
import { useToast } from '../Toast';
import { useConfirm } from '../ConfirmDialog';

describe('Field', () => {
    it('associe le libellé, l’indice et le contrôle', () => {
        render(
            <Field label="Titre" hint="obligatoire" className="md:col-span-6">
                <input />
            </Field>,
        );
        expect(screen.getByLabelText(/Titre/)).toBeInstanceOf(HTMLInputElement);
        expect(screen.getByText('obligatoire')).toBeInTheDocument();
        expect(screen.getByText('Titre').closest('label')).toHaveClass('md:col-span-6');
    });
});

describe('EditorSidebar', () => {
    it('applique les classes repliée ou dépliée', () => {
        const { container, rerender } = render(<EditorSidebar collapsed={false}>liste</EditorSidebar>);
        expect(container.querySelector('aside')).toHaveClass('lg:w-[300px]');
        rerender(<EditorSidebar collapsed>liste</EditorSidebar>);
        expect(container.querySelector('aside')).toHaveClass('opacity-0', 'lg:w-0');
    });
});

describe('withAdminProviders', () => {
    it('rend le composant sous les providers toast et confirmation', () => {
        function Inner() {
            useToast();
            useConfirm();
            return <p>contenu</p>;
        }
        const Wrapped = withAdminProviders(Inner, 'Essai');
        expect(Wrapped.displayName).toBe('Essai');
        render(<Wrapped />);
        expect(screen.getByText('contenu')).toBeInTheDocument();
    });
});

describe('useSidebarCollapsed', () => {
    beforeEach(() => localStorage.clear());

    it('lit et persiste l’état replié', () => {
        localStorage.setItem('admin_sidebar_collapsed', 'true');
        const { result } = renderHook(() => useSidebarCollapsed());
        expect(result.current[0]).toBe(true);
        act(() => result.current[1](false));
        expect(result.current[0]).toBe(false);
        expect(localStorage.getItem('admin_sidebar_collapsed')).toBe('false');
    });
});
