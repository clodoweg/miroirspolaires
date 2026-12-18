/**
 * E-mails de la boutique, envoyés par l'API Resend.
 *
 * Responsabilité : prévenir l'auteur d'une nouvelle demande de remise en main propre (avec le lien vers
 * `/admin/boutique`), envoyer à l'acheteur le code accepté, demander de confirmer une alerte de retour en stock
 * (`sendRestockConfirmationEmail`), annoncer le retour en stock aux personnes inscrites (`sendRestockEmails`), et
 * accuser réception d'une demande de rétractation (`sendWithdrawalAcknowledgement`, `notifyAuthorOfWithdrawal`), et
 * donner à l'acheteur le numéro de suivi Mondial Relay de son colis (`sendShippingNotification`).
 * Aucun SDK : un seul `fetch` vers `api.resend.com`, côté serveur, donc hors CSP.
 *
 * Variables (serveur uniquement) :
 * - `RESEND_API_KEY` : clé d'API Resend. Absente, aucun e-mail ne part (la demande reste visible dans l'admin).
 * - `SHOP_NOTIFY_EMAIL` : adresse de l'auteur qui reçoit les demandes.
 * - `SHOP_EMAIL_FROM` : expéditeur, sur un domaine vérifié dans Resend. Par défaut `onboarding@resend.dev`,
 *   l'adresse de test de Resend, qui n'écrit qu'à l'adresse du compte Resend.
 * - `SHOP_ADMIN_URL` : URL de base de l'admin (Preview de `dev`), pour le lien de l'e-mail à l'auteur.
 *
 * WARNING: sécurité. Les champs viennent d'un formulaire public : tout passe par `escapeHtml()` avant d'entrer
 * dans le HTML, et la clé d'API ne figure jamais dans un log ni dans une réponse.
 */
import { UPSTREAM_TIMEOUT_MS } from '@/lib/api/http';
import { BOOK_PAGE_PATH, SHOP_CONFIG } from '@/config/shop';
import type { PaidOrderInput, ShopOrder } from './inventory';
import type { PickupRequest } from './pickup-codes';
import type { Withdrawal } from './withdrawals';
import { escapeHtml } from '@/utils/html';

// POURQUOI : réexporté pour les appelants et tests existants ; la définition vit dans `@/utils/html`.
export { escapeHtml };

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Miroirs Polaires <onboarding@resend.dev>';

interface OutgoingEmail {
    to: string;
    subject: string;
    text: string;
    html: string;
    replyTo?: string;
}

function readEnv(name: string): string | undefined {
    const value = (typeof process !== 'undefined' ? process.env[name] : undefined) ?? import.meta.env?.[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function toResendPayload(email: OutgoingEmail): Record<string, unknown> {
    return {
        from: readEnv('SHOP_EMAIL_FROM') ?? DEFAULT_FROM,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
        ...(email.replyTo && { reply_to: email.replyTo }),
    };
}

async function sendEmail(email: OutgoingEmail): Promise<boolean> {
    return postToResend(RESEND_ENDPOINT, toResendPayload(email), email.subject);
}

async function postToResend(endpoint: string, payload: unknown, subject: string): Promise<boolean> {
    const apiKey = readEnv('RESEND_API_KEY');
    if (!apiKey) {
        console.warn('[shop-mail] clé Resend absente : e-mail non envoyé', { subject });
        return false;
    }
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS.lookup),
        });
        if (!response.ok) {
            console.error('[shop-mail] Resend a refusé l’e-mail', response.status, await response.text());
            return false;
        }
        return true;
    } catch (error) {
        console.error('[shop-mail] envoi impossible', error);
        return false;
    }
}

function paragraphs(lines: string[]): string {
    return lines.map((line) => `<p>${line}</p>`).join('\n');
}

