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
      components: { Sidebar: './src/components/DocsSidebar.astro' },
      sidebar: [],
    }),
  ],
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
