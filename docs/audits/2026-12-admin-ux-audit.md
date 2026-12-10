# Audit UX/UI de l'administration (décembre 2026)

Responsabilité : état des lieux de `/admin` (ergonomie, architecture, textes, cohérence visuelle) et plan de refonte par phases. Ce document sert de base à la validation avant les maquettes, puis à l'implémentation.

## 1. Périmètre et méthode

- **Dans le périmètre** : toutes les pages `/admin/**`, leurs composants (`src/components/Admin/`), la coque (`AdminLayout.astro`, registre `src/config/admin-sections.ts`), le menu « Admin » de la barre de navigation, les routes API si l'UX l'exige.
- **Hors périmètre** : le site public, la boutique côté client, le worker.
- **Méthode** : parcours de chaque page en `npm run dev` (thème sombre, 1440 × 900), lecture du code des panneaux et des variantes « admin distant » (non reproductibles hors Preview de `dev`), comptages dans le code. Stockage R2 et Cache ont été affichés avec des réponses d'API simulées (pas d'identifiants R2 dans l'environnement de test).
- **Utilisateur cible** : une seule personne, technicienne, sur ordinateur. Elle passe surtout par l'admin distant (`dev.psaltery.org/admin`).
- **Tâches les plus fréquentes**, par ordre d'importance :
  1. Relancer la mise en production.
  2. Relancer le traitement des astrophotos quand une photo a changé sur AstroBin.
  3. Boutique : commandes, stock, précommandes.
- **Pages rares** : Données astronomiques (tables, catalogues, routes CDS), Journal, Diagnostic GitHub.
- **Irritants signalés** :
  - trop de clics ;
  - on ne comprend pas toujours ce que fait une action, surtout dans Contenu ;
  - les pages ne se ressemblent pas.
