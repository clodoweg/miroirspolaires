/**
 * Tests du cookie des sections repliées de la barre latérale de l'admin.
 */
import { describe, expect, it } from 'vitest';
import {
    ADMIN_NAV_COLLAPSED_COOKIE,
    buildCollapsedSectionsCookie,
    parseCollapsedSections,
    readCollapsedSectionsCookie,
} from './nav-collapse';

const SECTIONS = ['publications', 'boutique', 'qualite'];

describe('parseCollapsedSections', () => {
    it('garde les sections connues, sans doublon', () => {
        expect([...parseCollapsedSections('boutique,inconnue,boutique,%20qualite', SECTIONS)]).toEqual([
            'boutique',
            'qualite',
        ]);
    });

    it('renvoie un ensemble vide sans cookie', () => {
        expect(parseCollapsedSections(undefined, SECTIONS).size).toBe(0);
        expect(parseCollapsedSections('', SECTIONS).size).toBe(0);
    });
});

describe('buildCollapsedSectionsCookie', () => {
    it('écrit une valeur triée, limitée à /admin, que la lecture retrouve', () => {
        const cookie = buildCollapsedSectionsCookie(['qualite', 'boutique', 'qualite']);
        expect(cookie).toBe(
            `${ADMIN_NAV_COLLAPSED_COOKIE}=boutique%2Cqualite; Path=/admin; Max-Age=31536000; SameSite=Lax`,
        );
        const value = readCollapsedSectionsCookie(`theme=dark; ${cookie.split(';')[0]}; autre=1`);
        expect([...parseCollapsedSections(value, SECTIONS)]).toEqual(['boutique', 'qualite']);
    });

    it('vide la liste quand tout est déplié', () => {
        expect(buildCollapsedSectionsCookie([])).toMatch(new RegExp(`^${ADMIN_NAV_COLLAPSED_COOKIE}=;`));
        expect(readCollapsedSectionsCookie('theme=dark')).toBeUndefined();
    });
});
