import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// Docs are a static artifact with their own URL root. They need neither a
// renderer bundle, v3 installation, nor a GPU-enabled browser fixture.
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
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run -s docs:build && npm run -s docs:serve -- -a 127.0.0.1',
    cwd: ROOT,
    url: 'http://127.0.0.1:3336',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
