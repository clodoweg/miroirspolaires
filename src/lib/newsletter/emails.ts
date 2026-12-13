/**
 * Contenu des e-mails de la lettre d'information : confirmation d'inscription et annonce d'une publication.
 *
 * Responsabilité : produire sujet, HTML et texte brut, dans l'identité du site : une carte sombre sur page blanche,
 * logo blanc en tête de carte (titres en Playfair Display, petites capitales dorées, bouton en pilule). Le HTML reste en tableaux et en styles
 * en ligne, seul format que les clients de messagerie affichent de façon fiable ; Playfair et Inter ne se
 * chargent que là où les polices web sont permises (Apple Mail, iOS), Georgia et Helvetica prennent le relais
 * ailleurs (Gmail, Outlook).
 *
 * WARNING: sécurité. Titre et description viennent du contenu du site : tout passe par `escapeHtml()`.
 */
import { escapeHtml } from '@/utils/html';
import type { Publication, PublicationKind } from './publications';

/**
 * Paramètres du lien de désinscription, que Resend remplit pour chaque abonné d'une diffusion : son adresse et le
 * jeton rangé dans sa propriété `desinscription` (voir `unsubscribeWithToken`).
 */
export const CONTACT_UNSUBSCRIBE_QUERY = 'email={{{contact.email}}}&jeton={{{contact.desinscription}}}';

/**
 * Lien « Se désinscrire » d'une diffusion, vers la page du site qui désinscrit et le confirme.
 *
 * @param siteUrl - URL de base du site public.
 * @returns L'URL, avec les marques Resend propres à chaque abonné.
 */
export function buildUnsubscribeUrl(siteUrl: string): string {
    return `${trimBase(siteUrl)}/newsletter/desinscription?${CONTACT_UNSUBSCRIBE_QUERY}`;
}

/**
 * Chemin du logo blanc en PNG, placé dans la carte noire (le logo du site est un WebP, mal affiché par Outlook).
 *
 * POURQUOI dans la carte : en thème sombre, les messageries foncent le fond de la page mais jamais les images ; un
 * logo noir posé sur la page devenait invisible. La carte reste noire partout, le logo blanc y reste lisible.
 */
export const EMAIL_LOGO_PATH = '/images/email/logo-mp-blanc.png';

export interface EmailContent {
    subject: string;
    html: string;
    text: string;
}

const SUBJECT_PREFIXES: Record<PublicationKind, string> = {
    blog: 'Nouvel article',
    voyage: 'Nouvelle galerie de photos',
    astrophoto: 'Nouvelle astrophotographie',
    video: 'Nouvelle vidéo',
};

const CALL_TO_ACTION: Record<PublicationKind, string> = {
    blog: 'Lire l’article',
    voyage: 'Voir la galerie',
    astrophoto: 'Voir la photo',
    video: 'Voir la vidéo',
};

/**
 * Couleurs du site (`src/styles/base.css`) : carte du thème sombre (`html.dark`), page et pied du thème clair.
 *
 * POURQUOI recopiées ici : un e-mail ne lit pas les variables CSS du site ; les valeurs doivent être en ligne.
 */
const EMAIL_COLORS = {
    page: '#FFFFFF',
    footer: '#64748B',
    card: '#141414',
    border: '#262626',
    heading: '#EBEBE6',
    body: '#D1D5DB',
    muted: '#8A8A85',
    accent: '#D4B483',
} as const;

const SERIF = "'Playfair Display', Georgia, 'Times New Roman', serif";
const SANS = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MAX_DESCRIPTION_LENGTH = 400;

