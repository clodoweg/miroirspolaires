/**
 * Section « Catalogues du ciel profond » de `/admin/donnees`.
 *
 * Responsabilité : montrer quels catalogues sont servis par un instantané versionné et lancer leur
 * génération. Contrairement aux autres pipelines de la page, ces données sont des fichiers du dépôt,
 * pas des tables Turso : elles n'atteignent la production qu'après un commit.
 */
import { Play } from 'lucide-react';
import type { CatalogueSnapshotStatus } from '@/lib/admin/catalogue-snapshots';
import { formatBytes } from '@/lib/admin/format-bytes';
import { formatDate, formatInteger, formatRelative } from '@/lib/admin/formats';
import AdminButton from './ui/AdminButton';
import Card from './ui/Card';
import EffectHint from './ui/EffectHint';
import StatTile from './ui/StatTile';
import StatusBadge from './ui/StatusBadge';

interface Props {
    status: CatalogueSnapshotStatus;
    /** Vrai pendant qu'un script tourne sur la page. */
    isDisabled: boolean;
    /** Lance la génération avec ces arguments. */
    onGenerate: (args: string[]) => void;
}

export default function CatalogueSnapshotsSection({ status, isDisabled, onGenerate }: Props) {
    const hasMissingCatalogues = status.missing.length > 0;

    return (
        <Card
            title="Catalogues du ciel profond"
            action={
                hasMissingCatalogues ? (
                    <StatusBadge tone="warning">{status.missing.length} sans instantané</StatusBadge>
                ) : (
                    <StatusBadge tone="success">tous servis par un instantané</StatusBadge>
                )
            }
        >
            <p className="text-sm text-mp-text-body">
                Fichiers du dépôt, pas des tables Turso. Après une génération, committe{' '}
                <code className="font-mono text-mp-accent-strong">src/data/catalogues/</code> : la production ne les
                utilise qu’une fois déployés.
            </p>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatTile label="Générés" value={`${status.generatedCount} / ${status.totalCount}`} />
                <StatTile label="Entrées" value={formatInteger(status.entryCount)} />
                <StatTile label="Poids" value={formatBytes(status.sizeBytes)} />
                <StatTile
                    label="Dernière génération"
                    value={status.lastGeneratedAt ? formatDate(status.lastGeneratedAt) : 'Jamais'}
                    hint={status.lastGeneratedAt ? formatRelative(status.lastGeneratedAt) : undefined}
                />
            </div>

            {hasMissingCatalogues ? (
                <div className="flex flex-col gap-2">
                    <p className="text-sm text-mp-text-body">
                        Encore servis en direct par les routes amont (CDS ou miroirs) :
                    </p>
                    <ul className="flex flex-wrap gap-1.5">
                        {status.missing.map((catalogue) => (
                            <li
                                key={catalogue.slug}
                                className="rounded-md border border-mp-border px-2 py-0.5 font-mono text-xs text-mp-text-body"
                            >
                                {catalogue.shortName}
                            </li>
                        ))}
                    </ul>
                </div>
            ) : (
                <p className="text-sm text-mp-text-muted">
                    Le site ne dépend plus du CDS ni de ses miroirs pour ces listes.
                </p>
            )}

            <div className="flex flex-wrap items-start gap-6 border-t border-mp-border pt-3">
                <div className="flex flex-col items-start gap-1.5">
                    <AdminButton
                        variant={hasMissingCatalogues ? 'primary' : 'secondary'}
                        disabled={isDisabled || !hasMissingCatalogues}
                        onClick={() => onGenerate(['--missing'])}
                    >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        Générer les manquants
                    </AdminButton>
                    <EffectHint effects={['SIMBAD et VizieR', 'écrit src/data/catalogues/']} />
                </div>
                <div className="flex flex-col items-start gap-1.5">
                    <AdminButton variant="ghost" disabled={isDisabled} onClick={() => onGenerate([])}>
                        Tout régénérer
                    </AdminButton>
                    <EffectHint effects={['utile si une requête ou la normalisation a changé']} />
                </div>
            </div>
        </Card>
    );
}
