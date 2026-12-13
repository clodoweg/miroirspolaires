/**
 * Synchronisation Notion lancée depuis l'admin distant.
 *
 * Responsabilité : déclencher le workflow `notion-sync.yml` (GitHub Actions) sur la branche de production, avec
 * ou sans réécriture forcée, et donner l'adresse de ses runs.
 *
 * POURQUOI pas un job d'`admin-job.yml` : celui-ci tourne sur la branche de contenu (`dev`), qui porte des contenus
 * pas encore publiés ; Notion doit refléter le site public, donc la branche de production.
 */
import { GitHubApiError, type GitHubAppClient } from './github/app-client';

/** Fichier du workflow déclenché (`.github/workflows/`). */
export const NOTION_SYNC_WORKFLOW = 'notion-sync.yml';

/**
 * Déclenche une synchronisation des bases Notion.
 *
 * @param options - Client GitHub App, branche de production, réécriture forcée (`--force`).
 * @returns L'adresse de la liste des runs du workflow sur GitHub.
 * @throws GitHubApiError si GitHub refuse le lancement (permission Actions de l'App, workflow absent).
 */
export async function triggerNotionSync(options: {
    client: GitHubAppClient;
    productionBranch: string;
    force: boolean;
}): Promise<{ runsUrl: string }> {
    const workflowPath = `${options.client.repoPath}/actions/workflows/${NOTION_SYNC_WORKFLOW}`;
    const response = await options.client.request(`${workflowPath}/dispatches`, {
        method: 'POST',
        // POURQUOI des chaînes : l'API de workflow_dispatch n'accepte que des valeurs texte pour les entrées.
        body: JSON.stringify({
            ref: options.productionBranch,
            inputs: { force: String(options.force), archive_orphans: 'false' },
        }),
    });
    if (!response.ok)
        throw new GitHubApiError(response.status, `Lancement de la synchronisation Notion : ${response.status}`);
    return { runsUrl: `https://github.com${workflowPath.replace(/^\/repos/, '')}` };
}
