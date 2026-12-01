/**
 * Sauvegarde de la base Turso
 *
 * Responsabilité principale :
 * - Copie les tables de Turso dans un fichier SQLite (schéma complet, données, métadonnées),
 *   compressé en gzip, sous temp/backups/ (format décrit dans scripts/lib/db-backup.mjs).
 * - Par défaut, laisse de côté variable_stars et variable_stars_gaia, régénérables et trop
 *   coûteuses en lectures pour une sauvegarde quotidienne (voir REGENERABLE_TABLES).
 * - Avec --upload : envoie le fichier dans le bucket R2 privé des sauvegardes
 *   (R2_BACKUP_BUCKET_NAME, jamais le bucket public des images), sous turso/daily/ ou
 *   turso/monthly/, puis supprime les plus anciennes (30 quotidiennes, 3 mensuelles conservées).
 * - Avec --auto (exige --upload) : choisit d'après le bucket. Sauvegarde complète s'il n'y en a pas
 *   encore ce mois-ci, quotidienne s'il n'y a rien du jour, sinon rien (règles dans
 *   src/lib/admin/backup-schedule.mjs). Mode des passages planifiés de backup-db.yml : un passage
 *   abandonné par GitHub est rattrapé par le suivant.
 *
 * WARNING: la sauvegarde contient des données personnelles (commandes et demandes de la boutique :
 * noms, e-mails, téléphones). Elle ne doit jamais aller dans un bucket public.
 *
 * Effet distant : lecture seule sur Turso (TURSO_DATABASE_URL, TURSO_AUTH_TOKEN). Avec --upload :
 * écriture et suppression sous turso/ dans le bucket R2_BACKUP_BUCKET_NAME (R2_ACCOUNT_ID,
 * R2_BACKUP_ACCESS_KEY_ID et R2_BACKUP_SECRET_ACCESS_KEY, sinon R2_ACCESS_KEY_ID et R2_SECRET_ACCESS_KEY).
 * Lancé aussi depuis /admin/infra/sauvegardes (entrée backup-db de SCRIPTS). Coût Turso : environ 82 000 lignes lues sans --full,
 * environ 5,5 millions avec.
 *
 * Options disponibles :
 *   --full           : Inclut toutes les tables (sauvegarde mensuelle, type « monthly »).
 *   --tables=a,b     : Ne sauvegarde que ces tables (type « manual »). Incompatible avec --full.
 *   --upload         : Envoie la sauvegarde sur R2 puis applique la rotation.
 *   --auto           : Avec --upload, choisit complète, quotidienne ou rien selon le bucket.
 *                      Incompatible avec --full et --tables.
 *   --dry-run        : Avec --upload, crée le fichier mais n'envoie ni ne supprime rien sur R2 ;
 *                      affiche la clé visée et les sauvegardes que la rotation supprimerait.
 *
 * Exemples d'utilisation :
 *   node scripts/db/backup-db.mjs                          # quotidienne, en local seulement
 *   node scripts/db/backup-db.mjs --tables=shop_orders,shop_settings
 *   node scripts/db/backup-db.mjs --upload --dry-run
 *   node scripts/db/backup-db.mjs --full --upload          # complète
 *   node scripts/db/backup-db.mjs --upload --auto          # passages planifiés (GitHub Actions)
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { parseCliArgs } from '../lib/args.mjs';
import { PROJECT_ROOT } from '../lib/env.mjs';
import { createR2Client, requireBackupR2Config } from '../lib/r2.mjs';
import { createTursoClient } from '../lib/turso.mjs';
import {
    BACKUP_PREFIX,
    REGENERABLE_TABLES,
    RETENTION,
    buildBackupKey,
    chooseAutoBackupKind,
    gzipFile,
    readUserSchema,
    selectKeysToPrune,
    writeBackup,
} from '../lib/db-backup.mjs';

const BACKUP_DIR = path.join(PROJECT_ROOT, 'temp/backups');

/**
 * Liste les clés R2 sous un préfixe (toutes les pages).
 *
 * @param {import('@aws-sdk/client-s3').S3Client} r2 - Client R2.
 * @param {string} bucket - Bucket.
 * @param {string} prefix - Préfixe.
 * @returns {Promise<string[]>} Les clés.
 */
async function listKeys(r2, bucket, prefix) {
    const keys = [];
    let continuationToken;
    do {
        const page = await r2.send(
            new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: continuationToken }),
        );
        for (const object of page.Contents ?? []) keys.push(object.Key);
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
    return keys;
}

