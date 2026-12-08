import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCTION_STATUS_CACHE_KEY, publishProductionStatus, writeCache } from '@/lib/admin/production-status';
import AdminProductionStatus from './AdminProductionStatus';

const status = { contentBranch: 'dev', productionBranch: 'main', ahead: 2, commits: [], pullRequest: null };

beforeEach(() => {
    window.sessionStorage.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('AdminProductionStatus', () => {
    it('lit l’état de la production et renvoie vers la mise en production', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(status), { status: 200 })));
        render(<AdminProductionStatus href="/admin/publication" />);
        const link = await screen.findByRole('link', { name: /2 à publier/ });
        expect(link).toHaveAttribute('href', '/admin/publication');
        expect(link).toHaveAttribute('title', expect.stringContaining('2 commits de dev'));
    });

    it('utilise le cache récent sans appeler l’API, puis suit les états publiés', () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        writeCache(PRODUCTION_STATUS_CACHE_KEY, { ...status, ahead: 0 });
        render(<AdminProductionStatus href="/admin/publication" />);
        expect(screen.getByRole('link', { name: /Production à jour/ })).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();

        act(() => publishProductionStatus({ ...status, ahead: 5 }));
        expect(screen.getByRole('link', { name: /5 à publier/ })).toBeInTheDocument();
    });

    it('signale un état illisible', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'GitHub App absente' }), { status: 500 })),
        );
        render(<AdminProductionStatus href="/admin/publication" />);
        const link = await screen.findByRole('link', { name: /Production : \?/ });
        expect(link).toHaveAttribute('title', 'État indisponible : GitHub App absente');
    });
});