- **Cible visuelle** : un outil sobre aux couleurs du site, compact et lisible. Références : Linear (densité) et Stripe (cartes d'information, menus clairs). Thèmes clair et sombre, sombre par défaut. Ton direct, tutoiement, vocabulaire technique conservé.

## 2. Synthèse

L'admin est riche et sûr : registre unique, confirmations, journal, modes local et distant. En revanche, il s'est construit page par page. Chaque panneau a sa propre mise en page, ses propres titres, sa manière de présenter les actions et sa façon de suivre un traitement long. Les trois irritants viennent de là.

Les 10 constats prioritaires :

| # | Constat | Effet | Priorité |
|---|---------|-------|----------|
| 1 | Le **tableau de bord distant** n'est qu'une liste de liens (`src/pages/admin/index.astro`). Les cartes et le « À faire » n'existent qu'en local. | Le mode le plus utilisé n'a pas de vue d'ensemble : l'état de la mise en production, les commandes à traiter et les jobs ne sont visibles nulle part d'un coup d'œil. | Haute |
| 2 | **Aucune vue commune des traitements longs.** 12 composants affichent chacun leur console (EventSource en local, runs GitHub Actions à distance). | Un import lancé disparaît en changeant de page. Il faut revenir au bon endroit pour savoir s'il a fini. | Haute |
| 3 | **Les actions disent comment elles font, pas ce qu'elles changent.** Le parcours « blog → production » est décrit en 5 cartes de texte avec des chemins de fichiers. L'import d'astrophotos montre 6 lignes de description et 2 commandes CLI. | Il faut lire avant de cliquer. On ne sait pas ce qui sera écrit (R2, Turso, commit sur `dev`), ni combien de temps ça prendra. | Haute |
| 4 | **La même action est à plusieurs endroits.** Par exemple « Mettre à jour les photos » : Importer, Scripts et action rapide du tableau de bord. Ou encore les images du blog : Images & textes et Scripts. | On ne sait pas lequel utiliser ni s'ils sont équivalents. | Haute |
| 5 | **Mise en page hétérogène.** 19 panneaux utilisent `PageHeader`, 4 ont leur propre `<h1>`, d'autres passent par `heading` du layout. Les titres ne reprennent pas le menu : « Fiches & textes » s'ouvre sur « Descriptions SEO et alts des astrophotos », « Scripts (expert) » sur « Exécution de scripts ». | La page n'est pas reconnaissable. On doute d'être au bon endroit. | Haute |
| 6 | **Navigation en 3 niveaux, avec des sections repliées.** On passe par la section, puis le groupe, puis la page. Il y a 4 fois « Vue d'ensemble », et la barre de navigation publique reste affichée au-dessus. | Trop de clics. 56 px perdus en haut. Dans les éditeurs, trois navigations s'empilent : site, admin, liste d'articles. | Haute |
| 7 | **Des tableaux sans pagination ni tri** : astrophotos (10 700 px de haut), Fiches & textes (21 000 px), Audit SEO (28 600 px). Pas de colonnes masquables. | Il faut faire défiler pour retrouver une ligne. | Moyenne |
| 8 | **Des états signalés par la couleur seule.** Pastilles rouge/vert sans libellé dans le catalogue des astrophotos (RAW, MINI, ALT, WIKI, TECH), anneaux de score. Rouge affiché quand un fichier est absent en local, alors que c'est normal à distance. | Fausse alerte permanente. Non conforme au WCAG 1.4.1 (la couleur ne doit pas être le seul moyen de transmettre une information). | Moyenne |
| 9 | **Le ton change selon les pages.** Vouvoiement (« que vous acceptez », « Lancez une sauvegarde »), tutoiement (« régénère-les », « Sélectionne un script ») et formules impersonnelles se mélangent. Anglais et français aussi (« Cover », « Checks », « Sync R2 »). | Impression de patchwork. | Moyenne |
| 10 | **Pas de recherche globale ni de palette de commandes.** Pas de raccourcis clavier hors éditeur. | Aller à « commande X » ou « photo M42 » demande toujours de passer par le menu. | Moyenne |

## 3. Constats détaillés

### A. Architecture et navigation

- **A1. Les sections ne correspondent pas à ton usage.**
  - « Contenu » mélange les publications et « Pages du site » (SEO des pages fixes).
  - « Publication » regroupe la mise en production, la diffusion, le journal et le diagnostic GitHub : deux pages de publication et deux pages système.
  - « Données astronomiques », rarement ouverte, est en 2e position.
  - Il n'y a pas de page **Vidéos**, alors que la collection `videos/` existe.
- **A2. Une hiérarchie Section › Groupe › Page sur 3 niveaux**, avec des `<details>` fermés sauf la section courante : il faut d'abord ouvrir la section pour voir ses pages. Les groupes (Astrophotographies, Blog, Voyages) contiennent 2 ou 3 entrées qui sont en fait des **vues d'un même objet**. Des onglets dans la page iraient mieux.
- **A3. Le fil d'Ariane recopie la barre latérale** (« Admin › Contenu › Blog › Vue d'ensemble ») sans rien ajouter. Il prend une ligne entière en haut de chaque page.
- **A4. La barre de navigation du site public** (Portfolio, Contenus, Outils, En savoir plus, Admin) occupe le haut de l'admin. Elle n'y sert à rien et rend la coque ambiguë : on ne sait pas si on est sur le site ou dans l'outil.
- **A5. Les pages propres à un mode** (Mise en production, Journal, Diagnostic n'existent qu'à distance) restent dans le menu local, grisées avec un badge « distant », et affichent seulement une phrase. Aujourd'hui, aucune page n'est réservée au local.
- **A6. Aucun indicateur d'environnement dans la coque.** Branche `dev`, mode Stripe test ou réel, local ou distant : ces informations sont éparpillées (bandeau « Ce déploiement encaisse en mode test » répété sur chaque page Boutique, « Enregistrement = commit sur dev » dans l'en-tête).

### B. Cohérence visuelle

- **B1. Pas de gabarit de page.** Selon la page, le titre est en serif 30 px (« Commandes »), en serif gras (« Gestion Astrophotographies »), avec ou sans description, avec un bouton principal à droite ou « Actualiser » en bouton secondaire.
- **B2. Les cartes de statistiques changent d'une page à l'autre.**
  - Libellés tronqués : « ENTRÉES… », « RAWS PR… », « ALTS SA… » sur Astrophotos.
  - Icônes sans rapport avec leur sujet : `$` pour les étoiles variables, `⊗` pour les comètes.
  - Chiffres au format anglais (« 11,466 ») à côté du format français (« 37 241 »).
