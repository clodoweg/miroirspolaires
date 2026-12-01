/**
 * Restauration de la base Turso depuis une sauvegarde
 *
 * Responsabilité principale :
 * - Lit une sauvegarde écrite par scripts/db/backup-db.mjs (fichier local .db.gz ou .db, ou objet
 *   du bucket R2 des sauvegardes) et liste son contenu.
 * - Remplace les tables choisies dans la base cible : vide la table puis recopie ses lignes,
 *   recrée la table et ses index s'ils manquent, puis compare les nombres de lignes.
 * - Avant d'écrire, sauvegarde l'état actuel des tables visées dans
 *   temp/backups/pre-restore-<date>.db.gz : une restauration ratée se défait avec ce fichier.
 *
 * WARNING: destructif. Les tables restaurées perdent toute ligne écrite après la sauvegarde
 * (une commande de la boutique, par exemple). Une table de plus de 5 000 lignes n'est pas remplacée
 * de façon atomique : un échec en cours de route la laisse partiellement remplie (relancer la
 * restauration, ou restaurer le fichier pre-restore).
 *
 * Effet distant : lecture sur R2 (R2_BACKUP_BUCKET_NAME, R2_ACCOUNT_ID, R2_BACKUP_ACCESS_KEY_ID et
 * R2_BACKUP_SECRET_ACCESS_KEY, sinon R2_ACCESS_KEY_ID et R2_SECRET_ACCESS_KEY) avec --list ou --from-r2. Écriture dans la base cible (par défaut
 * TURSO_DATABASE_URL et TURSO_AUTH_TOKEN), seulement avec --confirm.
 *
 * Options disponibles :
 *   <fichier>            : Sauvegarde locale (.db.gz ou .db).
 *   --from-r2=<clé>      : Sauvegarde sur R2 : clé complète (turso/daily/….db.gz), ou « latest »,
 *                          « latest-daily », « latest-monthly ».
 *   --list               : Liste les sauvegardes présentes sur R2, puis s'arrête.
 *   --tables=a,b         : Tables à restaurer.
 *   --all                : Restaure toutes les tables de la sauvegarde.
 *   --target=<url>       : Base cible (libsql://… ou file:…) au lieu de TURSO_DATABASE_URL. Jeton :
 *                          TURSO_TARGET_AUTH_TOKEN, sinon TURSO_AUTH_TOKEN (aucun pour file:).
 *   --dry-run            : Affiche le contenu de la sauvegarde et l'état de la cible, sans écrire.
 *   --confirm            : Obligatoire pour écrire (sans --dry-run ni --confirm, le script refuse).
 *
 * Exemples d'utilisation :
 *   node scripts/db/restore-db.mjs --list
 *   node scripts/db/restore-db.mjs --from-r2=latest-daily --dry-run
 *   node scripts/db/restore-db.mjs --from-r2=latest-daily --tables=shop_orders --confirm
 *   node scripts/db/restore-db.mjs temp/backups/2026-11-29T031700Z.db.gz --all --target=file:temp/check.db --confirm
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { parseCliArgs } from '../lib/args.mjs';
import { PROJECT_ROOT, loadEnv } from '../lib/env.mjs';
import { createR2Client, requireBackupR2Config } from '../lib/r2.mjs';
import { createTursoClient } from '../lib/turso.mjs';
import {
    BACKUP_PREFIX,
    copyTable,
    countRows,
    gunzipFile,
    gzipFile,
    readBackupContents,
    readUserSchema,
    writeBackup,
} from '../lib/db-backup.mjs';

const BACKUP_DIR = path.join(PROJECT_ROOT, 'temp/backups');

/**
 * Liste les sauvegardes du bucket R2, des plus anciennes aux plus récentes.
 *
 * @param {import('@aws-sdk/client-s3').S3Client} r2 - Client R2.
 * @param {string} bucket - Bucket des sauvegardes.
 * @returns {Promise<{ key: string, size: number }[]>} Les sauvegardes.
 */
