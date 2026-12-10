/**
 * Historique des audits de qualité (Lighthouse et audit SEO du dépôt), dans Turso.
 *
 * Responsabilité : garder une ligne par audit pour tracer leur évolution sur le tableau de bord de l'admin.
 * - Lighthouse : une ligne par rapport (`src/data/lighthouse-results.json`), repérée par sa date d'audit ;
 *   enregistrée quand `/api/admin/dashboard/metrics` lit un rapport encore inconnu.
 * - Audit SEO : une ligne par jour, réécrite par le dernier calcul du jour (`/api/admin/todo`).
 *
 * POURQUOI enregistrer à la lecture : le rapport Lighthouse arrive par un commit (script local ou job distant) et
 * le score SEO se calcule à la demande ; le tableau de bord les lit de toute façon, l'historique se remplit seul
 * sans modifier ces chemins.
 *
 * WARNING: un enregistrement ne doit jamais faire échouer la page : sans Turso, ou si Turso refuse, l'erreur
 * est seulement journalisée.
 */

/** Sous-ensemble du client libSQL utilisé ici (injectable dans les tests). */
export interface QualityDatabase {
    execute(statement: { sql: string; args?: (string | number | null)[] } | string): Promise<{
        rows: ArrayLike<Record<string, unknown>>;
    }>;
}

export type QualitySource = 'lighthouse' | 'seo';

/** Un audit enregistré. Les scores absents de la source valent `null`. */
export interface QualityHistoryEntry {
    source: QualitySource;
    recordedAt: string;
    performance: number | null;
    accessibility: number | null;
    bestPractices: number | null;
    seo: number | null;
}

const TABLE = 'admin_quality_history';

let defaultDatabase: Promise<QualityDatabase | null> | null = null;
const preparedDatabases = new WeakSet<QualityDatabase>();

async function resolveDatabase(database?: QualityDatabase): Promise<QualityDatabase | null> {
    if (database) return database;
    // POURQUOI import dynamique : `@/lib/db` lève une exception sans TURSO_DATABASE_URL ; l'historique se
    // désactive alors au lieu de casser le tableau de bord.
    defaultDatabase ??= import('@/lib/db').then(
        (module) => module.db as unknown as QualityDatabase,
        () => null,
    );
    return defaultDatabase;
}

async function ensureTable(database: QualityDatabase): Promise<void> {
    if (preparedDatabases.has(database)) return;
    await database.execute(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (
            source TEXT NOT NULL,
            audit_key TEXT NOT NULL,
            recorded_at TEXT NOT NULL,
            performance REAL,
            accessibility REAL,
            best_practices REAL,
            seo REAL,
            PRIMARY KEY (source, audit_key)
        )`,
    );
    preparedDatabases.add(database);
}

function toScore(value: unknown): number | null {
    return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
}

/**
 * Enregistre un rapport Lighthouse s'il n'est pas déjà connu ; n'échoue jamais.
 *
 * @param report - Date d'audit et scores moyens.
 * @param database - Base (par défaut, Turso).
 */
export async function recordLighthouseAudit(
    report: {
        auditedAt: string;
        scores: { performance: number; accessibility: number; bestPractices: number; seo: number };
    },
    database?: QualityDatabase,
): Promise<void> {
    try {
        const target = await resolveDatabase(database);
        if (!target) return;
        await ensureTable(target);
        await target.execute({
            sql: `INSERT OR IGNORE INTO ${TABLE}
                    (source, audit_key, recorded_at, performance, accessibility, best_practices, seo)
                  VALUES ('lighthouse', ?, ?, ?, ?, ?, ?)`,
            args: [
                report.auditedAt,
                report.auditedAt,
                report.scores.performance,
                report.scores.accessibility,
                report.scores.bestPractices,
                report.scores.seo,
            ],
        });
    } catch (error) {
        console.error('[admin] historique Lighthouse non enregistré', error);
    }
}

/**
 * Enregistre le score de l'audit SEO du jour (le dernier calcul du jour l'emporte) ; n'échoue jamais.
 *
 * @param score - Score de 0 à 100.
 * @param now - Date du calcul.
 * @param database - Base (par défaut, Turso).
 */
export async function recordSeoAudit(score: number, now: Date = new Date(), database?: QualityDatabase): Promise<void> {
    try {
        const target = await resolveDatabase(database);
        if (!target) return;
        await ensureTable(target);
        await target.execute({
            sql: `INSERT OR REPLACE INTO ${TABLE} (source, audit_key, recorded_at, seo) VALUES ('seo', ?, ?, ?)`,
            args: [now.toISOString().slice(0, 10), now.toISOString(), score],
        });
    } catch (error) {
        console.error('[admin] historique SEO non enregistré', error);
    }
}

/**
 * Relit l'historique depuis une date.
 *
 * @param since - Date ISO de début, ou `null` pour tout.
 * @param database - Base (par défaut, Turso).
 * @returns Les audits, les plus anciens d'abord ; vide sans Turso.
 * @throws Si Turso refuse la lecture.
 */
export async function listQualityHistory(
    since: string | null,
    database?: QualityDatabase,
): Promise<QualityHistoryEntry[]> {
    const target = await resolveDatabase(database);
    if (!target) return [];
    await ensureTable(target);
    const result = await target.execute({
        sql: `SELECT source, recorded_at, performance, accessibility, best_practices, seo FROM ${TABLE}
              WHERE recorded_at >= ? ORDER BY recorded_at ASC LIMIT 2000`,
        args: [since ?? ''],
    });
    return Array.from(result.rows, (row) => ({
        source: String(row.source) as QualitySource,
        recordedAt: String(row.recorded_at),
        performance: toScore(row.performance),
        accessibility: toScore(row.accessibility),
        bestPractices: toScore(row.best_practices),
        seo: toScore(row.seo),
    }));
}
