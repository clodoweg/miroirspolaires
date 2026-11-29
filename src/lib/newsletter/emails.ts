/**
 * Contenu des e-mails de la lettre d'information : confirmation d'inscription et annonce d'une publication.
 *
 * Responsabilité : produire sujet, HTML et texte brut. Le HTML reste simple (tableau centré, styles en ligne),
 * seul format que les clients de messagerie affichent de façon fiable.
 *
 * WARNING: sécurité. Titre et description viennent du contenu du site : tout passe par `escapeHtml()`.
 */
import { escapeHtml } from '@/utils/html';
import type { Publication, PublicationKind } from './publications';

/** Marque de Resend remplacée, pour chaque abonné, par son lien de désinscription en un clic. */
export const RESEND_UNSUBSCRIBE_PLACEHOLDER = '{{{RESEND_UNSUBSCRIBE_URL}}}';

export interface EmailContent {
    subject: string;
    html: string;
    text: string;
}

const SUBJECT_PREFIXES: Record<PublicationKind, string> = {
    blog: 'Nouvel article',
    voyage: 'Nouveau récit de voyage',
    astrophoto: 'Nouvelle astrophotographie',
    video: 'Nouvelle vidéo',
};

const CALL_TO_ACTION: Record<PublicationKind, string> = {
    blog: 'Lire l’article',
    voyage: 'Lire le récit',
    astrophoto: 'Voir la photo',
    video: 'Voir la vidéo',
};

const MAX_DESCRIPTION_LENGTH = 400;

function truncate(text: string, max: number): string {
    if (text.length <= max) return text;
    return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function layout(innerHtml: string, footerHtml: string): string {
    return `<!doctype html>
<html lang="fr">
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Georgia,'Times New Roman',serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="padding:24px 32px 8px;font-size:13px;letter-spacing:0.2em;text-transform:uppercase;color:#6b7280">Miroirs Polaires</td></tr>
${innerHtml}
<tr><td style="padding:24px 32px;border-top:1px solid #e5e7eb;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b7280">${footerHtml}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function button(href: string, label: string): string {
    return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-family:Arial,sans-serif;font-size:15px">${escapeHtml(label)}</a>`;
}

/**
 * E-mail qui demande de confirmer l'inscription.
 *
 * @param confirmUrl - Lien vers `/newsletter/confirmer?token=…`.
 * @returns Sujet, HTML et texte.
 */
export function buildConfirmationEmail(confirmUrl: string): EmailContent {
    const intro =
        'Vous avez demandé à recevoir un e-mail à chaque nouvelle publication de Miroirs Polaires (articles, récits de voyage, astrophotographies, vidéos).';
    const action = 'Pour confirmer votre inscription, ouvrez ce lien (valable 7 jours) :';
    const ignore = 'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : vous ne serez pas inscrit.';
    return {
        subject: 'Confirmez votre inscription · Miroirs Polaires',
        text: [intro, '', action, confirmUrl, '', ignore].join('\n'),
        html: layout(
            `<tr><td style="padding:8px 32px;font-size:17px;line-height:1.6">
<p>${escapeHtml(intro)}</p>
<p style="margin:24px 0">${button(confirmUrl, 'Confirmer mon inscription')}</p>
<p style="font-size:14px;color:#4b5563">${escapeHtml(action)}<br><a href="${escapeHtml(confirmUrl)}" style="color:#4b5563;word-break:break-all">${escapeHtml(confirmUrl)}</a></p>
</td></tr>`,
            escapeHtml(ignore),
        ),
    };
}

export interface AnnouncementOptions {
    /** URL de base du site public. */
    siteUrl: string;
    /** URL absolue de l'image de couverture (version 800 px), si elle existe. */
    imageUrl?: string | null;
    /**
     * Lien de désinscription. Par défaut la marque Resend ; un envoi de test le remplace par la page
     * `/newsletter`, puisque l'adresse de test n'est pas forcément abonnée.
     */
    unsubscribeUrl?: string;
}

/**
 * E-mail qui annonce une publication aux abonnés.
 *
 * @param publication - Publication annoncée.
 * @param options - URL du site, image et lien de désinscription.
 * @returns Sujet, HTML et texte.
 */
export function buildAnnouncementEmail(publication: Publication, options: AnnouncementOptions): EmailContent {
    const url = `${options.siteUrl.replace(/\/+$/, '')}${publication.path}`;
    const unsubscribeUrl = options.unsubscribeUrl ?? RESEND_UNSUBSCRIBE_PLACEHOLDER;
    const description = truncate(publication.description, MAX_DESCRIPTION_LENGTH);
    const label = CALL_TO_ACTION[publication.kind];
    const reason = 'Vous recevez cet e-mail car vous êtes abonné aux nouvelles publications de Miroirs Polaires.';

    const image = options.imageUrl
        ? `<tr><td style="padding:8px 0 0"><a href="${escapeHtml(url)}"><img src="${escapeHtml(options.imageUrl)}" alt="${escapeHtml(publication.title)}" width="600" style="display:block;width:100%;height:auto;border:0"></a></td></tr>`
        : '';

    return {
        subject: `${SUBJECT_PREFIXES[publication.kind]} : ${publication.title}`,
        text: [
            `${SUBJECT_PREFIXES[publication.kind]} sur Miroirs Polaires`,
            '',
            publication.title,
            ...(description ? ['', description] : []),
            '',
            `${label} : ${url}`,
            '',
            '—',
            reason,
            `Se désinscrire : ${unsubscribeUrl}`,
        ].join('\n'),
        html: layout(
            `${image}
<tr><td style="padding:24px 32px 8px">
<p style="margin:0 0 8px;font-family:Arial,sans-serif;font-size:13px;color:#6b7280">${escapeHtml(SUBJECT_PREFIXES[publication.kind])}</p>
<h1 style="margin:0 0 16px;font-size:26px;font-weight:normal;line-height:1.3;color:#111827">${escapeHtml(publication.title)}</h1>
${description ? `<p style="margin:0 0 24px;font-size:17px;line-height:1.6">${escapeHtml(description)}</p>` : ''}
<p style="margin:0 0 16px">${button(url, label)}</p>
</td></tr>`,
            // POURQUOI non échappé : la marque Resend doit rester intacte pour être remplacée à l'envoi.
            `${escapeHtml(reason)}<br><a href="${unsubscribeUrl === RESEND_UNSUBSCRIBE_PLACEHOLDER ? unsubscribeUrl : escapeHtml(unsubscribeUrl)}" style="color:#6b7280">Se désinscrire</a>`,
        ),
    };
}
