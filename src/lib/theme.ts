import { tokens } from '@/styles/design-tokens';

/**
 * Miroirs Polaires - Theme Engine
 *
 * This file provides JavaScript access to design tokens.
 * The SINGLE SOURCE OF TRUTH is src/styles/design-tokens.ts.
 */

/**
 * Référence une variable CSS `--color-mp-*` avec la valeur claire en repli.
 * @param name - Nom de la variable sans le préfixe `--color-mp-` (ex. `text-heading`)
 * @param fallback - Valeur claire de design-tokens.ts, utilisée si la variable est absente
 * @returns La chaîne `var(--color-mp-<name>, <fallback>)`
 */
const cssVar = (name: string, fallback: string) => `var(--color-mp-${name}, ${fallback})` as const;

// POURQUOI : ces couleurs partent en style inline des composants React (graphiques de /statistiques,
// admin). Des valeurs hex figées n'exposaient que la palette claire : en thème sombre les cartes
// restaient blanches à 85 %, donc grises sur le fond noir. Les variables de base.css suivent html.dark.
export const theme = {
    // === BACKGROUNDS ===
    bg: {
        primary: cssVar('bg', tokens.colors.bg.primary),
        secondary: cssVar('bg-secondary', tokens.colors.bg.secondary),
        glass: cssVar('glass-bg', tokens.colors.bg.glass),
        glassSolid: cssVar('glass-solid', tokens.colors.bg.glassSolid),
        uiBlack: cssVar('ui-black', tokens.colors.bg.uiBlack),
    },

    // === TEXT COLORS ===
    text: {
        heading: cssVar('text-heading', tokens.colors.text.heading),
        body: cssVar('text-body', tokens.colors.text.body),
        muted: cssVar('text-muted', tokens.colors.text.muted),
    },

    // === ACCENT COLORS ===
    accent: {
        primary: cssVar('accent', tokens.colors.accent.primary),
        light: cssVar('accent-light', tokens.colors.accent.light),
        hover: cssVar('accent-hover', tokens.colors.accent.hover),
        border: cssVar('accent-border', tokens.colors.accent.border),
        // POURQUOI : reste en hex, le réticule de la carte du ciel est identique dans les deux thèmes.
        red: tokens.colors.accent.red,
    },

    // === BORDERS ===
    border: {
        subtle: cssVar('border', tokens.colors.border.subtle),
        light: cssVar('border-light', tokens.colors.border.light),
        accent: cssVar('border-accent', tokens.colors.border.accent),
    },

    chart: {
        grid: cssVar('border-light', tokens.colors.border.light),
        cursor: cssVar('surface', tokens.charts.cursor),
    },

    // === CHART DATA COLORS (JS Values) ===
    chartData: {
        observatories: tokens.charts.observatories,
        locations: tokens.charts.locations,
        palette: tokens.charts.palette,
    },
} as const;

// Type for autocomplete support
export type Theme = typeof theme;

/**
 * Helper to create inline style object for glassmorphism panels
 */
export const glassStyle = {
    backgroundColor: theme.bg.glass,
    border: `1px solid ${theme.border.subtle}`,
};

/**
 * Shared section divider style — bottom border using the subtle border token.
 * Use this instead of writing `borderBottom: \`1px solid ${theme.border.subtle}\`` inline.
 */
export const dividerStyle = {
    borderBottom: `1px solid ${theme.border.subtle}`,
};

/**
 * Same as dividerStyle but for top borders (e.g. legend positioned below content).
 */
export const dividerTopStyle = {
    borderTop: `1px solid ${theme.border.subtle}`,
};

/**
 * Helper for toggle buttons (active/inactive states)
 * @param isActive - Whether the button is currently active/selected
 * @returns Inline style object with background and text color
 */
export const toggleButtonStyle = (isActive: boolean) => ({
    backgroundColor: isActive ? theme.accent.light : 'transparent',
    color: isActive ? theme.accent.primary : theme.text.muted,
});

/**
 * Ajoute une opacité à une couleur (hex ou variable CSS `var(...)`)
 * @param color Couleur hex (#RRGGBB) ou `var(--…)`
 * @param alpha Opacité de 0 à 1
 * @returns Couleur rgba, `color-mix()` pour une variable CSS, ou la couleur inchangée sinon
 */
export function withOpacity(color: string, alpha: number): string {
    // Si c'est hex
    if (color.startsWith('#')) {
        const cleanHex = color.slice(1);
        const r = parseInt(cleanHex.substring(0, 2), 16);
        const g = parseInt(cleanHex.substring(2, 4), 16);
        const b = parseInt(cleanHex.substring(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    // POURQUOI : une variable CSS n'est résolue que par le navigateur ; color-mix garde le suivi du thème.
    if (color.startsWith('var(')) {
        return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
    }

    // Fallback for non-hex colors (like rgba strings already)
    return color;
}

// Alias pour backward compatibility
export const hexToRgba = withOpacity;
