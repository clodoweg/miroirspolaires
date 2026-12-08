/**
 * Forme de la réponse de `/api/admin/database/stats` : volumes, dates et statistiques des tables Turso, état des
 * instantanés de catalogues et progression d'un import VSX local.
 */
import type { CatalogueSnapshotStatus } from '@/lib/admin/catalogue-snapshots';

export type ActiveTab = 'exoplanets' | 'variableStars' | 'comets' | 'asteroids';

export interface StatRange {
    min: number;
    max: number;
    avg: number;
}

export interface DBStats {
    progress: {
        currentBandIdx: number;
        currentSliceIdx: number;
        totalInserted: number;
    } | null;
    catalogueSnapshots: CatalogueSnapshotStatus;
    exoplanets: {
        exists: boolean;
        sizeBytes: number;
        mtime: string;
        count: number;
        confirmedCount: number;
        candidateCount: number;
        topConstellations: { name: string; count: number }[];
        stats: {
            distance: StatRange;
            period: StatRange;
            mass: StatRange;
            radius: StatRange;
            vMag: StatRange;
        };
        historicalCount: number;
    };
    variableStars: {
        exists: boolean;
        sizeBytes: number;
        mtime: string;
        maxMagLimit: number;
        count: number;
        typesDistribution: Record<string, number>;
        topConstellations: { name: string; count: number }[];
        stats: {
            distance: StatRange;
            period: StatRange;
            vMagMin: StatRange;
            vMagMax: StatRange;
            amplitude: StatRange;
        };
    };
    comets: {
        exists: boolean;
        sizeBytes: number;
        mtime: string;
        count: number;
        periodicCount: number;
        nonPeriodicCount: number;
        stats: {
            q: StatRange;
            e: StatRange;
            mag: StatRange;
        };
    };
    asteroids: {
        exists: boolean;
        sizeBytes: number;
        mtime: string;
        count: number;
        stats: {
            a: StatRange;
            e: StatRange;
            h: StatRange;
        };
    };
}
