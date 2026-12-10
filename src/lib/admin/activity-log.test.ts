import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    DATA_CHANGED_EVENT,
    notifyAdminDataChanged,
    ACTIVITY_EVENT,
    ACTIVITY_STORAGE_KEY,
    MAX_ACTIVITY_ENTRIES,
    clearActivity,
    countUnreadActivity,
    findFinishedJobs,
    isActiveJobStatus,
    JOBS_CACHE_KEY,
    JOBS_CHANGE_EVENT,
    markAllActivityRead,
    notifyJobsChanged,
    readActivity,
    recordActivity,
    updateActivity,
} from './activity-log';

describe('journal d’activité', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('ajoute en tête, non lu, et prévient les îlots', () => {
        const listener = vi.fn();
        window.addEventListener(ACTIVITY_EVENT, listener);
        recordActivity({ tone: 'success', title: 'Premier' }, { now: new Date('2026-12-01T10:00:00Z') });
        const id = recordActivity({ tone: 'running', title: 'Second', scriptId: 'sync-r2' });
        window.removeEventListener(ACTIVITY_EVENT, listener);

        const entries = readActivity();
        expect(entries.map((entry) => entry.title)).toEqual(['Second', 'Premier']);
        expect(entries[0]).toMatchObject({ id, read: false, scriptId: 'sync-r2' });
        expect(entries[1].at).toBe('2026-12-01T10:00:00.000Z');
        expect(listener).toHaveBeenCalledTimes(2);
        expect(countUnreadActivity(entries)).toBe(2);
    });

    it('plafonne le nombre d’entrées', () => {
        for (let index = 0; index < MAX_ACTIVITY_ENTRIES + 5; index += 1) {
            recordActivity({ tone: 'info', title: `n${index}` });
        }
        const entries = readActivity();
        expect(entries).toHaveLength(MAX_ACTIVITY_ENTRIES);
        expect(entries[0].title).toBe(`n${MAX_ACTIVITY_ENTRIES + 4}`);
    });

    it('met à jour une entrée et la repasse en non lue', () => {
        const id = recordActivity({ tone: 'running', title: 'Script' });
        markAllActivityRead();
        expect(countUnreadActivity(readActivity())).toBe(0);

        expect(updateActivity(id, { tone: 'error', detail: 'exit 1' }, { now: new Date('2026-12-02T00:00:00Z') })).toBe(
            true,
        );
        const [entry] = readActivity();
        expect(entry).toMatchObject({ tone: 'error', detail: 'exit 1', read: false });
        expect(entry.updatedAt).toBe('2026-12-02T00:00:00.000Z');
        expect(updateActivity('inconnu', { tone: 'success' })).toBe(false);
    });

    it('note l’avancement d’un script sans rallumer la pastille', () => {
        const id = recordActivity({ tone: 'running', title: 'update-photos' });
        markAllActivityRead();
        expect(updateActivity(id, { detail: 'Envoi sur R2 : 12/40' }, { isProgress: true })).toBe(true);
        expect(readActivity()[0]).toMatchObject({ tone: 'running', detail: 'Envoi sur R2 : 12/40', read: true });
    });

    it('vide le journal en gardant les actions en cours', () => {
        recordActivity({ tone: 'success', title: 'Fini' });
        recordActivity({ tone: 'running', title: 'En cours' });
        clearActivity();
        expect(readActivity().map((entry) => entry.title)).toEqual(['En cours']);
    });

    it('ignore un stockage illisible ou absent', () => {
        window.localStorage.setItem(ACTIVITY_STORAGE_KEY, '{pas du json');
        expect(readActivity()).toEqual([]);
        window.localStorage.setItem(
            ACTIVITY_STORAGE_KEY,
            JSON.stringify([{ id: 1 }, { id: 'a', title: 't', at: 'x' }]),
        );
        expect(readActivity()).toHaveLength(1);
        expect(readActivity(null)).toEqual([]);
        expect(() => recordActivity({ tone: 'info', title: 'x' }, { storage: null })).not.toThrow();
    });

    it('survit à un stockage plein', () => {
        const storage = {
            getItem: () => null,
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
            removeItem: () => undefined,
        };
        expect(() => recordActivity({ tone: 'info', title: 'x' }, { storage })).not.toThrow();
    });
});

describe('jobs distants terminés', () => {
    const jobs = [
        { id: 'a', scriptId: 's', status: 'succeeded' },
        { id: 'b', scriptId: 's', status: 'failed' },
        { id: 'c', scriptId: 's', status: 'running' },
        { id: 'd', scriptId: 's', status: 'succeeded' },
    ];

    it('ne retient que les jobs vus actifs puis terminés', () => {
        const finished = findFinishedJobs({ a: 'running', b: 'queued', c: 'queued', d: 'succeeded' }, jobs);
        expect(finished.map((job) => job.id)).toEqual(['a', 'b']);
        expect(findFinishedJobs({}, jobs)).toEqual([]);
    });

    it('reconnaît les états actifs', () => {
        expect(isActiveJobStatus({ status: 'queued' })).toBe(true);
        expect(isActiveJobStatus({ status: 'running' })).toBe(true);
        expect(isActiveJobStatus({ status: 'cancelled' })).toBe(false);
    });
});

describe('notifyJobsChanged', () => {
    it('invalide le cache des jobs et prévient le centre d’activité', () => {
        window.sessionStorage.setItem(JOBS_CACHE_KEY, '{}');
        const listener = vi.fn();
        window.addEventListener(JOBS_CHANGE_EVENT, listener);
        notifyJobsChanged();
        window.removeEventListener(JOBS_CHANGE_EVENT, listener);
        expect(window.sessionStorage.getItem(JOBS_CACHE_KEY)).toBeNull();
        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe('notifyAdminDataChanged', () => {
    it('prévient les panneaux de la page', () => {
        const listener = vi.fn();
        window.addEventListener(DATA_CHANGED_EVENT, listener);
        notifyAdminDataChanged();
        window.removeEventListener(DATA_CHANGED_EVENT, listener);
        expect(listener).toHaveBeenCalledTimes(1);
    });
});
