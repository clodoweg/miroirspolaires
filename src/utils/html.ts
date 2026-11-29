/**
 * Échappement HTML partagé par les e-mails envoyés côté serveur (boutique, lettre d'information).
 */

/**
 * Échappe une valeur avant de l'insérer dans du HTML.
 *
 * @param value - Texte brut.
 * @returns Le texte, sans caractère interprétable comme balise ou attribut.
 */
export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
