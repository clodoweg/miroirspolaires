import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import PageHeader from './PageHeader';

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

describe('PageHeader', () => {
    it('reprend le titre et la description du registre', () => {
        render(<PageHeader page="shop-stock" />);
        expect(screen.getByRole('heading', { level: 1, name: 'Stock & précommande' })).toBeInTheDocument();
        expect(screen.getByText(/Stock, arrivées de livres/)).toBeInTheDocument();
    });

    it('garde le titre donné par les panneaux pas encore rattachés au registre', () => {
        render(<PageHeader title="Ancien titre" description="Non affichée" />);
        expect(screen.getByRole('heading', { level: 1, name: 'Ancien titre' })).toBeInTheDocument();
        expect(screen.queryByText('Non affichée')).toBeNull();
    });

    it('ouvre le mode d’emploi dans un tiroir', () => {
        render(<PageHeader page="shop-orders" help={<p>Étapes</p>} />);
        expect(screen.queryByText('Étapes')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: "Mode d'emploi" }));
        expect(screen.getByRole('dialog', { name: "Mode d'emploi · Commandes" })).toHaveTextContent('Étapes');
    });
});
