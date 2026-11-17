import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// Docs use a static artifact with their own URL root. The three renderer-only
// source examples also exercise the current bundle; no v3 installation is needed.
export default defineConfig({
  testDir: '.',
  testMatch: 'docs-site.spec.mjs',
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chromium',
    baseURL: 'http://127.0.0.1:3336',
    launchOptions: {
      args: [
        '--enable-unsafe-webgpu',
        '--enable-unsafe-swiftshader',
        '--use-webgpu-adapter=swiftshader',
        ...(process.platform === 'linux'
          ? ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan']
          : []),
      ],
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'npm run -s build:quiet && npm run -s docs:build && npm run -s docs:serve -- -a 127.0.0.1',
    cwd: ROOT,
    url: 'http://127.0.0.1:3336',
    reuseExistingServer: process.env.DOCS_REUSE_SERVER === '1',
    timeout: 120_000,
  },
});
