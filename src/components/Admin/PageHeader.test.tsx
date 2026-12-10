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

    it('prend le nom du groupe pour titre d’une page à onglets', () => {
        render(<PageHeader page="blog-images" />);
        expect(screen.getByRole('heading', { level: 1, name: 'Blog' })).toBeInTheDocument();
        expect(screen.getByText(/Images sur R2/)).toBeInTheDocument();
    });

    it('accepte le mode d’emploi en enfant (îlot d’une page Astro)', () => {
        render(
            <PageHeader page="blog-images">
                <p>Étapes</p>
            </PageHeader>,
        );
        fireEvent.click(screen.getByRole('button', { name: "Mode d'emploi" }));
        expect(screen.getByRole('dialog', { name: "Mode d'emploi · Blog › Images & textes" })).toHaveTextContent(
            'Étapes',
        );
    });

    it('ouvre le mode d’emploi dans un tiroir', () => {
        render(<PageHeader page="shop-orders" help={<p>Étapes</p>} />);
        expect(screen.queryByText('Étapes')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: "Mode d'emploi" }));
        expect(screen.getByRole('dialog', { name: "Mode d'emploi · Commandes" })).toHaveTextContent('Étapes');
    });
});
