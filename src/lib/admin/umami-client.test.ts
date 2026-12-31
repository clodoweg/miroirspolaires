import { describe, expect, it, vi } from 'vitest';
import { resolvePeriodWindow } from './dashboard-period';
import {
    AUDIENCE_BREAKDOWNS,
    fetchAudienceMetrics,
    fetchAudienceReport,
    resolveUmamiConfig,
    type UmamiConfig,
} from './umami-client';

const NOW = new Date('2026-12-10T12:00:00Z');
const CONFIG: UmamiConfig = { apiUrl: 'https://stats.exemple.test', apiKey: 'umami_cle', websiteId: 'site-1' };

describe('resolveUmamiConfig', () => {
    it('reprend l’origine du script et l’identifiant public à défaut', () => {
        expect(
            resolveUmamiConfig({
                UMAMI_API_KEY: 'umami_cle',
                PUBLIC_UMAMI_SCRIPT_URL: 'https://stats.exemple.test/script.js',
                PUBLIC_UMAMI_WEBSITE_ID: 'site-1',
            }),
        ).toEqual(CONFIG);
    });

    it('préfère les variables dédiées et retire la barre finale', () => {
        expect(
            resolveUmamiConfig({
                UMAMI_API_KEY: 'umami_cle',
                UMAMI_API_URL: 'https://autre.exemple.test/',
                UMAMI_WEBSITE_ID: 'site-2',
                PUBLIC_UMAMI_WEBSITE_ID: 'site-1',
            }),
        ).toEqual({ apiKey: 'umami_cle', apiUrl: 'https://autre.exemple.test', websiteId: 'site-2' });
    });

    it('liste les noms manquants, jamais de valeur', () => {
        expect(resolveUmamiConfig({ PUBLIC_UMAMI_SCRIPT_URL: 'pas une url' })).toEqual({
            missingVariables: [
                'UMAMI_API_KEY',
                'UMAMI_API_URL (ou PUBLIC_UMAMI_SCRIPT_URL)',
                'UMAMI_WEBSITE_ID (ou PUBLIC_UMAMI_WEBSITE_ID)',
            ],
        });
    });
});

function umamiFetch(overrides: Record<string, unknown> = {}) {
    const responses: Record<string, unknown> = {
        '': { createdAt: '2024-05-01T00:00:00Z' },
        '/stats': {
            pageviews: 300,
            visitors: 100,
            visits: 120,
            bounces: 60,
            totaltime: 6000,
            comparison: { pageviews: 200, visitors: 80, visits: 100, bounces: 40, totaltime: 3000 },
        },
        '/pageviews': {
            pageviews: [
                { x: '2026-11-01 00:00:00', y: 120 },
                { x: '2026-12-01 00:00:00', y: 180 },
            ],
            sessions: [{ x: '2026-12-01 00:00:00', y: 60 }],
        },
        '/metrics:path': [{ x: '/', y: 90 }],
        '/metrics:referrer': [
            { x: '', y: 50 },
            { x: 'exemple.org', y: 10 },
        ],
        '/metrics:country': [{ x: 'fr', y: 70 }],
        '/metrics:device': [
            { x: 'mobile', y: 40 },
            { x: 'tv', y: 1 },
        ],
        ...overrides,
    };
    return vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
        const url = new URL(String(input));
        const path = url.pathname.replace('/api/websites/site-1', '');
        const key = path === '/metrics' ? `/metrics:${url.searchParams.get('type')}` : path;
        if (!(key in responses)) return new Response('introuvable', { status: 404 });
        const body = responses[key];
        if (body instanceof Response) return body;
        return new Response(JSON.stringify(body), { status: 200 });
    });
}

