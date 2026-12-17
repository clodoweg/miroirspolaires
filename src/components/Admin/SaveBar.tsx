import type { ReactNode } from 'react';
import { adminButtonClasses } from './ui/AdminButton';

export type SyncState =
    | { kind: 'idle' }
    | { kind: 'syncing'; label?: string }
    | { kind: 'done'; summary: string }
    | { kind: 'error'; summary: string };

interface Props {
    /** Visible when true; slides in from the bottom otherwise. */
    visible: boolean;
    dirty: boolean;
    saving: boolean;
    saveLabel?: string;
    onSave: () => void;
    onDiscard?: () => void;
    /** Optional R2 sync status indicator. */
    sync?: SyncState;
    /** Tip shown next to the save button (keyboard shortcut, last saved at, …). */
    hint?: ReactNode;
}

/**
 * Sticky save bar pinned to the bottom of the page while an editor session is
 * active. Familiar pattern from Notion / Linear: a context-aware action bar
 * that appears when the user has work in progress.
 */
export default function SaveBar({
    visible,
    dirty,
    saving,
    saveLabel = 'Sauvegarder',
    onSave,
    onDiscard,
    sync,
    hint,
}: Props) {
    if (!visible) return null;
    return (
        // POURQUOI `lg:left-64` : à partir de 1024 px, la barre latérale de l'admin (w-64) occupe la gauche ; centrée sur
        // toute la fenêtre, la barre débordait dessus.
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 sm:pb-5 lg:left-64">
            <div className="pointer-events-auto w-full max-w-5xl rounded-lg border border-mp-border bg-mp-bg-secondary/90 px-4 py-2.5 shadow-floating backdrop-blur-md">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                        <SaveDot dirty={dirty} saving={saving} />
                        <div className="min-w-0 text-xs leading-tight">
                            <div className="font-medium text-mp-text-heading">
                                {saving
                                    ? 'Sauvegarde en cours…'
                                    : dirty
                                      ? 'Modifications non sauvegardées'
                                      : 'Tout est synchronisé'}
                            </div>
                            <SyncLine sync={sync} />
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {onDiscard && dirty && !saving && (
                            <button type="button" onClick={onDiscard} className={adminButtonClasses('secondary')}>
                                Annuler
                            </button>
                        )}
                        {hint && <span className="hidden text-xs text-mp-text-muted sm:inline">{hint}</span>}
                        <button
                            type="button"
                            onClick={onSave}
                            disabled={saving || (!dirty && !!onDiscard)}
                            // POURQUOI secondaire sans modification : l'enregistrement reste possible (il relance la
                            // synchronisation des images), mais rien n'attend d'être sauvegardé.
                            className={adminButtonClasses(dirty || saving ? 'primary' : 'secondary')}
                        >
                            {saving ? '…' : saveLabel}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function SaveDot({ dirty, saving }: { dirty: boolean; saving: boolean }) {
    if (saving) {
        return (
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-mp-accent/15">
                <span className="block h-2 w-2 animate-ping rounded-full bg-mp-accent-strong" />
            </span>
        );
    }
    if (dirty) {
        return <span className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-mp-accent-strong" />;
    }
    return <span className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-mp-text-muted/60" />;
}

function SyncLine({ sync }: { sync?: SyncState }) {
    if (!sync || sync.kind === 'idle') return null;
    if (sync.kind === 'syncing') {
        return <div className="text-[11px] text-mp-accent-strong">{sync.label ?? 'Synchronisation R2 en cours…'}</div>;
    }
    if (sync.kind === 'done') {
        return <div className="text-[11px] text-mp-text-muted">{sync.summary}</div>;
    }
    return <div className="text-[11px] text-mp-astro-red">{sync.summary}</div>;
}
