/**
 * Sauvegarde et restauration de la base Turso
 *
 * Responsabilité : copier des tables d'une base libSQL vers une autre (Turso → fichier SQLite pour
 * une sauvegarde, fichier → Turso pour une restauration), lire et écrire le schéma et les
 * métadonnées rangés dans le fichier, compresser, nommer les objets R2 et choisir ceux que la
 * rotation supprime.
 *
 * Format d'une sauvegarde (`format_version` 1) : un fichier SQLite compressé en gzip qui contient
 * les tables sauvegardées (sans index, pour alléger le fichier), `_backup_schema` (le SQL de toutes
 * les tables et de tous les index de la source, pour les recréer à la restauration) et
 * `_backup_meta` (date, type, nombre de lignes par table). Le fichier décompressé s'ouvre avec
 * `sqlite3` pour inspecter une sauvegarde.
 *
 * Ce module n'est pas une CLI : il est importé par `scripts/db/backup-db.mjs` et
 * `scripts/db/restore-db.mjs`.
 */

import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { BACKUP_PREFIX } from '../../src/lib/admin/backup-schedule.mjs';

// POURQUOI : préfixe, rotation et calendrier sont partagés avec l'admin (src/lib/admin/backup-schedule.mjs).
export {
    BACKUP_PREFIX,
    BACKUP_RETENTION as RETENTION,
    chooseAutoBackupKind,
} from '../../src/lib/admin/backup-schedule.mjs';

export const BACKUP_FORMAT_VERSION = 1;

/**
 * Tables exclues des sauvegardes quotidiennes : elles se régénèrent depuis leurs sources
 * (`update-variable-stars`, `crossmatch-gaia`) et pèsent 97 % des lignes lues.
 * POURQUOI : un export complet lit environ 5,5 millions de lignes ; chaque jour, cela consommerait
 * le tiers du quota mensuel de lectures de la formule gratuite.
 */
export const REGENERABLE_TABLES = ['variable_stars', 'variable_stars_gaia'];

const META_TABLE = '_backup_meta';
const SCHEMA_TABLE = '_backup_schema';
const ROWID_ALIAS = '__backup_rowid';

// POURQUOI : SQLite (>= 3.32) limite une requête à 32 766 paramètres ; on reste en dessous.
const MAX_PARAMS_PER_STATEMENT = 32000;
const DEFAULT_PAGE_SIZE = 5000;

/**
 * Entoure un nom de table ou de colonne de guillemets SQL.
 *
 * @param {string} name - Nom brut.
 * @returns {string} Nom protégé (`"nom"`, guillemets internes doublés).
 */
export function quoteIdentifier(name) {
    return `"${String(name).replaceAll('"', '""')}"`;
}

/**
 * Construit une requête `INSERT` multi-lignes.
 *
 * @param {string} table - Table cible.
 * @param {string[]} columns - Colonnes, dans l'ordre des valeurs.
 * @param {unknown[][]} rows - Lignes (une valeur par colonne).
 * @returns {{ sql: string, args: unknown[] }} La requête et ses paramètres.
 */
export function buildMultiRowInsert(table, columns, rows) {
    const placeholders = `(${columns.map(() => '?').join(', ')})`;
    const sql =
        `INSERT INTO ${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(', ')}) VALUES ` +
        rows.map(() => placeholders).join(', ');
    return { sql, args: rows.flat() };
}

/**
 * Découpe des lignes en requêtes `INSERT` qui respectent la limite de paramètres de SQLite.
 *
 * @param {string} table - Table cible.
 * @param {string[]} columns - Colonnes.
 * @param {unknown[][]} rows - Lignes à insérer.
 * @returns {{ sql: string, args: unknown[] }[]} Les requêtes.
 */
export function buildInsertStatements(table, columns, rows) {
    const rowsPerStatement = Math.max(1, Math.floor(MAX_PARAMS_PER_STATEMENT / Math.max(1, columns.length)));
    const statements = [];
    for (let start = 0; start < rows.length; start += rowsPerStatement) {
        statements.push(buildMultiRowInsert(table, columns, rows.slice(start, start + rowsPerStatement)));
    }
    return statements;
}

/**
 * Nomme l'objet R2 d'une sauvegarde. L'horodatage complet évite qu'une sauvegarde manuelle
 * écrase la sauvegarde planifiée du même jour, et l'ordre alphabétique suit l'ordre chronologique.
 *
 * @param {'daily'|'monthly'} kind - Type de sauvegarde.
 * @param {Date} date - Date de la sauvegarde.
 * @returns {string} Clé R2 (`turso/daily/2026-11-29T031700Z.db.gz`).
 */
