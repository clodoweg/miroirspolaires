import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ShopOrdersPanel from './ShopOrdersPanel';
import type { ShopOrder } from '@/lib/shop/inventory';

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

afterEach(() => vi.unstubAllGlobals());

function order(overrides: Partial<ShopOrder>): ShopOrder {
    return {
        id: 'cs_test_1',
        createdAt: '2026-12-01T10:00:00Z',
        carrierId: 'mondial-relay',
        carrierType: 'relay',
        quantity: 1,
        amountTotal: 2990,
        customerName: 'Client Relais',
        customerEmail: 'relais@example.org',
        customerPhone: '',
        customerAddress: '',
        relay: 'Point relais test',
        pickupRequestId: null,
        isPreorder: false,
        preorderMonth: null,
        status: 'to_ship',
        trackingNumber: '',
        statusChangedAt: null,
        withdrawalRequestedAt: null,
        ...overrides,
    };
}

const orders = [
    order({}),
    order({
        id: 'cs_test_2',
        carrierType: 'pickup',
        customerName: 'Client Main propre',
        customerEmail: 'main@example.org',
        relay: '',
        status: 'handed',
        amountTotal: 2500,
    }),
    order({ id: 'cs_test_3', customerName: 'Client Annulé', status: 'cancelled', amountTotal: 9999 }),
];

function mockFetch() {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
            const body = JSON.parse(String(init.body)) as { action: string; trackingNumber: string };
            return Response.json({
                order: { ...orders[0], status: 'shipped', trackingNumber: body.trackingNumber },
            });
        }
        return Response.json({ mode: 'test', environmentMode: 'test', orders });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}

describe('ShopOrdersPanel', () => {
    it('montre les chiffres et les seules commandes à traiter par défaut', async () => {
        mockFetch();
        render(<ShopOrdersPanel />);
        const table = await screen.findByRole('table', { name: 'Commandes' });
        expect(within(table).getByText('Client Relais')).toBeInTheDocument();
        expect(within(table).queryByText('Client Main propre')).toBeNull();
        const figures = screen.getByRole('region', { name: 'Chiffres' });
        // POURQUOI : 29,90 + 25,00 €, la commande annulée n'est pas comptée.
        expect(figures.textContent?.replace(/[\u202F\u00A0]/g, ' ')).toContain('54,90 €');

        fireEvent.click(screen.getByRole('tab', { name: /Terminées/ }));
        expect(within(table).getByText('Client Main propre')).toBeInTheDocument();
        expect(within(table).getByText('Client Annulé')).toBeInTheDocument();
    });

    it('filtre par livraison et par statut', async () => {
        mockFetch();
        render(<ShopOrdersPanel />);
        const table = await screen.findByRole('table', { name: 'Commandes' });

        fireEvent.change(screen.getByRole('combobox', { name: 'Statut' }), { target: { value: 'cancelled' } });
        expect(screen.getByRole('tab', { name: /Toutes/ })).toHaveAttribute('aria-selected', 'true');
        expect(within(table).getByText('Client Annulé')).toBeInTheDocument();
        expect(within(table).queryByText('Client Relais')).toBeNull();

        fireEvent.change(screen.getByRole('combobox', { name: 'Statut' }), { target: { value: 'all' } });
        fireEvent.change(screen.getByRole('combobox', { name: 'Livraison' }), { target: { value: 'pickup' } });
        expect(within(table).getByText('Client Main propre')).toBeInTheDocument();
        expect(within(table).queryByText('Client Relais')).toBeNull();
    });

    it('ouvre le détail d’une ligne et marque la commande envoyée avec son numéro de suivi', async () => {
        const fetchMock = mockFetch();
        render(<ShopOrdersPanel />);
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir la commande de Client Relais' }));

        const dialog = screen.getByRole('dialog', { name: 'Client Relais' });
        expect(within(dialog).getByText('relais@example.org')).toBeInTheDocument();
        expect(within(dialog).getByText(/e-mail à l’acheteur avec le numéro/)).toBeInTheDocument();

        fireEvent.change(within(dialog).getByLabelText('N° de suivi Mondial Relay'), { target: { value: 'MR123' } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Marquer envoyée' }));

        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/shop/orders/cs_test_1',
                expect.objectContaining({ method: 'POST' }),
            ),
        );
        const postBody = JSON.parse(
            String(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body),
        );
        expect(postBody).toEqual({ mode: 'test', action: 'ship', trackingNumber: 'MR123' });
        await waitFor(() =>
            expect(screen.queryByRole('row', { name: 'Ouvrir la commande de Client Relais' })).toBeNull(),
        );
    });
});
