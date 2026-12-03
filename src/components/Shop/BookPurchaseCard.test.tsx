import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BookAvailability } from '../../config/shop';
import { BookPurchaseCard } from './BookPurchaseCard';

function availability(overrides: Partial<BookAvailability>): BookAvailability {
    return {
        stock: 0,
        preorderEnabled: false,
        preorderMonth: null,
        orderable: 0,
        preorderOpeningSoon: false,
        ...overrides,
    };
}

describe('BookPurchaseCard', () => {
    it('affiche « Épuisé » et l’alerte de retour en stock quand plus rien n’est commandable', () => {
        render(<BookPurchaseCard availability={availability({})} />);
        expect(screen.getAllByText('Épuisé').length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: /Me prévenir du retour en stock/ })).toBeInTheDocument();
    });

    it('annonce l’ouverture prochaine des précommandes sans afficher « Épuisé »', () => {
        render(
            <BookPurchaseCard
                availability={availability({
                    preorderEnabled: true,
                    preorderMonth: 'janvier 2027',
                    preorderOpeningSoon: true,
                })}
            />,
        );
        expect(screen.queryByText('Épuisé')).not.toBeInTheDocument();
        expect(screen.getAllByText('Précommandes bientôt ouvertes').length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: /Me prévenir de l’ouverture/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Commander|Précommander/ })).not.toBeInTheDocument();
    });
});
