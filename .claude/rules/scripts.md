---
paths:
  - "scripts/**"
  - "src/lib/admin/scripts.ts"
---

# Scripts Node

- Lancer depuis la racine du dépôt : `r2-coverage.js` y écrit `missing_r2_upload.txt`, `compute-image-dimensions.mjs` y lit le `.env` et les scripts `stellarium/` y résolvent leurs chemins. Les autres chargent le `.env` de la racine via `loadEnv()`.
- Helpers partagés dans `scripts/lib/` : `astrobin-import.mjs` (plan d'import, photos incomplètes), `alt-coverage.mjs` (alts depuis le CSV), `wiki-intro.mjs` (introduction Wikipedia), `env.mjs` (`PROJECT_ROOT`, `loadEnv()`), `pipeline-runner.mjs` (enchaînement des étapes, relais de l'arrêt), `r2.mjs` (`requireR2Config()` ; `{ bucketVariable, accessKeyVariable, secretKeyVariable }` pour un autre bucket, `requireBackupR2Config()` pour celui des sauvegardes, `createR2Client()`), `db-backup.mjs` (copie paginée entre bases libSQL, format et rotation des sauvegardes), `r2-staging.mjs` (envoi sous `incoming/` puis copie vers les clés définitives), `worker-cache.mjs` (purge du cache du worker), `cdn-cache.mjs` (purge du CDN Cloudflare du domaine public de R2 : `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`, `PUBLIC_R2_URL`, facultatives), `turso.mjs` (`createTursoClient()`), `args.mjs` (`parseCliArgs()`), `notion.mjs` (client de l'API Notion, Markdown → blocs) et `notion-sources.mjs` (fiches des bases de suivi Notion, sans données personnelles). Les scripts peuvent importer un module `.ts` de `src/lib/` sans alias `@/` (Node efface les types), comme `constellation-from-coords.ts`. `LOCAL_ONLY_DIRS` vient de `src/config/imageConfig.mjs`.
- En-tête obligatoire dans tout script nouveau ou modifié : responsabilité, **toutes** les options et des exemples (modèle : `scripts/pipeline/migrate-asset-years.mjs`). Mettre l'en-tête à jour quand une option change.
- Les arguments se lisent depuis `process.argv.slice(2)` ; préférer `parseCliArgs()` (refuse les options inconnues). Pas de nouvelle dépendance CLI.
- En cas d'échec : `process.exit(1)`. L'admin s'appuie sur le code de sortie.
- Tout nouveau script destructif doit offrir `--dry-run`, lu par `parseCliArgs()`.
- Client R2 : `requireR2Config()` + `createR2Client()` ; client Turso : `createTursoClient()` ; `.env` : `loadEnv()`. Ne pas recréer ces clients ni appeler `dotenv` à la main dans un nouveau script. Tests de ces helpers : `scripts/lib/*.test.mjs`.

## Effets de bord : ne pas lancer sans demande explicite

| Script | Effet |
|---|---|
| `pipeline/update-photos.mjs` | Bouton de `/admin/astrophotos/importer` (`AstroImportPanel.tsx` : `update-photos` en local, `update-photos-ci[-force]` à distance). Importe depuis le dépôt `astrobin` (`ASTROBIN_DIR`, défaut `../astrobin`), puis enchaîne miniatures, alts (depuis le CSV), date de premier import des nouvelles photos (`src/data/astro-first-imports.json`, jamais réécrite : date de publication du tableau de bord ; `null` = publiée avant le lancement du site, hors graphique), descriptions Wikipedia, envoi R2 (`--changed`), dimensions et versions web. Signale les SEO manquantes. Ne supprime rien sur R2. `--dry-run` disponible. **`--ci`** (GitHub Actions) : lance aussi le scrape AstroBin (`--incremental --check-r2 --no-sync`), ne traite que les nouvelles photos, envoie tout sous `incoming/astro/<run>/` puis copie vers les clés définitives si tout est passé, ajoute au manifeste `web-images.json` sans rien retirer et contrôle le bilan sur R2. `--ci --force-media` : retélécharge tous les médias et remplace sur R2 ceux dont le contenu a changé. `--ci --refresh-ids=<id,id>` : retélécharge seulement les médias de ces photos (photo retraitée sur AstroBin ; exige l'option du même nom dans `scrape_astrobin.py`). |
| `pipeline/update-annotations.mjs` | Bouton « Redessiner les annotations » de `/admin/astrophotos/importer` (`update-annotations-ci`, GitHub Actions). Lit sur R2 l'origine des calques, lance `annotate_astro.py --from-dimensions` (dépôt astrobin) sur ceux absents ou venant d'AstroBin (`--all` : tous), ajoute le rapport à `src/data/annotation-runs.json`, envoie les SVG sous `incoming/astro/<run>/` puis vers `astrophotographies/annotations/`, purge le CDN. Ne supprime rien. `--dry-run` disponible. |
| `pipeline/astrobin-platesolving.mjs --audit\|--restart` | Entrées `astrobin-platesolving-audit` (lecture seule) et `astrobin-platesolving-restart` de l'admin. Lance `count_unsolved.py --refresh-list` ou `restart_platesolving.py` du dépôt astrobin (`ASTROBIN_DIR`) avec une liste fermée d'options. **`--restart` écrit sur le compte AstroBin** (réglages gardés sur les photos), exige `ASTROBIN_API_TOKEN`. |
| `pipeline/update-content.mjs --scope=blog\|voyages` | Boutons de `/admin/blog/images` et `/admin/voyages/images`. Pour ce seul domaine : temps de lecture (blog), envoi R2 (`--changed`), dimensions, versions web et signalement des alts et SEO manquants. Ne supprime rien sur R2. `--dry-run` disponible. |
| `r2/upload_local_to_r2.js [dir]` | Par défaut : n'envoie que les fichiers absents de R2 (`-f` : réécrit aussi les existants ; `--changed` : réécrit ceux dont le contenu diffère). **`--delete-first` : vide le préfixe R2 puis réenvoie** (refusé si le dossier local manque). Sans dossier, touche `astrophotographies/`, `blog/` et `voyages/`. `--dry-run` disponible ; option inconnue = refus. |
| `r2/delete-dirs.mjs [préfixes…]` | Supprime des préfixes R2, sans confirmation (`--dry-run` pour lister d'abord). |
| `r2/purge-cache.mjs [dir\|all]` | Purge le cache du worker (défaut `astrophotographies`, ou `--prefix=<dossier>`), pour les fichiers présents en local, ou listés sur R2 avec `--from-r2` (entrée `purge-cache-ci` de l'admin distant), variantes `IMAGE_CONFIG.CACHED_VARIANTS`. |
| `r2/download_r2_to_local.js [préfixe] [-s] [-f]` | Écrase les fichiers locaux de taille différente. |
| `build/regen-thumbs.mjs --upload` | Réécrit les miniatures sur R2. |
| `build/generate-web-images.mjs --upload` | Envoie sur R2 (préfixe `web/` seulement) les versions web absentes (`--force` : les réécrit) et réécrit `src/data/web-images.json`. Sans `--upload` : local seulement (`temp/web-images/`). `--dry-run`, `--only=astro,blog,voyages`, `--prefix=<dossier>` (un seul article ou voyage ; seules ses entrées du manifeste sont remplacées), `--purge` (cache du worker et CDN de R2 des sources traitées). Entrée `refresh-web-images` de l'admin : `--force --upload --purge` sur un dossier. |
| `pipeline/update-exoplanets.mjs`, `update-comets.mjs`, `update-asteroids.mjs` | `DELETE` de la table Turso puis réimport. |
| `pipeline/update-variable-stars.mjs` | `DELETE` par défaut s'il n'y a pas de `scripts/pipeline/import-progress.json`. `--fresh`, `--no-clean`, `--max-mag <n>` (défaut 25). Admin distant : entrée `update-variable-stars-ci` (toujours `--no-clean`, `--fresh` en option). |
| `pipeline/crossmatch-variable-stars.mjs --reset` | Vide `variable_stars_gaia`. |
| `db/init-db.mjs` | **`DROP` des 5 tables Turso.** |
| `db/backup-db.mjs` | Lecture seule sur Turso (environ 82 000 lignes lues ; `--full` : 5,5 M). Écrit `temp/backups/*.db.gz`. `--upload` : envoie dans `R2_BACKUP_BUCKET_NAME` (refusé s'il vaut `R2_BUCKET_NAME` ; jeton `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` par `requireBackupR2Config()`) et supprime les plus anciennes sous `turso/daily/` ou `turso/monthly/`. `--auto` : complète, quotidienne ou rien selon le bucket (`src/lib/admin/backup-schedule.mjs`). `--tables=`, `--dry-run`. Lancé deux fois par jour par `backup-db.yml` et depuis `/admin/infra/sauvegardes` (entrée `backup-db`). |
| `db/restore-db.mjs` | **Vide puis remplit les tables choisies** (`--tables=` ou `--all`) depuis une sauvegarde locale ou `--from-r2=<clé\|latest-daily…>`. Refuse sans `--dry-run` ni `--confirm` ; copie d'abord l'état actuel dans `temp/backups/pre-restore-*.db.gz`. `--target=<url>` pour une autre base. |
| `notion/sync-notion.mjs` | Crée et met à jour les fiches des bases de suivi Notion ; réécrit le corps des pages éditoriales dont la source a changé (jamais la propriété « Notes »). `--archive-orphans` archive les fiches absentes de la source. `--dry-run`, `--only=`, `--force`. Lancé par `notion-sync.yml` (push sur `main`, chaque jour). Entrée `notion-archive-shop-orphans` de l'admin (`--only=orders,pickups,stock --archive-orphans`, seul job de `admin-job.yml` à recevoir `NOTION_TOKEN`), lancée après la suppression des données de test de la boutique. |
| `seo/blog-metadata.js` | Écrit les temps de lecture manquants dans `src/data/blog.json`, sans appel externe. |
| `seo/wiki-descriptions.js`, `seo/astro-details.mjs` | Lisent Wikipedia et écrivent dans `src/data/`. Le texte de `wiki-descriptions.js` est repris tel quel (CC BY-SA) : garder le lien vers la source. |

`admin/run-admin-job.mjs` n'est lancé que par `.github/workflows/admin-job.yml` (jobs de l'admin distant) : il exécute une entrée `remote: true` de `SCRIPTS` et écrit son journal dans Turso (`admin_jobs`, `admin_job_logs`).

Sans effet distant : `pipeline/check-variable-stars.mjs`, `audit/seo-coverage.mjs`, `build/compute-image-dimensions.mjs` (écrit seulement le JSON local), `pipeline/migrate-asset-years.mjs --dry-run`, `db/create-indexes.mjs --check`.

Écrivent des fichiers versionnés ou locaux : `build/update-catalogue-snapshots.mjs` (`src/data/catalogues/`, lit le CDS ou ses miroirs selon `src/data/upstream-priority.json` ; boutons dans `/admin/donnees/catalogues`), `audit/lighthouse-runner.mjs` (`src/data/lighthouse-results.json`), `pipeline/migrate-asset-years.mjs` (déplace des fichiers, réécrit `alt.json`), `pipeline/generate-mini.mjs`, `stellarium/build.sh` (`public/js`, `public/data`). Réseau seulement : `r2/warm-cache.mjs` (`[préfixe]` ou `--prefix=<dossier>` ; entrée `warm-cache-ci` de l'admin distant).

## Pièges connus

- Dans `src/lib/admin/scripts.ts`, `sync-r2` et `upload-missing-r2` sont incrémentaux ; seule `mirror-r2` (`--delete-first`) vide R2.
- Les options se lisent avec `parseCliArgs()` (`scripts/lib/args.mjs`), qui refuse toute option inconnue : un `--dry-run` mal saisi ne doit jamais lancer l'action réelle.
- `R2_BUCKET_NAME` est obligatoire : aucun script ni route admin n'a de bucket par défaut.
- URL publique R2 : `PUBLIC_R2_URL`.
- `build/sitemap-lastmod.mjs` est un module importé par `astro.config.mjs`, pas une CLI.
- WARNING: une page admin rechargée coupe sa connexion et tue le script qu'elle a lancé. `quiet-pipeline-data.mjs` et `vite.server.watch.ignored` (`astro.config.mjs`) évitent ces rechargements : tout nouveau fichier écrit par un script et importé par le site doit y figurer.
- `build/hero-mosaic.mjs` réécrit `src/assets/index/hero-*.jpg` (versionnés) à partir d'une liste d'images codée en dur.
