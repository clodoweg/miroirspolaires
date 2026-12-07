/**
 * @file src/components/Shop/WithdrawalForm.tsx
 * @description Fonction de rétractation en ligne de `/boutique/retractation` (directive (UE) 2023/2673) : saisie
 * (nom, e-mail de la commande, date approximative, motif facultatif), récapitulatif à confirmer par le bouton
 * « Confirmer la rétractation », puis référence et date de réception. Envoie la déclaration à
 * `POST /api/shop/withdrawal`, qui adresse l'accusé de réception par e-mail.
 *
 * POURQUOI deux étapes : la directive impose une fonction de confirmation distincte, pour qu'un clic involontaire ne
 * vaille pas rétractation.
 */

import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Undo2 } from 'lucide-react';

interface WithdrawalFields {
    name: string;
    email: string;
    orderDate: string;
    reason: string;
}

interface WithdrawalReceipt {
    reference: string | null;
    receivedAt: string;
    acknowledgementSent: boolean;
}

type Step = 'form' | 'review' | 'sending' | 'done';

const INPUT_CLASSES =
    'w-full rounded-lg border border-mp-border bg-mp-bg px-3 py-2.5 text-sm text-mp-text-heading placeholder:text-mp-text-muted focus:border-mp-accent focus:outline-none';
const LABEL_CLASSES = 'block text-sm font-medium text-mp-text-heading';
const PRIMARY_BUTTON_CLASSES =
    'flex min-h-touch items-center justify-center gap-2 rounded-full bg-mp-accent px-8 text-xs font-medium tracking-uppercase text-white uppercase shadow-glow transition-all hover:bg-mp-accent/90 disabled:opacity-50';
const SECONDARY_BUTTON_CLASSES =
    'flex min-h-touch items-center justify-center gap-2 rounded-full border border-mp-border-light px-6 text-xs font-medium tracking-uppercase text-mp-text-heading uppercase transition-colors hover:border-mp-accent disabled:opacity-50';

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
});
const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });

function formatOrderDate(value: string): string {
    return value ? DATE_FORMAT.format(new Date(`${value}T12:00:00Z`)) : 'Non indiquée';
}

/**
 * Formulaire de rétractation en deux étapes.
 *
 * @param props.today - Date du jour (`AAAA-MM-JJ`), borne haute du champ de date.
 * @returns Le formulaire, son récapitulatif ou la confirmation de réception.
 */