async function listBackups(r2, bucket) {
    const backups = [];
    let continuationToken;
    do {
        const page = await r2.send(
            new ListObjectsV2Command({
                Bucket: bucket,
                Prefix: `${BACKUP_PREFIX}/`,
                ContinuationToken: continuationToken,
            }),
        );
        for (const object of page.Contents ?? []) backups.push({ key: object.Key, size: object.Size ?? 0 });
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
    // POURQUOI : trier sur le nom de fichier (horodatage) pour mêler quotidiennes et mensuelles.
    return backups.sort((a, b) => path.basename(a.key).localeCompare(path.basename(b.key)));
}

/**
 * Résout « latest », « latest-daily » ou « latest-monthly » en clé R2.
 *
 * @param {{ key: string }[]} backups - Sauvegardes triées.
 * @param {string} requested - Clé ou alias demandé.
 * @returns {string} La clé.
 */
function resolveBackupKey(backups, requested) {
    const aliases = { latest: '', 'latest-daily': 'daily/', 'latest-monthly': 'monthly/' };
    if (!(requested in aliases)) return requested;
    const candidates = backups.filter((backup) => backup.key.startsWith(`${BACKUP_PREFIX}/${aliases[requested]}`));
    if (candidates.length === 0) throw new Error(`Aucune sauvegarde pour « ${requested} ».`);
    return candidates[candidates.length - 1].key;
}

/**
 * Télécharge un objet R2 dans un fichier local.
 *
 * @param {import('@aws-sdk/client-s3').S3Client} r2 - Client R2.
 * @param {string} bucket - Bucket.
 * @param {string} key - Clé.
 * @param {string} destinationPath - Fichier écrit.
 * @returns {Promise<void>}
 */
async function downloadObject(r2, bucket, key, destinationPath) {
    const response = await r2.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    fs.writeFileSync(destinationPath, Buffer.from(await response.Body.transformToByteArray()));
}

/**
 * Ouvre la base cible.
 *
 * @param {string | undefined} targetUrl - Valeur de --target.
 * @returns {{ client: import('@libsql/client').Client, label: string }} Le client et son nom affiché.
 */
function openTarget(targetUrl) {
    if (!targetUrl) return { client: createTursoClient(), label: 'TURSO_DATABASE_URL (production)' };
    loadEnv();
    const authToken = targetUrl.startsWith('file:')
        ? undefined
        : process.env.TURSO_TARGET_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN;
    return { client: createClient({ url: targetUrl, authToken }), label: targetUrl };
}

async function main() {
    const { flags, values, positionals } = parseCliArgs(process.argv.slice(2), {
        flags: { list: ['--list'], all: ['--all'], dryRun: ['--dry-run'], confirm: ['--confirm'] },
        valueOptions: ['--from-r2', '--tables', '--target'],
    });

    let r2 = null;
    let bucket = null;
    if (flags.list || values['--from-r2']) {
        const r2Config = requireBackupR2Config();
        r2 = createR2Client(r2Config);
        bucket = r2Config.bucketName;
    }

    if (flags.list) {
        const backups = await listBackups(r2, bucket);
        if (backups.length === 0) console.log('Aucune sauvegarde sur R2.');
        for (const backup of backups) console.log(`${backup.key}  ${(backup.size / 1024 / 1024).toFixed(2)} Mo`);
        return;
    }

    if (!flags.dryRun && !flags.confirm)
        throw new Error('Ajouter --dry-run pour inspecter, ou --confirm pour restaurer.');
    if (flags.dryRun && flags.confirm) throw new Error('--dry-run et --confirm sont incompatibles.');
    if (flags.all === Boolean(values['--tables']) && !flags.dryRun) throw new Error('Choisir --tables=… ou --all.');
    if (positionals.length > 1 || (positionals.length === 1) === Boolean(values['--from-r2'])) {
        throw new Error('Indiquer soit un fichier local, soit --from-r2=<clé>.');
    }

    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    let archivePath;
    if (values['--from-r2']) {
        const key = resolveBackupKey(await listBackups(r2, bucket), values['--from-r2']);
        archivePath = path.join(BACKUP_DIR, `downloaded-${path.basename(key)}`);
        console.log(`☁️  Téléchargement de ${bucket}/${key}`);
        await downloadObject(r2, bucket, key, archivePath);
    } else {
        archivePath = path.resolve(positionals[0]);
        if (!fs.existsSync(archivePath)) throw new Error(`Fichier introuvable : ${archivePath}`);
    }

    let databasePath = archivePath;
    if (archivePath.endsWith('.gz')) {
        databasePath = archivePath.replace(/\.gz$/, '.restore.db');
        await gunzipFile(archivePath, databasePath);
    }

    const backupFile = createClient({ url: `file:${databasePath}` });
    const target = openTarget(values['--target']);
    try {
        const contents = await readBackupContents(backupFile);
        console.log(`📦 Sauvegarde ${contents.meta.kind} du ${contents.meta.created_at}`);

        const requestedTables =
            flags.all || !values['--tables']
                ? contents.tables
                : values['--tables']
                      .split(',')
                      .map((table) => table.trim())
                      .filter(Boolean);
        const missingTables = requestedTables.filter((table) => !contents.tables.includes(table));
        if (missingTables.length > 0) {
            throw new Error(
                `Tables absentes de cette sauvegarde : ${missingTables.join(', ')} (contenu : ${contents.tables.join(', ')})`,
            );
        }

        const targetSchema = await readUserSchema(target.client);
        const targetTables = new Set(targetSchema.filter((entry) => entry.type === 'table').map((entry) => entry.name));
        const existingTables = requestedTables.filter((table) => targetTables.has(table));
        const targetCounts = await countRows(target.client, existingTables);

        console.log(`🎯 Cible : ${target.label}`);
        for (const table of requestedTables) {
            const current = table in targetCounts ? targetCounts[table].toLocaleString('fr-FR') : 'table absente';
            console.log(
                `   ${table} : ${contents.rowCounts[table].toLocaleString('fr-FR')} lignes sauvegardées, ${current} dans la cible`,
            );
        }
        if (flags.dryRun) {
            console.log('🔍 [dry-run] Aucune écriture.');
            return;
        }

        if (existingTables.length > 0) {
            const safetyKey = `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
            const safetyPath = path.join(BACKUP_DIR, safetyKey);
            console.log(`🛟 Copie de sécurité de l'état actuel : ${path.relative(PROJECT_ROOT, safetyPath)}.gz`);
            const safetyFile = createClient({ url: `file:${safetyPath}` });
            try {
                await writeBackup({
                    source: target.client,
                    file: safetyFile,
                    tables: existingTables,
                    kind: 'pre-restore',
                });
            } finally {
                safetyFile.close();
            }
            await gzipFile(safetyPath, `${safetyPath}.gz`);
            fs.rmSync(safetyPath, { force: true });
        }

        const targetIndexes = new Set(
            targetSchema.filter((entry) => entry.type === 'index').map((entry) => entry.name),
        );
        let hasMismatch = false;
        for (const table of requestedTables) {
            if (!targetTables.has(table)) {
                const tableSql = contents.schema.find((entry) => entry.type === 'table' && entry.name === table).sql;
                await target.client.execute(tableSql);
                console.log(`   ➕ ${table} : table recréée`);
            }
            const copied = await copyTable({ source: backupFile, target: target.client, table, replaceExisting: true });
            const missingIndexes = contents.schema.filter(
                (entry) => entry.type === 'index' && entry.tableName === table && !targetIndexes.has(entry.name),
            );
            for (const index of missingIndexes) await target.client.execute(index.sql);

            const [restoredCount] = Object.values(await countRows(target.client, [table]));
            const isMatching = restoredCount === contents.rowCounts[table] && copied === restoredCount;
            hasMismatch ||= !isMatching;
            const indexNote = missingIndexes.length > 0 ? `, ${missingIndexes.length} index recréé(s)` : '';
            console.log(
                `   ${isMatching ? '✅' : '❌'} ${table} : ${restoredCount.toLocaleString('fr-FR')} lignes${indexNote}`,
            );
        }
        if (hasMismatch) throw new Error('Nombre de lignes différent de la sauvegarde après restauration.');
        console.log('✅ Restauration terminée.');
    } finally {
        backupFile.close();
        target.client.close();
        if (databasePath !== archivePath) fs.rmSync(databasePath, { force: true });
    }
}

main().catch((error) => {
    console.error(`❌ ${error.message}`);
    process.exit(1);
});
