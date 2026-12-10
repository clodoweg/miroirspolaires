/**
 * Texte d'un « Mode d'emploi » écrit en React (le pendant d'`AdminHelp.astro` pour les panneaux).
 *
 * Responsabilité : une seule mise en forme pour tous les modes d'emploi ouverts dans le tiroir de `PageHeader`
 * (titres `h3`, paragraphes, listes, blocs de commande), qu'ils viennent d'une page Astro ou d'un panneau.
 *
 * POURQUOI prose et [&_li] : base.css met les h3 en grand et les <li> en flex sans puce ; on rétablit ici une mise en
 * forme de texte courant (titres à l'échelle, listes à puces ou numérotées).
 */
import type { ReactNode } from 'react';

export const HELP_PROSE_CLASSES =
    'prose prose-sm prose-slate max-w-none pt-1 [&_li]:list-item [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 prose-headings:mt-4 prose-headings:mb-1 prose-headings:font-sans prose-headings:text-sm prose-headings:font-semibold prose-headings:text-mp-text-heading prose-p:my-1 prose-p:text-mp-text-secondary prose-a:text-mp-accent-strong prose-strong:text-mp-text-heading prose-ol:my-1 prose-ul:my-1 prose-li:my-0.5 prose-li:text-mp-text-secondary prose-code:text-mp-text-heading prose-pre:bg-mp-bg-secondary prose-pre:text-mp-text-heading prose-pre:border prose-pre:border-mp-border';

/**
 * Conteneur du texte d'un mode d'emploi.
 *
 * @param props.children - Contenu (h3, p, ul, ol, pre).
 * @returns Le bloc mis en forme.
 */
export default function HelpText({ children }: { children: ReactNode }) {
    return <div className={HELP_PROSE_CLASSES}>{children}</div>;
}
