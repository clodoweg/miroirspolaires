/**
 * Taille de fichier lisible en français (« 7,7 Go »), commune aux pages Stockage R2 et Sauvegardes.
 *
 * POURQUOI : la page R2 mélangeait « 7,7 Go » et « 3.82 GB » ; une seule fonction fixe unités et séparateur.
 */

/**
 * Formate une taille en octets.
 *
 * @param bytes - Taille.
 * @returns La taille lisible (o, Ko, Mo, Go, To), une décimale au plus, virgule décimale.
 */
export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    const units = ['Ko', 'Mo', 'Go', 'To'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${units[unit]}`;
}
