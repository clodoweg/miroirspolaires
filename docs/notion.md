# Bases de suivi Notion

Les bases Notion de la page **Miroirs Polaires — Suivi** sont une copie en lecture du site, tenue à jour par `scripts/notion/sync-notion.mjs`. Le dépôt et Turso restent la source : une modification faite dans Notion ne revient jamais sur le site.

## Bases

| Base (`--only=`) | Source | Clé de rapprochement | Corps de page |
|---|---|---|---|
| Astrophotos (`astro`) | `data/astrobin_clodoweg_gallery_python.csv`, `seo.json`, `alt.json`, `web-images.json`, `drafts.json` | `ID AstroBin` | image, description, détails, acquisition par filtre |
| Articles (`blog`) | `src/content/blog/` | `Page` (URL publique) | texte complet, photos, vidéos |
| Voyages (`voyages`) | `src/content/voyages/` | `Page` | texte et galerie |
| Vidéos (`videos`) | `src/content/videos/` | `Page` | vidéo YouTube intégrée et description |
| Lettre d'information — envois (`newsletter`) | Turso `newsletter_dispatches` | `Clé source` | aucun |
| Boutique — commandes (`orders`) | Turso `shop_orders` | `Clé source` | aucun |
| Boutique — remises en main propre (`pickups`) | Turso `shop_pickup_requests` | `Clé source` | aucun |
| Boutique — mouvements de stock (`stock`) | Turso `shop_stock_movements` | `Clé source` | aucun |
| Admin — tâches lancées (`jobs`) | Turso `admin_jobs` | `Clé source` | aucun |
| Admin — journal des écritures (`audit`) | Turso `admin_audit_log` | `Clé source` | aucun |

Les identifiants des bases sont dans `scripts/notion/notion-databases.json`. Les tables astronomiques (étoiles variables, exoplanètes, catalogues) ne sont pas synchronisées.

## Règles

- **Données personnelles exclues** : ni nom, e-mail, téléphone, lieu ou message des clients, ni adresse des abonnés. `scripts/lib/notion-sources.mjs` ne lit pas ces colonnes ; ne pas les ajouter.
- **« Notes » est à toi** : le script n'écrit jamais cette propriété. Annoter là, pas dans le corps des pages.
- **Le corps des pages éditoriales est géré par le script** : il est réécrit dès que la source change (texte, image, frontmatter). Une modification à la main y serait perdue.
- **Photos** : liens vers les versions web de 1 200 px sur R2 (`PUBLIC_R2_URL`), sans copie dans Notion. Une image supprimée de R2 disparaît aussi de Notion.
- **Empreinte (sync)** : propriété technique (`p:<propriétés> c:<contenu>`) qui évite de réécrire une fiche inchangée. La masquer dans les vues Notion ; la vider force la réécriture de la fiche.
- **Fiches hors source** (contenu supprimé, fiche ajoutée à la main) : listées à chaque passage, archivées seulement avec `--archive-orphans` (corbeille Notion, restaurable 30 jours).
- Notion crée seul les nouvelles options de sélection (nouveau pays, nouvelle caméra…).

## Lancement

- **GitHub Actions** (`.github/workflows/notion-sync.yml`) : à chaque push sur `main` qui touche le contenu, le CSV ou les JSON de `src/data/` concernés, et chaque jour à 5 h 23 UTC pour les tables Turso. À la demande depuis l'onglet Actions, avec les cases « force » et « archive_orphans ». Depuis l'admin distant, le panneau « Synchroniser Notion » de `/admin/publication` (`NotionSyncPanel.tsx`, `POST /api/admin/notion/sync`) déclenche ce même workflow sur `main`, avec la case « force » en option (jamais l'archivage). Depuis l'admin distant, l'entrée `notion-archive-shop-orphans` (`admin-job.yml`) archive les fiches des seules bases de la boutique ; le panneau « Données de test » de `/admin/boutique` la lance après chaque suppression.
- **En local** :

```bash
npm run sync-notion -- --dry-run
```

```bash
npm run sync-notion -- --only=blog,voyages
```

Variables : `NOTION_TOKEN` (obligatoire), `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN` (bases issues de Turso), `PUBLIC_R2_URL` (défaut `https://pub-r2.miroirspolaires.fr`).

## Mise en place

1. Créer une intégration interne sur https://www.notion.so/profile/integrations et copier son jeton.
2. Dans Notion, page **Miroirs Polaires — Suivi**, menu « ••• », « Connexions » : ajouter l'intégration (elle hérite de l'accès aux bases de la page).
3. Ajouter le secret `NOTION_TOKEN` dans GitHub (Settings > Secrets and variables > Actions). `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN` y sont déjà pour `backup-db.yml`.
4. Pour une nouvelle base : la créer dans la page de suivi, ajouter son identifiant et sa propriété clé dans `notion-databases.json`, ses fiches dans `notion-sources.mjs`. Le script ajoute lui-même les propriétés « Empreinte (sync) » et « Clé source ».

## Coût d'un passage

L'API Notion accepte environ 3 requêtes par seconde. Un passage sans changement lit seulement les bases (une douzaine de requêtes). Réécrire tout le corps des 240 pages éditoriales (`--force`) supprime puis recrée environ 2 600 blocs, soit 20 à 30 minutes.
