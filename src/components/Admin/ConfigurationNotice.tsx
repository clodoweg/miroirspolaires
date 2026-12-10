/**
 * Encadré « Configuration incomplète » d'un panneau de l'admin.
 *
 * Responsabilité : nommer en une ligne les variables absentes et renvoyer vers la section « Configuration » de la
 * page Diagnostic, qui détaille chaque fonction facultative (`src/lib/admin/configuration-status.ts`). Le rôle de
 * chaque variable n'est pas réexpliqué dans les pages.
 */
import Callout from './ui/Callout';
import { adminButtonClasses } from './ui/AdminButton';

/** Section de la page Diagnostic qui détaille la configuration. */
export const CONFIGURATION_STATUS_HREF = '/admin/publication/diagnostic#configuration';

interface Props {
    /** Variables absentes, telles que la route les renvoie. */
    missingVariables: string[];
    /** Ce qui ne marche pas sans elles (« aucun e-mail ne part »). */
    effect?: string;
}

/**
 * Encadré d'avertissement avec lien vers le diagnostic.
 *
 * @param props.missingVariables - Variables absentes.
 * @param props.effect - Conséquence, en clair.
 * @returns L'encadré, ou rien si rien ne manque.
 */
export default function ConfigurationNotice({ missingVariables, effect }: Props) {
    if (missingVariables.length === 0) return null;
    return (
        <Callout
            tone="warning"
            title={effect ? `Configuration incomplète : ${effect}` : 'Configuration incomplète sur ce déploiement'}
            action={
                <a href={CONFIGURATION_STATUS_HREF} className={adminButtonClasses('ghost')}>
                    Voir le diagnostic
                </a>
            }
        >
            Variables absentes :{' '}
            {missingVariables.map((name, index) => (
                <span key={name}>
                    {index > 0 && ', '}
                    <code className="font-mono text-xs">{name}</code>
                </span>
            ))}
            .
        </Callout>
    );
}