/**
 * Prévient l'auteur d'une nouvelle demande de remise en main propre.
 *
 * @param request - Demande enregistrée.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function notifyAuthorOfPickupRequest(request: PickupRequest): Promise<boolean> {
    const to = readEnv('SHOP_NOTIFY_EMAIL');
    if (!to) {
        console.warn('[shop-mail] destinataire des demandes absent : e-mail non envoyé');
        return false;
    }
    const adminBase = readEnv('SHOP_ADMIN_URL');
    const dashboardUrl = adminBase ? `${adminBase.replace(/\/+$/, '')}/admin/boutique` : null;
    const details = [`Nom : ${request.name}`, `E-mail : ${request.email}`, `Message : ${request.message}`];
    const action = dashboardUrl
        ? `Accepter ou refuser : ${dashboardUrl}`
        : 'Accepter ou refuser depuis /admin/boutique.';
    return sendEmail({
        to,
        replyTo: request.email,
        subject: `Demande de remise en main propre : ${request.name}`,
        text: ['Nouvelle demande de remise en main propre.', '', ...details, '', action].join('\n'),
        html: paragraphs([
            'Nouvelle demande de remise en main propre.',
            details.map(escapeHtml).join('<br>'),
            dashboardUrl
                ? `<a href="${escapeHtml(dashboardUrl)}">Accepter ou refuser la demande</a>`
                : escapeHtml(action),
        ]),
    });
}

const AUTHOR_NOTE_TITLE = 'Un mot de l’auteur';

// POURQUOI des styles inline : les clients de messagerie ignorent souvent les feuilles de style ; doré du site.
function authorNoteBlock(note: string): string {
    return `<div style="margin:1.5em 0;padding:12px 16px;border-left:4px solid #D4B483;background:#FAF6EE;border-radius:4px">
<p style="margin:0 0 6px;font-size:0.8em;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#8A6D3B">${AUTHOR_NOTE_TITLE}</p>
<p style="margin:0;font-style:italic">${escapeHtml(note).replace(/\r?\n/g, '<br>')}</p>
</div>`;
}

/**
 * Envoie à l'acheteur le code qui ouvre la remise en main propre sur la page du livre (`BOOK_PAGE_PATH`).
 * Le message de l'auteur (`request.authorNote`), s'il y en a un, est mis en avant après l'annonce de l'acceptation :
 * encadré titré « Un mot de l'auteur » en HTML, entre deux traits en texte brut.
 *
 * @param request - Demande acceptée (avec son code et sa date d'expiration).
 * @param siteUrl - URL de base du site public.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function sendPickupCodeToBuyer(request: PickupRequest, siteUrl: string): Promise<boolean> {
    if (!request.code || !request.expiresAt) return false;
    const shopUrl = `${siteUrl.replace(/\/+$/, '')}${BOOK_PAGE_PATH}`;
    const expiry = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(
        new Date(request.expiresAt),
    );
    const notifyEmail = readEnv('SHOP_NOTIFY_EMAIL');
    const personalNote = request.authorNote?.trim() ?? '';
    const lines = [
        `Bonjour ${request.name},`,
        'Votre demande de remise en main propre est acceptée.',
        ...(personalNote ? [`——— ${AUTHOR_NOTE_TITLE} ———\n${personalNote}\n———`] : []),
        `Votre code : ${request.code}`,
        `Saisissez-le sur ${shopUrl} en choisissant « Remise en main propre ». Il sert à une seule commande et reste valable jusqu’au ${expiry}.`,
        'Nous conviendrons ensemble du lieu et de la date de la remise. Répondez simplement à cet e-mail.',
    ];
    return sendEmail({
        to: request.email,
        replyTo: notifyEmail,
        subject: 'Votre code de remise en main propre · Miroirs Polaires',
        text: lines.join('\n\n'),
        html: [
            paragraphs([escapeHtml(lines[0]), escapeHtml(lines[1])]),
            ...(personalNote ? [authorNoteBlock(personalNote)] : []),
            paragraphs([
                `Votre code : <strong style="font-size:1.25em;letter-spacing:0.1em">${escapeHtml(request.code)}</strong>`,
                `Saisissez-le sur <a href="${escapeHtml(shopUrl)}">${escapeHtml(shopUrl)}</a> en choisissant « Remise en main propre ». Il sert à une seule commande et reste valable jusqu’au ${escapeHtml(expiry)}.`,
                escapeHtml(lines[lines.length - 1]),
            ]),
        ].join('\n'),
    });
}

const MONDIAL_RELAY_TRACKING_URL = 'https://www.mondialrelay.fr/suivi-de-colis/';

/**
 * Lien vers la page de suivi Mondial Relay, numéro et code postal du point relais déjà remplis.
 *
 * @param trackingNumber - Numéro d'expédition.
 * @param relay - Point relais tel qu'enregistré (« Nom, adresse, 69002 Lyon »).
 * @returns L'URL de suivi (sans code postal s'il n'est pas lisible dans `relay`).
 */