- **B3. Plusieurs boutons principaux par écran.** On en compte 19 sur Scripts, 3 sur le tableau de bord, 2 sur Catalogues (« Générer les manquants » et « Tout régénérer » côte à côte, avec le même poids visuel alors que la seconde action est lourde).
- **B4. Des éléments de taille irrégulière.** Les cartes « Activité récente » et « Actions rapides » du tableau de bord prennent la largeur de leur texte, d'où des colonnes en escalier.
- **B5. Des défauts de détail.**
  - L'icône de loupe chevauche le texte d'aide des champs de recherche (« R̶echercher »).
  - Les miniatures cassées s'affichent comme des images manquantes, sans repli, quand les fichiers sont absents.
  - Colonne « Description » vide dans Voyages.
  - La barre d'outils Astro (dev) recouvre le contenu, mais c'est seulement en local.
- **B6. Deux pages empilées sur Stockage R2.** L'inventaire du bucket et l'ancienne page « Synchronisation & Stockage R2 » s'enchaînent, avec deux titres et deux « Actualiser ». Les unités changent d'un bloc à l'autre : « 7,7 Go » en haut, « 3.82 GB » et « 572.2 MB » en bas. Chaque ligne du tableau porte 4 pastilles d'action colorées (« Warm CDN », « Purge CDN », « Suppr R2 », « Suppr Local »), dont deux destructives, au même poids visuel.
- **B7. La page Cache affiche des données fausses ou mal rendues.**
  - La politique du CDN est écrite en dur dans `CachePanel.tsx` : elle annonce un contournement au-delà de **2,5 MP**, alors que le worker applique **1,8 MP** (`MAX_RESIZE_PIXELS`). Pourtant, l'API envoie déjà la bonne valeur (`cachePolicy`), mais le panneau ne l'utilise pas.
  - Des `**…**` Markdown s'affichent tels quels (« **10ms de CPU** »).
  - La grille « Configuration système » laisse des cases vides.
- **B8. Pas de primitives d'interface communes** (menu déroulant, popover, tiroir, combobox, tableau). Chaque panneau refait les siennes. Les composants font jusqu'à 2 135 lignes (`BlogEditor.tsx`), 1 662 (`VoyagesEditor.tsx`), 1 561 (`DatabasePanel.tsx`), 1 057 (`Dashboard.tsx`).

### C. Compréhension des actions (Contenu)

- **C1. Le workflow est expliqué au lieu d'être montré.**
  - `ContentImagesSteps` décrit 5 étapes, dont « Committer » avec 5 chemins de fichiers.
  - L'import AstroBin liste 6 effets en texte.
  - Rien ne dit, **pour un article ou une photo donnés**, où il en est : images sur R2, dimensions, versions web, alts, SEO, en production ou non.
- **C2. Des libellés ambigus.**
  - « Sync R2 » : dans quel sens ?
  - « Rafraîchir » ou « Actualiser » : est-ce qu'on recharge l'affichage ou qu'on relance un calcul ?
  - « Mettre à jour les images du blog » : quelles images, avec quel effet ?
  - « Régénérer » : quoi ?
  - « Aperçu réel » et « Voir sur le site » côte à côte.
- **C3. Les effets ne sont pas annoncés avant l'action.** Le texte d'aide des scripts distants dit bien « prend effet sans autre confirmation », mais nulle part on ne voit, sous forme compacte : *écrit sur R2 · commit sur `dev` · environ 2 min · réversible ou non*.
- **C4. Des pages en double.**
  - « Fiches & textes » (astrophotos) reprend l'Audit SEO filtré sur les astrophotos.
  - « Images & textes » (blog, voyages) montre surtout une liste de manques, déjà présente dans l'Audit SEO.
- **C5. Les commandes Claude Code affichées dans l'interface** (`/generate-seo astro`, `python3 scrape_astrobin.py`) sont utiles. Mais elles sont noyées dans des paragraphes, sans bouton pour les copier.

### D. Parcours fréquents

