import 'dotenv/config';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

import { rehypeFigure } from './src/plugins/rehype-figure.mjs';
import { rehypeImageLoading } from './src/plugins/rehype-image-loading.mjs';
import { rehypeMasonry } from './src/plugins/rehype-masonry.mjs';
import { rehypeProbeDimensions } from './src/plugins/rehype-probe-dimensions.mjs';
import { rehypeYoutubeFacade } from './src/plugins/rehype-youtube-facade.mjs';

import sitemap from '@astrojs/sitemap';

import vercel from '@astrojs/vercel';

import { isSitemapPage } from './scripts/build/sitemap-filter.mjs';
import { buildLastmodMap } from './scripts/build/sitemap-lastmod.mjs';
import { LEGACY_REDIRECTS } from './src/config/legacy-redirects.mjs';
import securityHeaders from './src/integrations/security-headers.mjs';
import quietPipelineData from './src/integrations/quiet-pipeline-data.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const lastmodMap = buildLastmodMap();

// POURQUOI les trois noms : mêmes variables que `isBoutiqueEnabled()` (src/config/shop.ts). Sans la variante
// PUBLIC_, la boutique était en ligne mais absente du sitemap.
const isShopEnabled =
    String(process.env.ENABLE_BOUTIQUE ?? process.env.enable_boutique ?? process.env.PUBLIC_ENABLE_BOUTIQUE ?? '')
        .trim()
        .toLowerCase() === 'true';

/**
 * Empreinte courte d'un fichier du dépôt.
 *
 * @param {string} relativePath - Chemin relatif à ce fichier.
 * @returns {string} Les 16 premiers caractères du SHA-256.
 */
const fileDigest = (relativePath) =>
    createHash('sha256')
        .update(readFileSync(new URL(relativePath, import.meta.url)))
        .digest('hex')
        .slice(0, 16);
const fallbackLastmod = new Date();

export default defineConfig({
    redirects: LEGACY_REDIRECTS,
    integrations: [
        react(),
        sitemap({
            changefreq: 'weekly',
            priority: 0.7,
            filter: (page) => isSitemapPage(page, isShopEnabled),
            serialize(item) {
                const known = lastmodMap.get(item.url);
                item.lastmod = (known ?? fallbackLastmod).toISOString();
                return item;
            },
        }),
        // Doit rester après l'adaptateur (inséré en tête par Astro) : modifie .vercel/output/config.json.
        securityHeaders(),
    ],
    prefetch: true,
    markdown: {
        rehypePlugins: [
            // Probe MUST run before rehypeMasonry: masonry copies width/height
            // from img.properties into the picture/source/img it generates.
            // POURQUOI : le cache de contenu d'Astro (.astro/data-store.json, aussi conservé entre builds)
            // ne se vide que si la config change. Passer en option l'empreinte des JSON générés et celle du
            // code de chaque plugin l'invalide quand l'un d'eux change ; sinon les articles gardent un ancien
            // rendu (dimensions, versions web, ou gestionnaires inline que la CSP refuse et que
            // `security-headers.mjs` fait échouer au build). Les plugins ignorent `sourceDigest`.
            [
                rehypeProbeDimensions,
                {
                    dimensionsDigest: fileDigest('./src/data/image-dimensions.json'),
                    sourceDigest: fileDigest('./src/plugins/rehype-probe-dimensions.mjs'),
                },
            ],
            [
                rehypeMasonry,
                {
                    webImagesDigest: fileDigest('./src/data/web-images.json'),
                    sourceDigest: fileDigest('./src/plugins/rehype-masonry.mjs'),
                },
            ],
            [rehypeImageLoading, { sourceDigest: fileDigest('./src/plugins/rehype-image-loading.mjs') }],
            [rehypeFigure, { sourceDigest: fileDigest('./src/plugins/rehype-figure.mjs') }],
            [
                rehypeYoutubeFacade,
                {
                    sourceDigest: fileDigest('./src/plugins/rehype-youtube-facade.mjs'),
                    sharedDigest: fileDigest('./src/lib/youtube.mjs'),
                },
            ],
        ],
    },
    output: 'static',
    adapter: vercel(),
    site: 'https://www.miroirspolaires.fr',
    image: {
        domains: ['pub-r2.miroirspolaires.fr', 'miroirspolaires.fr'],
        remotePatterns: [{ protocol: 'https' }],
    },
    vite: {
        plugins: [tailwindcss(), quietPipelineData()],
        build: {
            // POURQUOI : Astro recopie dans le HTML les scripts de moins de 4 Ko. Inline, chacun exigerait
            // son empreinte dans la CSP, impossible à collecter pour les pages rendues côté serveur.
            // Servis en fichiers, ils passent par `'self'`. `undefined` garde le seuil de Vite pour le reste.
            // WARNING: sécurité. Ne pas retirer sans revoir `src/integrations/security-headers.mjs`.
            assetsInlineLimit: (filePath) => (filePath.endsWith('.js') ? false : undefined),
        },
        server: {
            watch: {
                // POURQUOI: Empêche Vite de recharger la page pendant les scripts qui écrivent ces images.
                // Un rechargement de l'admin coupe sa connexion au script et le tue (SIGTERM).
                ignored: [
                    '**/src/assets/astrophotographies/**',
                    '**/src/assets/index/mini/**',
                    // POURQUOI : la création d'un fichier déclenche un full-reload que quiet-pipeline-data ne peut pas
                    // intercepter. Effet en dev : un nouvel instantané n'est lu qu'après un redémarrage du serveur.
                    '**/src/data/catalogues/**',
                ],
            },
        },
        define: {
            'import.meta.env.VERCEL_ENV': JSON.stringify(process.env.VERCEL_ENV),
        },
        optimizeDeps: {
            include: ['react', 'react-dom', 'react-dom/client'],
        },
    },
});
