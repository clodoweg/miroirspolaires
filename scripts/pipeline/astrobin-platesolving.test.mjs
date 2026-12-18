import { describe, it, expect } from 'vitest';
import { buildPlatesolvingCommand } from './astrobin-platesolving.mjs';

describe('buildPlatesolvingCommand', () => {
    it('lit toujours la liste sur AstroBin pour l’état', () => {
        expect(buildPlatesolvingCommand(['--audit', '--missing-svg'])).toEqual({
            script: 'count_unsolved.py',
            args: ['--refresh-list', '--missing-svg'],
        });
    });

    it('transmet les réglages de la relance', () => {
        expect(buildPlatesolvingCommand(['--restart', '--guided', '--missing-svg', '--downsample=4'])).toEqual({
            script: 'restart_platesolving.py',
            args: ['--missing-svg', '--guided', '--downsample=4'],
        });
    });

    it('exige un seul mode', () => {
        expect(() => buildPlatesolvingCommand(['--missing-svg'])).toThrow('--audit ou --restart');
        expect(() => buildPlatesolvingCommand(['--audit', '--restart'])).toThrow('--audit ou --restart');
    });

    it('refuse une option étrangère au mode ou inconnue', () => {
        expect(() => buildPlatesolvingCommand(['--audit', '--force'])).toThrow('--force');
        expect(() => buildPlatesolvingCommand(['--restart', '--unsolved'])).toThrow('--unsolved');
        expect(() => buildPlatesolvingCommand(['--audit', '--downsample=2'])).toThrow('--restart');
        expect(() => buildPlatesolvingCommand(['--restart', '--status=5'])).toThrow('Option inconnue');
        expect(() => buildPlatesolvingCommand(['--restart', 'x'])).toThrow('Argument inattendu');
    });

    it('n’accepte que 2 ou 4 pour --downsample', () => {
        expect(() => buildPlatesolvingCommand(['--restart', '--downsample=8; rm -rf /'])).toThrow('2 ou 4');
    });
});
