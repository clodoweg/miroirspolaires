/**
 * @file src/pages/api/newsletter/confirm.ts
 * @description Confirmation d'inscription, envoyée par le bouton de `/newsletter/confirmer`. Ajoute l'adresse
 * signée dans le jeton au segment Resend des abonnés (`confirmSubscription`) puis redirige.
 *
 * OPTIONS ET EXEMPLES :
 * - `POST /api/newsletter/confirm` (formulaire), champ `token` (jeton du lien reçu par e-mail).
 *   Réponse : 303 vers `/newsletter/confirme`, ou vers `/newsletter/erreur?raison=lien|indisponible`.
 *
 * POURQUOI un POST et pas le lien lui-même : les antivirus de messagerie ouvrent les liens des e-mails ; un
 * GET qui inscrit confirmerait des adresses sans l'accord de leur titulaire.
 */
import type { APIRoute } from 'astro';
import { confirmSubscription, NEWSLETTER_RESULT_PATHS, type NewsletterResult } from '@/lib/newsletter/subscription';

export const prerender = false;

function redirectTo(result: NewsletterResult): Response {
    return new Response(null, {
        status: 303,
        headers: { Location: NEWSLETTER_RESULT_PATHS[result], 'Cache-Control': 'no-store' },
    });
}

export const POST: APIRoute = async ({ request }) => {
    const form = await request.formData().catch(() => null);
    if (!form) return redirectTo('invalidLink');
    try {
        return redirectTo(await confirmSubscription(form.get('token')));
    } catch (error) {
        console.error('[api] newsletter-confirm:', error);
        return redirectTo('unavailable');
    }
};
