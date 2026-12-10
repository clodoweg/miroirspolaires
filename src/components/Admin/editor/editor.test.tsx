/**
 * Tests des composants et hooks partagés par les éditeurs de contenu.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import EditorHeader from './EditorHeader';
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

describe('EditorHeader', () => {
    it('range les actions rares dans le menu « … », à part de l’aperçu', () => {
        const onDelete = vi.fn();
        render(
            <EditorHeader
                title="Sermilik"
                subtitle="2026/sermilik.md"
                backLabel="Voyages"
                onBack={() => {}}
                onPreview={() => {}}
                previewHint="Aperçu"
                menuItems={[{ label: 'Supprimer le voyage', tone: 'danger', onSelect: onDelete }]}
            />,
        );
        expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Autres actions' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Supprimer le voyage' }));
        expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('n’affiche pas de menu pour un nouveau brouillon', () => {
        render(
            <EditorHeader
                title="Nouveau"
                subtitle="brouillon"
                backLabel="Voyages"
                onBack={() => {}}
                onPreview={() => {}}
                previewHint="Aperçu"
            />,
        );
        expect(screen.queryByRole('button', { name: 'Autres actions' })).not.toBeInTheDocument();
    });
});