export function buildBackupKey(kind, date) {
    const stamp = date
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, 'Z');
    // POURQUOI : garder les tirets de la date pour la lisibilité (2026-11-29T031700Z).
    const readable = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6)}`;
    return `${BACKUP_PREFIX}/${kind}/${readable}.db.gz`;
}

/**
 * Choisit les sauvegardes que la rotation supprime : toutes sauf les `keep` plus récentes.
 *
 * @param {string[]} keys - Clés R2 d'un même type (préfixe `turso/<type>/`).
 * @param {number} keep - Nombre de sauvegardes à conserver.
 * @returns {string[]} Clés à supprimer, des plus anciennes aux plus récentes.
 */
export function selectKeysToPrune(keys, keep) {
    const sorted = [...keys].sort();
    return sorted.slice(0, Math.max(0, sorted.length - keep));
}

/**
 * Liste le schéma utilisateur d'une base (tables et index, hors tables internes de SQLite et
 * tables de métadonnées d'une sauvegarde).
 *
 * @param {import('@libsql/client').Client} client - Base à lire.
 * @returns {Promise<{ type: string, name: string, tableName: string, sql: string }[]>} Le schéma.
 */
export async function readUserSchema(client) {
    const result = await client.execute(
        `SELECT type, name, tbl_name, sql FROM sqlite_master
         WHERE sql IS NOT NULL AND type IN ('table', 'index')
           AND name NOT LIKE 'sqlite_%' AND name NOT IN ('${META_TABLE}', '${SCHEMA_TABLE}')
         ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name`,
    );
    return result.rows.map((row) => ({
        type: String(row.type),
        name: String(row.name),
        tableName: String(row.tbl_name),
        sql: String(row.sql),
    }));
}

/**
 * Copie toutes les lignes d'une table, page par page dans l'ordre du rowid.
 *
 * WARNING: si `replaceExisting` est vrai, la table cible est vidée. Le `DELETE` part dans le même
 * lot que la première page : une table d'au plus `pageSize` lignes est donc remplacée de façon
 * atomique ; au-delà, un échec en cours de route laisse la table partiellement remplie.
 *
 * @param {Object} options
 * @param {import('@libsql/client').Client} options.source - Base lue.
 * @param {import('@libsql/client').Client} options.target - Base écrite.
 * @param {string} options.table - Table à copier (même nom et mêmes colonnes des deux côtés).
 * @param {boolean} [options.replaceExisting=false] - Vider la table cible avant la copie.
 * @param {number} [options.pageSize=5000] - Lignes lues par requête.
 * @param {(copied: number) => void} [options.onProgress] - Appelé après chaque page.
 * @returns {Promise<number>} Nombre de lignes copiées.
 */
export async function copyTable({
    source,
    target,
    table,
    replaceExisting = false,
    pageSize = DEFAULT_PAGE_SIZE,
    onProgress,
}) {
    const quotedTable = quoteIdentifier(table);
    let lastRowid = null;
    let copied = 0;
    let isFirstPage = true;

    for (;;) {
        // POURQUOI : pagination par rowid plutôt que par OFFSET, qui relirait toutes les lignes
        // précédentes à chaque page (et les compterait dans le quota de lectures de Turso).
        const page = await source.execute({
            sql:
                `SELECT rowid AS ${ROWID_ALIAS}, * FROM ${quotedTable}` +
                (lastRowid === null ? '' : ` WHERE rowid > ?`) +
                ` ORDER BY rowid LIMIT ?`,
            args: lastRowid === null ? [pageSize] : [lastRowid, pageSize],
        });
        const columns = page.columns.filter((column) => column !== ROWID_ALIAS);
        const rows = page.rows.map((row) => columns.map((column) => row[column]));

        const statements = buildInsertStatements(table, columns, rows);
        if (isFirstPage && replaceExisting) statements.unshift({ sql: `DELETE FROM ${quotedTable}`, args: [] });
        if (statements.length > 0) await target.batch(statements, 'write');

        isFirstPage = false;
        copied += rows.length;
        onProgress?.(copied);
        if (page.rows.length < pageSize) return copied;
        lastRowid = page.rows[page.rows.length - 1][ROWID_ALIAS];
    }
}

/**
 * Compte les lignes de chaque table.
 *
 * @param {import('@libsql/client').Client} client - Base à lire.
 * @param {string[]} tables - Tables à compter.
 * @returns {Promise<Record<string, number>>} Nombre de lignes par table.
 */
export async function countRows(client, tables) {
    const counts = {};
    for (const table of tables) {
        const result = await client.execute(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`);
        counts[table] = Number(result.rows[0].count);
    }
    return counts;
}

/**
 * Écrit une sauvegarde dans un fichier SQLite vide : schéma complet de la source, tables choisies
 * (sans index) et métadonnées.
 *
 * @param {Object} options
 * @param {import('@libsql/client').Client} options.source - Base sauvegardée.
 * @param {import('@libsql/client').Client} options.file - Fichier SQLite de destination, vide.
 * @param {string[]} options.tables - Tables à copier.
 * @param {string} options.kind - Type de sauvegarde (`daily`, `monthly`, `manual`, `pre-restore`).
 * @param {(message: string) => void} [options.log] - Journal de progression.
 * @returns {Promise<Record<string, number>>} Nombre de lignes copiées par table.
 */