export function buildMondialRelayTrackingUrl(trackingNumber: string, relay: string): string {
    const url = new URL(MONDIAL_RELAY_TRACKING_URL);
    url.searchParams.set('numeroExpedition', trackingNumber);
    // POURQUOI le dernier groupe de 5 chiffres : le code postal suit l'adresse, qui peut commencer par un numéro.
    const postalCode = relay.match(/\b\d{5}\b/g)?.at(-1);
    if (postalCode) url.searchParams.set('codePostal', postalCode);
    return url.toString();
}

/**
 * Annonce à l'acheteur que son livre est parti, avec le point relais, le numéro et le lien de suivi Mondial Relay.
 *
 * @param order - Commande point relais passée « Envoyée », avec son numéro de suivi.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function sendShippingNotification(order: ShopOrder): Promise<boolean> {
    if (order.carrierType !== 'relay' || !order.trackingNumber || !order.customerEmail) return false;
    const trackingUrl = buildMondialRelayTrackingUrl(order.trackingNumber, order.relay);
    const relayLines = order.relay.split(/,\s*/).filter(Boolean);
    const greeting = order.customerName ? `Bonjour ${order.customerName},` : 'Bonjour,';
    const intro = `Votre exemplaire de ${SHOP_CONFIG.book.title} vient de partir. Il sera livré au point relais que vous avez choisi :`;
    const pickup =
        'Mondial Relay vous préviendra par e-mail ou SMS dès que le colis sera disponible. Pour le retirer, présentez une pièce d’identité au point relais.';
    const question = 'Une question ? Répondez simplement à cet e-mail.';
    return sendEmail({
        to: order.customerEmail,
        replyTo: readEnv('SHOP_NOTIFY_EMAIL'),
        subject: 'Votre livre est en route · Miroirs Polaires',
        text: [
            greeting,
            intro,
            relayLines.join('\n'),
            `Numéro de suivi : ${order.trackingNumber}`,
            `Suivre le colis sur Mondial Relay : ${trackingUrl}`,
            pickup,
            question,
        ].join('\n\n'),
        html: [
            paragraphs([
                escapeHtml(greeting),
                `Votre exemplaire de <strong>${escapeHtml(SHOP_CONFIG.book.title)}</strong> vient de partir. Il sera livré au point relais que vous avez choisi :`,
            ]),
            `<div style="margin:1.5em 0;padding:12px 16px;border-left:4px solid #D4B483;background:#FAF6EE;border-radius:4px">
<p style="margin:0 0 6px;font-size:0.8em;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#8A6D3B">Votre point relais</p>
<p style="margin:0">${relayLines.map(escapeHtml).join('<br>')}</p>
</div>`,
            paragraphs([
                `Numéro de suivi : <strong style="font-size:1.25em;letter-spacing:0.1em">${escapeHtml(order.trackingNumber)}</strong>`,
                `<a href="${escapeHtml(trackingUrl)}">Suivre le colis sur Mondial Relay</a>`,
                escapeHtml(pickup),
                escapeHtml(question),
            ]),
        ].join('\n'),
    });
}

/** Ce qu'attend la personne inscrite : le retour du livre en stock, ou l'ouverture des précommandes. */
export type RestockAlertKind = 'restock' | 'opening-soon';

const ALERT_PURPOSES: Record<RestockAlertKind, string> = {
    restock: 'du retour en stock',
    'opening-soon': 'de l’ouverture des précommandes',
};

