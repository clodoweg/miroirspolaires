import { describe, expect, it } from 'vitest';
import {
    DASHBOARD_LAYOUT_STORAGE_KEY,
    DEFAULT_DASHBOARD_LAYOUT,
    mobileDashboardOrder,
    moveDashboardCard,
    normalizeDashboardLayout,
    readDashboardLayout,
    stepDashboardCard,
    toggleDashboardCard,
    writeDashboardLayout,
} from './dashboard-layout';

function memoryStorage() {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
        removeItem: (key: string) => void values.delete(key),
        values,
    };
}

describe('dashboard-layout', () => {
    it('remet d’aplomb une disposition enregistrée : inconnus et doublons retirés, cartes manquantes rajoutées', () => {
        const layout = normalizeDashboardLayout({
            columns: [
                ['astro', 'ancienne-carte', 'shop'],
                ['shop', 'todo'],
            ],
            collapsed: ['todo', 'todo', 'inconnue'],
        });
        expect(layout.columns).toEqual([
            ['astro', 'shop', 'audience', 'publications'],
            ['todo', 'system', 'quality', 'newsletter'],
        ]);
        expect(layout.collapsed).toEqual(['todo']);
        expect(normalizeDashboardLayout({ columns: 'x' })).toBe(DEFAULT_DASHBOARD_LAYOUT);
    });

    it('déplace une carte vers l’autre colonne, à la position voulue', () => {
        const layout = moveDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'newsletter', 0, 1);
        expect(layout.columns[0]).toEqual(['shop', 'newsletter', 'todo', 'audience', 'publications']);
        expect(layout.columns[1]).toEqual(['astro', 'system', 'quality']);
        expect(DEFAULT_DASHBOARD_LAYOUT.columns[1]).toHaveLength(4);
    });

    it('déplace d’un cran au clavier et s’arrête au bord', () => {
        const down = stepDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'shop', 'down');
        expect(down.columns[0].slice(0, 2)).toEqual(['todo', 'shop']);
        expect(stepDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'shop', 'up')).toBe(DEFAULT_DASHBOARD_LAYOUT);
        expect(stepDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'shop', 'left')).toBe(DEFAULT_DASHBOARD_LAYOUT);
        const right = stepDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'todo', 'right');
        expect(right.columns[1]).toEqual(['astro', 'todo', 'system', 'quality', 'newsletter']);
    });

    it('replie puis déplie une carte', () => {
        const folded = toggleDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'quality');
        expect(folded.collapsed).toEqual(['quality']);
        expect(toggleDashboardCard(folded, 'quality').collapsed).toEqual([]);
    });

    it('entrelace les colonnes pour l’ordre mobile', () => {
        const order = mobileDashboardOrder(DEFAULT_DASHBOARD_LAYOUT);
        expect([order.shop, order.astro, order.todo, order.system, order.newsletter]).toEqual([1, 2, 3, 4, 8]);
    });

    it('enregistre la disposition et efface l’entrée quand elle redevient celle par défaut', () => {
        const storage = memoryStorage();
        const layout = toggleDashboardCard(DEFAULT_DASHBOARD_LAYOUT, 'shop');
        writeDashboardLayout(layout, storage);
        expect(readDashboardLayout(storage)).toEqual(layout);
        writeDashboardLayout(toggleDashboardCard(layout, 'shop'), storage);
        expect(storage.values.has(DASHBOARD_LAYOUT_STORAGE_KEY)).toBe(false);
        storage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, '{illisible');
        expect(readDashboardLayout(storage)).toBe(DEFAULT_DASHBOARD_LAYOUT);
    });
});