export async function writeBackup({ source, file, tables, kind, log = () => {} }) {
    const schema = await readUserSchema(source);
    const tableSchemas = new Map(schema.filter((entry) => entry.type === 'table').map((entry) => [entry.name, entry]));
    const unknownTables = tables.filter((table) => !tableSchemas.has(table));
    if (unknownTables.length > 0) throw new Error(`Tables absentes de la base : ${unknownTables.join(', ')}`);

    await file.batch(
        [
            `CREATE TABLE ${META_TABLE} (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
            `CREATE TABLE ${SCHEMA_TABLE} (type TEXT NOT NULL, name TEXT PRIMARY KEY, tbl_name TEXT NOT NULL, sql TEXT NOT NULL)`,
            ...schema.map((entry) => ({
                sql: `INSERT INTO ${SCHEMA_TABLE} (type, name, tbl_name, sql) VALUES (?, ?, ?, ?)`,
                args: [entry.type, entry.name, entry.tableName, entry.sql],
            })),
            ...tables.map((table) => tableSchemas.get(table).sql),
        ],
        'write',
    );

    const rowCounts = {};
    for (const table of tables) {
        const startedAt = Date.now();
        rowCounts[table] = await copyTable({
            source,
            target: file,
            table,
            onProgress: (copied) => {
                if (copied > 0 && copied % 500000 === 0)
                    log(`   … ${table} : ${copied.toLocaleString('fr-FR')} lignes`);
            },
        });
        log(
            `   ${table} : ${rowCounts[table].toLocaleString('fr-FR')} lignes (${((Date.now() - startedAt) / 1000).toFixed(1)} s)`,
        );
    }

    const meta = {
        format_version: String(BACKUP_FORMAT_VERSION),
        created_at: new Date().toISOString(),
        kind,
        tables: JSON.stringify(tables),
        row_counts: JSON.stringify(rowCounts),
    };
    await file.batch(
        Object.entries(meta).map(([key, value]) => ({
            sql: `INSERT INTO ${META_TABLE} (key, value) VALUES (?, ?)`,
            args: [key, value],
        })),
        'write',
    );
    return rowCounts;
}

/**
 * Lit les métadonnées et le schéma rangés dans une sauvegarde.
 *
 * @param {import('@libsql/client').Client} file - Fichier de sauvegarde ouvert.
 * @returns {Promise<{ meta: Record<string, string>, tables: string[], rowCounts: Record<string, number>, schema: { type: string, name: string, tableName: string, sql: string }[] }>}
 *   Le contenu décrit de la sauvegarde.
 * @throws {Error} Si le fichier n'est pas une sauvegarde au format connu.
 */
export async function readBackupContents(file) {
    let metaRows;
    try {
        metaRows = (await file.execute(`SELECT key, value FROM ${META_TABLE}`)).rows;
    } catch {
        throw new Error(`Ce fichier n'est pas une sauvegarde (table ${META_TABLE} absente).`);
    }
    const meta = Object.fromEntries(metaRows.map((row) => [String(row.key), String(row.value)]));
    if (meta.format_version !== String(BACKUP_FORMAT_VERSION)) {
        throw new Error(`Format de sauvegarde inconnu : ${meta.format_version ?? 'absent'}`);
    }
    const schemaRows = (await file.execute(`SELECT type, name, tbl_name, sql FROM ${SCHEMA_TABLE}`)).rows;
    return {
        meta,
        tables: JSON.parse(meta.tables),
        rowCounts: JSON.parse(meta.row_counts),
        schema: schemaRows.map((row) => ({
            type: String(row.type),
            name: String(row.name),
            tableName: String(row.tbl_name),
            sql: String(row.sql),
        })),
    };
}

/**
 * Compresse un fichier en gzip.
 *
 * @param {string} sourcePath - Fichier à compresser.
 * @param {string} destinationPath - Fichier `.gz` écrit.
 * @returns {Promise<void>}
 */
export async function gzipFile(sourcePath, destinationPath) {
    await pipeline(
        fs.createReadStream(sourcePath),
        zlib.createGzip({ level: 6 }),
        fs.createWriteStream(destinationPath),
    );
}

/**
 * Décompresse un fichier gzip.
 *
 * @param {string} sourcePath - Fichier `.gz`.
 * @param {string} destinationPath - Fichier décompressé écrit.
 * @returns {Promise<void>}
 */
export async function gunzipFile(sourcePath, destinationPath) {
    await pipeline(fs.createReadStream(sourcePath), zlib.createGunzip(), fs.createWriteStream(destinationPath));
}
