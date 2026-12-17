import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PageSeoPanel, { describeLengthIssue } from './PageSeoPanel';

afterEach(() => vi.unstubAllGlobals());

describe('describeLengthIssue', () => {
    it('signale un titre trop long', () => {
        expect(describeLengthIssue('title', 61)).toMatch(/tronque le titre/);
        expect(describeLengthIssue('title', 60)).toBeNull();
    });

    it('signale une description trop courte ou trop longue', () => {
        expect(describeLengthIssue('description', 69)).toMatch(/un peu court/);
        expect(describeLengthIssue('description', 161)).toMatch(/tronque la description/);
        expect(describeLengthIssue('description', 120)).toBeNull();
    });
});

describe('PageSeoPanel', () => {
    it('liste les pages et ouvre le formulaire avec son aperçu au clic', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({
                    revision: 'r1',
                    pages: [
                        {
                            path: '/cgv',
                            label: 'CGV',
                            title: 'CGV',
                            description: 'Conditions de vente',
                            titleSource: 'admin',
                            descriptionSource: 'default',
                            documentTitle: 'CGV | Miroirs Polaires',
                            defaultTitle: 'Conditions Générales de Vente',
                            defaultDescription: 'Conditions de vente',
                        },
                    ],
                }),
            }),
        );
        render(<PageSeoPanel />);
        const row = await screen.findByRole('row', { name: 'Modifier le SEO de CGV' });
        expect(screen.getByText('modifiées')).toBeInTheDocument();
        fireEvent.click(row);
        expect(screen.getAllByText('CGV | Miroirs Polaires').length).toBeGreaterThan(1);
        expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Revenir aux valeurs par défaut' })).toBeInTheDocument();
    });
});
