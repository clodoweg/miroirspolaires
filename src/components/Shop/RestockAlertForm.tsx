/**
 * @file src/components/Shop/RestockAlertForm.tsx
 * @description Bloc « Me prévenir » de la carte de commande, affiché quand le paiement est fermé : livre épuisé
 * (`variant="restock"`) ou précommande annoncée mais pas encore ouverte (`variant="opening-soon"`).
 * Envoie l'e-mail à `POST /api/shop/restock-alert`, qui répond par un lien de confirmation (double opt-in) ; l'auteur
 * prévient les inscrits confirmés depuis l'admin.
 *
 * POURQUOI : un bouton « Épuisé » inerte fait perdre le visiteur ; l'alerte garde le contact jusqu'au prochain tirage.
 */

import React, { useState } from 'react';
import { CheckCircle2, Loader2, Mail } from 'lucide-react';

const TEXTS = {
    restock: {
        title: 'Bientôt de Retour !',
        intro: 'Un nouveau tirage est prévu. Laissez votre e-mail : vous serez prévenu dès son arrivée.',
        button: 'Me prévenir du retour en stock',
    },
    'opening-soon': {
        title: 'Précommandes bientôt ouvertes',
        intro: 'Les précommandes ouvrent bientôt. Laissez votre e-mail : vous serez prévenu dès leur ouverture.',
        button: 'Me prévenir de l’ouverture',
    },
} as const;

interface RestockAlertFormProps {
    /** Texte affiché : retour en stock (par défaut) ou ouverture prochaine des précommandes. */
    variant?: keyof typeof TEXTS;
}

export const RestockAlertForm: React.FC<RestockAlertFormProps> = ({ variant = 'restock' }) => {
    const texts = TEXTS[variant];
    const [email, setEmail] = useState('');
    const [website, setWebsite] = useState('');
    const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        setStatus('sending');
        try {
            const response = await fetch('/api/shop/restock-alert', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, website }),
            });
            const data = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) throw new Error(data.error || 'L’inscription n’a pas pu être enregistrée.');
            setStatus('sent');
        } catch (err) {
            setError((err as Error).message);
            setStatus('idle');
        }
    };

    if (status === 'sent') {
        return (
            <p className="flex items-start gap-2 rounded-xl border border-mp-border-hover bg-mp-surface p-4 text-sm text-mp-text-body">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <span>
                    Presque fini : ouvrez l’e-mail envoyé à <strong>{email}</strong> et confirmez votre alerte. Sans
                    confirmation, votre adresse n’est pas enregistrée.
                </span>
            </p>
        );
    }

    return (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-mp-border-hover bg-mp-surface p-4">
            <p className="text-sm font-semibold text-mp-text-heading">{texts.title}</p>
            <p className="text-xs leading-relaxed text-mp-text-muted">{texts.intro}</p>
            <input
                required
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Votre e-mail"
                aria-label="Votre e-mail"
                autoComplete="email"
                maxLength={254}
                className="w-full rounded-lg border border-mp-border bg-mp-bg px-3 py-2.5 text-sm text-mp-text-heading placeholder:text-mp-text-muted focus:border-mp-accent focus:outline-none"
            />
            {/* POURQUOI : champ piège, invisible et hors tabulation ; seul un robot le remplit. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <input
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(event) => setWebsite(event.target.value)}
                />
            </div>
            {error && <p className="text-xs text-rose-600 dark:text-rose-300">{error}</p>}
            <button
                type="submit"
                disabled={status === 'sending'}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-mp-accent px-8 py-4 text-xs font-medium tracking-uppercase text-white uppercase shadow-glow transition-all hover:bg-mp-accent/90 disabled:opacity-50"
            >
                {status === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {texts.button}
            </button>
            <p className="text-[11px] text-mp-text-muted">
                Votre adresse ne sert qu’à cette alerte et est effacée après l’envoi.{' '}
                <a href="/mentions-legales#alertes-stock" className="underline hover:text-mp-accent">
                    En savoir plus
                </a>
            </p>
        </form>
    );
};
