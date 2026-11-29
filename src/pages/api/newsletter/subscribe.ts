/**
 * @file src/pages/api/newsletter/subscribe.ts
 * @description Demande d'inscription à la lettre d'information, envoyée par le formulaire de `/newsletter`.
 * Envoie l'e-mail de confirmation (`requestSubscription`, `src/lib/newsletter/subscription.ts`) puis redirige
 * vers la page de résultat. Fonctionne sans JavaScript (formulaire HTML classique).
 *
 * OPTIONS ET EXEMPLES :
 * - `POST /api/newsletter/subscribe` (formulaire `application/x-www-form-urlencoded`)
 *   Champs : `email=camille@example.org`, `website=` (champ piège, laissé vide par un humain).
 *   Réponse : 303 vers `/newsletter/envoye`, ou vers `/newsletter/erreur?raison=…`.
 *
 * WARNING: route publique qui envoie des e-mails. Champ piège et plafonds dans `requestSubscription` ;
 * l'adresse IP n'est jamais stockée, seulement son empreinte.
 */
import type { APIRoute } from 'astro';
import { NEWSLETTER_RESULT_PATHS, requestSubscription, type NewsletterResult } from '@/lib/newsletter/subscription';

export const prerender = false;

function redirectTo(result: NewsletterResult): Response {
    return new Response(null, {
        status: 303,
        headers: { Location: NEWSLETTER_RESULT_PATHS[result], 'Cache-Control': 'no-store' },
    });
}

function readClientAddress(context: Parameters<APIRoute>[0]): string {
    try {
        return context.clientAddress || 'inconnu';
    } catch {
        // POURQUOI : Astro lève si l'adaptateur ne fournit pas l'adresse (tests, certains environnements).
        return context.request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'inconnu';
    }
}

export const POST: APIRoute = async (context) => {
    const form = await context.request.formData().catch(() => null);
    if (!form) return redirectTo('invalidEmail');
    try {
        const result = await requestSubscription({
            email: form.get('email'),
            honeypot: form.get('website'),
            clientAddress: readClientAddress(context),
        });
        return redirectTo(result);
    } catch (error) {
        console.error('[api] newsletter-subscribe:', error);
        return redirectTo('unavailable');
    }
};
