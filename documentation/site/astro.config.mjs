import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightBlack from 'starlight-theme-black';
import { getDocsModel } from './src/lib/docs-model.mjs';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  outDir: fileURLToPath(new URL('../../site/', import.meta.url)),
  cacheDir: fileURLToPath(new URL('../../build/docs-astro/', import.meta.url)),
  output: 'static',
  integrations: [
    starlight({
      title: 'Cytoscape.js',
      plugins: [starlightBlack({ sidebar: { useDropdowns: true }, docs: { showMarkdownActions: false } })],
      // Keep Starlight's native popover menu: Black's custom mobile menu
      // omits standalone sidebar links and targets a different panel.
      components: {
        Head: './src/components/DocsHead.astro',
        Sidebar: './src/components/DocsSidebar.astro',
        ThemeSelect: './src/components/ThemeToggle.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        SiteTitle: '@astrojs/starlight/components/SiteTitle.astro',
        MobileMenuToggle:
          '@astrojs/starlight/components/MobileMenuToggle.astro',
      },
      customCss: ['./src/styles/docs.css'],
      favicon: '/docs-logo.svg',
      logo: {
        src: '../../v3/documentation/img/cytoscape-logo.svg',
        alt: 'Cytoscape.js',
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/cytoscape/cytoscape.js' },
        { icon: 'npm', label: 'npm', href: 'https://www.npmjs.com/package/cytoscape' },
        { icon: 'open-book', label: 'Zenodo', href: 'https://doi.org/10.5281/zenodo.831800' },
        { icon: 'cloudflare', label: 'Cloudflare', href: 'https://www.cloudflare.com/' },
      ],
      sidebar: getDocsModel().sidebar,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 6 },
    }),
  ],
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
