/**
 * Pastille « état de la production » de la barre du haut (admin distant).
 *
 * Responsabilité : lire `/api/admin/release`, résumer l'écart `dev` → `main` et renvoyer vers la mise en production.
 * La réponse est gardée une minute en `sessionStorage` (`readFreshCache`) ; la page de mise en production
 * partage chaque relecture par `publishProductionStatus`.
 */
import { useEffect, useState } from 'react';
import type { ReleaseStatus } from '@/lib/admin/github/release';
import {
    PRODUCTION_STATUS_CACHE_KEY,
    PRODUCTION_STATUS_EVENT,
    readFreshCache,
    summarizeProductionStatus,
    writeCache,
    type ProductionSummary,
    type ProductionTone,
} from '@/lib/admin/production-status';
import { STATUS_BORDER_CLASSES, STATUS_TEXT_CLASSES } from '../ui/status-tones';

const CACHE_MAX_AGE_MS = 60_000;

const TONE_CLASSES: Record<ProductionTone, string> = {
    success: `${STATUS_BORDER_CLASSES.success} ${STATUS_TEXT_CLASSES.success}`,
    pending: 'border-mp-accent/40 text-mp-accent-strong',
    warning: `${STATUS_BORDER_CLASSES.warning} ${STATUS_TEXT_CLASSES.warning}`,
    danger: `${STATUS_BORDER_CLASSES.danger} ${STATUS_TEXT_CLASSES.danger}`,
};

interface Props {
    /** Page de mise en production. */
    href: string;
    /** Affiché à toute largeur (menu mobile) ; sinon seulement à partir de 768 px, faute de place dans la barre. */
    alwaysVisible?: boolean;
}

type State = { kind: 'loading' } | { kind: 'ready'; summary: ProductionSummary } | { kind: 'error'; message: string };

async function loadStatus(): Promise<State> {
    try {
        const response = await fetch('/api/admin/release');
        const body = (await response.json().catch(() => ({}))) as ReleaseStatus & { error?: string };
        if (!response.ok) return { kind: 'error', message: body.error ?? `HTTP ${response.status}` };
        writeCache(PRODUCTION_STATUS_CACHE_KEY, body);
        return { kind: 'ready', summary: summarizeProductionStatus(body) };
    } catch (error) {
        return { kind: 'error', message: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Pastille cliquable vers la mise en production.
 *
 * @param props.href - Page de mise en production.
 * @returns La pastille, ou rien pendant le premier chargement.
 */
export default function AdminProductionStatus({ href, alwaysVisible = false }: Props) {
    const [state, setState] = useState<State>(() => {
        const cached = readFreshCache<ReleaseStatus>(PRODUCTION_STATUS_CACHE_KEY, CACHE_MAX_AGE_MS);
        return cached ? { kind: 'ready', summary: summarizeProductionStatus(cached) } : { kind: 'loading' };
    });

    useEffect(() => {
        let cancelled = false;
        if (readFreshCache(PRODUCTION_STATUS_CACHE_KEY, CACHE_MAX_AGE_MS) === null) {
            void loadStatus().then((next) => {
                if (!cancelled) setState(next);
            });
        }
        const onPublished = (event: Event) => {
            const status = (event as CustomEvent<ReleaseStatus>).detail;
            if (status) setState({ kind: 'ready', summary: summarizeProductionStatus(status) });
        };
        window.addEventListener(PRODUCTION_STATUS_EVENT, onPublished);
        return () => {
            cancelled = true;
            window.removeEventListener(PRODUCTION_STATUS_EVENT, onPublished);
        };
    }, []);

    if (state.kind === 'loading') return null;

    const toneClasses =
        state.kind === 'ready' ? TONE_CLASSES[state.summary.tone] : 'border-mp-border-light text-mp-text-muted';
    const label = state.kind === 'ready' ? state.summary.label : 'Production : ?';
    const detail = state.kind === 'ready' ? state.summary.detail : `État indisponible : ${state.message}`;

    return (
        <a
            href={href}
            title={detail}
            className={`${alwaysVisible ? 'inline-flex' : 'hidden md:inline-flex'} min-h-touch items-center gap-1.5 rounded-full border px-2.5 font-mono text-xs lg:min-h-7 mouse:hover:bg-mp-accent/10 ${toneClasses}`}
        >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
            {label}
            <span className="sr-only"> : {detail}</span>
        </a>
    );
}
