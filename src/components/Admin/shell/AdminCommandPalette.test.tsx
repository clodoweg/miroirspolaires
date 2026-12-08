import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPalettePageItems } from '@/lib/admin/command-palette';
import AdminCommandPalette, { isPaletteShortcut } from './AdminCommandPalette';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('astro:transitions/client', () => ({ navigate }));

beforeAll(() => {
    // POURQUOI : selon la version de happy-dom, `showModal` peut manquer ; on simule l'attribut `open`.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
    // POURQUOI : cmdk fait défiler l'entrée choisie dans la vue ; happy-dom n'implémente pas scrollIntoView.
    Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => navigate.mockReset());

function openWithShortcut() {
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
}

describe('isPaletteShortcut', () => {
    it('reconnaît ⌘K et Ctrl+K, pas les autres combinaisons', () => {
        expect(isPaletteShortcut(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))).toBe(true);
        expect(isPaletteShortcut(new KeyboardEvent('keydown', { key: 'K', ctrlKey: true }))).toBe(true);
        expect(isPaletteShortcut(new KeyboardEvent('keydown', { key: 'k' }))).toBe(false);
        expect(isPaletteShortcut(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }))).toBe(
            false,
        );
    });
});

describe('AdminCommandPalette', () => {
    it('s’ouvre au raccourci et va à la page choisie', async () => {
        render(<AdminCommandPalette items={buildPalettePageItems('local')} />);
        expect(screen.queryByPlaceholderText(/Aller à une page/)).toBeNull();

        openWithShortcut();
        const input = await screen.findByPlaceholderText(/Aller à une page/);
        fireEvent.change(input, { target: { value: 'commandes' } });
        fireEvent.click(await screen.findByText('Commandes'));

        expect(navigate).toHaveBeenCalledWith('/admin/boutique/commandes');
    });

    it('s’ouvre depuis un bouton marqué data-admin-palette-open', async () => {
        render(
            <>
                <button type="button" data-admin-palette-open>
                    Chercher
                </button>
                <AdminCommandPalette items={buildPalettePageItems('local')} />
            </>,
        );
        fireEvent.click(screen.getByText('Chercher'));
        expect(await screen.findByPlaceholderText(/Aller à une page/)).toBeTruthy();
    });

    it('grise les pages propres à l’admin distant et ne les ouvre pas', async () => {
        render(<AdminCommandPalette items={buildPalettePageItems('local')} />);
        openWithShortcut();
        const item = (await screen.findByText('Mise en production')).closest('[cmdk-item]');
        expect(item?.getAttribute('data-disabled')).toBe('true');
        expect(item?.textContent).toContain('distant');
        fireEvent.click(item as Element);
        expect(navigate).not.toHaveBeenCalled();
    });

    it('se ferme d’un clic sur le fond', async () => {
        render(<AdminCommandPalette items={buildPalettePageItems('local')} />);
        openWithShortcut();
        const input = await screen.findByPlaceholderText(/Aller à une page/);
        fireEvent.click(input.closest('dialog') as HTMLDialogElement);
        expect(screen.queryByPlaceholderText(/Aller à une page/)).toBeNull();
    });

    it('trouve une page sans taper les accents', async () => {
        render(<AdminCommandPalette items={buildPalettePageItems('local')} />);
        openWithShortcut();
        fireEvent.change(await screen.findByPlaceholderText(/Aller à une page/), { target: { value: 'etoiles' } });
        expect(await screen.findByText("Tables d'objets › Étoiles variables")).toBeTruthy();
        expect(screen.queryByText('Commandes')).toBeNull();
    });
});
