// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { broadcastAnnouncement, sendTestAnnouncement } from '@/lib/newsletter/dispatch';
import { loadPublications, type Publication } from '@/lib/newsletter/publications';
import { listDispatches, resolveNewsletterDatabase } from '@/lib/newsletter/store';
import { GET, POST } from './index';

vi.mock('@/lib/newsletter/publications', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/newsletter/publications')>()),
    loadPublications: vi.fn(),
}));
vi.mock('@/lib/newsletter/dispatch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/newsletter/dispatch')>()),
    sendTestAnnouncement: vi.fn(),
    broadcastAnnouncement: vi.fn(),
}));
vi.mock('@/lib/newsletter/store', () => ({
    resolveNewsletterDatabase: vi.fn(),
    listDispatches: vi.fn(),
}));
vi.mock('@/lib/newsletter/cover-image', () => ({ resolveCoverImageUrl: () => null }));

const PUBLICATION: Publication = {
    key: 'blog:2026/a',
    kind: 'blog',
    title: 'A',
    description: '',
    path: '/blog/2026/a',
    date: '2026-11-28',
    imagePath: null,
};
const LOCAL = { adminAccess: { mode: 'local' } } as unknown as App.Locals;
const REMOTE = { adminAccess: { mode: 'remote', session: { userId: 1 } } } as unknown as App.Locals;

function post(body: unknown, locals: App.Locals) {
    const request = new Request('https://x/api/admin/newsletter', { method: 'POST', body: JSON.stringify(body) });
    return POST({ request, locals } as Parameters<typeof POST>[0]);
}

describe('/api/admin/newsletter', () => {
    beforeEach(() => {
        vi.mocked(loadPublications).mockResolvedValue([PUBLICATION]);
        vi.mocked(resolveNewsletterDatabase).mockResolvedValue({} as never);
        vi.mocked(listDispatches).mockResolvedValue([
            {
                id: '1',
                publicationKey: 'blog:2026/a',
                mode: 'broadcast',
                status: 'sent',
                title: 'A',
                createdAt: '2026-11-29T10:00:00Z',
                broadcastId: 'b',
            },
        ]);
        vi.mocked(sendTestAnnouncement).mockReset();
        vi.mocked(broadcastAnnouncement).mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('GET liste les publications avec leur diffusion et le mode', async () => {
        const local = await (await GET({ locals: LOCAL } as Parameters<typeof GET>[0])).json();
        expect(local.mode).toBe('test');
        expect(local.publications[0]).toMatchObject({
            url: 'https://www.miroirspolaires.fr/blog/2026/a',
            broadcast: { broadcastId: 'b' },
            lastTest: null,
        });
        const remote = await (await GET({ locals: REMOTE } as Parameters<typeof GET>[0])).json();
        expect(remote.mode).toBe('broadcast');
    });

    it('GET signale un historique indisponible', async () => {
        vi.mocked(listDispatches).mockRejectedValueOnce(new Error('panne'));
        const failing = await (await GET({ locals: LOCAL } as Parameters<typeof GET>[0])).json();
        expect(failing.historyError).toContain('illisible');
        vi.mocked(resolveNewsletterDatabase).mockResolvedValueOnce(null);
        const missing = await (await GET({ locals: LOCAL } as Parameters<typeof GET>[0])).json();
        expect(missing.historyError).toContain('Turso');
    });

    it('POST refuse une requête invalide ou une publication inconnue', async () => {
        expect((await post({ key: 'blog:2026/a', action: 'supprimer' }, LOCAL)).status).toBe(400);
        expect((await post({ key: 'x'.repeat(300), action: 'test' }, LOCAL)).status).toBe(400);
        expect((await post({ key: 'blog:inconnu', action: 'test' }, LOCAL)).status).toBe(404);
    });

    it('POST test envoie l’annonce à l’adresse de test', async () => {
        vi.mocked(sendTestAnnouncement).mockResolvedValue({ ok: true, dispatch: null, recipient: 'a@example.org' });
        const response = await post({ key: 'blog:2026/a', action: 'test' }, LOCAL);
        expect(response.status).toBe(200);
        expect((await response.json()).recipient).toBe('a@example.org');
    });

    it('POST broadcast est refusé en local', async () => {
        const response = await post({ key: 'blog:2026/a', action: 'broadcast' }, LOCAL);
        expect(response.status).toBe(403);
        expect(broadcastAnnouncement).not.toHaveBeenCalled();
    });

    it('POST broadcast diffuse depuis l’admin distant et relaie les refus', async () => {
        vi.mocked(broadcastAnnouncement).mockResolvedValueOnce({ ok: true, dispatch: null });
        expect((await post({ key: 'blog:2026/a', action: 'broadcast' }, REMOTE)).status).toBe(200);
        vi.mocked(broadcastAnnouncement).mockResolvedValueOnce({ ok: false, status: 409, error: 'Déjà diffusée.' });
        const refused = await post({ key: 'blog:2026/a', action: 'broadcast' }, REMOTE);
        expect(refused.status).toBe(409);
        expect((await refused.json()).error).toBe('Déjà diffusée.');
        vi.mocked(broadcastAnnouncement).mockRejectedValueOnce(new Error('boum'));
        const crashed = await post({ key: 'blog:2026/a', action: 'broadcast' }, REMOTE);
        expect(crashed.status).toBe(500);
        expect((await crashed.json()).error).not.toContain('boum');
    });
});
