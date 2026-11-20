// @ts-check
import { defineConfig, devices, chromium } from '@playwright/test';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const parallelism =
  typeof os.availableParallelism === 'function'
    ? os.availableParallelism()
    : os.cpus().length;

/*
 * Half the cores, not one worker per core.
 *
 * Every project here drives a browser rendering WebGPU, and where there is no
 * hardware adapter that means SwiftShader — which is itself multi-threaded, so
 * one browser per core oversubscribes the machine and starves the renderers'
 * frame loops.  It does not merely run slower; specs start failing.  Measured
 * on a 16-core box against the software adapter, three retry-free runs of the
 * renderer project each:
 *
 *     workers  wall     result
 *          16  1.5 min  3 failed / 1 failed / clean
 *           8  1.6 min  clean / clean / clean
 *           4  2.1 min  clean / clean / clean
 *           2  3.5 min  1 failed
 *           1  >10 min  —
 *
 * One-per-core is the ratio a GitHub runner was using (4 workers, 4 vCPU), and
 * it is the one that fails.  Half is as fast and does not.  Running serially is
 * not the answer either: it is 6× the wall clock and the long tail brings its
 * own timeouts.
 */
const workers = Math.max(1, Math.floor(parallelism / 2));

/* See the renderer project comment: Linux needs ANGLE-on-Vulkan compositing
 * for WebGPU canvases to present; macOS (Metal) must not get these flags. */
const linuxVulkanCompositingArgs =
  process.platform === 'linux'
    ? ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan']
    : [];

/* GPU_DEBUG=1: dump the GPU process log to stderr for CI diagnosis. */
const gpuDebugArgs = process.env.GPU_DEBUG
  ? ['--enable-logging=stderr', '--v=1']
  : [];

/*
 * On GPU-less Linux CI, the ANGLE-on-Vulkan path above lands on whatever
 * system Vulkan driver the runner image ships (Mesa lavapipe), which does
 * not composite WebGPU canvases (blank presentation) and has crashed the
 * GPU process outright on some image versions.  Pin the Vulkan loader to
 * the SwiftShader ICD bundled with Chrome for Testing instead: rendering,
 * presentation and readback all work on it, and it is the same software
 * rasterizer the visual goldens are pinned to — deterministic and
 * independent of runner-image Mesa churn.  CI-gated so local runs keep
 * using the real GPU.
 */
const swiftShaderIcd = (() => {
  if (process.platform !== 'linux') return null;
  try {
    const icd = path.join(
      path.dirname(chromium.executablePath()),
      'vk_swiftshader_icd.json',
    );

    return fs.existsSync(icd) ? icd : null;
  } catch {
    // no chromium install (e.g. listing tests); leave the env alone
    return null;
  }
})();

if (swiftShaderIcd && process.env.CI) {
  process.env.VK_ICD_FILENAMES = swiftShaderIcd; // legacy loader var
  process.env.VK_DRIVER_FILES = swiftShaderIcd;
}

/*
 * The visual goldens take the same pin on every Linux machine, not just CI.
 * `--use-webgpu-adapter=swiftshader` pins only the WebGPU adapter; the
 * page's 2D canvas — where an SVG background image is rastered before
 * upload — composites on whatever Vulkan driver the loader finds, so on a
 * box with a GPU its antialiasing moved two feature goldens by 104 and
 * 1357 px against CI's capture.
 */
const visualEnv = swiftShaderIcd
  ? {
      ...process.env,
      VK_ICD_FILENAMES: swiftShaderIcd,
      VK_DRIVER_FILES: swiftShaderIcd,
    }
  : undefined;

