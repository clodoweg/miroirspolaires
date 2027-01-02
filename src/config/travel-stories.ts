/**
 * Lien entre les récits de voyage du blog et les galeries photo du même voyage.
 *
 * Responsabilité : source unique des liens affichés dans les deux sens (article → galerie, galerie → articles).
 * POURQUOI pas dans le frontmatter : l'éditeur de l'admin ne réécrit que les champs qu'il connaît et effacerait
 * celui-ci. Ajouter une ligne à chaque nouveau récit qui a sa galerie.
 */

/** Identifiant de l'article (`<année>/<slug>`) → identifiant de la galerie (`<année>/<slug>`). */
export const GALLERY_BY_STORY: Record<string, string> = {
    '2022/expedition-en-kayak-au-spitzberg': '2022/la-baie-du-roi-au-spitzberg',
    '2024/expedition-hivernale-au-groenland': '2024/la-cote-ouest-du-groenland',
    '2025/la-west-highland-way-travers-lecosse': '2025/la-west-highland-way-a-travers-lecosse',
    '2025/sermilik-l-est-sauvage-groenlandais': '2025/la-cote-est-du-groenland',
    '2025/vol-au-dessus-du-sermilik': '2025/la-cote-est-du-groenland',
    '2026/la-route-des-fjords': '2026/le-sud-de-la-norvege',
    '2026/road-trip-en-transylvanie': '2026/la-transylvanie',
};
