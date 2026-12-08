import { describe, expect, it } from 'vitest';
import { formatBytes } from './format-bytes';

describe('formatBytes', () => {
    it('choisit l’unité et la virgule décimale', () => {
        expect(formatBytes(0)).toBe('0 o');
        expect(formatBytes(500)).toBe('500 o');
        expect(formatBytes(2048)).toBe('2 Ko');
        expect(formatBytes(3 * 1024 * 1024)).toBe('3 Mo');
        expect(formatBytes(3.82 * 1024 ** 3)).toBe('3,8 Go');
        expect(formatBytes(5 * 1024 ** 5)).toBe('5 120 To'.replace(' ', ' '));
    });
});
