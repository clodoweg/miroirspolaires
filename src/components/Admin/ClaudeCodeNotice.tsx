/**
 * Rappel des textes à écrire dans Claude Code.
 *
 * Responsabilité : dire ce qui manque et donner la commande à lancer. L'admin ne génère ni alt ni description SEO ;
 * le pourquoi est dans le mode d'emploi des pages, pas répété ici.
 */
import Callout from './ui/Callout';

interface Props {
    /** Ce qui manque, ou ce que la page rappelle. */
    message: string;
    /** Commandes à lancer dans Claude Code. */
    commands: string[];
}

/**
 * Encadré de rappel, placé sous l'en-tête de la page.
 *
 * @param props.message - Ce qui manque.
 * @param props.commands - Commandes à lancer.
 * @returns L'encadré.
 */
export default function ClaudeCodeNotice({ message, commands }: Props) {
    return (
        <div role="status">
            <Callout tone="warning" title={message}>
                À écrire dans Claude Code avec{' '}
                {commands.map((command, index) => (
                    <span key={command}>
                        {index > 0 && ' et '}
                        <code className="font-mono text-mp-accent-strong">{command}</code>
                    </span>
                ))}
                .
            </Callout>
        </div>
    );
}
