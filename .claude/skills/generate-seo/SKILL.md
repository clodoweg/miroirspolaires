---
name: generate-seo
description: Écrire les descriptions SEO manquantes des astrophotos ou des voyages, et la description « À propos de l'objet » (wikipedia.json) des astrophotos qui n'en ont pas, sans API de modèle. À utiliser quand l'utilisateur le demande, quand l'admin signale une description SEO manquante ou après l'import d'une astrophoto.
disable-model-invocation: true
argument-hint: "[astro|voyages]"
---

# Descriptions SEO

Les boutons de l'admin ne génèrent pas ces textes : ils les signalent.

## Où écrire

Dans `src/data/seo.json` :

- **Astrophotos** : clé `astrophotographies/<slug(Title)>-<ID>`. Les manques apparaissent dans le bilan de `scripts/pipeline/update-photos.mjs` et dans la carte « Descr. SEO » de `/admin/astrophotos`.
- **Voyages** : clé `voyages/<année>/<slug>`. Les manques sont donnés par `getContentGaps('voyages', …)` (`src/lib/admin/content-gaps.mjs`).
- **Blog** : rien à faire, `seoDescription` reprend `description` à chaque sauvegarde dans l'éditeur.

## Méthode

1. Lire les données : ligne du CSV et `src/data/wikipedia.json` pour une photo ; frontmatter (`title`, `country`, `season`) et article de blog correspondant pour un voyage.
2. Écrire 150 caractères au maximum, sur une seule ligne, en commençant directement par le sujet ou le lieu.
3. Rester simple et factuel : pas de question, pas d'exclamation, pas de style publicitaire.
4. Ne pas utiliser « Découvrez », « Exploration », « Plongez », « Vibrez » ni aucun autre appel à l'action.
5. Montrer le diff sans committer.

## Règles

- Ne citer un fait (distance, type d'objet, lieu) que s'il figure dans ces données.
- Ne jamais remplacer une description existante sans demande explicite.
- Ne pas modifier `seo.json` pendant qu'un script de mise à jour tourne.

## Description « À propos de l'objet » (astrophotos)

La section « À propos de l'objet » de la page d'une astrophoto n'affiche que `description` de `src/data/wikipedia.json` (clé : l'ID AstroBin), avec le lien `source`. Sans description, la section disparaît. `src/data/astro_details.json` n'est plus affiché.

`scripts/seo/wiki-descriptions.js` (lancé par l'import) cherche la page Wikipédia française d'après le titre puis les objets du champ. Il échoue souvent pour les objets de catalogue (`ARP 271`, `RCW 42`, `SH2-274`…) et laisse alors `"description": null`, ou ne décrit qu'un objet d'une paire (NGC 5426 pour ARP 271). Le script ne remplace jamais une description existante : c'est à cette skill de combler les trous.

1. Pour chaque astrophoto du lot traité (ou toutes si l'utilisateur le demande), repérer dans `wikipedia.json` une description absente, `null`, ou qui ne correspond pas à l'objet principal du titre.
2. Identifier le bon objet avec le titre, `Objects in Field` et la constellation du CSV, et ses autres noms (Sh2-274 = Abell 21 = nébuleuse de la Méduse planétaire, pas IC 443 ; RCW 42 = Gum 26 ; Sh2-290 = Abell 31 ; LRG 3-757 = Fer à cheval cosmique). Attention aux homonymes : une page d'homonymie n'est pas une source.
3. Lire l'article par l'API, en français d'abord puis en anglais (`https://<fr|en>.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=<titre>`). Une requête à la fois avec quelques secondes d'écart : l'API limite le débit (réponse texte « too many requests » au lieu du JSON).
4. Écrire en français 3 à 6 phrases factuelles (type d'objet, constellation, distance, taille, découverte, particularité), sans style publicitaire, en ne gardant que des faits présents dans l'article.
5. Écrire `{ "id": "<ID>", "description": "…", "source": "<URL de l'article utilisé>" }`. Toujours renseigner `source` (licence CC BY-SA).
6. Sans article Wikipédia fiable (fréquent pour les RCW, vdB, LDN), laisser `null` et le signaler à l'utilisateur plutôt que d'inventer ou d'écrire à partir de mémoire.

Ne pas se fier à `astro_details.json` pour ces textes : son scraping se trompe souvent d'objet (RCW 75 rempli avec NGC 5112, Barnard 150 avec Barnard 147 ; `astro-details.mjs` vérifie désormais la page avant de la retenir).
