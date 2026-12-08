/**
 * Effets d'une action, sous son bouton : « Turso · e-mail à l'acheteur · irréversible ».
 *
 * Responsabilité : dire ce qu'un clic va toucher avant de cliquer (principe 3 de la refonte).
 */
interface Props {
    effects: string[];
}

export default function EffectHint({ effects }: Props) {
    return <p className="text-xs text-mp-text-muted">{effects.join(' · ')}</p>;
}
