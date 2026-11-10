import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  outDir: fileURLToPath(new URL('../../site/', import.meta.url)),
  cacheDir: fileURLToPath(new URL('../../build/docs-astro/', import.meta.url)),
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