| Parcours | Aujourd'hui (distant) | Friction |
|----------|----------------------|----------|
| Mettre en production | Tableau de bord (liste de liens) → ouvrir « Publication » → « Mise en production » → bouton → confirmation | L'état (`dev` en avance de N commits, CI, PR ouverte) n'est visible que sur la page dédiée. Pas de bouton accessible de partout. |
| Retraiter une photo modifiée sur AstroBin | Contenu → Astrophotographies → Importer → bouton (job GitHub Actions) | Le traitement porte sur tout le catalogue, pas sur une photo choisie depuis sa fiche. On suit le job sur cette page seulement. |
| Traiter une commande | Boutique → Commandes → onglet « À traiter » → ligne → action | Le nombre de commandes à traiter n'apparaît ni dans le menu ni sur le tableau de bord distant. Les précommandes sont réparties entre Commandes et Stock. |
| Enregistrer une arrivée de livres | Boutique → Stock → formulaire « Ajouter un mouvement » | Le formulaire est sous un long paragraphe d'explication. Le registre ne se filtre pas. |

### E. Textes et ton

- **E1.** Le ton change selon les pages (vouvoiement, tutoiement, impersonnel), voir le constat 9. Décision prise : **tutoiement direct, partout**.
- **E2.** Libellés en anglais au milieu du français : « Cover », « Checks », « READ-ONLY », « Sync », « Raw ». Le vocabulaire technique se garde : R2, Turso, Worker, CDS, `dev`, commit. Mais les mots d'interface doivent être en français.
- **E3.** Des explications longues sont affichées en permanence : mode d'emploi de la précommande, explication du maximum, avertissements de configuration. Elles iraient mieux dans un « ? » ou un repliable. La Boutique le fait déjà (« Mode d'emploi »), il faut généraliser ce modèle.
- **E4.** Les messages de configuration manquante listent des variables d'environnement en rouge ou orange, au même niveau que le contenu. Un indicateur de santé suffirait, avec le détail dans Système.

- **C6. Le choix destructif se fait dans un formulaire.** Sur Stockage R2, « Mode Complet (Effacement + Synchro) » est un simple bouton radio à côté du mode incrémental. Le bouton d'envoi qui suit reste le même, quel que soit le mode choisi.

### F. Retours d'état, jobs, notifications

- **F1.** Les toasts sont bien utilisés (30 composants), et `ConfirmDialog` sert dans 26 composants. Un seul `window.confirm` subsiste.
- **F2.** Il n'y a ni centre de jobs ni historique commun. `RemoteJobHistory` existe mais n'est montré que sur certaines pages.
- **F3.** Aucun indicateur global « quelque chose tourne » dans la coque.
- **F4.** Les états vides sont minimaux (« Aucune commande dans cette catégorie. ») et ne proposent pas d'action.

### G. Éditeurs (blog, voyages)

- **G1. Points forts à garder** :
  - éditeur visuel Tiptap, avec bascule vers le Markdown ;
  - glisser-déposer des images ;
  - groupes d'images ;
  - brouillons locaux (`useLocalDraft`) ;
  - raccourcis clavier ;
  - barre d'enregistrement fixe.
