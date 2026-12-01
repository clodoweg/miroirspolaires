/**
 * Accès à Cloudflare R2 (API S3) pour les scripts
 *
 * Responsabilité : lire et vérifier les variables R2 du `.env`, et créer le client S3.
 * Remplace les copies du même code dans les scripts de `scripts/r2/`, `scripts/build/` et
 * `scripts/pipeline/`.
 *
 * Ce module n'est pas une CLI : il est importé par les scripts de `scripts/`.
 */

import { S3Client } from '@aws-sdk/client-s3';
import { loadEnv } from './env.mjs';

/**
 * @typedef {Object} R2Config
 * @property {string} accountId
 * @property {string} accessKeyId
 * @property {string} secretAccessKey
 * @property {string} bucketName
 */

/**
 * Lit la configuration R2 et arrête le script (code 1) si une variable manque.
 *
 * WARNING: pas de bucket par défaut, pour ne jamais lire ni écrire dans un mauvais bucket.
 *
 * @param {Object} [options]
 * @param {string} [options.bucketVariable='R2_BUCKET_NAME'] - Variable qui nomme le bucket
 *   (`R2_BACKUP_BUCKET_NAME` pour les sauvegardes Turso, rangées hors du bucket public des images).
 * @param {string} [options.accessKeyVariable='R2_ACCESS_KEY_ID'] - Variable de l'identifiant de clé.
 * @param {string} [options.secretKeyVariable='R2_SECRET_ACCESS_KEY'] - Variable du secret de clé.
 * @returns {R2Config} La configuration complète.
 */
export function requireR2Config({
    bucketVariable = 'R2_BUCKET_NAME',
    accessKeyVariable = 'R2_ACCESS_KEY_ID',
    secretKeyVariable = 'R2_SECRET_ACCESS_KEY',
} = {}) {
    loadEnv();
    const config = {
        accountId: process.env.R2_ACCOUNT_ID,
        accessKeyId: process.env[accessKeyVariable],
        secretAccessKey: process.env[secretKeyVariable],
        bucketName: process.env[bucketVariable],
    };
    const missing = [
        ['R2_ACCOUNT_ID', config.accountId],
        [accessKeyVariable, config.accessKeyId],
        [secretKeyVariable, config.secretAccessKey],
        [bucketVariable, config.bucketName],
    ]
        .filter(([, value]) => !value)
        .map(([name]) => name);
    if (missing.length > 0) {
        console.error(`❌ Variables R2 manquantes dans .env : ${missing.join(', ')}`);
        process.exit(1);
    }
    return config;
}

/**
 * Configuration R2 du bucket privé des sauvegardes Turso (`R2_BACKUP_BUCKET_NAME`).
 *
 * POURQUOI : le jeton `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` est limité à ce bucket ; à défaut,
 * les clés R2 générales servent, si elles y ont accès.
 *
 * WARNING: refuse un bucket de sauvegarde égal à `R2_BUCKET_NAME` (bucket public des images) : les sauvegardes
 * contiennent les données personnelles de la boutique.
 *
 * @returns {R2Config} La configuration complète.
 */
export function requireBackupR2Config() {
    loadEnv();
    const hasBackupKeys = Boolean(process.env.R2_BACKUP_ACCESS_KEY_ID && process.env.R2_BACKUP_SECRET_ACCESS_KEY);
    const config = requireR2Config({
        bucketVariable: 'R2_BACKUP_BUCKET_NAME',
        accessKeyVariable: hasBackupKeys ? 'R2_BACKUP_ACCESS_KEY_ID' : 'R2_ACCESS_KEY_ID',
        secretKeyVariable: hasBackupKeys ? 'R2_BACKUP_SECRET_ACCESS_KEY' : 'R2_SECRET_ACCESS_KEY',
    });
    if (config.bucketName === process.env.R2_BUCKET_NAME) {
        console.error(
            '❌ R2_BACKUP_BUCKET_NAME désigne le bucket des images : refus d’y ranger des données personnelles.',
        );
        process.exit(1);
    }
    return config;
}

/**
 * Crée le client S3 pointant vers R2.
 *
 * @param {R2Config} config - Configuration renvoyée par `requireR2Config()`.
 * @returns {S3Client} Le client.
 */
export function createR2Client(config) {
    return new S3Client({
        region: 'auto',
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
}
