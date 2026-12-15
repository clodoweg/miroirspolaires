import { describe, expect, it } from 'vitest';
import type { AudienceBreakdown } from '@/lib/admin/umami-client';
import { visibleBreakdowns } from './AudiencePanel';

const breakdown = (type: string, count: number, error?: string): AudienceBreakdown => ({
    type,
    title: type,
    group: 'lieux',
    items: Array.from({ length: count }, (_, index) => ({ label: `${type}-${index}`, value: 1 })),
    ...(error ? { error } : {}),
});

describe('visibleBreakdowns', () => {
    it('retire les répartitions vides et garde les erreurs', () => {
        const shown = visibleBreakdowns(
            [breakdown('country', 3), breakdown('region', 0), breakdown('city', 0, 'refus'), breakdown('language', 2)],
            false,
        );
        expect(shown.map((item) => item.type)).toEqual(['country', 'city', 'language']);
    });

    it('masque la carte si tout est vide, sauf message de groupe', () => {
        const empty = [breakdown('event', 0), breakdown('tag', 0)];
        expect(visibleBreakdowns(empty, false)).toEqual([]);
        expect(visibleBreakdowns(empty, true).map((item) => item.type)).toEqual(['event']);
    });
});
