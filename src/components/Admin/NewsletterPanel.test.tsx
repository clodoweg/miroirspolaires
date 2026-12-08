import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import NewsletterPanel from './NewsletterPanel';

const PUBLICATIONS = [
    {
        key: 'blog:2026/aurores',
        kind: 'blog',
        title: 'Aurores fictives',
        description: '',
        path: '/blog/2026/aurores',
        date: '2026-11-20',
        image: '',
        url: 'https://example.org/blog/2026/aurores',
        broadcast: null,
        lastTest: {
            id: 't1',
            publicationKey: 'blog:2026/aurores',
            mode: 'test',
            status: 'failed',
            title: 'x',
            createdAt: '2026-11-21T10:00:00Z',
            broadcastId: null,
        },
    },
    {
        key: 'video:supernova',
        kind: 'video',
        title: 'Supernova fictive',
        description: '',
        path: '/videos/supernova',
        date: '2026-10-01',
        image: '',
        url: 'https://example.org/videos/supernova',
        broadcast: {
            id: 'b1',
            publicationKey: 'video:supernova',
            mode: 'broadcast',
            status: 'sent',
            title: 'x',
            createdAt: '2026-10-02T08:00:00Z',
            broadcastId: 'r1',
        },
        lastTest: null,
    },
];

const SUBSCRIBERS = [
    { id: 's1', email: 'personne.fictive@example.org', createdAt: '2026-09-01 10:00:00+00', unsubscribed: false },
    { id: 's2', email: 'ancienne@example.org', createdAt: '2026-08-01 10:00:00+00', unsubscribed: true },
];

function json(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

const fetchMock = vi.fn();

function setup(mode: 'test' | 'broadcast', config: Record<string, unknown> = {}) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (url === '/api/admin/newsletter' && method === 'GET') {
            return json({
                mode,
                historyError: null,
                config: {
                    apiKey: true,
                    segmentId: true,
                    secret: true,
                    sender: true,
                    testRecipient: 'test@example.org',
                    ...config,
                },
                publications: PUBLICATIONS,
            });
        }
        if (url === '/api/admin/newsletter' && method === 'POST')
            return json({ ok: true, recipient: 'test@example.org' });
        if (url === '/api/admin/newsletter/subscribers' && method === 'GET') return json({ subscribers: SUBSCRIBERS });
        if (url === '/api/admin/newsletter/subscribers' && method === 'DELETE') return json({ ok: true });
        return json({ error: 'inattendu' }, 500);
    });
}

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('NewsletterPanel', () => {
    it('liste les publications, leur état et filtre par état', async () => {
        setup('test');
        render(<NewsletterPanel />);
        expect(await screen.findByText('Aurores fictives')).toBeInTheDocument();
        expect(screen.getByText(/test en échec le/)).toBeInTheDocument();
        expect(screen.getByText(/diffusé le/)).toBeInTheDocument();
        expect(screen.getByText('tests seulement')).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('État'), { target: { value: 'pending' } });
        expect(screen.queryByText('Supernova fictive')).not.toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Vidéos/ })).toHaveTextContent('0');
    });

    it('envoie un test en local, sans bouton de diffusion', async () => {
        setup('test', { apiKey: false });
        render(<NewsletterPanel />);
        expect(await screen.findByText('Configuration incomplète sur ce déploiement')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Diffuser/ })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Envoyer le test de Aurores fictives' }));
        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/newsletter',
                expect.objectContaining({ method: 'POST' }),
            ),
        );
        const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
        expect(JSON.parse(String(post?.[1]?.body))).toEqual({ key: 'blog:2026/aurores', action: 'test' });
        expect(await screen.findByText('E-mail de test envoyé à test@example.org.')).toBeInTheDocument();
    });

    it('diffuse après confirmation, une seule fois', async () => {
        setup('broadcast');
        render(<NewsletterPanel />);
        expect(await screen.findByRole('button', { name: 'Diffuser Supernova fictive' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Diffuser Aurores fictives' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Diffuser aux abonnés' }));
        await waitFor(() => {
            const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
            expect(JSON.parse(String(post?.[1]?.body))).toEqual({ key: 'blog:2026/aurores', action: 'broadcast' });
        });
    });

    it('affiche les abonnés et en supprime un', async () => {
        setup('broadcast');
        render(<NewsletterPanel />);
        const card = (await screen.findByRole('heading', { name: 'Abonnés' })).closest('section') as HTMLElement;
        await within(card).findByText(/1 désinscrit/);
        fireEvent.click(within(card).getByRole('button', { name: 'Voir la liste' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Supprimer personne.fictive@example.org' }));
        const confirmDialog = await screen.findByRole('dialog', { name: 'Supprimer personne.fictive@example.org ?' });
        fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Supprimer' }));
        await waitFor(() =>
            expect(fetchMock).toHaveBeenCalledWith(
                '/api/admin/newsletter/subscribers',
                expect.objectContaining({ method: 'DELETE', body: JSON.stringify({ id: 's1' }) }),
            ),
        );
    });
});