/**
 * Demande de confirmer une alerte de retour en stock ou d'ouverture des précommandes (double opt-in).
 *
 * @param to - Adresse saisie sur la page du livre.
 * @param confirmUrl - Lien de confirmation (`buildRestockConfirmUrl`).
 * @param kind - Ce que la page annonçait au moment de l'inscription.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function sendRestockConfirmationEmail(
    to: string,
    confirmUrl: string,
    kind: RestockAlertKind = 'restock',
): Promise<boolean> {
    const subject = 'Confirmez votre alerte · Parmi les étoiles';
    const purpose = ALERT_PURPOSES[kind];
    const lines = [
        'Bonjour,',
        `Pour être prévenu ${purpose} du livre Parmi les étoiles, confirmez votre adresse :`,
        confirmUrl,
        'Sans confirmation, votre adresse n’est pas enregistrée. Si vous n’avez rien demandé, ignorez cet e-mail.',
    ];
    const html = paragraphs([
        escapeHtml(lines[0]),
        `Pour être prévenu ${purpose} du livre <strong>Parmi les étoiles</strong>, confirmez votre adresse :`,
        `<a href="${escapeHtml(confirmUrl)}">Confirmer mon alerte</a>`,
        escapeHtml(lines[3]),
    ]);
    return sendEmail({ to, subject, text: lines.join('\n\n'), html });
}

/** Ce que l'e-mail groupé annonce : livre de nouveau en stock, ou précommandes ouvertes (mois estimé mis en forme). */
export type RestockAnnouncement = { kind: 'back-in-stock' } | { kind: 'preorder-open'; month: string | null };

function describeAnnouncement(announcement: RestockAnnouncement): { subject: string; news: string; action: string } {
    if (announcement.kind === 'preorder-open') {
        const delivery = announcement.month ? ` (livraison estimée en ${announcement.month})` : '';
        return {
            subject: 'Parmi les étoiles est en précommande · Miroirs Polaires',
            news: `les précommandes du livre Parmi les étoiles sont ouvertes${delivery}.`,
            action: 'Précommander le livre',
        };
    }
    return {
        subject: 'Parmi les étoiles est de retour · Miroirs Polaires',
        news: 'le livre Parmi les étoiles est de nouveau disponible.',
        action: 'Commander le livre',
    };
}

/**
 * Prévient les inscrits du retour en stock ou de l'ouverture des précommandes, un e-mail par personne (aucune adresse
 * n'est visible des autres).
 *
 * @param emails - Adresses inscrites (100 au plus : limite d'un envoi groupé Resend).
 * @param siteUrl - URL de base du site public.
 * @param announcement - Nouvelle annoncée (par défaut, retour en stock).
 * @returns `true` si Resend a accepté le lot.
 */
export async function sendRestockEmails(
    emails: string[],
    siteUrl: string,
    announcement: RestockAnnouncement = { kind: 'back-in-stock' },
): Promise<boolean> {
    if (emails.length === 0) return true;
    const bookUrl = `${siteUrl.replace(/\/+$/, '')}${BOOK_PAGE_PATH}`;
    const notifyEmail = readEnv('SHOP_NOTIFY_EMAIL');
    const { subject, news, action } = describeAnnouncement(announcement);
    const lines = [
        'Bonjour,',
        `Vous avez demandé à être prévenu : ${news}`,
        `${action} : ${bookUrl}`,
        'Votre adresse a été effacée après cet envoi ; vous ne recevrez pas d’autre message.',
    ];
    const html = [
        escapeHtml(lines[0]),
        escapeHtml(lines[1]).replace('Parmi les étoiles', '<strong>Parmi les étoiles</strong>'),
        `<a href="${escapeHtml(bookUrl)}">${escapeHtml(action)}</a>`,
        escapeHtml(lines[3]),
    ]
        .map((line) => `<p>${line}</p>`)
        .join('\n');
    const batch = emails.map((to) =>
        toResendPayload({ to, subject, text: lines.join('\n\n'), html, replyTo: notifyEmail }),
    );
    return postToResend(`${RESEND_ENDPOINT}/batch`, batch, subject);
}

