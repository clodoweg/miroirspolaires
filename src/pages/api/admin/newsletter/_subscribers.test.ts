// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getNewsletterConfig } from '@/lib/newsletter/config';
import { deleteContact, listSegmentContacts } from '@/lib/newsletter/resend-client';
import { DELETE, GET } from './subscribers';

vi.mock('@/lib/newsletter/config', () => ({ getNewsletterConfig: vi.fn() }));
vi.mock('@/lib/newsletter/resend-client', () => ({ listSegmentContacts: vi.fn(), deleteContact: vi.fn() }));

const LOCALS = { adminAccess: { mode: 'local' } } as unknown as App.Locals;
const CONTACT_ID = '479e3145-dd38-476b-932c-529ceb705947';

function remove(body: unknown) {
    const request = new Request('https://x/api/admin/newsletter/subscribers', {
        method: 'DELETE',
        body: JSON.stringify(body),
    });
    return DELETE({ request, locals: LOCALS } as Parameters<typeof DELETE>[0]);
}

describe('/api/admin/newsletter/subscribers', () => {
    beforeEach(() => {
        vi.mocked(getNewsletterConfig).mockReturnValue({ apiKey: 're_key', segmentId: 'seg-1' } as never);
        vi.mocked(listSegmentContacts).mockReset();
        vi.mocked(deleteContact).mockReset();
    });

    it('GET renvoie les abonnés, les plus récents d’abord', async () => {
        vi.mocked(listSegmentContacts).mockResolvedValue([
            { id: 'a', email: 'a@x.fr', createdAt: '2026-11-01 10:00:00+00', unsubscribed: false },
            { id: 'b', email: 'b@x.fr', createdAt: '2026-11-30 10:00:00+00', unsubscribed: false },
        ]);
        const body = await (await GET({ locals: LOCALS } as Parameters<typeof GET>[0])).json();
        expect(body.subscribers.map((item: { id: string }) => item.id)).toEqual(['b', 'a']);
    });

    it('GET signale une configuration manquante ou un refus de Resend', async () => {
        vi.mocked(getNewsletterConfig).mockReturnValueOnce({ apiKey: null, segmentId: 'seg-1' } as never);
        expect((await GET({ locals: LOCALS } as Parameters<typeof GET>[0])).status).toBe(503);
        vi.mocked(listSegmentContacts).mockResolvedValue(null);
        expect((await GET({ locals: LOCALS } as Parameters<typeof GET>[0])).status).toBe(502);
    });

    it('DELETE supprime un contact par son identifiant', async () => {
        vi.mocked(deleteContact).mockResolvedValue(true);
        expect((await remove({ id: CONTACT_ID })).status).toBe(200);
        expect(deleteContact).toHaveBeenCalledWith('re_key', CONTACT_ID);
    });

    it('DELETE refuse un identifiant invalide et relaie un refus de Resend', async () => {
        expect((await remove({ id: '../../segments' })).status).toBe(400);
        expect((await remove({})).status).toBe(400);
        expect(deleteContact).not.toHaveBeenCalled();
        vi.mocked(getNewsletterConfig).mockReturnValueOnce({ apiKey: 're_key', segmentId: null } as never);
        expect((await remove({ id: CONTACT_ID })).status).toBe(503);
        vi.mocked(deleteContact).mockResolvedValue(false);
        expect((await remove({ id: CONTACT_ID })).status).toBe(502);
    });
});
