# Abonnements : lettre d'information et flux RSS

Les visiteurs suivent les nouvelles publications (articles de blog, galeries de photos de voyage, astrophotos, vidéos) de deux façons :

- **Flux RSS** (`/rss.xml`, `src/pages/rss.xml.ts`) : prérendu au build, il se met à jour à chaque mise en production, sans rien faire dans l'admin.
- **E-mail** : inscription sur `/newsletter`, puis annonce envoyée depuis l'admin (`/admin/publication/diffusion`).

Les deux lisent la même liste, `loadPublications()` (`src/lib/newsletter/publications.ts`). Elle exclut les brouillons et trie par date.

## Inscription (production)

1. Le formulaire de `/newsletter` (`NewsletterForm.astro`, sans JavaScript) poste sur `POST /api/newsletter/subscribe`.
2. La route envoie un e-mail de confirmation par Resend. Le lien contient un jeton HMAC signé (`signup-token.ts`, valable 7 jours) : l'adresse n'est enregistrée nulle part avant confirmation.
3. Le lien ouvre `/newsletter/confirmer`, qui confirme aussitôt (sans bouton) et redirige vers `/newsletter/confirme`. Contrepartie : un antivirus de messagerie qui ouvre les liens peut confirmer une adresse ; la désinscription reste à un clic.
4. La confirmation ajoute l'adresse au segment Resend des abonnés (`subscribeContact`). Un ancien abonné désinscrit y est réabonné.

Au moment de commander le livre, la case « Je souhaite être informé(e) des nouvelles publications de ce site » de `BookPurchaseCard.tsx` (décochée par défaut : une case pré-cochée ne vaut pas consentement, arrêt CJUE Planet49) passe par la métadonnée Stripe `newsletter_opt_in`. Une fois la commande payée et enregistrée, le webhook ou `/boutique/confirmation` (le premier des deux) appelle `requestBuyerSubscription`, qui envoie le même e-mail de confirmation à l'adresse de la commande. La case est sur la page du livre et non sur Stripe, à côté de celle des CGV : Checkout n'accepte pas de case personnalisée, et sa case « offres » (`consent_collection.promotions`) est réservée aux entreprises américaines.

Garde-fous :
- champ piège `website` ;
- plafonds de 3 demandes par adresse sur 24 h et de 10 par client sur 1 h (`newsletter_signups` dans Turso, empreintes SHA-256 seulement, purgées après 7 jours) ;
- même réponse que l'adresse soit nouvelle, déjà abonnée ou plafonnée.

Désinscription : le lien « Se désinscrire » de chaque diffusion mène à `/newsletter/desinscription?email=…&jeton=…`, rempli par Resend pour chaque abonné (`{{{contact.email}}}`, `{{{contact.desinscription}}}`). La page compare le jeton à celui rangé sur le contact (propriété Resend `desinscription`, tirée au hasard à la confirmation), passe le contact en `unsubscribed` et l'affiche. Un e-mail de test pointe vers `?apercu=1`, qui ne change rien.

WARNING: la propriété de contact `desinscription` (type `string`) doit exister dans Resend ; sans elle, Resend refuse les inscriptions.

## Diffusion (admin)

`/admin/publication/diffusion` affiche les abonnés du segment Resend (nombre d'actifs, liste repliable, suppression définitive après confirmation : `/api/admin/newsletter/subscribers`), puis toutes les publications (par pages de 40, filtrables par type), avec leur dernier test et leur diffusion.

- **En local (`npm run dev`)** : un seul bouton, « Envoyer le test ». Il envoie l'annonce à `NEWSLETTER_TEST_EMAIL` (à défaut `SHOP_NOTIFY_EMAIL`), avec le sujet préfixé `[Test]`. La diffusion est refusée (403), même si les variables de production sont dans `.env`.
- **Sur l'admin distant (Preview de `dev`)** : « Tester » et « Diffuser ». La diffusion :
  - exige que la page réponde 200 en production (mettre en production d'abord) ;
  - ne part qu'une fois par publication : index unique partiel sur `newsletter_dispatches`, la réservation est posée avant l'appel à Resend et libérée si Resend refuse ;
  - crée un broadcast Resend sur le segment, envoyé aussitôt.

L'image de l'e-mail est la version web 800 px, la `mini/` d'une astrophoto ou le `-thumb.jpg` (`cover-image.ts`). Les vidéos, dont les images sont versionnées dans git, utilisent une copie JPEG de 800 px prérendue au build (`/images/email/videos/<id>.jpg`, `src/pages/images/email/videos/[id].jpg.ts`).

## Variables d'environnement (Vercel)

| Variable | Production | Preview `dev` | Local |
|---|---|---|---|
| `NEWSLETTER_RESEND_API_KEY` (clé Resend « Full access » : contacts et diffusions ; sinon `RESEND_API_KEY`, limitée à l'envoi pour la boutique) | oui | oui | facultatif |
| `NEWSLETTER_SEGMENT_ID` (segment Resend des abonnés) | oui | oui | non |
| `NEWSLETTER_SECRET` (≥ 32 caractères, ex. `openssl rand -base64 48`, distinct par environnement) | oui | oui | facultatif |
| `NEWSLETTER_CONFIRM_URL` (origine du lien de confirmation, sinon la production) | non | `https://dev.miroirspolaires.fr` | facultatif |
| `NEWSLETTER_EMAIL_FROM` (ex. `Miroirs Polaires <nouvelles@miroirspolaires.fr>`, sinon `SHOP_EMAIL_FROM`) | oui | oui | facultatif |
| `NEWSLETTER_TEST_EMAIL` (sinon `SHOP_NOTIFY_EMAIL`) | non | oui | oui |

Les diffusions (offre « Marketing » de Resend, gratuite jusqu'à 1 000 contacts) ne comptent pas dans le quota des e-mails transactionnels (100 par jour en offre gratuite). Seuls les e-mails de confirmation et de test y comptent.

## Fichiers

- `src/lib/newsletter/` : `publications.ts`, `publication-kinds.ts`, `config.ts`, `signup-token.ts`, `subscription.ts`, `resend-client.ts`, `emails.ts`, `store.ts`, `dispatch.ts`, `cover-image.ts`
- `src/pages/api/newsletter/` (public), `src/pages/api/admin/newsletter/` (admin, ouverte à distance dans `remote-capabilities.ts`)
- `src/pages/newsletter/` (formulaire et pages de résultat), `src/components/Newsletter/NewsletterForm.astro`, `src/components/Admin/NewsletterPanel.tsx`
- Mentions légales : section `#lettre-information`
