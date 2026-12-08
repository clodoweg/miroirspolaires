/**
 * Scripts de la machine locale (`/admin/infra/scripts` en `npm run dev`) : liste filtrée par catégorie, lancement
 * confirmé pour ceux qui écrivent, sortie en SSE dans `ScriptConsole`. À distance, `RemoteJobsPanel` prend le relais.
 */
import { useEffect, useMemo, useState } from 'react';
import { Play, RotateCw } from 'lucide-react';
import AdminProviders from './AdminProviders';
import PageHeader from './PageHeader';
import ScriptConsole from './ScriptConsole';
import AdminButton from './ui/AdminButton';
import FilterTabs from './ui/FilterTabs';
import StatusBadge from './ui/StatusBadge';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';

type Category = 'pipeline' | 'seo' | 'check';

interface ScriptDef {
    id: string;
    label: string;
    description: string;
    category: Category;
    writes: boolean;
    commandPreview: string;
    needsTarget?: boolean;
    remoteOnly?: boolean;
}

const CATEGORY_LABEL: Record<Category | 'all', string> = {
    all: 'Tous',
    pipeline: 'Pipeline',
    seo: 'SEO',
    check: 'Contrôles',
};

export default function ScriptsRunner() {
    return (
        <AdminProviders>
            <ScriptsRunnerInner />
        </AdminProviders>
    );
}

function ScriptsRunnerInner() {
    const toast = useToast();
    const confirm = useConfirm();

    const [scripts, setScripts] = useState<ScriptDef[]>([]);
    const [filter, setFilter] = useState<Category | 'all'>('all');
    const [activeId, setActiveId] = useState<string | null>(null);
    const [runNonce, setRunNonce] = useState(0);

    useEffect(() => {
        // POURQUOI: Permet de restaurer la console de script active lors d'un rechargement F5.
        const saved = sessionStorage.getItem('script-console-scripts');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.runId) {
                    setActiveId(parsed.runId);
                    setRunNonce(parsed.runNonce || 0);
                }
            } catch {
                // POURQUOI : état sauvegardé corrompu, on repart d'une console vierge.
            }
        }

        fetch('/api/admin/scripts')
            .then((r) => r.json() as Promise<ScriptDef[]>)
            .then((all) => setScripts(all.filter((script) => !script.needsTarget && !script.remoteOnly)))
            .catch((e) => toast.error(String(e), { title: 'Chargement impossible' }));
    }, [toast]);

    const run = async (s: ScriptDef) => {
        if (s.writes) {
            const ok = await confirm({
                title: `Lancer "${s.label}" ?`,
                message: (
                    <div className="space-y-2">
                        <p>Ce script écrit sur le disque et peut faire des appels réseau.</p>
                        <pre className="rounded-sm border border-mp-border p-2 font-mono text-xs whitespace-pre-wrap text-mp-text-body">
                            {s.commandPreview}
                        </pre>
                    </div>
                ),
                confirmLabel: 'Lancer',
            });
            if (!ok) return;
        }
        setActiveId(s.id);
        setRunNonce((n) => n + 1);
    };

    const retry = () => setRunNonce((n) => n + 1);

    const counts = useMemo(() => {
        const c: Record<Category | 'all', number> = { all: scripts.length, pipeline: 0, seo: 0, check: 0 };
        for (const s of scripts) c[s.category]++;
        return c;
    }, [scripts]);

    const filtered = scripts.filter((s) => filter === 'all' || s.category === filter);

    const activeScript = scripts.find((s) => s.id === activeId);

    return (
        <div className="flex flex-col gap-6 pb-12">
            <PageHeader page="scripts" meta={<StatusBadge tone="muted">sur cette machine</StatusBadge>} />

            <FilterTabs
                label="Catégorie de script"
                value={filter}
                onChange={setFilter}
                tabs={(['all', 'pipeline', 'seo', 'check'] as const).map((value) => ({
                    value,
                    label: CATEGORY_LABEL[value],
                    count: counts[value],
                }))}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <ul className="flex flex-col gap-2">
                    {filtered.map((script) => {
                        const isActive = script.id === activeId;
                        return (
                            <li key={script.id} className="block">
                                <article
                                    aria-current={isActive ? 'true' : undefined}
                                    className={`flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors ${
                                        isActive
                                            ? 'border-mp-border-accent bg-mp-accent/5'
                                            : 'border-mp-border bg-mp-bg-secondary'
                                    }`}
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h2 className="font-sans text-sm font-medium text-mp-text-heading">
                                                {script.label}
                                            </h2>
                                            <span className="text-xs text-mp-text-muted">
                                                {CATEGORY_LABEL[script.category]}
                                            </span>
                                            <StatusBadge tone={script.writes ? 'neutral' : 'muted'}>
                                                {script.writes ? 'écrit' : 'lecture seule'}
                                            </StatusBadge>
                                        </div>
                                        <p className="mt-1 text-sm text-mp-text-muted">{script.description}</p>
                                        <p
                                            className="mt-2 truncate font-mono text-xs text-mp-text-muted"
                                            title={script.commandPreview}
                                        >
                                            {script.commandPreview}
                                        </p>
                                    </div>
                                    <AdminButton
                                        onClick={() => void run(script)}
                                        aria-label={`Lancer ${script.label}`}
                                        className="shrink-0"
                                    >
                                        <Play className="h-4 w-4" aria-hidden />
                                        Lancer
                                    </AdminButton>
                                </article>
                            </li>
                        );
                    })}
                    {filtered.length === 0 && (
                        <li className="block rounded-lg border border-dashed border-mp-border p-6 text-center text-sm text-mp-text-muted">
                            Aucun script dans cette catégorie.
                        </li>
                    )}
                </ul>

                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-16 lg:self-start">
                    {activeId ? (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-mp-text-heading">
                                        {activeScript ? activeScript.label : activeId}
                                    </p>
                                    <p className="truncate font-mono text-xs text-mp-text-muted">
                                        {activeScript ? activeScript.commandPreview : ''}
                                    </p>
                                </div>
                                <AdminButton variant="ghost" onClick={retry}>
                                    <RotateCw className="h-4 w-4" aria-hidden />
                                    Relancer
                                </AdminButton>
                            </div>
                            <ScriptConsole
                                runId={activeId}
                                runNonce={runNonce}
                                panelId="scripts"
                                onClose={() => {
                                    setActiveId(null);
                                    sessionStorage.removeItem('script-console-scripts');
                                }}
                            />
                        </>
                    ) : (
                        <div className="rounded-lg border border-dashed border-mp-border p-8 text-center text-sm text-mp-text-muted">
                            La sortie du script lancé s'affiche ici, ligne par ligne.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
