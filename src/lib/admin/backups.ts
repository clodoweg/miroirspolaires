/**
 * État des sauvegardes Turso pour l'admin.
 *
 * Responsabilité : lister le bucket R2 privé des sauvegardes (`R2_BACKUP_BUCKET_NAME`, préfixe `turso/`) et
 * en tirer l'état affiché par `/admin/infra/sauvegardes` et le tableau de bord (`summarizeBackups`). Lecture
 * seule : les sauvegardes se lancent par l'entrée `backup-db` de `SCRIPTS`, et se restaurent seulement en
 * ligne de commande (`scripts/db/restore-db.mjs`).
 *
 * WARNING: sécurité. Le bucket contient les données personnelles de la boutique. Seuls les noms, tailles et
 * métadonnées des objets sortent d'ici, jamais leur contenu ni une URL présignée.
 */
import { HeadObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { BACKUP_PREFIX, summarizeBackups, type BackupObject, type BackupSummary } from './backup-schedule.mjs';

export type { BackupSummary };

export interface BackupStatus extends Partial<BackupSummary> {
    /** `false` quand les variables du bucket des sauvegardes manquent sur ce déploiement. */
    configured: boolean;
    /** Variables absentes (noms seulement). */
    missingVariables?: string[];
}

interface BackupBucket {
    client: Pick<S3Client, 'send'>;
    bucket: string;
}

/**
 * Lit la configuration du bucket des sauvegardes.
 *
 * POURQUOI : `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` sont préférées (jeton limité à ce
 * bucket) ; à défaut, les clés R2 générales servent, comme dans `scripts/lib/r2.mjs`.
 *
 * @param env - Variables d'environnement (injectables pour les tests).
 * @returns Le client et le bucket, ou la liste des variables manquantes.
 */
export function resolveBackupBucket(
    env: Record<string, string | undefined> = process.env,
): BackupBucket | { missingVariables: string[] } {
    const hasBackupKeys = Boolean(env.R2_BACKUP_ACCESS_KEY_ID && env.R2_BACKUP_SECRET_ACCESS_KEY);
    const accessKeyVariable = hasBackupKeys ? 'R2_BACKUP_ACCESS_KEY_ID' : 'R2_ACCESS_KEY_ID';
    const secretKeyVariable = hasBackupKeys ? 'R2_BACKUP_SECRET_ACCESS_KEY' : 'R2_SECRET_ACCESS_KEY';
    const required = ['R2_ACCOUNT_ID', 'R2_BACKUP_BUCKET_NAME', accessKeyVariable, secretKeyVariable];
    const missingVariables = required.filter((name) => !env[name]);
    if (missingVariables.length > 0) return { missingVariables };
    // WARNING: jamais le bucket public des images, même par erreur de configuration.
    if (env.R2_BACKUP_BUCKET_NAME === env.R2_BUCKET_NAME) return { missingVariables: ['R2_BACKUP_BUCKET_NAME'] };
    return {
        bucket: env.R2_BACKUP_BUCKET_NAME as string,
        client: new S3Client({
            region: 'auto',
            endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
            credentials: {
                accessKeyId: env[accessKeyVariable] as string,
                secretAccessKey: env[secretKeyVariable] as string,
            },
        }),
    };
}

/**
 * Liste les sauvegardes et lit le nombre de lignes de chacune (métadonnée `total-rows`).
 *
 * POURQUOI un HEAD par objet : la liste S3 ne renvoie pas les métadonnées. Le bucket garde au plus une
 * trentaine de sauvegardes (rotation), le coût reste négligeable.
 *
 * @param target - Client et bucket.
 * @returns Les objets sous `turso/`.
 */
export async function listBackupObjects({ client, bucket }: BackupBucket): Promise<BackupObject[]> {
    const objects: { key: string; size: number }[] = [];
    let continuationToken: string | undefined;
    do {
        const page = await client.send(
            new ListObjectsV2Command({
                Bucket: bucket,
                Prefix: `${BACKUP_PREFIX}/`,
                ContinuationToken: continuationToken,
            }),
        );
        for (const object of page.Contents ?? []) {
            if (object.Key) objects.push({ key: object.Key, size: object.Size ?? 0 });
        }
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);

    return Promise.all(
        objects.map(async (object) => {
            const head = await client
                .send(new HeadObjectCommand({ Bucket: bucket, Key: object.key }))
                .catch(() => null);
            const rows = Number(head?.Metadata?.['total-rows']);
            return { ...object, totalRows: Number.isFinite(rows) ? rows : null };
        }),
    );
}

/**
 * État des sauvegardes.
 *
 * @param options.env - Variables d'environnement (tests).
 * @param options.now - Date de référence (tests).
 * @param options.bucket - Client et bucket déjà résolus (tests).
 * @returns `configured: false` et les variables manquantes, ou le résumé du bucket.
 * @throws Si R2 répond en erreur (bucket ou jeton invalide).
 */
export async function loadBackupStatus(
    options: { env?: Record<string, string | undefined>; now?: Date; bucket?: BackupBucket } = {},
): Promise<BackupStatus> {
    const target = options.bucket ?? resolveBackupBucket(options.env);
    if ('missingVariables' in target) return { configured: false, missingVariables: target.missingVariables };
    const objects = await listBackupObjects(target);
    return { configured: true, ...summarizeBackups(objects, options.now ?? new Date()) };
}
