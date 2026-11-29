/**
 * Types de publication annoncés aux abonnés et leurs libellés.
 *
 * POURQUOI un module à part : l'îlot React de l'admin (`NewsletterPanel.tsx`) en a besoin, et
 * `publications.ts` charge les collections et le CSV des astrophotos, qui n'ont rien à faire dans le navigateur.
 */

/** Type de publication, qui sert aussi de préfixe à la clé (`blog:2026/mon-article`). */
export type PublicationKind = 'blog' | 'voyage' | 'astrophoto' | 'video';

/** Libellés affichés dans le flux, l'e-mail et l'admin. */
export const PUBLICATION_KIND_LABELS: Record<PublicationKind, string> = {
    blog: 'Article',
    voyage: 'Voyage',
    astrophoto: 'Astrophotographie',
    video: 'Vidéo',
};