function formatEuros(cents: number): string {
    return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

/**
 * Prévient l'auteur d'une nouvelle commande payée (vente ou précommande).
 *
 * POURQUOI une seule fois : l'appelant ne l'envoie que si `recordPaidOrder` vient d'insérer la commande ; le webhook
 * et la page de confirmation, qui l'enregistrent tous deux, ne doublent donc pas l'e-mail.
 *
 * WARNING: sécurité. Nom, e-mail, téléphone et point relais viennent de Stripe Checkout (saisie de l'acheteur) :
 * tout passe par `escapeHtml()`.
 *
 * @param order - Commande enregistrée.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function notifyAuthorOfNewOrder(order: PaidOrderInput): Promise<boolean> {
    const to = readEnv('SHOP_NOTIFY_EMAIL');
    if (!to) {
        console.warn('[shop-mail] destinataire des commandes absent : e-mail non envoyé');
        return false;
    }
    const adminBase = readEnv('SHOP_ADMIN_URL');
    const ordersUrl = adminBase ? `${adminBase.replace(/\/+$/, '')}/admin/boutique/commandes` : null;
    const carrier = SHOP_CONFIG.shippingCarriers.find((item) => item.id === order.carrierId);
    const kind = order.isPreorder ? 'Précommande' : 'Commande';
    const testPrefix = order.mode === 'test' ? '[Test] ' : '';
    const details = [
        `${kind} : ${order.quantity} × ${SHOP_CONFIG.book.title}`,
        `Montant : ${formatEuros(order.amountTotal)}`,
        `Livraison : ${carrier?.name ?? order.carrierId}`,
        ...(order.relay ? [`Point relais : ${order.relay}`] : []),
        ...(order.isPreorder && order.preorderMonth ? [`Livraison estimée : ${order.preorderMonth}`] : []),
        `Nom : ${order.customerName || '—'}`,
        `E-mail : ${order.customerEmail || '—'}`,
        `Téléphone : ${order.customerPhone || '—'}`,
        ...(order.customerAddress ? [`Adresse : ${order.customerAddress}`] : []),
    ];
    const action = ordersUrl
        ? `Voir les commandes : ${ordersUrl}`
        : 'Voir les commandes dans /admin/boutique/commandes.';
    return sendEmail({
        to,
        ...(order.customerEmail && { replyTo: order.customerEmail }),
        subject: `${testPrefix}Nouvelle ${kind.toLowerCase()} : ${order.customerName || SHOP_CONFIG.book.title}`,
        text: [`${testPrefix}Nouvelle ${kind.toLowerCase()} sur la boutique.`, '', ...details, '', action].join('\n'),
        html: paragraphs([
            escapeHtml(`${testPrefix}Nouvelle ${kind.toLowerCase()} sur la boutique.`),
            details.map(escapeHtml).join('<br>'),
            ordersUrl ? `<a href="${escapeHtml(ordersUrl)}">Voir les commandes</a>` : escapeHtml(action),
        ]),
    });
}

const WITHDRAWAL_DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});

/**
 * Date et heure d'une demande de rétractation, à l'heure de Paris (« 7 décembre 2026 à 11:24 »).
 *
 * @param isoDate - Instant ISO.
 * @returns La date lisible.
 */
export function formatWithdrawalDate(isoDate: string): string {
    return WITHDRAWAL_DATE_FORMAT.format(new Date(isoDate));
}

function withdrawalDetails(withdrawal: Withdrawal): string[] {
    const orderDate = withdrawal.orderDate
        ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(
              new Date(`${withdrawal.orderDate}T12:00:00Z`),
          )
        : 'non indiquée';
    return [
        `Référence : ${withdrawal.reference}`,
        `Reçue le : ${formatWithdrawalDate(withdrawal.createdAt)}`,
        `Nom : ${withdrawal.name}`,
        `E-mail : ${withdrawal.email}`,
        `Date de la commande : ${orderDate}`,
        `Motif : ${withdrawal.reason || 'non indiqué'}`,
    ];
}

/**
 * Accusé de réception d'une demande de rétractation, envoyé à l'acheteur (support durable exigé par l'article 11 bis
 * de la directive 2011/83/UE).
 *
 * POURQUOI le même texte qu'une commande soit retrouvée ou non : la réponse ne doit pas révéler si une adresse a
 * déjà commandé sur le site.
 *
 * @param withdrawal - Demande enregistrée.
 * @param siteUrl - URL de base du site public (liens vers les mentions légales et les CGV).
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function sendWithdrawalAcknowledgement(withdrawal: Withdrawal, siteUrl: string): Promise<boolean> {
    const base = siteUrl.replace(/\/+$/, '');
    const legalUrl = `${base}/mentions-legales#vendeur`;
    const termsUrl = `${base}/cgv#dedicace`;
    const intro = `Nous avons bien reçu, le ${formatWithdrawalDate(withdrawal.createdAt)}, votre demande de rétractation du contrat de vente conclu sur la boutique Miroirs Polaires.`;
    const steps = [
        `Renvoyez le livre, soigneusement emballé, dans les 14 jours suivant cette demande, à l’adresse postale indiquée dans les mentions légales : ${legalUrl}. Les frais de renvoi restent à votre charge.`,
        'Le remboursement, frais de livraison initiaux compris, sera fait par le même moyen de paiement au plus tard 14 jours après cette demande ; il peut être différé jusqu’à la réception du livre ou la preuve de son expédition.',
        `Un livre dédicacé à votre demande est exclu du droit de rétractation (${termsUrl}) : nous reviendrons alors vers vous.`,
        'Conservez cet e-mail : il atteste la date de votre demande. Pour toute question, répondez simplement à ce message.',
    ];
    const details = withdrawalDetails(withdrawal);
    return sendEmail({
        to: withdrawal.email,
        replyTo: readEnv('SHOP_NOTIFY_EMAIL'),
        subject: `Accusé de réception de votre rétractation ${withdrawal.reference} · Miroirs Polaires`,
        text: [`Bonjour ${withdrawal.name},`, intro, details.join('\n'), ...steps].join('\n\n'),
        html: paragraphs([
            escapeHtml(`Bonjour ${withdrawal.name},`),
            escapeHtml(intro),
            details.map(escapeHtml).join('<br>'),
            escapeHtml(steps[0]).replace(
                escapeHtml(legalUrl),
                `<a href="${escapeHtml(legalUrl)}">${escapeHtml(legalUrl)}</a>`,
            ),
            escapeHtml(steps[1]),
            escapeHtml(steps[2]).replace(
                escapeHtml(termsUrl),
                `<a href="${escapeHtml(termsUrl)}">${escapeHtml(termsUrl)}</a>`,
            ),
            escapeHtml(steps[3]),
        ]),
    });
}

/**
 * Prévient l'auteur d'une demande de rétractation, avec la commande rattachée ou l'absence de correspondance.
 *
 * @param withdrawal - Demande enregistrée.
 * @returns `true` si Resend a accepté l'e-mail.
 */
export async function notifyAuthorOfWithdrawal(withdrawal: Withdrawal): Promise<boolean> {
    const to = readEnv('SHOP_NOTIFY_EMAIL');
    if (!to) {
        console.warn('[shop-mail] destinataire des rétractations absent : e-mail non envoyé');
        return false;
    }
    const adminBase = readEnv('SHOP_ADMIN_URL');
    const ordersUrl = adminBase ? `${adminBase.replace(/\/+$/, '')}/admin/boutique/commandes` : null;
    const testPrefix = withdrawal.mode === 'test' ? '[Test] ' : '';
    const match = withdrawal.orderId
        ? `Commande rattachée : ${withdrawal.orderId}`
        : 'Aucune commande de cette adresse retrouvée : à vérifier à la main.';
    const details = [...withdrawalDetails(withdrawal), match];
    const action = ordersUrl
        ? `Voir les commandes : ${ordersUrl}`
        : 'Voir les commandes dans /admin/boutique/commandes.';
    return sendEmail({
        to,
        replyTo: withdrawal.email,
        subject: `${testPrefix}Demande de rétractation ${withdrawal.reference} : ${withdrawal.name}`,
        text: [`${testPrefix}Nouvelle demande de rétractation.`, '', ...details, '', action].join('\n'),
        html: paragraphs([
            escapeHtml(`${testPrefix}Nouvelle demande de rétractation.`),
            details.map(escapeHtml).join('<br>'),
            ordersUrl ? `<a href="${escapeHtml(ordersUrl)}">Voir les commandes</a>` : escapeHtml(action),
        ]),
    });
}
