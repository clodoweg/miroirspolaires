<a href="https://www.miroirspolaires.fr"><img src="docs/readme/hero.jpg" alt="Miroirs Polaires : astronomie amateur et photographie polaire" width="100%"></a>

<p align="center">
<b>Astronomie amateur et photographie polaire.</b><br>
Une plateforme dédiée à mes publications et outils d'astronomie.<br><br>
<b><a href="https://www.miroirspolaires.fr">Visiter miroirspolaires.fr</a></b> · <a href="https://www.miroirspolaires.fr/astrophotographies">Astrophotographies</a> · <a href="https://www.miroirspolaires.fr/carte-du-ciel">Carte du ciel</a> · <a href="https://www.miroirspolaires.fr/boutique/parmi-les-etoiles">Le livre</a>
</p>

## Le site

<table>
<tr>
<td width="50%"><a href="https://www.miroirspolaires.fr/astrophotographies"><img src="docs/readme/astrophotos.jpg" alt="Fiche technique d'une astrophotographie"></a></td>
<td width="50%"><a href="https://www.miroirspolaires.fr/outils/exoplanetes"><img src="docs/readme/outils.jpg" alt="Simulateur de transit d'exoplanète"></a></td>
</tr>
<tr>
<td width="50%">

**Astrophotographies** : 190 photos, chacune avec sa fiche technique (poses, filtres, matériel, annotations).

</td>
<td width="50%">

**Outils d'astronomie** : 11 466 exoplanètes, 4,8 millions d'étoiles variables, 4 639 comètes.

</td>
</tr>
<tr>
<td width="50%"><a href="https://www.miroirspolaires.fr/carte-du-ciel"><img src="docs/readme/catalogues.jpg" alt="Carte du ciel et catalogue Messier"></a></td>
<td width="50%"><a href="https://www.miroirspolaires.fr/voyages"><img src="docs/readme/recits.jpg" alt="Récit de voyage et article"></a></td>
</tr>
<tr>
<td width="50%">

**Carte du ciel et 18 catalogues** : 37 241 objets du ciel profond.

</td>
<td width="50%">

**Récits de voyage et articles** : Groenland, Norvège, Transylvanie…

</td>
</tr>
</table>

Et aussi : [le livre *Parmi les étoiles*](https://www.miroirspolaires.fr/boutique/parmi-les-etoiles), [12 ans de statistiques](https://www.miroirspolaires.fr/statistiques), [des recommandations de cibles](https://www.miroirspolaires.fr/recommandations) et [une chaîne vidéo](https://www.miroirspolaires.fr/videos).

## Dans les coulisses

<img src="docs/readme/stack.jpg" alt="Schéma de la stack : Astro sur Vercel, Turso, Cloudflare R2, Stripe, Resend, CDS" width="100%">

| 2 800+ | 80 % | 94 | 7 |
|:-:|:-:|:-:|:-:|
| tests Vitest | de couverture | en performance Lighthouse | vérifications sur chaque PR |

- **Astro 7** statique avec îlots **React 19**, TypeScript strict, Tailwind 4, sur **Vercel**.
- Images sur **Cloudflare R2**, redimensionnées par un Worker Photon ; 5,5 millions de lignes de données du ciel sur **Turso**.
- **CSP stricte** sans script inline, paiement délégué à **Stripe Checkout**, administration sur mesure (login GitHub, absente en production).
- **CI** sur chaque pull request : Prettier, ESLint, `astro check`, Vitest avec seuils de couverture, build, CodeQL.

## Développement

Site statique Astro 7 et îlots React 19, déployé sur Vercel, images sur Cloudflare R2, données astronomiques sur Turso. Installation, variables d'environnement, scripts de maintenance et intégration continue : [`docs/developpement.md`](docs/developpement.md). Les conventions suivies par Claude Code sont dans [`CLAUDE.md`](CLAUDE.md).

## Licence

- **Code** : licence MIT, voir [`LICENSE`](LICENSE).
- **Contenu** (photographies, vidéos, textes, nom et logo Miroirs Polaires) : © Clodoweg, tous droits réservés, voir [`LICENSE-CONTENT.md`](LICENSE-CONTENT.md).
- **Composants tiers** (Stellarium Web Engine sous AGPL-3.0, Aladin Lite, Pannellum, polices, données) : voir [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