function truncate(text: string, max: number): string {
    if (text.length <= max) return text;
    return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function trimBase(url: string): string {
    return url.replace(/\/+$/, '');
}

function formatPublicationDate(isoDate: string): string {
    const date = new Date(`${isoDate}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(date);
}

function button(href: string, label: string): string {
    return `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td style="border:1px solid ${EMAIL_COLORS.accent};border-radius:999px">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 34px;font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:0.2em;text-transform:uppercase;white-space:nowrap;color:${EMAIL_COLORS.heading};text-decoration:none">${escapeHtml(label)}&nbsp;&nbsp;&rarr;</a>
</td></tr></table>`;
}

interface LayoutParts {
    /** Texte d'aperçu affiché par la messagerie à côté du sujet. */
    preheader: string;
    /** Origine qui sert le logo (production, ou Preview de `dev` pour un test). */
    assetBaseUrl: string;
    body: string;
    footer: string;
}

function layout({ preheader, assetBaseUrl, body, footer }: LayoutParts): string {
    const logoUrl = `${trimBase(assetBaseUrl)}${EMAIL_LOGO_PATH}`;
    return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Playfair+Display&display=swap" rel="stylesheet">
<title>Miroirs Polaires</title>
</head>
<body style="margin:0;padding:0;background:${EMAIL_COLORS.page};color:${EMAIL_COLORS.body}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLORS.page}">
<tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td style="background:${EMAIL_COLORS.card};border:1px solid ${EMAIL_COLORS.border};border-radius:16px;padding:36px 28px 40px">
<a href="${escapeHtml(trimBase(assetBaseUrl))}/" style="display:block;text-decoration:none;text-align:center"><img src="${escapeHtml(logoUrl)}" alt="Miroirs Polaires" width="160" style="display:inline-block;width:160px;height:auto;border:0"></a>
<div style="width:48px;height:1px;margin:24px auto 28px;background:${EMAIL_COLORS.accent};opacity:0.6"></div>
${body}
</td></tr>
<tr><td align="center" style="padding:28px 24px 8px;font-family:${SANS};font-size:12px;line-height:1.7;color:${EMAIL_COLORS.footer}">
${footer}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function kicker(label: string): string {
    return `<p style="margin:0 0 14px;text-align:center;font-family:${SANS};font-size:12px;font-weight:600;letter-spacing:0.2em;text-transform:uppercase;color:${EMAIL_COLORS.accent}">${escapeHtml(label)}</p>`;
}

function heading(text: string): string {
    return `<h1 style="margin:0 0 12px;text-align:center;font-family:${SERIF};font-size:32px;font-weight:400;line-height:1.25;color:${EMAIL_COLORS.heading}">${escapeHtml(text)}</h1>`;
}

function paragraph(html: string, extraStyle = ''): string {
    return `<p style="margin:0 0 24px;font-family:${SANS};font-size:16px;line-height:1.7;color:${EMAIL_COLORS.body};${extraStyle}">${html}</p>`;
}

function footerLink(href: string, label: string): string {
    return `<a href="${href}" style="color:${EMAIL_COLORS.footer};text-decoration:underline">${escapeHtml(label)}</a>`;
}

/**
 * E-mail qui demande de confirmer l'inscription.
 *
 * @param confirmUrl - Lien vers `/newsletter/confirmer?token=…` ; son origine sert aussi le logo.
 * @returns Sujet, HTML et texte.
 */
export function buildConfirmationEmail(confirmUrl: string): EmailContent {
    const assetBaseUrl = new URL(confirmUrl).origin;
    const intro =
        'Vous avez demandé à recevoir un e-mail à chaque nouvelle publication de Miroirs Polaires : articles, galeries de photos de voyage, astrophotographies et vidéos.';
    const action = 'Pour confirmer votre inscription, ouvrez ce lien (valable 7 jours) :';
    const unsubscribe = 'Chaque e-mail contient un lien pour vous désinscrire en un clic.';
    const privacyUrl = `${assetBaseUrl}/confidentialite#lettre-information`;
    const privacy = 'Usage de votre adresse :';
    const ignore = 'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : vous ne serez pas inscrit.';
    return {
        subject: 'Confirmez votre inscription · Miroirs Polaires',
        text: [intro, '', action, confirmUrl, '', unsubscribe, `${privacy} ${privacyUrl}`, '', ignore].join('\n'),
        html: layout({
            preheader: 'Un clic pour confirmer votre inscription.',
            assetBaseUrl,
            body: `${kicker('Inscription')}
${heading('Confirmez votre inscription')}
${paragraph(escapeHtml(intro), 'text-align:center')}
${button(confirmUrl, 'Confirmer')}
<p style="margin:28px 0 0;text-align:center;font-family:${SANS};font-size:13px;line-height:1.6;color:${EMAIL_COLORS.muted}">${escapeHtml(action)}<br><a href="${escapeHtml(confirmUrl)}" style="color:${EMAIL_COLORS.muted};word-break:break-all">${escapeHtml(confirmUrl)}</a></p>`,
            footer: `${escapeHtml(unsubscribe)}<br>${footerLink(escapeHtml(privacyUrl), 'Confidentialité')}<br><br>${escapeHtml(ignore)}`,
        }),
    };
}

export interface AnnouncementOptions {
    /** URL de base du site public (liens de l'e-mail). */
    siteUrl: string;
    /** Image de couverture (version 800 px) : URL absolue, ou chemin relatif au site qui sert le logo. */
    imageUrl?: string | null;
    /**
     * Lien de désinscription. Par défaut la page `/newsletter/desinscription` avec les marques Resend de l'abonné ;
     * un envoi de test le remplace par l'aperçu de cette page, puisqu'il ne passe pas par une diffusion.
     */
    unsubscribeUrl?: string;
    /** Origine qui sert le logo, `siteUrl` par défaut (la Preview de `dev` pour un test avant mise en production). */
    assetBaseUrl?: string;
}

/**
 * E-mail qui annonce une publication aux abonnés.
 *
 * @param publication - Publication annoncée.
 * @param options - URL du site, image, lien de désinscription et origine du logo.
 * @returns Sujet, HTML et texte.
 */
export function buildAnnouncementEmail(publication: Publication, options: AnnouncementOptions): EmailContent {
    const siteUrl = trimBase(options.siteUrl);
    const url = `${siteUrl}${publication.path}`;
    const unsubscribeUrl = options.unsubscribeUrl ?? buildUnsubscribeUrl(siteUrl);
    const description = truncate(publication.description, MAX_DESCRIPTION_LENGTH);
    const label = CALL_TO_ACTION[publication.kind];
    const prefix = SUBJECT_PREFIXES[publication.kind];
    const date = formatPublicationDate(publication.date);
    const reason = 'Vous recevez cet e-mail car vous êtes abonné aux nouvelles publications de Miroirs Polaires.';
    // POURQUOI : `escapeHtml` ne change que `&` en `&amp;`, que le navigateur relit `&` ; les marques `{{{…}}}`
    // restent intactes pour Resend.
    const unsubscribeHref = escapeHtml(unsubscribeUrl);

    const assetBaseUrl = trimBase(options.assetBaseUrl ?? siteUrl);
    // POURQUOI : une image servie par le site (vidéos) arrive en chemin relatif ; elle doit venir du même site que le
    // logo, la Preview de `dev` pour un test avant mise en production.
    const imageUrl = options.imageUrl?.startsWith('/') ? `${assetBaseUrl}${options.imageUrl}` : options.imageUrl;
    const image = imageUrl
        ? `<a href="${escapeHtml(url)}" style="text-decoration:none"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(publication.title)}" width="526" style="display:block;width:100%;max-width:526px;height:auto;margin:0 auto 28px;border:0;border-radius:12px"></a>`
        : '';

    return {
        subject: `${prefix} : ${publication.title}`,
        text: [
            `${prefix} sur Miroirs Polaires`,
            '',
            publication.title,
            ...(date ? [date] : []),
            ...(description ? ['', description] : []),
            '',
            `${label} : ${url}`,
            '',
            '—',
            reason,
            `Se désinscrire : ${unsubscribeUrl}`,
        ].join('\n'),
        html: layout({
            preheader: description || publication.title,
            assetBaseUrl,
            body: `${kicker(prefix)}
${heading(publication.title)}
${date ? `<p style="margin:0 0 28px;text-align:center;font-family:${SANS};font-size:13px;color:${EMAIL_COLORS.muted}">${escapeHtml(date)}</p>` : ''}
${image}
${description ? paragraph(escapeHtml(description)) : ''}
${button(url, label)}`,
            footer: `${escapeHtml(reason)}<br>
${footerLink(`${escapeHtml(siteUrl)}/`, 'miroirspolaires.fr')} &nbsp;·&nbsp; ${footerLink(`${escapeHtml(siteUrl)}/rss.xml`, 'Flux RSS')} &nbsp;·&nbsp; <a href="${unsubscribeHref}" style="color:${EMAIL_COLORS.footer};text-decoration:underline">Se désinscrire</a>`,
        }),
    };
}
