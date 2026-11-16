import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  outDir: fileURLToPath(new URL('../../site/', import.meta.url)),
  cacheDir: fileURLToPath(new URL('../../build/docs-astro/', import.meta.url)),
  output: 'static',
  integrations: [
    starlight({
      title: 'Cytoscape.js',
      favicon: '/docs-logo.svg',
      logo: {
        src: '../../v3/documentation/img/cytoscape-logo.svg',
        alt: 'Cytoscape.js',
      },
      sidebar: [
        { label: 'Documentation', link: '/docs/' },
        { label: 'API members', link: '/docs/api/' },
        { label: 'v3 archive', link: '/v3/' },
      ],
    }),
  ],
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
