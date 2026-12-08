/**
 * Tests des composants et hooks partagés par les éditeurs de contenu.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import Field from './Field';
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
