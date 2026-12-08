import { describe, expect, it } from 'vitest';
import {
    PRODUCTION_STATUS_CACHE_KEY,
    PRODUCTION_STATUS_EVENT,
    publishProductionStatus,
    readFreshCache,
    summarizeProductionStatus,
    writeCache,
} from './production-status';

const branches = { contentBranch: 'dev', productionBranch: 'main' };
const pr = {
    number: 12,
    url: 'https://example.org/pr/12',
    headSha: 'abc',
    mergeable: true,
    checks: 'pending' as const,
};

describe('summarizeProductionStatus', () => {
    it('signale une production à jour', () => {
        expect(summarizeProductionStatus({ ...branches, ahead: 0, pullRequest: null })).toMatchObject({
            tone: 'success',
            label: 'Production à jour',
        });
    });

    it('compte les commits à publier sans PR', () => {
        const summary = summarizeProductionStatus({ ...branches, ahead: 3, pullRequest: null });
        expect(summary).toMatchObject({ tone: 'pending', label: '3 à publier' });
        expect(summary.detail).toContain('3 commits de dev');
        expect(summarizeProductionStatus({ ...branches, ahead: 1, pullRequest: null }).detail).toContain('1 commit de');
    });

    it('distingue CI en cours, verte, en échec et conflit', () => {
        expect(summarizeProductionStatus({ ...branches, ahead: 2, pullRequest: pr })).toMatchObject({
            tone: 'pending',
        });
        expect(
            summarizeProductionStatus({ ...branches, ahead: 2, pullRequest: { ...pr, checks: 'success' } }),
        ).toMatchObject({ tone: 'warning', label: '2 prêts' });
        expect(
            summarizeProductionStatus({ ...branches, ahead: 2, pullRequest: { ...pr, checks: 'failure' } }),
        ).toMatchObject({ tone: 'danger', label: 'CI en échec' });
        expect(
            summarizeProductionStatus({
                ...branches,
                ahead: 2,
                pullRequest: { ...pr, checks: 'success', mergeable: false },
            }),
        ).toMatchObject({ tone: 'danger', label: 'PR en conflit' });
    });
});

describe('cache de session', () => {
    it('rend une valeur récente et oublie une valeur périmée', () => {
        writeCache('k', { ahead: 1 }, { now: 1_000 });
        expect(readFreshCache('k', 500, { now: 1_400 })).toEqual({ ahead: 1 });
        expect(readFreshCache('k', 500, { now: 1_600 })).toBeNull();
        expect(readFreshCache('absent', 500)).toBeNull();
    });

    it('ignore un contenu illisible et un stockage indisponible', () => {
        window.sessionStorage.setItem('casse', 'pas du json');
        expect(readFreshCache('casse', 500)).toBeNull();
        expect(readFreshCache('k', 500, { storage: null })).toBeNull();
        const failing = {
            getItem: () => null,
            setItem: () => {
                throw new Error('quota');
            },
        };
        expect(() => writeCache('k', 1, { storage: failing })).not.toThrow();
    });
});

describe('publishProductionStatus', () => {
    it('met l’état en cache et prévient la pastille', () => {
        const received: unknown[] = [];
        const listener = (event: Event) => received.push((event as CustomEvent).detail);
        window.addEventListener(PRODUCTION_STATUS_EVENT, listener);
        const status = { ...branches, ahead: 0, commits: [], pullRequest: null };
        publishProductionStatus(status);
        window.removeEventListener(PRODUCTION_STATUS_EVENT, listener);
        expect(received).toEqual([status]);
        expect(readFreshCache(PRODUCTION_STATUS_CACHE_KEY, 60_000)).toEqual(status);
    });
});
