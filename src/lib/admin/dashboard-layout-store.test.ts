import { describe, expect, it } from 'vitest';
import { DEFAULT_DASHBOARD_LAYOUT, toggleDashboardCard } from './dashboard-layout';
import { loadDashboardLayout, saveDashboardLayout, type PreferencesDatabase } from './dashboard-layout-store';

/** Base en mémoire qui comprend les trois requêtes du module. */
function memoryDatabase(): PreferencesDatabase & { rows: Map<string, string> } {
    const rows = new Map<string, string>();
    return {
        rows,
        async execute(statement) {
            if (typeof statement === 'string') return { rows: [] };
            const [key, value] = statement.args ?? [];
            if (statement.sql.startsWith('SELECT')) {
                return { rows: rows.has(key) ? [{ value: rows.get(key) }] : [] };
            }
            if (statement.sql.startsWith('DELETE')) rows.delete(key);
            else rows.set(key, value);
            return { rows: [] };
        },
    };
}

describe('dashboard-layout-store', () => {
    it('ne lit rien tant que rien n’est enregistré', async () => {
        expect(await loadDashboardLayout(memoryDatabase())).toBeNull();
    });

    it('enregistre une disposition remise d’aplomb et la relit', async () => {
        const database = memoryDatabase();
        const saved = await saveDashboardLayout(database, {
            columns: [['astro', 'inconnue'], ['shop']],
            collapsed: ['shop'],
        });
        expect(saved.columns[0]).toEqual(['astro', 'todo', 'audience', 'publications']);
        expect(await loadDashboardLayout(database)).toEqual(saved);
    });

    it('efface la ligne quand la disposition redevient celle par défaut', async () => {
        const database = memoryDatabase();
        await saveDashboardLayout(database, toggleDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'todo'));
        expect(database.rows.size).toBe(1);
        await saveDashboardLayout(database, DEFAULT_DASHBOARD_LAYOUT);
        expect(database.rows.size).toBe(0);
    });

    it('ignore une valeur illisible', async () => {
        const database = memoryDatabase();
        database.rows.set('dashboard-layout', '{pas du json');
        expect(await loadDashboardLayout(database)).toBeNull();
    });
});
