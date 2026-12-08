/**
 * Substitut de `astro:transitions/client` pour Vitest (module virtuel d'Astro, absent hors build).
 * Les tests qui vérifient une navigation remplacent `navigate` par `vi.mock`.
 */
export async function navigate(_href: string): Promise<void> {}
