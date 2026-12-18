import { describe, expect, it } from 'vitest';
import { buildStockHistory } from './StockHistoryChart';
import type { StockMovement } from '@/lib/shop/inventory';

function movement(id: number, createdAt: string, kind: StockMovement['kind'], quantity: number): StockMovement {
    return { id, createdAt, kind, quantity, note: '', recipient: '', orderId: null, customerName: '' };
}

describe('buildStockHistory', () => {
    it('renvoie une liste vide sans mouvement', () => {
        expect(buildStockHistory([], 0)).toEqual([]);
    });

    it('reconstitue le stock après chaque mouvement, dans l’ordre chronologique', () => {
        const now = Date.parse('2026-12-18T00:00:00Z');
        const points = buildStockHistory(
            [
                movement(3, '2026-12-03T10:00:00Z', 'sale', -3),
                movement(2, '2026-12-02T10:00:00Z', 'gift', -1),
                movement(1, '2026-12-01T10:00:00Z', 'restock', 2),
            ],
            -2,
            now,
        );
        expect(points.map((point) => point.stock)).toEqual([0, 2, 1, -2, -2]);
        expect(points[0].time).toBe(points[1].time);
        expect(points[3].movement).toEqual({ kind: 'sale', quantity: -3 });
        expect(points.at(-1)).toEqual({ time: now, stock: -2 });
    });

    it('part du stock actuel quand le registre est tronqué', () => {
        const points = buildStockHistory([movement(300, '2026-12-03T10:00:00Z', 'sale', -1)], 40, 0);
        expect(points.map((point) => point.stock)).toEqual([41, 40, 40]);
    });
});
