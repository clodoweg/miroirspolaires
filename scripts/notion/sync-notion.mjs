/**
 * Synchronisation des bases de suivi Notion
 *
 * Responsabilité principale :
 * - Met à jour les bases Notion de suivi du site (page « Miroirs Polaires — Suivi ») à partir des
 *   sources du dépôt et de Turso : astrophotos (CSV AstroBin), articles, voyages, vidéos
 *   (`src/content/`), envois de la lettre d'information, commandes, remises en main propre et
 *   mouvements de stock de la boutique, tâches et journal des écritures de l'admin.
 * - Crée dans chaque base les propriétés que les fiches utilisent et qui y manquent (avec leur type).
 * - Crée les fiches manquantes, met à jour les propriétés modifiées et, pour les astrophotos,
 *   articles, voyages et vidéos, réécrit le corps de la page (texte, photos en lien vers R2,
 *   vidéos YouTube) quand le contenu source a changé.
 * - Une empreinte par fiche (propriété « Empreinte (sync) ») évite de réécrire ce qui n'a pas changé.
 * - Ne touche jamais à la propriété « Notes », réservée aux annotations à la main.
 *
 * WARNING: le corps des pages des bases éditoriales est géré par ce script ; une modification faite
 * à la main dans Notion est écrasée dès que la source change. Annoter dans « Notes ».
 * WARNING: aucune donnée personnelle (clients, abonnés) n'est envoyée, voir `scripts/lib/notion-sources.mjs`.
 *
 * Variables d'environnement :
 *   NOTION_TOKEN                          Jeton de l'intégration Notion (obligatoire).
 *   TURSO_DATABASE_URL, TURSO_AUTH_TOKEN  Lecture des tables Turso (bases newsletter, orders, pickups,
 *                                         stock, jobs, audit).
 *   PUBLIC_R2_URL                         URL publique de R2 (défaut : https://pub-r2.miroirspolaires.fr).
 *
 * Options disponibles :
 *   --dry-run          : Affiche ce qui serait créé, modifié ou archivé, sans rien écrire dans Notion.
 *   --force            : Réécrit toutes les fiches et tous les corps de page, même inchangés.
 *   --only=<bases>     : Limite aux bases listées, séparées par des virgules, parmi astro, blog, voyages,
 *                        videos, newsletter, orders, pickups, stock, jobs, audit.
 *   --archive-orphans  : Archive (corbeille Notion, restaurable 30 jours) les fiches qui n'existent plus
 *                        dans la source ou n'ont pas de clé. Sans cette option, elles sont seulement listées.
 *
 * Exemples d'utilisation :
 *   npm run sync-notion -- --dry-run
 *   npm run sync-notion
 *   node scripts/notion/sync-notion.mjs --only=blog,voyages
 *   node scripts/notion/sync-notion.mjs --only=astro --force
 *   node scripts/notion/sync-notion.mjs --archive-orphans --dry-run
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseCliArgs } from '../lib/args.mjs';
import { loadEnv, PROJECT_ROOT } from '../lib/env.mjs';
import {
    createNotionClient,
    markdownToBlocks,
    MAX_BLOCKS_PER_REQUEST,
    prop,
    queryAllPages,
    replacePageContent,
} from '../lib/notion.mjs';
import {
    collectAstroItems,
    collectContentItems,
    collectTursoItems,
    createImageResolver,
    SITE_URL,
} from '../lib/notion-sources.mjs';
import { createTursoClient } from '../lib/turso.mjs';

const FINGERPRINT_PROPERTY = 'Empreinte (sync)';
const TURSO_BASES = ['newsletter', 'orders', 'pickups', 'stock', 'jobs', 'audit'];
const DEFAULT_R2_URL = 'https://pub-r2.miroirspolaires.fr';

/**
 * Empreinte courte d'une valeur JSON.
 *
 * @param {unknown} value - Valeur à résumer.
 * @returns {string} Les 16 premiers caractères hexadécimaux du SHA-256.
 */