async function main() {
    const { flags, values } = parseCliArgs(process.argv.slice(2), {
        flags: { full: ['--full'], upload: ['--upload'], dryRun: ['--dry-run'], auto: ['--auto'] },
        valueOptions: ['--tables'],
    });
    if (flags.full && values['--tables']) throw new Error('--full et --tables sont incompatibles.');
    if (flags.auto && (flags.full || values['--tables']))
        throw new Error('--auto choisit seul : sans --full ni --tables.');
    if (flags.auto && !flags.upload) throw new Error('--auto lit le bucket : ajouter --upload.');

    // POURQUOI : vérifier la configuration R2 avant de lire Turso, pour ne pas consommer des
    // lectures si l'envoi est voué à l'échec.
    const r2Config = flags.upload ? requireBackupR2Config() : null;

    let kind = flags.full ? 'monthly' : values['--tables'] ? 'manual' : 'daily';
    if (flags.auto) {
        const autoKind = chooseAutoBackupKind(
            await listKeys(createR2Client(r2Config), r2Config.bucketName, `${BACKUP_PREFIX}/`),
            new Date(),
        );
        if (autoKind === null) {
            console.log('⏭️  Sauvegarde du jour et complète du mois déjà présentes : rien à faire.');
            return;
        }
        kind = autoKind;
        console.log(`🤖 Mode automatique : sauvegarde ${kind === 'monthly' ? 'complète' : 'quotidienne'}.`);
    }
    const isFull = kind === 'monthly';

    const source = createTursoClient();
    const allTables = (await readUserSchema(source))
        .filter((entry) => entry.type === 'table')
        .map((entry) => entry.name);
    const tables = values['--tables']
        ? values['--tables']
              .split(',')
              .map((table) => table.trim())
              .filter(Boolean)
        : isFull
          ? allTables
          : allTables.filter((table) => !REGENERABLE_TABLES.includes(table));

    const createdAt = new Date();
    const key = buildBackupKey(kind, createdAt);
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const databasePath = path.join(BACKUP_DIR, path.basename(key, '.gz'));
    const archivePath = `${databasePath}.gz`;
    fs.rmSync(databasePath, { force: true });

    console.log(`💾 Sauvegarde ${kind} de ${tables.length} tables vers ${path.relative(PROJECT_ROOT, archivePath)}`);
    const file = createClient({ url: `file:${databasePath}` });
    let rowCounts;
    try {
        rowCounts = await writeBackup({ source, file, tables, kind, log: (message) => console.log(message) });
    } finally {
        file.close();
        source.close();
    }
    await gzipFile(databasePath, archivePath);
    fs.rmSync(databasePath, { force: true });

    const totalRows = Object.values(rowCounts).reduce((sum, count) => sum + count, 0);
    const archiveSize = fs.statSync(archivePath).size;
    console.log(
        `✅ ${totalRows.toLocaleString('fr-FR')} lignes, ${(archiveSize / 1024 / 1024).toFixed(2)} Mo compressés`,
    );

    if (!flags.upload) return;

    const r2 = createR2Client(r2Config);
    const bucket = r2Config.bucketName;
    if (flags.dryRun) {
        console.log(`🔍 [dry-run] Envoi prévu : ${bucket}/${key}`);
    } else {
        await r2.send(
            new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: fs.readFileSync(archivePath),
                ContentType: 'application/gzip',
                Metadata: { kind, 'total-rows': String(totalRows) },
            }),
        );
        console.log(`☁️  Envoyée : ${bucket}/${key}`);
    }

    // POURQUOI : la rotation ne touche que le type de la sauvegarde du jour ; les sauvegardes
    // « manual » ne sont jamais supprimées automatiquement.
    const keep = RETENTION[kind];
    if (keep === undefined) return;
    const existingKeys = await listKeys(r2, bucket, `${BACKUP_PREFIX}/${kind}/`);
    if (flags.dryRun && !existingKeys.includes(key)) existingKeys.push(key);
    const keysToPrune = selectKeysToPrune(existingKeys, keep);
    if (keysToPrune.length === 0) {
        console.log(`🗂️  Rotation : ${existingKeys.length}/${keep} sauvegardes ${kind}, rien à supprimer`);
        return;
    }
    if (flags.dryRun) {
        console.log(`🔍 [dry-run] Rotation : suppression prévue de ${keysToPrune.join(', ')}`);
        return;
    }
    await r2.send(
        new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keysToPrune.map((Key) => ({ Key })) } }),
    );
    console.log(`🗑️  Rotation : ${keysToPrune.length} sauvegarde(s) ${kind} supprimée(s)`);
}

main().catch((error) => {
    console.error(`❌ ${error.message}`);
    process.exit(1);
});
