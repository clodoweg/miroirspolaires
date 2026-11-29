import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ db: { execute: vi.fn() } }));

import { db } from '@/lib/db';
import { resolveShopDatabase } from './shop-database';

describe('resolveShopDatabase', () => {
    it('renvoie la base injectée telle quelle', async () => {
        const injected = { execute: vi.fn() };
        expect(await resolveShopDatabase(injected)).toBe(injected);
    });

    it('charge le client Turso partagé, une seule fois', async () => {
        expect(await resolveShopDatabase()).toBe(db);
        expect(await resolveShopDatabase()).toBe(db);
    });
});