- **G2. Trois colonnes de navigation** (site, admin, liste d'articles) avant le texte. L'éditeur n'a que 60 % de la largeur sur un écran de 1440 px.
- **G3. Les deux éditeurs ne se ressemblent pas.** Onglets inversés (« Texte | Galerie » d'un côté, « Galerie | Texte » de l'autre), réglages ailleurs, « Supprimer » collé à « Sauvegarder » dans la barre du bas. Décision prise : on **ne fusionne pas** les deux éditeurs, mais ils doivent partager la même coque.
- **G4. Pas de vue côte à côte** texte/rendu. L'« Aperçu réel » ouvre un nouvel onglet. Décision prise : on garde l'éditeur visuel avec la bascule vers le Markdown, sans vue scindée.

### H. Tableaux et données

- **H0. Le catalogue des astrophotos ne montre pas le CSV.** Le CSV AstroBin est la source de vérité, mais le tableau n'en montre qu'une petite partie (titre, type, constellation, date) et surtout des pastilles d'état. Pour voir le reste (instrument, poses, lieu…), il faut ouvrir le fichier.
- **H1.** Pas de composant de tableau commun : pas de tri par colonne, d'en-tête collant, de pagination, de colonnes masquables, de sélection multiple ni d'édition en ligne.
- **H2.** Dates en ISO tronquées sur deux lignes (« 2026-07- / 01 »). Pas de date relative avec infobulle absolue.
- **H3.** Pas de panneau de détail latéral : on ne peut pas ouvrir une commande ou une photo sans quitter la liste.

### I. Accessibilité

- **I1.** Bons acquis : `aria-current`, `aria-label` sur les boutons-icônes de l'éditeur, cibles de 48 px, `motion-reduce`.
- **I2.** À corriger :
  - informations transmises par la couleur seule (H et B) ;
  - contraste des textes `text-mp-text-muted` en 11 px majuscules espacées (libellés des cartes), à mesurer ;
  - ordre de focus avec la barre de navigation publique ;
  - pas de lien d'évitement vers le contenu de l'admin.
- **I3.** Le thème clair de l'admin n'a pas été relu dans cet audit. Il le sera pendant la phase 2.

## 4. Proposition d'arborescence (v0, à valider)

D'après tes réponses : Publications, Boutique, Qualité, Données astro, Système. Les pages d'un même objet deviennent des **onglets** au lieu d'entrées de menu.

```
Tableau de bord
Publications
  Astrophotos        onglets : Catalogue (CSV en lecture seule) · Textes (alts, SEO) · Import AstroBin
  Blog               onglets : Articles · Images & manques
  Voyages            onglets : Récits · Images & manques
  Vidéos             liste, ajout et édition comme le blog  (nouveau)
  Pages du site      (SEO des pages fixes)
  Newsletter         onglets : Diffusion · Abonnés
Boutique
  Commandes          onglets : À traiter · Précommandes · Terminées · Toutes  (badge = à traiter)
  Remises en main propre
  Stock & précommande
  Alertes de retour en stock
Qualité
  SEO
  Performance
Données astro
  Vue d'ensemble · Exoplanètes · Étoiles variables · Comètes · Astéroïdes · Catalogues du ciel profond · Routes CDS
Système
  Mise en production  (aussi : bouton dans la barre du haut)
  Jobs                (centre des traitements, historique)
  Stockage R2 · Cache CDN & Worker · Sauvegardes · Scripts
  Journal · Diagnostic GitHub
```

La coque comprend :

- une **barre du haut propre à l'admin**, qui remplace la barre du site : recherche et palette ⌘K, état de `dev` par rapport à `main` avec le bouton « Mettre en prod », cloche des jobs et notifications, badge d'environnement (distant ou local, Stripe test ou réel), thème, compte ;
- une **barre latérale compacte** à un seul niveau visible, avec compteurs (commandes à traiter, jobs en cours), repliable en mode icônes.

En local, les pages qui n'existent qu'à distance (Mise en production, Journal, Diagnostic GitHub) restent dans le menu, grisées avec un badge « distant ».

## 5. Principes de la refonte

1. **Un gabarit de page unique** :
   - en-tête avec le titre identique au menu, une phrase de description, l'action principale à droite et les actions secondaires dans un menu « … » ;
   - onglets, puis contenu.
2. **Montrer l'état, pas la procédure.** Pour chaque article, voyage ou photo, une liste de contrôle cliquable (images sur R2, dimensions, versions web, alts, SEO, diffusé, en production), et une action directe sur chaque ligne en défaut.
3. **Chaque action annonce son effet** avec un sous-texte court ou des étiquettes : `R2`, `Turso`, `commit dev`, `durée`, `irréversible`. Une confirmation simple pour toute écriture (décision prise : pas de saisie de nom).
4. **Une seule entrée par action.** Les scripts restent dans Système › Scripts, mais les actions métier se lancent depuis l'objet concerné.
5. **Un centre de jobs commun** (local et GitHub Actions) : tiroir ouvert depuis la cloche, journal en direct, notification à la fin, historique.
6. **Des primitives communes** : composants sans style Radix ou React Aria, habillés avec les tokens `mp-*` (menu, popover, tiroir, dialogue, combobox, infobulle, onglets), `cmdk` pour la palette, un `DataTable` (tri, filtres, colonnes masquables, en-tête collant, virtualisation, détail dans un tiroir), `StatCard`, `StatusBadge` (icône et texte, jamais la couleur seule), `Callout`, `EmptyState` avec action.
7. **Formats français partout** : nombres (`Intl.NumberFormat('fr-FR')`), dates relatives avec infobulle absolue, durées.
8. **Densité de type Linear** : corps en 13 ou 14 px, lignes de 36 px, cibles de 40 px minimum à la souris. Le site impose 48 px pour le tactile, à ajuster pour l'admin qui ne vise que l'ordinateur. La serif reste réservée au titre de page.
9. **Thème** : sombre par défaut dans l'admin seulement, clair disponible, préférence stockée à part de celle du site.
10. **Le tableau des astrophotos tient dans l'écran sans défilement horizontal.** Il montre en lecture seule l'équivalent du CSV : colonnes essentielles visibles, colonnes secondaires regroupées ou masquables, fiche complète dans un tiroir. Pas d'édition en masse. Le CSV compte 82 colonnes, dont 54 paires « filtre - durée / nombre » et des colonnes d'équipement répétées 3 fois. Le tableau les agrège :
    - une colonne « Filtres », du type `Hα 3 nm 24×600 s · OIII 3 nm 18×600 s` ;
    - une colonne « Intégration » au format `h:m` ;
    - une colonne « Équipement » qui réunit télescope, caméra et monture ;
    - l'astrométrie (RA, Dec, échelle, champ) dans le tiroir.

## 6. Plan par phases (petites PR)

| Phase | Contenu | Résultat visible |
|-------|---------|------------------|
| 0 | Ce document, puis les maquettes HTML des écrans clés (coque, tableau de bord, liste avec tiroir de détail, éditeur, commandes) | Validation de la direction |
| 1 | **Coque** : `AdminShell` sans la barre du site, nouvelle barre latérale d'après le registre réorganisé, barre du haut (environnement, thème), redirections, suppression du menu « Admin » de la navigation, palette ⌘K (navigation) | Moins de clics, admin reconnaissable |
| 2 | **Primitives et gabarit** : en-tête unique, onglets, cartes, badges, callouts, tableau, tiroir, formats, guide de ton. Migration des pages Boutique en premier | Pages homogènes |
| 3 | **Centre de jobs et notifications**, état de mise en production dans la barre du haut | Suivi des traitements depuis n'importe où |
| 4 | **Tableau de bord** commun au local et au distant : cartes « À faire », « Mise en production », « Santé », « Statistiques » | Vue d'ensemble à distance |
| 5 | **Publications** : catalogue des astrophotos (CSV en lecture seule, sans défilement horizontal) et fiche dans un tiroir, retraitement d'une photo, listes de contrôle par entrée, coque commune aux éditeurs, page Vidéos (liste, ajout, édition, comme le blog), Newsletter | Contenu compréhensible |
| 6 | **Qualité, Données astro et Système** : migration des pages restantes. Stockage R2 en une seule page, unités homogènes, actions destructives isolées. Politique du cache lue depuis l'API (correction de 2,5 MP en 1,8 MP) | Homogénéité complète |
| 7 | **Passe accessibilité** : WCAG 2.2 AA, raccourcis clavier, relecture du thème clair | Conformité |

Chaque phase passe `npx astro check`, `npx vitest run` et un build, avec des captures avant/après dans la PR.

## 7. Hors audit : protéger tout `dev.psaltery.org`

**Reporté à plus tard (décision du 8 décembre 2026).** Pour mémoire : les pages publiques de la Preview sont des fichiers statiques servis par le CDN. Elles ne passent pas par le middleware Astro (`src/middleware.ts`), qui ne peut donc pas les protéger. Deux pistes, à vérifier dans une tâche dédiée :

- **Vercel Deployment Protection** (« Vercel Authentication ») : protège les déploiements Preview, y compris leur domaine de branche. La connexion se fait avec un compte Vercel, lui-même ouvrable avec GitHub, ce qui ajoute une connexion avant celle de l'admin. Il faut laisser passer le webhook Stripe de test (bypass « Protection Bypass for Automation »), comme le prévoit déjà `docs/conception-boutique.md`.
- **Middleware de routage Vercel** devant toutes les routes de la Preview, qui exigerait la session GitHub existante de l'admin. Les routes `/api/shop/stripe-webhook` et `/api/auth/**` seraient exemptées. Une seule connexion, mais du code à maintenir et à tester.

## 8. Décisions prises

1. Les **Données astro** forment une zone à part, entre Qualité et Système.
2. En local, les pages propres à l'admin distant restent **grisées avec un badge « distant »**.
3. **Éditeur** : on garde l'éditeur visuel avec la bascule vers le Markdown. Pas de vue scindée.
4. **Thème sombre par défaut pour l'admin seulement**, avec une préférence séparée de celle du site.
5. **Vidéos** : gestion comme le blog (liste, ajout, édition).
6. **Astrophotos** : pas d'édition en masse. Le tableau montre le CSV en lecture seule, lisible sans défilement horizontal.
7. **Protection de `dev.psaltery.org`** : reportée.
8. **Stockage R2 et Cache** : évalués avec des réponses simulées, sans identifiants.

## 9. Suite : harmonisation des pages (10 décembre 2026)

Relecture des 30 pages après les phases 1 à 7, puis corrections. Décisions de l'utilisateur, appliquées :

1. **Gabarit strict.** Toute page commence par `PageHeader` : titre et description viennent du registre, une page d'un groupe prend le nom du groupe (l'onglet dit la vue). Les deux « Vue d'ensemble » s'appellent « Catalogue » (astrophotos) et « État des données ». Pas de compteur à côté du titre.
2. **Pas de bouton « Actualiser ».** Les panneaux se rechargent seuls (`useAutoRefresh` : retour sur l'onglet après 30 s, fin d'un script ou d'un job distant par `notifyAdminDataChanged`). Jamais pendant une saisie (fiche ouverte, précommande modifiée, sélection R2).
3. **Sortie des scripts aux deux endroits.** Console dans la page, qui n'apparaît qu'au lancement (plus de colonne vide « la sortie s'affiche ici »), et dernière ligne dans le centre d'activité pendant l'exécution.
4. **Éditeurs.** Onglets dans le même ordre (Texte | Galerie). « Envoyer les images sur R2 » et « Supprimer » passent dans un menu « … » de l'en-tête (`ui/OverflowMenu.tsx`), loin de « Sauvegarder ». La colonne de liste à gauche, retirée sur `dev` (commit 454ed72) avant cette relecture, n'est pas rétablie : question ouverte.
5. **Tout le permanent dans « Mode d'emploi ».** Étapes de l'importeur, rôle des variables, note des routes CDS, rappel Claude Code : dans le tiroir (`AdminHelp.astro`, `ui/HelpText.tsx`). Restent dans la page les états (à faire, erreurs, configuration manquante) et les phrases d'une ligne qui décrivent une carte.
6. **Données de test de la boutique.** Le bouton de suppression quitte « Remises en main propre » : bas de la page Commandes, seulement quand le sélecteur de la barre du haut est sur « Test ».

Primitives ajoutées : `FilterBar` (onglets à gauche, recherche et listes à droite ; astrophotos ramenées de 8 onglets à 2 plus une liste des manques), `ConfigurationNotice` (une ligne et un lien vers la section « Configuration » de la page Diagnostic, désormais ouverte dans les deux modes, alimentée par `src/lib/admin/configuration-status.ts`), `ui/status-tones.ts` (seul endroit des couleurs vertes et orangées), `EmptyState` dans `ui/`.

Garde-fou : `src/components/Admin/admin-consistency.test.ts` refuse « Actualiser », le vouvoiement, les couleurs Tailwind brutes hors de `status-tones.ts` et tout `<h1>` hors de `PageHeader` et `EditorHeader`.

Exception assumée : la vue « liste » de la galerie des voyages garde un `<table>` à elle, parce que ses lignes se réordonnent au glisser-déposer, ce que `DataTable` ne fait pas.
