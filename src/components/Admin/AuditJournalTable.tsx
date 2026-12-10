/**
 * Tableau du journal de l'admin distant (`/admin/publication/journal`).
 *
 * Responsabilité : afficher les dernières écritures (date, compte, action, résultat) avec le `DataTable` commun,
 * triable par colonne. Les entrées sont lues côté serveur (`listAdminActions`) et passées en props.
 */
import type { AuditEntry } from '@/lib/admin/audit-log';
import { formatDateTime } from '@/lib/admin/formats';
import DataTable, { type DataTableColumn } from './ui/DataTable';
import StatusBadge from './ui/StatusBadge';

const COLUMNS: DataTableColumn<AuditEntry>[] = [
    {
        id: 'at',
        header: 'Date',
        cell: (entry) => formatDateTime(entry.at),
        sortValue: (entry) => entry.at,
        className: 'whitespace-nowrap',
    },
    { id: 'actor', header: 'Compte', cell: (entry) => `@${entry.actor}`, sortValue: (entry) => entry.actor },
    {
        id: 'action',
        header: 'Action',
        cell: (entry) => (
            <span className="font-mono text-xs break-all">
                {entry.method} {entry.path}
            </span>
        ),
        sortValue: (entry) => entry.path,
    },
    {
        id: 'status',
        header: 'Résultat',
        // POURQUOI : le code HTTP seul ne dit rien à l'œil ni au lecteur d'écran ; le libellé porte le sens.
        cell: (entry) => (
            <StatusBadge tone={entry.status < 400 ? 'success' : 'danger'}>
                {entry.status < 400 ? 'réussi' : 'refusé'} · {entry.status}
            </StatusBadge>
        ),
        sortValue: (entry) => entry.status,
    },
];

/**
 * Journal des écritures.
 *
 * @param props.entries - Écritures, la plus récente en premier.
 * @returns Le tableau, ou un état vide.
 */
export default function AuditJournalTable({ entries }: { entries: AuditEntry[] }) {
    return (
        <DataTable
            caption="Dernières écritures de l'admin distant"
            columns={COLUMNS}
            rows={entries}
            getRowId={(entry) => `${entry.at}:${entry.method}:${entry.path}`}
            empty="Aucune écriture enregistrée pour l'instant."
        />
    );
}
