// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import {
    buildBackupKey,
    buildInsertStatements,
    buildMultiRowInsert,
    copyTable,
    gunzipFile,
    gzipFile,
    quoteIdentifier,
    readBackupContents,
    selectKeysToPrune,
    writeBackup,
} from './db-backup.mjs';

describe('db-backup : fonctions pures', () => {
    it('quoteIdentifier double les guillemets internes', () => {
        expect(quoteIdentifier('shop_orders')).toBe('"shop_orders"');
        expect(quoteIdentifier('a"b')).toBe('"a""b"');
    });

    it('buildMultiRowInsert aplatit les valeurs dans l’ordre des colonnes', () => {
        expect(
            buildMultiRowInsert(
                't',
                ['a', 'b'],
                [
                    [1, 'x'],
                    [2, null],
                ],
            ),
        ).toEqual({
            sql: 'INSERT INTO "t" ("a", "b") VALUES (?, ?), (?, ?)',
            args: [1, 'x', 2, null],
        });
    });

    it('buildInsertStatements reste sous la limite de paramètres de SQLite', () => {
        const columns = Array.from({ length: 14 }, (_, index) => `c${index}`);
        const rows = Array.from({ length: 5000 }, () => columns.map(() => 0));
        const statements = buildInsertStatements('t', columns, rows);
        expect(statements.every((statement) => statement.args.length <= 32000)).toBe(true);
        expect(statements.reduce((sum, statement) => sum + statement.args.length, 0)).toBe(5000 * 14);
        expect(buildInsertStatements('t', ['a'], [])).toEqual([]);
    });

    it('buildBackupKey range par type avec un horodatage triable', () => {
        const date = new Date('2026-11-29T03:17:05.123Z');
        expect(buildBackupKey('daily', date)).toBe('turso/daily/2026-11-29T031705Z.db.gz');
        expect(buildBackupKey('monthly', date)).toBe('turso/monthly/2026-11-29T031705Z.db.gz');
    });

    it('selectKeysToPrune garde les plus récentes', () => {
        const keys = ['turso/daily/2026-11-03.db.gz', 'turso/daily/2026-11-01.db.gz', 'turso/daily/2026-11-02.db.gz'];
        expect(selectKeysToPrune(keys, 2)).toEqual(['turso/daily/2026-11-01.db.gz']);
        expect(selectKeysToPrune(keys, 5)).toEqual([]);
    });
});

describe('db-backup : copie entre bases SQLite', () => {
    let directory;
    let source;
    let target;

    beforeEach(async () => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'db-backup-test-'));
        source = createClient({ url: `file:${path.join(directory, 'source.db')}` });
        target = createClient({ url: `file:${path.join(directory, 'target.db')}` });
        await source.batch(
            [
                'CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT)',
                'CREATE INDEX items_name ON items (name)',
                'CREATE TABLE other (key TEXT PRIMARY KEY, value TEXT)',
                ...Array.from({ length: 23 }, (_, index) => ({
                    sql: 'INSERT INTO items (name, note) VALUES (?, ?)',
                    args: [`item-${index}`, index % 2 ? null : 'é"\'x'],
                })),
                "INSERT INTO other VALUES ('k', 'v')",
            ],
            'write',
        );
        await source.execute('DELETE FROM items WHERE id = 5');
    });

    afterEach(() => {
        source.close();
        target.close();
        fs.rmSync(directory, { recursive: true, force: true });
    });

    it('copyTable recopie toutes les pages, trous de rowid compris', async () => {
        await target.execute(
            'CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT)',
        );
        const copied = await copyTable({ source, target, table: 'items', pageSize: 5 });
        expect(copied).toBe(22);
        const [sourceRows, targetRows] = await Promise.all(
            [source, target].map(async (client) =>
                (await client.execute('SELECT * FROM items ORDER BY id')).rows.map((row) => Array.from(row)),
            ),
        );
        expect(targetRows).toEqual(sourceRows);
    });

    it('copyTable remplace le contenu existant si demandé', async () => {
        await target.batch(
            ['CREATE TABLE other (key TEXT PRIMARY KEY, value TEXT)', "INSERT INTO other VALUES ('k', 'ancienne')"],
            'write',
        );
        await copyTable({ source, target, table: 'other', replaceExisting: true });
        expect((await target.execute('SELECT value FROM other')).rows.map((row) => row.value)).toEqual(['v']);
    });

    it('writeBackup range schéma, données et nombres de lignes, relus par readBackupContents', async () => {
        const rowCounts = await writeBackup({ source, file: target, tables: ['items'], kind: 'daily' });
        expect(rowCounts).toEqual({ items: 22 });
        const contents = await readBackupContents(target);
        expect(contents.meta.kind).toBe('daily');
        expect(contents.tables).toEqual(['items']);
        expect(contents.rowCounts).toEqual({ items: 22 });
        expect(contents.schema.map((entry) => entry.name).sort()).toEqual(['items', 'items_name', 'other']);
        const indexes = await target.execute(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'items_name'",
        );
        expect(indexes.rows).toHaveLength(0);
    });

    it('writeBackup refuse une table absente', async () => {
        await expect(writeBackup({ source, file: target, tables: ['missing'], kind: 'manual' })).rejects.toThrow(
            'missing',
        );
    });

    it('readBackupContents refuse un fichier qui n’est pas une sauvegarde', async () => {
        await expect(readBackupContents(source)).rejects.toThrow('pas une sauvegarde');
    });

    it('gzipFile puis gunzipFile rendent le fichier d’origine', async () => {
        const original = path.join(directory, 'plain.txt');
        fs.writeFileSync(original, 'contenu '.repeat(1000));
        await gzipFile(original, `${original}.gz`);
        await gunzipFile(`${original}.gz`, `${original}.out`);
        expect(fs.readFileSync(`${original}.out`, 'utf8')).toBe(fs.readFileSync(original, 'utf8'));
    });
});