/*
 * Playwright's host-requirements check is Debian-specific: it maps the
 * browsers' shared-library needs onto *apt* package names and reports what
 * is missing in those terms.  On a non-Debian distro that is a false
 * negative rather than a diagnosis — it names packages that either do not
 * exist under that name or are not needed (on Fedora it blocks WebKit over
 * gstreamer1.0-libav, which only matters for media playback, and this suite
 * decodes no video).  Skip it there, and only there: CI is ubuntu-latest,
 * where the check is meaningful and installs run with --with-deps.
 *
 * WebKit on Fedora additionally wants libjpeg.so.8, the jpeg8 ABI that
 * Fedora's libjpeg-turbo does not build (it ships libjpeg.so.62).  No config
 * can supply that; see AGENTS.md for the one-line local fix.
 */
if (
  process.platform === 'linux' &&
  !process.env.CI &&
  !fs.existsSync('/etc/debian_version')
) {
  process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = '1';
}

/**
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './playwright-tests',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Half the system threads — see the `workers` note above. */
  workers,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'list',
  use: {
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  projects: [
    // Chromium's live scene pairs and Firefox's model and native checks
    // gate in CI. WEBGL2_MATRIX also enables the focused local projects.
    ...(process.env.WEBGL2_MATRIX || process.env.WEBGL2_SCENES
      ? [
          ['chromium', devices['Desktop Chrome']],
          ['firefox', devices['Desktop Firefox']],
          ['webkit', devices['Desktop Safari']],
        ].map(([engine, device]) => ({
          name: `webgl2-${engine}`,
          // A live pair initializes both backends and settles their rasters.
          timeout:
            engine === 'chromium' && process.env.WEBGL2_SCENES
              ? 60_000
              : undefined,
          testMatch: [
            /webgl2-(foundation|parity|nodes|straight|curves|labels|images|interaction|export|limits)\.spec\.js/,
            /(annotations-renderer|bundles|gestures|soak)\.spec\.js/,
            ...(engine === 'firefox' ? [/contexts\.spec\.js/] : []),
            ...(process.env.WEBGL2_SCENES ? [/visual\.spec\.js/] : []),
          ],
          grepInvert:
            /gesture traces on the (webgpu|worker) host|gesture traces on v3/,
          use: {
            ...device,
            ...(engine === 'chromium'
              ? {
                  channel: 'chromium',
                  launchOptions: {
                    args: [
                      '--enable-unsafe-webgpu',
                      '--enable-unsafe-swiftshader',
                      ...linuxVulkanCompositingArgs,
                      ...gpuDebugArgs,
                    ],
                  },
                }
              : engine === 'firefox'
                ? {
                    launchOptions: {
                      firefoxUserPrefs: { 'webgl.force-enabled': true },
                    },
                  }
                : {}),
          },
        }))
      : []),
    /*
     * The v4 renderer.  channel 'chromium' is the new headless mode with
     * real GPU adapters (Metal on macOS); the swiftshader flag gives a
     * deterministic software fallback on CI.  Specs soft-skip when no
     * adapter is available.  Pages must load via http://127.0.0.1:3333 —
     * navigator.gpu is unavailable on about:blank.
     *
     * On Linux, WebGPU canvas *presentation* only composites when the GL
     * stack runs ANGLE-on-Vulkan (Dawn renders fine either way, but the
     * default GL compositor drops the shared-image canvas — adapters
     * acquire, pixels stay blank).  The vulkan flags select that path;
     * they are Linux-only because --use-angle=vulkan does not exist on
     * macOS (Metal) and would break the known-good default there.
     */
    {
      name: 'renderer',
      // algorithms-gpu (round 65) rides this project: same launch args,
      // same soft-skip, headless instances (compute needs no canvas).
      // algorithms-workers (round 74) rides it too, with no adapter
      // need and no skip: its subject is the Blob worker path; and
      // load (round 103), the progressive ingest's first frame;
      // contexts (round 100), the headless core in page-less workers;
      // and limits and soak (round 138), the device limits, the
      // degradation order and the renderer soak over the GPU ledger
      testMatch: [
        /(renderer|compound-hulls|miniature-compounds|algorithms-gpu|algorithms-workers|load|contexts|limits|soak|svg-parity)\.spec\.js/,
        /status-(features|goldens)\.spec\.mjs/,
      ],
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--enable-unsafe-swiftshader',
            ...linuxVulkanCompositingArgs,
            ...gpuDebugArgs,
          ],
        },
      },
    },

    /*
     * The same specs on WebKit (Safari's engine, WebGPU on Metal).  Specs
     * soft-skip when the build exposes no adapter, so this project is safe
     * wherever WebKit lacks WebGPU.
     */
    {
      name: 'renderer-webkit',
      testMatch: [
        /(renderer|compound-hulls|miniature-compounds|algorithms-gpu|algorithms-workers|load|contexts|limits|soak)\.spec\.js/,
        /status-(features|goldens)\.spec\.mjs/,
      ],
      use: { ...devices['Desktop Safari'] },
    },

    /*
     * Visual regression specs: the golden diffs.  Pinned to the SwiftShader
     * software adapter so the rasterization — and therefore the checked-in
     * goldens — is deterministic across machines (a hardware adapter would
     * produce per-GPU AA differences).  Regenerate goldens with
     * UPDATE_GOLDENS=1.  The live v3-vs-v4 parity half of visual.spec.js
     * runs in `parity`, below; it needs v3's UMD bundle, built from the
     * v3/ subproject: `cd v3 && npm install && npm run build:umd`.  The
     * specs fail with that instruction rather than skipping, so a missing
     * baseline cannot read as a pass.
     *
     * `routing.spec.js` (round 55) joins this project because it needs the
     * same page and the same two bundles — but note it needs **no adapter
     * and draws no frame**: it compares both libraries' routed geometry
     * numerically through their public accessors.  It carries no
     * `hasAdapter` skip, deliberately, so it keeps running on machines
     * where the golden and parity halves cannot.
     */
    {
      name: 'visual',
      // half the run's workers: each visual worker compiles every
      // pipeline variant on SwiftShader once, so fewer workers is fewer
      // duplicate compiles (measured 2026-10-20 at 8 workers: visual
      // uncapped ~100 s, 4 ~90 s, 3 ~93 s, 2 ~101 s for the whole run)
      workers: Math.max(1, Math.floor(workers / 2)),
      testMatch: /(visual|routing)\.spec\.js/,
      // the parity half runs in `parity`, below
      grepInvert: /v3-vs-v4 render parity/,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--enable-unsafe-swiftshader',
            ...linuxVulkanCompositingArgs,
            ...gpuDebugArgs,
            '--use-webgpu-adapter=swiftshader',
          ],
          env: visualEnv,
        },
      },
    },
    /*
     * The specs that need a GPU but no deterministic pixels, on whatever
     * adapter the machine has (the renderer project's flags): the v3-vs-v4
     * parity half of visual.spec.js, whose two images come from the same
     * run, gestures.spec.js (round 142), which reads no pixels — only
     * GPU picks — and bundles.spec.js (round 105), whose picks are held to
     * analytic nearest-member answers with a per-texel tolerance.  On a GPU-less CI runner this is SwiftShader as before; on
     * a machine with a GPU it moves ~650 worker-seconds of SwiftShader JIT
     * off the shared CPU (measured 2026-10-19 on an RX 580: the 56 parity
     * tests 8.9 s against ~430 worker-seconds, gestures 10 s against 26).
     * The goldens stay in `visual`, pinned.
     */
    {
      name: 'parity',
      testMatch: [
        /visual\.spec\.js/,
        /gestures\.spec\.js/,
        /bundles\.spec\.js/,
      ],
      grep: /gestures\.spec|bundles\.spec|v3-vs-v4 render parity/,
      grepInvert: /gesture traces on the webgl2 host/,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chromium',
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--enable-unsafe-swiftshader',
            ...linuxVulkanCompositingArgs,
            ...gpuDebugArgs,
          ],
        },
      },
    },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    command: 'npm run test:playwright:setup',
    url: 'http://127.0.0.1:3333',
    reuseExistingServer: !process.env.CI,
  },
});
