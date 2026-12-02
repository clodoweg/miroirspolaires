/**
 * Garde-fou : aucune adresse e-mail personnelle dans les fichiers versionnés
 *
 * Responsabilité : le dépôt est public. Le seul contact qui doit y figurer est l'adresse du
 * domaine (clodoweg@miroirspolaires.fr). Ce test échoue si une adresse de webmail grand public
 * (Gmail, Hotmail…) réapparaît dans un fichier suivi par git.
 */

import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// POURQUOI : domaines écrits par morceaux pour que ce fichier ne se signale pas lui-même.
const WEBMAIL_DOMAINS = ['gm' + 'ail', 'hot' + 'mail', 'out' + 'look', 'ya' + 'hoo', 'wana' + 'doo'];

describe('données personnelles dans le dépôt', () => {
    it('ne contient aucune adresse de webmail personnelle', () => {
        // POURQUOI : git grep ne parcourt que les fichiers suivis (pas node_modules) et ignore les binaires (-I).
        // Chaînes fixes (-F) : une regex avec classe de caractères prenait plus de 30 s sur les gros JSON.
        const patterns = WEBMAIL_DOMAINS.flatMap((domain) => ['-e', `@${domain}.`]);
        const result = spawnSync('git', ['grep', '-lIiF', ...patterns], { encoding: 'utf8' });
        // git grep : 0 = trouvé, 1 = rien trouvé, autre = erreur.
        expect(result.status === 0 || result.status === 1).toBe(true);
        const offenders = result.stdout.split('\n').filter(Boolean);
        expect(offenders).toEqual([]);
    });
});
