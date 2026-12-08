import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import VideosPanel from './VideosPanel';

const LIST = [
    {
        slug: 'la-supernova-de-1054',
        title: 'La supernova de 1054',
        date: '2020-04-26',
        duration: '16:07',
        videoUrl: 'https://www.youtube.com/watch?v=F_Q7M1wMK-A',
        description: '',
        categories: ['Astronomie'],
        hasThumbnail: true,
        youtubeId: 'F_Q7M1wMK-A',
    },
    {
        slug: 'vulcain',
        title: 'Le fabuleux destin de Vulcain',
        date: '2021-01-10',
        duration: '',
        videoUrl: 'https://youtu.be/abcdefghijk',
        description: '',
        categories: ['Histoire'],
        hasThumbnail: false,
        youtubeId: 'abcdefghijk',
    },
];

const FULL = { ...LIST[0], body: 'En 1054…', image: '../../assets/videos/la-supernova-de-1054.jpg', revision: 'r1' };

function json(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

const fetchMock = vi.fn();

beforeAll(() => {
    // POURQUOI : happy-dom n'implémente pas showModal/close du <dialog> du tiroir.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (url === '/api/admin/videos' && method === 'GET') return json(LIST);
        if (url === '/api/admin/videos/la-supernova-de-1054' && method === 'GET') return json(FULL);
        if (url === '/api/admin/videos/la-supernova-de-1054' && method === 'PUT') {
            const body = JSON.parse(String(init?.body));
            return json({ ...FULL, title: body.frontmatter.title, revision: 'r2' });
        }
        if (url.endsWith('/thumbnail') && method === 'POST') return json({ ok: true, width: 1280, height: 720 });
        if (url === '/api/admin/videos' && method === 'POST') {
            const body = JSON.parse(String(init?.body));
            return json({ ...FULL, slug: body.slug, title: body.frontmatter.title, revision: 'r1' });
        }
        return json({ error: 'inattendu' }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('VideosPanel', () => {
    it('liste et filtre les vidéos', async () => {
        render(<VideosPanel remote={false} />);
        expect(await screen.findByText('La supernova de 1054')).toBeInTheDocument();
        expect(screen.getByText('2 vidéos')).toBeInTheDocument();
        expect(screen.getByText('manque')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'histoire' } });
        expect(screen.queryByText('La supernova de 1054')).not.toBeInTheDocument();
        expect(screen.getByText('Le fabuleux destin de Vulcain')).toBeInTheDocument();
    });

    it('modifie une vidéo avec la révision lue', async () => {
        render(<VideosPanel remote />);
        fireEvent.click(await screen.findByRole('row', { name: 'Ouvrir La supernova de 1054' }));
        const dialog = await screen.findByRole('dialog');
        const title = await within(dialog).findByDisplayValue('La supernova de 1054');
        const save = within(dialog).getByRole('button', { name: 'Enregistrer' });
        expect(save).toBeDisabled();
        fireEvent.change(title, { target: { value: 'La supernova de 1054 (SN 1054)' } });
        fireEvent.click(save);
        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/videos/la-supernova-de-1054',
                expect.objectContaining({ method: 'PUT' }),
            ),
        );
        const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
        expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
            revision: 'r1',
            body: 'En 1054…',
            frontmatter: { title: 'La supernova de 1054 (SN 1054)', categories: ['Astronomie'] },
        });
        expect(await screen.findByText('Commit envoyé sur dev.')).toBeInTheDocument();
    });

    it('exige la vignette avant de créer une vidéo', async () => {
        render(<VideosPanel remote={false} />);
        fireEvent.click(await screen.findByRole('button', { name: /Nouvelle vidéo/ }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.change(within(dialog).getByLabelText('Titre'), { target: { value: 'Les Éclipses' } });
        fireEvent.change(within(dialog).getByLabelText('URL YouTube'), {
            target: { value: 'https://youtu.be/abcdefghijk' },
        });
        expect(within(dialog).getByLabelText(/Slug/)).toHaveValue('les-eclipses');
        const create = within(dialog).getByRole('button', { name: 'Créer la vidéo' });
        expect(create).toBeDisabled();
        fireEvent.click(within(dialog).getByRole('button', { name: /Reprendre la vignette YouTube/ }));
        await waitFor(() => expect(create).toBeEnabled());
        expect(fetchMock).toHaveBeenCalledWith(
            '/api/admin/videos/les-eclipses/thumbnail',
            expect.objectContaining({ method: 'POST' }),
        );
        fireEvent.click(create);
        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith('/api/admin/videos', expect.objectContaining({ method: 'POST' })),
        );
    });
});
