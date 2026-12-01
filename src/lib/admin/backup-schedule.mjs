/**
 * Calendrier et état des sauvegardes Turso
 *
 * Responsabilité : lire les clés du bucket R2 des sauvegardes (`turso/<type>/<horodatage>.db.gz`), décider
 * quelle sauvegarde faire en mode automatique et résumer leur état pour l'admin. Sans accès réseau ni disque :
 * partagé par `scripts/db/backup-db.mjs` (mode `--auto`) et `src/lib/admin/backups.ts` (page
 * `/admin/infra/sauvegardes`, tableau de bord).
 *
 * POURQUOI un mode automatique : GitHub ne garantit pas les tâches planifiées. Le 1er décembre 2026, ni la
 * quotidienne ni la mensuelle n'ont démarré. Chaque passage vérifie donc ce qui manque dans le bucket plutôt que
 * de supposer que le passage précédent a eu lieu.
 */

/** Préfixe des sauvegardes dans le bucket R2 dédié. */
export const BACKUP_PREFIX = 'turso';

/** Nombre de sauvegardes conservées par type. */
export const BACKUP_RETENTION = { daily: 30, monthly: 3 };

/** Âge au-delà duquel la dernière sauvegarde est signalée (deux passages planifiés manqués, plus une marge). */
export const BACKUP_MAX_AGE_HOURS = 30;

const KEY_PATTERN = /^turso\/(daily|monthly|manual)\/(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db\.gz$/;

/**
 * @typedef {'daily' | 'monthly' | 'manual'} BackupKind
 */

/**
 * Lit le type et la date d'une clé de sauvegarde.
 *
 * @param {string} key - Clé R2.
 * @returns {{ key: string, kind: BackupKind, createdAt: Date } | null} La sauvegarde, ou `null` si la clé
 *   ne suit pas le format de `buildBackupKey()`.
 */
export function parseBackupKey(key) {
    const match = KEY_PATTERN.exec(key);
    if (!match) return null;
    const [, kind, year, month, day, hours, minutes, seconds] = match;
    return {
        key,
        kind: /** @type {BackupKind} */ (kind),
        createdAt: new Date(Date.UTC(+year, +month - 1, +day, +hours, +minutes, +seconds)),
    };
}

/**
 * Choisit la sauvegarde d'un passage automatique.
 *
 * - Aucune sauvegarde complète ce mois-ci : sauvegarde complète (`monthly`), qui rattrape un 1er du mois manqué.
 * - Sinon, aucune sauvegarde du jour (quotidienne ou complète) : sauvegarde quotidienne.
 * - Sinon : rien, le passage du matin a déjà eu lieu.
 *
 * @param {string[]} keys - Clés présentes sous `turso/`.
 * @param {Date} now - Date du passage.
 * @returns {'daily' | 'monthly' | null} Type à produire, ou `null` s'il n'y a rien à faire.
 */
export function chooseAutoBackupKind(keys, now) {
    const backups = keys.map(parseBackupKey).filter((backup) => backup !== null);
    const month = now.toISOString().slice(0, 7);
    const day = now.toISOString().slice(0, 10);
    const hasMonthly = backups.some(
        (backup) => backup.kind === 'monthly' && backup.createdAt.toISOString().startsWith(month),
    );
    if (!hasMonthly) return 'monthly';
    const hasToday = backups.some(
        (backup) => backup.kind !== 'manual' && backup.createdAt.toISOString().startsWith(day),
    );
    return hasToday ? null : 'daily';
}

/**
 * @typedef {Object} BackupObject
 * @property {string} key
 * @property {number} size - Taille en octets.
 * @property {number | null} totalRows - Lignes sauvegardées (métadonnée `total-rows`), si connues.
 */

/**
 * @typedef {Object} BackupEntry
 * @property {string} key
 * @property {BackupKind} kind
 * @property {string} createdAt - Date ISO.
 * @property {number} size
 * @property {number | null} totalRows
 */

/**
 * @typedef {Object} BackupSummary
 * @property {BackupEntry[]} backups - Des plus récentes aux plus anciennes.
 * @property {BackupEntry | null} latest - Dernière sauvegarde quotidienne ou complète.
 * @property {BackupEntry | null} latestMonthly - Dernière sauvegarde complète.
 * @property {number | null} latestAgeHours - Âge de `latest`, en heures.
 * @property {boolean} isStale - Aucune sauvegarde depuis plus de `BACKUP_MAX_AGE_HOURS`.
 * @property {boolean} isMonthlyMissing - Aucune sauvegarde complète ce mois-ci.
 * @property {number} totalBytes
 */

/**
 * Résume l'état des sauvegardes.
 *
 * @param {BackupObject[]} objects - Objets listés sous `turso/` (les clés inconnues sont ignorées).
 * @param {Date} now - Date de référence.
 * @returns {BackupSummary} L'état.
 */
export function summarizeBackups(objects, now) {
    const backups = objects
        .map((object) => {
            const parsed = parseBackupKey(object.key);
            if (!parsed) return null;
            return {
                key: object.key,
                kind: parsed.kind,
                createdAt: parsed.createdAt.toISOString(),
                size: object.size,
                totalRows: object.totalRows,
            };
        })
        .filter((entry) => entry !== null)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const latest = backups.find((entry) => entry.kind !== 'manual') ?? null;
    const latestMonthly = backups.find((entry) => entry.kind === 'monthly') ?? null;
    const latestAgeHours = latest ? (now.getTime() - Date.parse(latest.createdAt)) / 3_600_000 : null;
    return {
        backups,
        latest,
        latestMonthly,
        latestAgeHours,
        isStale: latestAgeHours === null || latestAgeHours > BACKUP_MAX_AGE_HOURS,
        isMonthlyMissing: !latestMonthly || !latestMonthly.createdAt.startsWith(now.toISOString().slice(0, 7)),
        totalBytes: backups.reduce((sum, entry) => sum + entry.size, 0),
    };
}