export const WithdrawalForm: React.FC<{ today: string }> = ({ today }) => {
    const [fields, setFields] = useState<WithdrawalFields>({ name: '', email: '', orderDate: '', reason: '' });
    const [website, setWebsite] = useState('');
    const [step, setStep] = useState<Step>('form');
    const [error, setError] = useState<string | null>(null);
    const [receipt, setReceipt] = useState<WithdrawalReceipt | null>(null);

    const update =
        (key: keyof WithdrawalFields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            setFields((current) => ({ ...current, [key]: event.target.value }));

    const review = (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        setStep('review');
    };

    const confirm = async () => {
        setError(null);
        setStep('sending');
        try {
            const response = await fetch('/api/shop/withdrawal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...fields, website }),
            });
            const data = (await response.json().catch(() => ({}))) as Partial<WithdrawalReceipt> & { error?: string };
            if (!response.ok || !data.receivedAt) {
                throw new Error(
                    data.error ||
                        'La demande n’a pas pu être envoyée. Écrivez à boutique@miroirspolaires.fr pour vous rétracter.',
                );
            }
            setReceipt({
                reference: data.reference ?? null,
                receivedAt: data.receivedAt,
                acknowledgementSent: data.acknowledgementSent === true,
            });
            setStep('done');
        } catch (err) {
            setError((err as Error).message);
            setStep('review');
        }
    };

    if (step === 'done' && receipt) {
        return (
            <div
                role="status"
                className="space-y-3 rounded-xl border border-mp-border-hover bg-mp-surface p-6 text-sm text-mp-text-body"
            >
                <p className="flex items-center gap-2 font-semibold text-mp-text-heading">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />
                    Votre demande de rétractation est enregistrée.
                </p>
                <p>
                    Reçue le <strong>{DATE_TIME_FORMAT.format(new Date(receipt.receivedAt))}</strong>
                    {receipt.reference && (
                        <>
                            , référence <strong>{receipt.reference}</strong>
                        </>
                    )}
                    .
                </p>
                <p>
                    {receipt.acknowledgementSent
                        ? `Un accusé de réception vient d’être envoyé à ${fields.email}. Conservez-le : il atteste la date de votre demande.`
                        : `L’accusé de réception n’a pas pu être envoyé à ${fields.email}. Conservez cette page (capture d’écran) et écrivez à boutique@miroirspolaires.fr en indiquant la référence.`}
                </p>
                <p>
                    Renvoyez le livre dans les 14 jours, à l’adresse indiquée dans les{' '}
                    <a href="/mentions-legales#vendeur" className="underline hover:text-mp-accent">
                        mentions légales
                    </a>
                    . Le remboursement suit les conditions de l’
                    <a href="/cgv#retractation" className="underline hover:text-mp-accent">
                        article 5 des CGV
                    </a>
                    .
                </p>
            </div>
        );
    }

    if (step === 'review' || step === 'sending') {
        const sending = step === 'sending';
        return (
            <div className="space-y-4 rounded-xl border border-mp-border-hover bg-mp-surface p-6">
                <p className="text-sm font-semibold text-mp-text-heading">Vérifiez votre demande</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm text-mp-text-body">
                    <dt className="text-mp-text-muted">Nom</dt>
                    <dd>{fields.name}</dd>
                    <dt className="text-mp-text-muted">E-mail</dt>
                    <dd className="break-all">{fields.email}</dd>
                    <dt className="text-mp-text-muted">Date de la commande</dt>
                    <dd>{formatOrderDate(fields.orderDate)}</dd>
                    <dt className="text-mp-text-muted">Motif</dt>
                    <dd className="whitespace-pre-line">{fields.reason.trim() || 'Non indiqué'}</dd>
                </dl>
                <p className="text-xs leading-relaxed text-mp-text-muted">
                    En confirmant, vous notifiez votre rétractation du contrat de vente. Un accusé de réception daté
                    vous est envoyé par e-mail.
                </p>
                {error && (
                    <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">
                        {error}
                    </p>
                )}
                <div className="flex flex-col gap-3 sm:flex-row">
                    <button type="button" onClick={confirm} disabled={sending} className={PRIMARY_BUTTON_CLASSES}>
                        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
                        Confirmer la rétractation
                    </button>
                    <button
                        type="button"
                        onClick={() => setStep('form')}
                        disabled={sending}
                        className={SECONDARY_BUTTON_CLASSES}
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Modifier
                    </button>
                </div>
            </div>
        );
    }

    return (
        <form onSubmit={review} className="space-y-4 rounded-xl border border-mp-border-hover bg-mp-surface p-6">
            <div className="space-y-1.5">
                <label htmlFor="withdrawal-name" className={LABEL_CLASSES}>
                    Nom et prénom
                </label>
                <input
                    id="withdrawal-name"
                    required
                    value={fields.name}
                    onChange={update('name')}
                    autoComplete="name"
                    maxLength={100}
                    className={INPUT_CLASSES}
                />
            </div>
            <div className="space-y-1.5">
                <label htmlFor="withdrawal-email" className={LABEL_CLASSES}>
                    E-mail utilisé pour la commande
                </label>
                <input
                    id="withdrawal-email"
                    required
                    type="email"
                    value={fields.email}
                    onChange={update('email')}
                    autoComplete="email"
                    maxLength={254}
                    className={INPUT_CLASSES}
                />
            </div>
            <div className="space-y-1.5">
                <label htmlFor="withdrawal-date" className={LABEL_CLASSES}>
                    Date approximative de la commande{' '}
                    <span className="font-normal text-mp-text-muted">(facultatif)</span>
                </label>
                <input
                    id="withdrawal-date"
                    type="date"
                    value={fields.orderDate}
                    onChange={update('orderDate')}
                    max={today}
                    className={INPUT_CLASSES}
                />
            </div>
            <div className="space-y-1.5">
                <label htmlFor="withdrawal-reason" className={LABEL_CLASSES}>
                    Motif{' '}
                    <span className="font-normal text-mp-text-muted">(facultatif, vous n’avez pas à le donner)</span>
                </label>
                <textarea
                    id="withdrawal-reason"
                    rows={3}
                    value={fields.reason}
                    onChange={update('reason')}
                    maxLength={1000}
                    className={`${INPUT_CLASSES} resize-y`}
                />
            </div>
            {/* POURQUOI : champ piège, invisible et hors tabulation ; seul un robot le remplit. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <input
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(event) => setWebsite(event.target.value)}
                />
            </div>
            <button type="submit" className={PRIMARY_BUTTON_CLASSES}>
                <Undo2 className="h-4 w-4" />
                Se rétracter du contrat
            </button>
            <p className="text-[11px] leading-relaxed text-mp-text-muted">
                Ces informations servent uniquement à traiter votre rétractation et sont conservées avec les données de
                commande.{' '}
                <a href="/confidentialite#retractation" className="underline hover:text-mp-accent">
                    En savoir plus
                </a>
            </p>
        </form>
    );
};
