/**
 * Tests de la boîte de confirmation de l'admin : réponse renvoyée et retour du focus au déclencheur.
 */
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ConfirmProvider, useConfirm } from './ConfirmDialog';

function Trigger() {
    const confirm = useConfirm();
    const [answer, setAnswer] = useState<string>('aucune');
    return (
        <>
            <button
                type="button"
                onClick={async () => setAnswer(String(await confirm({ title: 'Supprimer ?', message: 'Fictif' })))}
            >
                Ouvrir
            </button>
            <p>Réponse : {answer}</p>
        </>
    );
}

describe('ConfirmDialog', () => {
    it('renvoie le choix et rend le focus au bouton qui a ouvert la boîte', async () => {
        render(
            <ConfirmProvider>
                <Trigger />
            </ConfirmProvider>,
        );
        const opener = screen.getByRole('button', { name: 'Ouvrir' });
        opener.focus();
        fireEvent.click(opener);
        expect(await screen.findByRole('dialog')).toBeInTheDocument();

        act(() => {
            fireEvent.keyDown(window, { key: 'Escape' });
        });

        expect(await screen.findByText('Réponse : false')).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await waitFor(() => expect(opener).toHaveFocus());
    });
});
