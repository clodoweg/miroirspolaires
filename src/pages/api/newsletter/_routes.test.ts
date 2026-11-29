// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmSubscription, requestSubscription } from '@/lib/newsletter/subscription';
import { POST as subscribe } from './subscribe';
import { POST as confirm } from './confirm';

vi.mock('@/lib/newsletter/subscription', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/newsletter/subscription')>()),
    requestSubscription: vi.fn(),
    confirmSubscription: vi.fn(),
}));

function formRequest(fields: Record<string, string>): Request {
    return new Request('https://www.miroirspolaires.fr/api/newsletter/x', {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' },
    });
}

type SubscribeContext = Parameters<typeof subscribe>[0];

describe('POST /api/newsletter/subscribe', () => {
    beforeEach(() => {
        vi.mocked(requestSubscription).mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('transmet la saisie et redirige vers la page de résultat', async () => {
        vi.mocked(requestSubscription).mockResolvedValue('sent');
        const response = await subscribe({
            request: formRequest({ email: 'a@example.org', website: '' }),
            clientAddress: '1.2.3.4',
        } as SubscribeContext);
        expect(response.status).toBe(303);
        expect(response.headers.get('Location')).toBe('/newsletter/envoye');
        expect(requestSubscription).toHaveBeenCalledWith({
            email: 'a@example.org',
            honeypot: '',
            clientAddress: '1.2.3.4',
        });
    });

    it('lit l’adresse dans x-forwarded-for si l’adaptateur ne la fournit pas', async () => {
        vi.mocked(requestSubscription).mockResolvedValue('invalidEmail');
        const context = { request: formRequest({ email: 'x' }) } as SubscribeContext;
        Object.defineProperty(context, 'clientAddress', {
            get() {
                throw new Error('indisponible');
            },
        });
        const response = await subscribe(context);
        expect(response.headers.get('Location')).toBe('/newsletter/erreur?raison=adresse');
        expect(vi.mocked(requestSubscription).mock.calls[0][0].clientAddress).toBe('9.9.9.9');
    });

    it('redirige vers l’erreur sur un corps illisible ou une exception', async () => {
        const bad = new Request('https://x/api', {
            method: 'POST',
            body: 'x',
            headers: { 'Content-Type': 'application/json' },
        });
        expect(
            (await subscribe({ request: bad, clientAddress: '1' } as SubscribeContext)).headers.get('Location'),
        ).toBe('/newsletter/erreur?raison=adresse');
        vi.mocked(requestSubscription).mockRejectedValue(new Error('boum'));
        const response = await subscribe({
            request: formRequest({ email: 'a@b.fr' }),
            clientAddress: '1',
        } as SubscribeContext);
        expect(response.headers.get('Location')).toBe('/newsletter/erreur?raison=indisponible');
    });
});

describe('POST /api/newsletter/confirm', () => {
    beforeEach(() => {
        vi.mocked(confirmSubscription).mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('confirme le jeton et redirige', async () => {
        vi.mocked(confirmSubscription).mockResolvedValue('confirmed');
        const response = await confirm({ request: formRequest({ token: 'abc' }) } as Parameters<typeof confirm>[0]);
        expect(response.headers.get('Location')).toBe('/newsletter/confirme');
        expect(confirmSubscription).toHaveBeenCalledWith('abc');
    });

    it('redirige vers l’erreur sur un corps illisible ou une exception', async () => {
        const bad = new Request('https://x/api', {
            method: 'POST',
            body: 'x',
            headers: { 'Content-Type': 'application/json' },
        });
        expect((await confirm({ request: bad } as Parameters<typeof confirm>[0])).headers.get('Location')).toBe(
            '/newsletter/erreur?raison=lien',
        );
        vi.mocked(confirmSubscription).mockRejectedValue(new Error('boum'));
        const response = await confirm({ request: formRequest({ token: 'abc' }) } as Parameters<typeof confirm>[0]);
        expect(response.headers.get('Location')).toBe('/newsletter/erreur?raison=indisponible');
    });
});
