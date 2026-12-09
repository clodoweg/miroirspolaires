/**
 * Miniature d'une ligne de liste de l'admin (blog, voyages, astrophotos, vidéos).
 *
 * Responsabilité : afficher la première URL qui se charge parmi celles calculées par
 * `src/lib/admin/list-thumbnails.ts`, sinon un emplacement vide de même taille (pas de saut de mise en page).
 */
import { useState } from 'react';
import { ImageOff } from 'lucide-react';

interface Props {
    /** URL candidates, par ordre de préférence. */
    urls?: string[];
}

const BOX_CLASSES = 'h-10 w-14 shrink-0 overflow-hidden rounded-sm border border-mp-glass-border bg-mp-ui-black/40';

/**
 * Vignette décorative (`alt` vide) : le titre de la ligne nomme déjà l'entrée.
 *
 * @param props.urls - URL candidates ; la suivante est essayée si une image échoue.
 * @returns La vignette, ou l'emplacement vide.
 */
export default function ListThumbnail({ urls = [] }: Props) {
    const [index, setIndex] = useState(0);
    const src = urls[index];
    if (!src) {
        return (
            <span aria-hidden="true" className={`${BOX_CLASSES} flex items-center justify-center text-mp-text-muted`}>
                <ImageOff className="h-4 w-4" />
            </span>
        );
    }
    return (
        <span aria-hidden="true" className={BOX_CLASSES}>
            <img
                key={src}
                src={src}
                alt=""
                width={56}
                height={40}
                loading="lazy"
                decoding="async"
                onError={() => setIndex((current) => current + 1)}
                className="h-full w-full object-cover"
            />
        </span>
    );
}