export function fingerprint(value) {
    return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

/**
 * Lit la clé d'une fiche Notion d'après le type de sa propriété clé.
 *
 * @param {any} page - Page Notion.
 * @param {string} keyProperty - Nom de la propriété clé.
 * @returns {string | number | null} La clé, ou `null` si elle est vide.
 */
export function readKey(page, keyProperty) {
    const value = page.properties?.[keyProperty];
    if (!value) return null;
    if (value.type === 'url') return value.url || null;
    if (value.type === 'number') return value.number ?? null;
    if (value.type === 'rich_text') return value.rich_text.map((part) => part.plain_text).join('') || null;
    return null;
}

function readFingerprint(page) {
    const value = page.properties?.[FINGERPRINT_PROPERTY];
    const text = value?.rich_text?.map((part) => part.plain_text).join('') ?? '';
    const [, propertiesHash = '', contentHash = ''] = text.match(/^p:(\w*) c:(\w*)$/) ?? [];
    return { propertiesHash, contentHash };
}

/**
 * Type Notion de chaque propriété écrite par les fiches (`select`, `date`, `number`…), titre exclu.
 *
 * POURQUOI : une propriété ajoutée côté source (comme « Mode » des remises en main propre) est créée dans la base
 * Notion avec le bon type au lieu de faire échouer chaque fiche.
 */
function collectPropertyTypes(items) {
    const types = new Map();
    for (const item of items) {
        for (const [name, value] of Object.entries(item.properties)) {
            const [type] = Object.keys(value ?? {});
            if (type && type !== 'title' && !types.has(name)) types.set(name, type);
        }
    }
    return types;
}

async function ensureProperties(notion, databaseId, types, isDryRun) {
    const database = await notion.request('GET', `/databases/${databaseId}`);
    const missing = [...types.keys()].filter((name) => !database.properties[name]);
    if (missing.length === 0) return;
    console.log(`  + propriétés ajoutées : ${missing.join(', ')}${isDryRun ? ' (simulation)' : ''}`);
    if (isDryRun) return;
    await notion.request('PATCH', `/databases/${databaseId}`, {
        properties: Object.fromEntries(missing.map((name) => [name, { [types.get(name)]: {} }])),
    });
}

async function syncBase(notion, name, config, items, options) {
    const stats = { created: 0, updated: 0, rewritten: 0, unchanged: 0, orphans: 0, errors: 0 };
    const propertyTypes = collectPropertyTypes(items);
    propertyTypes.set(FINGERPRINT_PROPERTY, 'rich_text');
    if (config.keyProperty === 'Clé source') propertyTypes.set('Clé source', 'rich_text');
    await ensureProperties(notion, config.databaseId, propertyTypes, options.isDryRun);

    const pages = await queryAllPages(notion, config.databaseId);
    const pagesByKey = new Map();
    const orphans = [];
    for (const page of pages) {
        const key = readKey(page, config.keyProperty);
        if (key === null || pagesByKey.has(key)) orphans.push(page);
        else pagesByKey.set(key, page);
    }

    for (const item of items) {
        try {
            const blocks = config.managedContent ? markdownToBlocks(item.content ?? '', { siteUrl: SITE_URL }) : [];
            const propertiesHash = fingerprint({ properties: item.properties, cover: item.cover ?? null });
            const contentHash = config.managedContent ? fingerprint(blocks) : '';
            const properties = {
                ...item.properties,
                [FINGERPRINT_PROPERTY]: prop.text(`p:${propertiesHash} c:${contentHash}`),
            };
            const cover = item.cover ? { type: 'external', external: { url: item.cover } } : undefined;
            const page = pagesByKey.get(item.key);
            pagesByKey.delete(item.key);

            if (!page) {
                stats.created++;
                console.log(`  + ${item.key}`);
                if (options.isDryRun) continue;
                const created = await notion.request('POST', '/pages', {
                    parent: { database_id: config.databaseId },
                    properties,
                    ...(cover ? { cover } : {}),
                    children: blocks.slice(0, MAX_BLOCKS_PER_REQUEST),
                });
                for (let index = MAX_BLOCKS_PER_REQUEST; index < blocks.length; index += MAX_BLOCKS_PER_REQUEST) {
                    await notion.request('PATCH', `/blocks/${created.id}/children`, {
                        children: blocks.slice(index, index + MAX_BLOCKS_PER_REQUEST),
                    });
                }
                continue;
            }

            const previous = readFingerprint(page);
            const propertiesChanged = options.isForced || previous.propertiesHash !== propertiesHash;
            const contentChanged = config.managedContent && (options.isForced || previous.contentHash !== contentHash);
            if (!propertiesChanged && !contentChanged) {
                stats.unchanged++;
                continue;
            }
            if (contentChanged) stats.rewritten++;
            else stats.updated++;
            console.log(`  ~ ${item.key}${contentChanged ? ' (contenu)' : ''}`);
            if (options.isDryRun) continue;
            // POURQUOI : le corps d'abord, l'empreinte ensuite ; un échec en cours de route laisse
            // l'ancienne empreinte, donc la fiche sera reprise au prochain passage.
            if (contentChanged) await replacePageContent(notion, page.id, blocks);
            await notion.request('PATCH', `/pages/${page.id}`, { properties, ...(cover ? { cover } : {}) });
        } catch (error) {
            stats.errors++;
            console.error(`  ❌ ${item.key} : ${error.message}`);
        }
    }

    orphans.push(...pagesByKey.values());
    for (const page of orphans) {
        stats.orphans++;
        const label = readKey(page, config.keyProperty) ?? page.id;
        console.log(`  ? absente de la source : ${label}${options.shouldArchiveOrphans ? ' → archivée' : ''}`);
        if (options.shouldArchiveOrphans && !options.isDryRun) {
            await notion.request('PATCH', `/pages/${page.id}`, { archived: true });
        }
    }

    console.log(
        `  ${name} : ${stats.created} créées, ${stats.updated} mises à jour, ${stats.rewritten} contenus réécrits, ` +
            `${stats.unchanged} inchangées, ${stats.orphans} hors source, ${stats.errors} erreurs`,
    );
    return stats;
}

async function main() {
    const { flags, values } = parseCliArgs(process.argv.slice(2), {
        flags: { dryRun: ['--dry-run'], force: ['--force'], archiveOrphans: ['--archive-orphans'] },
        valueOptions: ['--only'],
    });
    loadEnv();

    const configs = JSON.parse(
        fs.readFileSync(path.join(PROJECT_ROOT, 'scripts/notion/notion-databases.json'), 'utf8'),
    );
    const requested = values['--only']
        ? values['--only']
              .split(',')
              .map((name) => name.trim())
              .filter(Boolean)
        : Object.keys(configs);
    const unknown = requested.filter((name) => !configs[name]);
    if (unknown.length) {
        console.error(`❌ Base inconnue : ${unknown.join(', ')} (attendu : ${Object.keys(configs).join(', ')})`);
        process.exit(1);
    }
    const token = process.env.NOTION_TOKEN;
    if (!token) {
        console.error("❌ NOTION_TOKEN manquant (jeton de l'intégration Notion, voir docs/notion.md)");
        process.exit(1);
    }

    const notion = createNotionClient({ token });
    const resolveImage = createImageResolver(
        JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'src/data/web-images.json'), 'utf8')),
        process.env.PUBLIC_R2_URL || DEFAULT_R2_URL,
    );
    const options = { isDryRun: flags.dryRun, isForced: flags.force, shouldArchiveOrphans: flags.archiveOrphans };
    if (options.isDryRun) console.log('Simulation : rien ne sera écrit dans Notion.');

    const itemsByBase = {};
    if (requested.some((name) => ['blog', 'voyages', 'videos'].includes(name))) {
        Object.assign(itemsByBase, collectContentItems(PROJECT_ROOT, resolveImage));
    }
    if (requested.includes('astro')) itemsByBase.astro = collectAstroItems(PROJECT_ROOT, resolveImage);
    if (requested.some((name) => TURSO_BASES.includes(name))) {
        Object.assign(itemsByBase, await collectTursoItems(createTursoClient()));
    }

    let errorCount = 0;
    for (const name of requested) {
        console.log(`\n${name} (${itemsByBase[name].length} fiches)`);
        const stats = await syncBase(notion, name, configs[name], itemsByBase[name], options);
        errorCount += stats.errors;
    }
    if (errorCount > 0) {
        console.error(`\n❌ ${errorCount} fiche(s) en erreur`);
        process.exit(1);
    }
    console.log('\n✅ Synchronisation Notion terminée');
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
    main().catch((error) => {
        console.error(`❌ ${error.message}`);
        process.exit(1);
    });
}