describe('fetchAudienceMetrics', () => {
    it('lit totaux, comparaison, séries et classements avec la clé en en-tête', async () => {
        const fetchMock = umamiFetch();
        const metrics = await fetchAudienceMetrics(CONFIG, resolvePeriodWindow('12m', NOW), fetchMock as typeof fetch);
        if (!metrics.configured) throw new Error('attendu configuré');
        expect(metrics.visitors).toEqual({ value: 100, previous: 80 });
        expect(metrics.pageviews).toEqual({ value: 300, previous: 200 });
        expect(metrics.bounceRate).toEqual({ value: 0.5, previous: 0.4 });
        expect(metrics.averageVisitSeconds).toEqual({ value: 50, previous: 30 });
        expect(metrics.pageviewsSeries).toHaveLength(12);
        expect(metrics.pageviewsSeries.at(-1)).toEqual({ key: '2026-12', value: 180 });
        expect(metrics.visitorsSeries.at(-2)).toEqual({ key: '2026-11', value: 0 });
        expect(metrics.topPages).toEqual([{ label: '/', value: 90 }]);
        expect(metrics.referrers[0]).toEqual({ label: '(direct)', value: 50 });
        expect(metrics.countries[0].label).toBe('France');
        expect(metrics.devices).toEqual([
            { label: 'Mobile', value: 40 },
            { label: 'tv', value: 1 },
        ]);
        const [url, init] = fetchMock.mock.calls.find(([input]) => String(input).includes('/pageviews')) as [
            string,
            RequestInit,
        ];
        expect(new URL(url).searchParams.get('unit')).toBe('month');
        expect(new URL(url).searchParams.get('timezone')).toBe('UTC');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer umami_cle');
        expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
    });

    it('part de la création du site pour « Tout », sans comparaison', async () => {
        const fetchMock = umamiFetch({
            '/stats': {
                pageviews: { value: 10 },
                visitors: { value: 4 },
                visits: { value: 5 },
                bounces: 0,
                totaltime: 0,
            },
        });
        const metrics = await fetchAudienceMetrics(CONFIG, resolvePeriodWindow('all', NOW), fetchMock as typeof fetch);
        if (!metrics.configured) throw new Error('attendu configuré');
        expect(metrics.visitors).toEqual({ value: 4, previous: null });
        expect(metrics.bounceRate).toEqual({ value: 0, previous: null });
        expect(metrics.pageviewsSeries.map((point) => point.key)).toEqual(['2024', '2025', '2026']);
        const stats = fetchMock.mock.calls.find(([input]) => new URL(String(input)).pathname.endsWith('/stats'))?.[0];
        expect(new URL(String(stats)).searchParams.get('startAt')).toBe(String(Date.parse('2024-05-01T00:00:00Z')));
    });

    it('signale un refus sans en recopier le corps', async () => {
        const fetchMock = umamiFetch({ '/stats': new Response('secret interne', { status: 401 }) });
        await expect(
            fetchAudienceMetrics(CONFIG, resolvePeriodWindow('30d', NOW), fetchMock as typeof fetch),
        ).rejects.toThrow('Umami répond 401 sur /stats');
    });
});

describe('robots d’avant le pare-feu', () => {
    const countriesOf = async (period: '7d' | 'all', now: string) => {
        const fetchMock = umamiFetch();
        const metrics = await fetchAudienceMetrics(
            CONFIG,
            resolvePeriodWindow(period, new Date(now)),
            fetchMock as typeof fetch,
        );
        const filters = fetchMock.mock.calls
            .map(([input]) => new URL(String(input)))
            .filter((url) => !url.pathname.endsWith('/site-1'))
            .map((url) => url.searchParams.get('country'));
        return { filters: [...new Set(filters)], excludes: metrics.configured && metrics.excludesBotCountries };
    };

    it('retire leurs pays de toutes les lectures si la période ou sa comparaison est antérieure', async () => {
        const filtered = { filters: ['neq.CN,SG,HK'], excludes: true };
        expect(await countriesOf('7d', '2026-12-10T12:00:00Z')).toEqual(filtered);
        expect(await countriesOf('7d', '2027-01-10T12:00:00Z')).toEqual(filtered);
        expect(await countriesOf('all', '2027-06-01T12:00:00Z')).toEqual(filtered);
    });

    it('ne filtre plus rien ensuite', async () => {
        expect(await countriesOf('7d', '2027-01-20T12:00:00Z')).toEqual({ filters: [null], excludes: false });
    });
});

describe('fetchAudienceReport', () => {
    it('lit chaque répartition une seule fois, les visiteurs en ligne et nomme canaux et langues', async () => {
        const fetchMock = umamiFetch({
            '/active': { visitors: 3 },
            '/metrics:channel': [
                { x: 'organicSearch', y: 30 },
                { x: 'direct', y: 20 },
            ],
            '/metrics:language': [{ x: 'fr-FR', y: 50 }],
            '/metrics:browser': [{ x: '', y: 2 }],
            '/metrics:event': [],
        });
        const report = await fetchAudienceReport(CONFIG, resolvePeriodWindow('7d', NOW), fetchMock as typeof fetch);
        expect(report.activeVisitors).toBe(3);
        expect(report.breakdowns.map((breakdown) => breakdown.type)).toEqual(
            AUDIENCE_BREAKDOWNS.map((breakdown) => breakdown.type),
        );
        const byType = Object.fromEntries(report.breakdowns.map((breakdown) => [breakdown.type, breakdown]));
        expect(byType.path.items).toEqual([{ label: '/', value: 90 }]);
        expect(byType.channel.items.map((item) => item.label)).toEqual(['Moteurs de recherche', 'Accès direct']);
        expect(byType.language.items[0].label).toBe('français (France)');
        expect(byType.browser.items[0].label).toBe('(inconnu)');
        expect(byType.event).toMatchObject({ items: [] });
        expect(byType.event.error).toBeUndefined();
        // POURQUOI : une répartition absente (404 du faux Umami) n'empêche pas les autres.
        expect(byType.city.error).toBe('Umami répond 404 sur /metrics');
        const metricTypes = fetchMock.mock.calls
            .map(([input]) => new URL(String(input)))
            .filter((url) => url.pathname.endsWith('/metrics'))
            .map((url) => url.searchParams.get('type'));
        expect(metricTypes).toHaveLength(new Set(metricTypes).size);
        expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
    });

    it('laisse les visiteurs en ligne vides si Umami ne répond pas sur ce point', async () => {
        const report = await fetchAudienceReport(CONFIG, resolvePeriodWindow('24h', NOW), umamiFetch() as typeof fetch);
        expect(report.activeVisitors).toBeNull();
        expect(report.window.unit).toBe('hour');
    });
});
