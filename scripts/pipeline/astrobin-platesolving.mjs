/**
 * État et relance du plate-solving AstroBin, depuis l'admin
 *
 * Responsabilité principale : lancer dans le dépôt astrobin (`ASTROBIN_DIR`) l'un de ses deux scripts de
 * plate-solving, avec une liste fermée d'options, pour les entrées `astrobin-platesolving-audit` et
 * `astrobin-platesolving-restart` de l'admin (`src/lib/admin/scripts.ts`).
 *  - `--audit` : `count_unsolved.py --refresh-list` (liste lue sur l'API AstroBin, le CSV du dépôt astrobin
 *    n'étant pas tenu à jour en CI). Lecture seule.
 *  - `--restart` : `restart_platesolving.py`. Exige `ASTROBIN_API_TOKEN` (secret GitHub Actions, ou `.env`
 *    du dépôt astrobin en local).
 *
 * WARNING: `--restart` écrit sur le compte AstroBin : les réglages choisis (SExtractor, sous-échantillonnage,
 * mode guidé, soumission publique) restent enregistrés sur les photos relancées. Aucun fichier n'est écrit.
 *
 * Options (une seule des deux premières ; toute autre option est refusée, code de sortie 1) :
 *   --audit          : état du plate-solving de chaque photo.
 *   --restart        : relance du plate-solving.
 *   --missing-svg    : (les deux) seulement les photos sans SVG PixInsight sur AstroBin.
 *   --unsolved       : (--audit) seulement les photos jamais résolues.
 *   --all            : (--audit) toutes les photos.
 *   --force          : (--restart) relance toutes les photos.
 *   --sextractor     : (--restart) détection d'étoiles par SExtractor.
 *   --public         : (--restart) soumission Astrometry.net publique.
 *   --guided         : (--restart) recherche guidée par le centre et le rayon déjà connus.
 *   --downsample=2|4 : (--restart) facteur de sous-échantillonnage, pour les amas denses.
 *
 * Variables d'environnement : ASTROBIN_DIR (défaut : ../astrobin), PYTHON (défaut : python3),
 * ASTROBIN_API_TOKEN (pour --restart).
 *
 * Exemples d'utilisation :
 *   ASTROBIN_DIR=_astrobin node scripts/pipeline/astrobin-platesolving.mjs --audit --missing-svg
 *   ASTROBIN_DIR=_astrobin node scripts/pipeline/astrobin-platesolving.mjs --restart --missing-svg --guided --downsample=2
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ROOT, loadEnv } from '../lib/env.mjs';
import { parseCliArgs } from '../lib/args.mjs';
import { runCommand } from '../lib/pipeline-runner.mjs';

const MODES = {
    audit: {
        script: 'count_unsolved.py',
        fixedArgs: ['--refresh-list'],
        flags: ['--missing-svg', '--unsolved', '--all'],
    },
    restart: {
        script: 'restart_platesolving.py',
        fixedArgs: [],
        flags: ['--missing-svg', '--force', '--sextractor', '--public', '--guided'],
    },
};
const ALL_FLAGS = [...new Set(Object.values(MODES).flatMap((mode) => mode.flags))];

/**
 * Traduit les options de ce script en commande Python du dépôt astrobin.
 *
 * WARNING: sécurité. Seules les options listées dans `MODES` passent, jamais une valeur libre.
 *
 * @param {string[]} argv - Arguments (`process.argv.slice(2)`).
 * @returns {{ script: string, args: string[] }} Script Python et ses arguments.
 * @throws {Error} Mode absent ou double, option inconnue ou étrangère au mode, `--downsample` invalide.
 */
export function buildPlatesolvingCommand(argv) {
    const parsed = parseCliArgs(argv, {
        flags: Object.fromEntries(['--audit', '--restart', ...ALL_FLAGS].map((flag) => [flag, [flag]])),
        valueOptions: ['--downsample'],
    });
    if (parsed.positionals.length > 0) throw new Error(`Argument inattendu : ${parsed.positionals[0]}`);
    if (parsed.flags['--audit'] === parsed.flags['--restart']) throw new Error('Préciser --audit ou --restart.');
    const modeName = parsed.flags['--audit'] ? 'audit' : 'restart';
    const mode = MODES[modeName];

    const chosenFlags = ALL_FLAGS.filter((flag) => parsed.flags[flag]);
    const foreignFlag = chosenFlags.find((flag) => !mode.flags.includes(flag));
    if (foreignFlag) throw new Error(`${foreignFlag} ne s'applique pas à --${modeName}.`);

    const args = [...mode.fixedArgs, ...chosenFlags];
    const downsample = parsed.values['--downsample'];
    if (downsample !== undefined) {
        if (modeName !== 'restart') throw new Error('--downsample ne s’applique qu’à --restart.');
        if (downsample !== '2' && downsample !== '4') throw new Error('--downsample vaut 2 ou 4.');
        args.push(`--downsample=${downsample}`);
    }
    return { script: mode.script, args };
}

async function main() {
    loadEnv();
    const { script, args } = buildPlatesolvingCommand(process.argv.slice(2));
    const astrobinDir = path.resolve(PROJECT_ROOT, process.env.ASTROBIN_DIR ?? '../astrobin');
    if (!fs.existsSync(path.join(astrobinDir, script))) {
        throw new Error(`${script} introuvable dans ${astrobinDir} (voir ASTROBIN_DIR).`);
    }
    // POURQUOI ce dossier : les scripts y lisent leurs modules (astrobin_auth.py) et leur `.env` local.
    process.exit(await runCommand(process.env.PYTHON || 'python3', [script, ...args], astrobinDir));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(`❌ ${error.message}`);
        process.exit(1);
    });
}
