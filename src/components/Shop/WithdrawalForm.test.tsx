import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WithdrawalForm } from './WithdrawalForm';

const fetchMock = vi.fn();

function fillForm() {
    fireEvent.change(screen.getByLabelText('Nom et prénom'), { target: { value: 'Camille' } });
    fireEvent.change(screen.getByLabelText('E-mail utilisé pour la commande'), {
        target: { value: 'camille@example.org' },
    });
    fireEvent.change(screen.getByLabelText(/Date approximative/), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Se rétracter du contrat/ }));
}

describe('WithdrawalForm', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockReset();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('demande une confirmation explicite avant d’envoyer quoi que ce soit', () => {
        render(<WithdrawalForm today="2026-12-07" />);
        expect(screen.getByLabelText(/Date approximative/)).toHaveAttribute('max', '2026-12-07');
        fillForm();
        expect(screen.getByText('Vérifiez votre demande')).toBeInTheDocument();
        expect(screen.getByText('1 décembre 2026')).toBeInTheDocument();
        expect(screen.getByText('Non indiqué')).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: /Modifier/ }));
        expect(screen.getByLabelText('Nom et prénom')).toHaveValue('Camille');
    });

    it('envoie la déclaration et affiche la référence et la date de réception', async () => {
        fetchMock.mockResolvedValue(
            new Response(
                JSON.stringify({
                    ok: true,
                    reference: 'RT-1A2B3C4D',
                    receivedAt: '2026-12-07T10:24:00.000Z',
                    acknowledgementSent: true,
                }),
                { status: 201 },
            ),
        );
        render(<WithdrawalForm today="2026-12-07" />);
        fillForm();
        fireEvent.click(screen.getByRole('button', { name: /Confirmer la rétractation/ }));

        await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
        expect(screen.getByText('RT-1A2B3C4D')).toBeInTheDocument();
        expect(screen.getByText('7 décembre 2026 à 11:24')).toBeInTheDocument();
        expect(screen.getByText(/accusé de réception vient d’être envoyé à camille@example.org/)).toBeInTheDocument();
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('/api/shop/withdrawal');
        expect(JSON.parse(init.body)).toEqual({
            name: 'Camille',
            email: 'camille@example.org',
            orderDate: '2026-12-01',
            reason: '',
            website: '',
        });
    });

    it('invite à garder la page si l’accusé n’est pas parti', async () => {
        fetchMock.mockResolvedValue(
            new Response(JSON.stringify({ ok: true, reference: 'RT-1', receivedAt: '2026-12-07T10:24:00.000Z' }), {
                status: 201,
            }),
        );
        render(<WithdrawalForm today="2026-12-07" />);
        fillForm();
        fireEvent.click(screen.getByRole('button', { name: /Confirmer la rétractation/ }));
        await waitFor(() => expect(screen.getByText(/n’a pas pu être envoyé/)).toBeInTheDocument());
    });

    it('affiche l’erreur du serveur et reste sur le récapitulatif', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Trop de demandes.' }), { status: 429 }));
        render(<WithdrawalForm today="2026-12-07" />);
        fillForm();
        fireEvent.click(screen.getByRole('button', { name: /Confirmer la rétractation/ }));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Trop de demandes.'));
        expect(screen.getByRole('button', { name: /Confirmer la rétractation/ })).toBeEnabled();
    });

    it('propose l’e-mail si la réponse est illisible', async () => {
        fetchMock.mockResolvedValue(new Response('oups', { status: 502 }));
        render(<WithdrawalForm today="2026-12-07" />);
        fillForm();
        fireEvent.click(screen.getByRole('button', { name: /Confirmer la rétractation/ }));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('boutique@miroirspolaires.fr'));
    });
});
