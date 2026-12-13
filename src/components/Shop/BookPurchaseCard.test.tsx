import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

    describe('case « nouvelles publications »', () => {
        afterEach(() => vi.unstubAllGlobals());

        async function checkoutWith(checkNewsletter: boolean) {
            const fetchMock = vi
                .fn()
                .mockResolvedValue(new Response(JSON.stringify({ error: 'stop' }), { status: 400 }));
            vi.stubGlobal('fetch', fetchMock);
            render(<BookPurchaseCard availability={availability({ stock: 5, orderable: 5 })} />);
            const checkbox = screen.getByRole('checkbox', { name: /informé\(e\) des nouvelles publications/ });
            // WARNING: RGPD. Jamais pré-cochée.
            expect(checkbox).not.toBeChecked();
            if (checkNewsletter) fireEvent.click(checkbox);
            fireEvent.click(screen.getByRole('radio', { name: /Remise en main propre/ }));
            fireEvent.change(screen.getByPlaceholderText('MP-XXXX-XXXX'), { target: { value: 'MP-7K4Q-X9RT' } });
            fireEvent.click(screen.getByRole('button', { name: /Commander/ }));
            await waitFor(() => expect(fetchMock).toHaveBeenCalled());
            return JSON.parse(fetchMock.mock.calls[0][1].body as string) as { newsletterOptIn: boolean };
        }

        it('est décochée par défaut et l’envoie à false', async () => {
            expect((await checkoutWith(false)).newsletterOptIn).toBe(false);
        });

        it('transmet le choix de l’acheteur', async () => {
            expect((await checkoutWith(true)).newsletterOptIn).toBe(true);
        });
    });
});
