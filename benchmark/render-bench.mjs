// Renderer benchmark runner: drives render-bench.html in Chromium via
// Playwright, replaying the interactions behind the recorded
// renderer numbers — continuous-pan steady state (fit-all / zoomed-in
// 20× / far-zoom, labels off and on), hover-while-panning pick latency,
// one-shot costs (init, columnar init, full png export), and the
// round-19 compaction scenario (gpu only: peak-slot pan vs compacted
// pan) — for the v3 canvas renderer and the v4 WebGPU renderer on the
// same scenes.
//
//   npm run benchmark:renderer                 # all scenes
//   npm run benchmark:renderer -- --scene gen  # filter by key/label
//                                                  # (an exact key wins)
//   npm run benchmark:renderer -- --gpu-only   # skip the v3 side
//                                                  # (gpu-vs-gpu scenarios
//                                                  #  like compaction)
//   npm run benchmark:renderer -- --alpha --backend webgl2
//                                                  # v4 parity workloads only
//   npm run benchmark:renderer -- --layout     # live layout mode
//                                                  # (+ --layout-uncapped
//                                                  #  for full baseline runs;
//                                                  #  + --layout-sim-boxes
//                                                  #  for avoidOverlap: 'both')
//   node --import tsx benchmark/render-bench.mjs --json out.json
//                                                  # jobs bundle only
//                                                  # (report.mjs --renderer)
//
// Needs built UMD bundles (npm run build) and a real GPU adapter — the
// run aborts rather than silently benchmarking a software rasterizer.
// Metrics: wall ms per rendered frame (vsync-bound — both sides floor at
// the display refresh when fast), gpu 'device' rows from timestamp-query
// (the unbounded cost), pick latency percentiles, one-shot init/export.
// The adaptive render scale is pinned to 1; dpr 2, 1280×800.

import { createServer } from 'node:http';
import {
  readFileSync,
  writeFileSync,
  existsSync,
  statSync,
  readdirSync,
  mkdirSync,
} from 'node:fs';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { chromium } from '@playwright/test';
import { toStats, oneShotStats } from './render-stats.mjs';
import { renderReport } from './report-html.mjs';
import { buildMeta } from './run-meta.mjs';
import { stampHarness } from './harness-id.mjs';
import { describeMachine } from '../scripts/machine-info.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(DIR, '..');
const RESULTS_DIR = join(DIR, 'results');

const SCENES = [
  {
    key: 'annotation-detach-snap',
    label: 'annotation detach and snap gesture',
    page: { n: 2, m: 1, gesture: true },
  },
  // Authored annotation frame cost at two populations over the same mid-size
  // graph. Both tiers are translucent, so node early-z cannot hide all work.
  // Compare device timestamps because wall frame time can stay at vsync.
  // Flat device time suggests missing annotations, culling, or opaque overdraw
  // hiding the annotation tiers.
  {
    key: 'annotations-25',
    label: '1k graph + 25 authored annotations',
    page: { n: 1000, m: 2000, annotations: 25 },
  },
  {
    key: 'annotations-250',
    label: '1k graph + 250 authored annotations',
    page: { n: 1000, m: 2000, annotations: 250 },
  },
  {
    key: 'gen-25k',
    label: 'generated 25k × 50k',
    page: { n: 25000, m: 50000 },
  },
  {
    key: 'gen-100k',
    label: 'generated 100k × 300k',
    page: { n: 100000, m: 300000 },
  },
  {
    key: 'ndex',
    label: 'ndex-x-large (19.6k × 465k)',
    page: { url: '/debug/network-ndex-x-large.json' },
  },
  // round 12a: bundled-bezier pan cost — edges come in parallel pairs so
  // every edge actually curves (a lone bezier edge renders straight)
  {
    key: 'gen-25k-curved',
    label: 'generated 25k × 50k curved (bezier pairs)',
    page: { n: 25000, m: 50000, parallel: 2, curved: true },
  },
  {
    key: 'gen-25k-compound',
    label: 'generated 25k × 50k compound (1k parents)',
    page: { n: 25000, m: 50000, compound: 1000 },
  },
  // round 15.7: icon-per-type background images through the url mapper
  {
    key: 'gen-25k-images',
    label: 'generated 25k × 50k images (icon-per-type)',
    page: { n: 25000, m: 50000, images: true },
  },
  // round 33.11: the two configurations no scene exercised.  Wrapped
  // labels are round 25.6's recorded expensive label case, measured
  // here on the device rather than on the CPU tick; the invisible/inert
  // scene drives round 22's paint-only visibility (a cull mask) and
  // round 20.2's `events` pointer transparency (a pick-mode mask) over
  // half the nodes each.
  {
    key: 'gen-25k-wrap',
    label: 'generated 25k × 50k wrapped labels',
    page: { n: 25000, m: 50000, wrap: true },
  },
  // round 95: the two-phase outline draw's price, on the same wrapped
  // scene.  The outline-free row above must measure unchanged (the
  // per-stream flag skips the outline pass before any GPU work); this
  // row's delta against it is the second label pass over the same
  // visible set.
  {
    key: 'gen-25k-wrap-outline',
    label: 'generated 25k × 50k wrapped outlined labels',
    page: { n: 25000, m: 50000, wrap: true, outline: true },
  },
  {
    key: 'gen-25k-invisible',
    label: 'generated 25k × 50k half-invisible / half-inert',
    page: { n: 25000, m: 50000, invisible: true },
  },
  // round 55: the arrow tier, which no scene exercised — every scene
  // above draws `arrow-shape: none`, so the arrow pipelines contributed
  // nothing to any published number.  The pair is deliberate: `solid`
  // prices the head geometry, and `mixed` (half the heads hollow, over
  // the base 0.6 edge opacity) is the one where the line/arrow overlap
  // is actually visible and therefore the one the gap/trim work moves.
  {
    key: 'gen-25k-arrows',
    label: 'generated 25k × 50k arrows (filled)',
    page: { n: 25000, m: 50000, arrows: 'solid' },
  },
  {
    key: 'gen-25k-arrows-mixed',
    label: 'generated 25k × 50k arrows (half hollow, 0.6 alpha)',
    page: { n: 25000, m: 50000, arrows: 'mixed' },
  },
  // Round 146: a discriminating compound-head workload. Both ends are
  // hollow, use different components and stroke widths, and cycle through
  // the width/scale branches that change tee geometry and line trimming.
  {
    key: 'gen-25k-arrows-compound',
    label: 'generated 25k × 50k arrows (hollow compounds)',
    page: { n: 25000, m: 50000, arrows: 'compound' },
  },
  // round 38: the dashed-polygon fragment premium the sitting accepted
  // (~2x polygon fragment cost where a dash is enabled), priced as a
  // pair over one geometry — `solid` is the baseline branch cost,
  // `dashed` runs the generated perimeter walk per border fragment on
  // every hexagon.  Compare the pair's device rows, not the wall rows:
  // both sides vsync-floor on this machine.
  {
    key: 'gen-25k-borders-solid',
    label: 'generated 25k × 50k hexagon borders (solid)',
    page: { n: 25000, m: 50000, borders: 'solid' },
  },
  {
    key: 'gen-25k-borders-dashed',
    label: 'generated 25k × 50k hexagon borders (dashed)',
    page: { n: 25000, m: 50000, borders: 'dashed' },
  },
  // round 76.1: the gradient fragment path, which no row priced — a
  // pair over one geometry and one set of stop lists, differing only in
  // the fill kind (`background-fill` and `line-fill`), so the pair's
  // device-row delta is the stop walk.  Compare device rows, as with the
  // border pair.  No close-up variant: a gradient error is a ramp, not a
  // boundary effect, so magnification buys a diff nothing.
  {
    key: 'gen-25k-fills-solid',
    label: 'generated 25k × 50k fills (solid)',
    page: { n: 25000, m: 50000, fills: 'solid' },
  },
  {
    key: 'gen-25k-fills-gradient',
    label: 'generated 25k × 50k fills (linear gradients)',
    page: { n: 25000, m: 50000, fills: 'gradient' },
  },
];

// --layout: instead of the pan scenarios, run the round-18 force layout
// live on the gpu side (fps + wall time to convergence) and v3's cose as
// the classic baseline — layout quality differs by design; the numbers
// compare the *interactive experience* of a live layout at scale.
//
// Layout runs are double-bounded by default, like test timeouts:
// the page asks the layout to stop after LAYOUT_CAP_MS (reported as a
// floor value), and if even that can't land — cose only yields between
// iterations, and a single iteration at 100k nodes is ~50 min — the
// runner bails at LAYOUT_BAIL_MS, force-closes the hung page and reports
// "> bail".  --layout-uncapped removes both bounds to measure a full run.
const LAYOUT_MODE = process.argv.includes('--layout');
const LAYOUT_UNCAPPED = process.argv.includes('--layout-uncapped');
// round 117: the force rows with the sim's own overlap mechanism as
// well as the settle's (`avoidOverlap: 'both'` — 118.2's per-tick
// sweep; opt-in since item 56) — the row's label says which, so the
// two never read as one series
const LAYOUT_SIM_BOXES = process.argv.includes('--layout-sim-boxes');
const LAYOUT_ROW = (label) =>
  LAYOUT_SIM_BOXES ? `${label} [avoidOverlap: both]` : label;
const LAYOUT_CAP_MS = 30000; // polite stop — reports the measured floor
const LAYOUT_BAIL_MS = 60000; // hard bail — must exceed the cap + one iteration

const PAN_VIEWS = [
  ['fit-all', 'frame: pan fit-all'],
  ['zoomed-in', 'frame: pan zoomed-in 20×'],
  ['far-zoom', 'frame: pan far-zoom ÷8'],
];
const LABEL_VIEWS = PAN_VIEWS.slice(0, 2); // fit-all + zoomed-in, as the recorded label table

// -- cli ---------------------------------------------------------------------
const argv = process.argv.slice(2);
const flagValue = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
};
const jsonOut = flagValue('--json');
const sceneFilter = flagValue('--scene');
const headed = argv.includes('--headed');
const ALPHA = argv.includes('--alpha');
const GPU_ONLY = ALPHA || argv.includes('--gpu-only');
const BACKEND = flagValue('--backend') ?? 'webgpu';
if (!['webgpu', 'webgl2'].includes(BACKEND))
  throw new Error(`Unknown renderer backend '${BACKEND}'`);
if (LAYOUT_MODE && (BACKEND === 'webgl2' || ALPHA))
  throw new Error(
    'Force layout timing requires --backend webgpu without --alpha',
  );
const lane = BACKEND === 'webgpu' ? 'gpu' : 'webgl2';
const alphaScenes = new Set([
  'ndex',
  'gen-25k-wrap-outline',
  'annotation-detach-snap',
]);

// -- preflight ---------------------------------------------------------------
/** Extensions that end up in a bundle; `.md` and friends deliberately do not. */
const SOURCE_EXT = /\.(m?[jt]s|wgsl|json)$/;

const BUNDLES = ['v3/build/cytoscape.umd.js', 'build/cytoscape.umd.js'].map(
  (p) => join(ROOT, p),
);

for (const b of BUNDLES) {
  if (!existsSync(b)) {
    console.error(
      `missing ${b} — run \`npm run build\` (and \`cd v3 && npm run build:umd\`) first`,
    );
    process.exit(1);
  }
}

{
  // stale-bundle warning (a known footgun, in mtime form)
  // Only files that *compile into* the bundle count.  Walking everything under
  // src/ meant a Markdown file there, updated on essentially every commit,
  // made the next benchmark run warn that its bundle was stale when nothing
  // about the code had moved.  A
  // warning that cries wolf on every docs commit is a warning nobody reads.
  // Each bundle is checked against *its own* source tree: comparing v3's
  // UMD against v4's src/ warned on every v4 commit while v3 — frozen
  // code — had not moved (found when the round-62 renderer run warned
  // seconds after a fresh v4 build).
  const newestUnder = (dir) =>
    readdirSync(join(ROOT, dir), { recursive: true })
      .filter((f) => SOURCE_EXT.test(String(f)))
      .map((f) => {
        try {
          return statSync(join(ROOT, dir, f)).mtimeMs;
        } catch {
          return 0;
        }
      })
      .reduce((a, b) => Math.max(a, b), 0);
  const stale = [
    ['build/cytoscape.umd.js', 'src'],
    ['v3/build/cytoscape.umd.js', 'v3/src'],
  ].filter(
    ([bundle, dir]) => statSync(join(ROOT, bundle)).mtimeMs < newestUnder(dir),
  );

  for (const [bundle, dir] of stale) {
    console.warn(
      `warning: ${bundle} is older than ${dir}/ — results may reflect stale code (npm run build${dir.startsWith('v3') ? ' in v3/' : ''})`,
    );
  }
}

// -- static server (ephemeral port; no dependence on a possibly-stale :3333) --
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
};

function serve(root) {
  return new Promise((resolveSrv) => {
    const srv = createServer((req, res) => {
      const path = resolve(root, '.' + new URL(req.url, 'http://x').pathname);

      if (!path.startsWith(root)) {
        res.writeHead(403);
        res.end();
        return;
      }

      try {
        const body = readFileSync(path);

        res.writeHead(200, {
          'content-type': MIME[extname(path)] ?? 'application/octet-stream',
        });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });

    srv.listen(0, '127.0.0.1', () => resolveSrv(srv));
  });
}

// -- run ----------------------------------------------------------------------
const startedAt = Date.now();

let scenes = ALPHA
  ? SCENES.filter((scene) => alphaScenes.has(scene.key))
  : SCENES.filter((scene) => !scene.page.gesture);

if (sceneFilter != null) {
  // an exact key wins (round 117: `gen-25k` is a prefix of nine other
  // keys, and a one-scene layout run should not become a ten-scene one)
  const exact = SCENES.filter((s) => s.key === sceneFilter);

  scenes =
    exact.length > 0
      ? exact
      : SCENES.filter(
          (s) => s.key.includes(sceneFilter) || s.label.includes(sceneFilter),
        );
}

if (scenes.length === 0) {
  console.error(`no scenes match --scene ${sceneFilter}`);
  process.exit(1);
}

const server = await serve(ROOT);
const port = server.address().port;
const browser = await chromium.launch({
  channel: 'chromium', // new headless: real GPU adapters (Metal on macOS)
  headless: !headed,
  args: [
    '--enable-unsafe-webgpu',
    // Linux headless needs the ANGLE-on-Vulkan compositor for WebGPU
    // canvases to present (and for the hardware Vulkan adapter to be
    // offered at all) — same platform-gated flags as playwright.config.js
    ...(process.platform === 'linux'
      ? ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan']
      : []),
  ],
});
// read before the close below, since the meta block is built after it
const browserVersion = browser.version();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
});

let page;
let pageError = null;

const openPage = async () => {
  page = await context.newPage();
  page.on('pageerror', (err) => {
    pageError = err;
  });

  if (process.env.DEBUG) {
    page.on('console', (msg) => console.log(`  [page] ${msg.text()}`));
  }

  await page.goto(`http://127.0.0.1:${port}/benchmark/render-bench.html`);
};

// After a layout bail the page's main thread is wedged in a synchronous
// layout iteration, so no in-page cleanup can run: close the hung page
// from the browser process and start a fresh one.
const recyclePage = async () => {
  await page.close({ runBeforeUnload: false }).catch(() => {});
  await openPage();
};

await openPage();

const adapter = await page.evaluate(async (backend) => {
  if (backend === 'webgl2') {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl == null) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      backend,
      version: gl.getParameter(gl.VERSION),
      vendor: gl.getParameter(ext?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
      renderer: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      timer: gl.getExtension('EXT_disjoint_timer_query_webgl2') != null,
    };
  }
  const a = await navigator.gpu?.requestAdapter();
  if (a == null) return null;
  const i = a.info ?? {};
  return {
    backend,
    vendor: i.vendor ?? '',
    architecture: i.architecture ?? '',
    description: i.description ?? '',
    fallback: i.isFallbackAdapter ?? false,
    timer: a.features.has('timestamp-query'),
  };
}, BACKEND);

if (adapter == null) {
  console.error(
    `no ${BACKEND} adapter or context available — renderer benchmarks need a real GPU`,
  );
  await browser.close();
  server.close();
  process.exit(1);
}

const adapterLabel =
  adapter.renderer ||
  [adapter.vendor, adapter.architecture || adapter.description]
    .filter(Boolean)
    .join(' ') ||
  'unknown adapter';
if (adapter.fallback || /swiftshader|llvmpipe|software/i.test(adapterLabel)) {
  console.warn(
    `warning: software adapter (${adapterLabel}) — numbers are not comparable to hardware runs`,
  );
}
console.log(
  `backend: ${BACKEND} · ${adapterLabel} · dpr 2 · 1280×800 · render scale pinned to 1 · GPU timing ${adapter.timer ? 'available' : 'unavailable'}`,
);
const NOTE = `Wall frame times are vsync-bound. Device rows use valid GPU elapsed samples. CPU rows measure renderer frame work on the main thread. Input feedback is timed through compositor eligibility after the submitted frame completes. Init and export rows are one-shot timings. Runs used ${BACKEND} on ${adapterLabel} at DPR 2 and 1280×800 with the render scale fixed at 1.`;

const failures = [];
const jobs = [];

const step = (fn, ...args) =>
  page.evaluate(([name, a]) => window.bench[name](...a), [fn, args]);
const create = (side, labels, form) =>
  step('createInstance', side, labels, form, BACKEND);

function pushBench(groups, name, benchName, stats) {
  if (stats == null) {
    return;
  }
  if (!groups.has(name)) {
    groups.set(name, []);
  }

  groups.get(name).push({ name: benchName, stats });
}

for (const scene of scenes) {
  const t0 = Date.now();

  console.log(`\nscene: ${scene.label}`);

  try {
    const counts = await step('loadScene', scene.page);
    const groups = new Map();

    for (const side of GPU_ONLY || scene.page.gesture
      ? ['gpu']
      : ['v3', 'gpu']) {
      const benchSide = side === 'gpu' ? lane : side;

      // labels off: init, the three pan views, export, pick (gpu)
      const init = await create(side, false);

      console.log(`  ${side} init ${init.initMs.toFixed(0)} ms`);
      pushBench(
        groups,
        'init: create + ready',
        benchSide,
        oneShotStats(init.initMs),
      );

      if (scene.page.gesture) {
        const r = await step(
          'annotationGestureScenario',
          process.env.RENDER_BENCH_GESTURE_CONTROL === 'omit-paint',
        );
        pushBench(
          groups,
          'gesture: annotation detach feedback',
          lane,
          toStats(r.detachMs),
        );
        pushBench(
          groups,
          'gesture: annotation snap feedback',
          lane,
          toStats(r.snapMs),
        );
        console.log(
          `  ${BACKEND} annotation: ${r.detachMs.length} matched detach/snap replays, wall p50 ${median(r.detachMs).toFixed(1)} / ${median(r.snapMs).toFixed(1)} ms`,
        );
        await step('destroyInstance');
        continue;
      }

      // --layout (round 18.5): live force to convergence instead of the
      // pan scenarios (v3 runs cose — the classic baseline experience)
      if (LAYOUT_MODE) {
        // Two bounds unless --layout-uncapped (see the flag comment up
        // top): the in-page cap asks the layout to stop at LAYOUT_CAP_MS,
        // and the runner-side bail covers the case where the page can't
        // even do that (a single synchronous iteration longer than the
        // cap — cose at 100k measured ~52 min/iteration).
        let bailed = false;
        const run = step(
          'forceLayoutScenario',
          LAYOUT_UNCAPPED ? 0 : LAYOUT_CAP_MS,
          LAYOUT_SIM_BOXES,
        ).catch((err) => {
          if (!bailed) {
            throw err;
          }
          return null;
        });
        let bailTimer = null;
        const r = LAYOUT_UNCAPPED
          ? await run
          : await Promise.race([
              run,
              new Promise((res) => {
                bailTimer = setTimeout(() => res('bail'), LAYOUT_BAIL_MS);
              }),
            ]);

        clearTimeout(bailTimer);

        if (r === 'bail') {
          bailed = true;
          console.log(
            `  ${side} live layout: > ${(LAYOUT_BAIL_MS / 1000).toFixed(0)} s — ` +
              `bailed (--layout-uncapped measures the full run)`,
          );
          pushBench(
            groups,
            LAYOUT_ROW('layout: live run to convergence'),
            benchSide,
            oneShotStats(LAYOUT_BAIL_MS),
          );
          await recyclePage();
          await step('loadScene', scene.page);
          continue;
        }

        console.log(
          `  ${side} live layout: ${r.wallMs.toFixed(0)} ms to ` +
            (r.timedOut
              ? 'wall-clock cap (floor value — did not converge)'
              : 'converge') +
            (r.fps != null ? `, ${r.fps.toFixed(0)} fps` : ''),
        );
        pushBench(
          groups,
          LAYOUT_ROW('layout: live run to convergence'),
          benchSide,
          oneShotStats(r.wallMs),
        );

        // 87.2: the animate: false settle — silent GPU vs the sync CPU
        // path it replaced (gpu side only; v3 has no silent GPU form).
        // The frames delta is the in-row assertion that the silent run
        // really ran on the device — a fallback to the sync CPU path
        // presents no frames, and the row is refused rather than
        // silently pricing the wrong thing.
        if (side === 'gpu') {
          const s = await step(
            'silentSettleScenario',
            LAYOUT_UNCAPPED ? 0 : LAYOUT_CAP_MS,
            LAYOUT_SIM_BOXES,
          );

          if (s.frames < 2) {
            console.log(
              `  gpu silent settle: REFUSED — ${s.frames} frames presented, ` +
                `the run did not take the silent GPU path`,
            );
          } else {
            console.log(
              `  gpu silent settle: ${s.gpuMs.toFixed(0)} ms ` +
                `(${s.frames} frames)` +
                (s.timedOut ? ' — wall-clock cap (floor value)' : '') +
                `; sync CPU settle ${s.cpuMs.toFixed(0)} ms main-thread`,
            );
            pushBench(
              groups,
              LAYOUT_ROW('layout: animate:false settle (87.2)'),
              'gpu (silent)',
              oneShotStats(s.gpuMs),
            );
            pushBench(
              groups,
              LAYOUT_ROW('layout: animate:false settle (87.2)'),
              'cpu (sync, pre-87.2 path)',
              oneShotStats(s.cpuMs),
            );

            // 85.2's measure-first gate: the constrained run demotes to
            // the sync CPU settle, so its price against the silent GPU
            // settle above IS the demotion.  The spread is the in-row
            // assertion that the constraints were active.
            const c = await step('constrainedSettleScenario');

            if (c.spread > 1e-3) {
              console.log(
                `  gpu constrained settle: REFUSED — aligned spread ` +
                  `${c.spread.toFixed(3)}, the constraints were not active`,
              );
            } else {
              console.log(
                `  gpu constrained settle (CPU-demoted): ${c.cpuMs.toFixed(0)} ms ` +
                  `main-thread vs ${s.gpuMs.toFixed(0)} ms silent GPU — the demotion price`,
              );
              pushBench(
                groups,
                'layout: constrained settle — the 85.2 demotion',
                'cpu (constrained, demoted)',
                oneShotStats(c.cpuMs),
              );
              pushBench(
                groups,
                'layout: constrained settle — the 85.2 demotion',
                'gpu (unconstrained silent)',
                oneShotStats(s.gpuMs),
              );
            }
          }
        }

        await step('destroyInstance');
        continue;
      }

      for (const [view, groupName] of PAN_VIEWS) {
        const r = await step('panScenario', view);
        if (ALPHA && r.frames === 0)
          throw new Error(`No frames drawn during ${view} navigation`);

        console.log(
          `  ${side} ${view}: ${r.frames} frames, wall p50 ${median(r.wallMs).toFixed(1)} ms`,
        );
        pushBench(groups, groupName, benchSide, toStats(r.wallMs));

        if (side === 'gpu') {
          pushBench(groups, groupName, `${lane} (device)`, toStats(r.gpuMs));
          pushBench(
            groups,
            groupName,
            `${lane} (main thread)`,
            toStats(r.cpuMs),
          );
        }
      }

      if (!ALPHA) {
        const exp = await step('exportPng');
        pushBench(
          groups,
          'export: png full (≤2048 px)',
          benchSide,
          oneShotStats(exp.exportMs),
        );
      }

      if (side === 'gpu') {
        const pick = await step('pickScenario');
        if (
          ALPHA &&
          (pick.latenciesMs.length < 20 ||
            pick.latenciesMs.length === pick.nulls)
        )
          throw new Error('Hover benchmark did not collect enough real hits');

        console.log(
          `  ${lane} pick: ${pick.latenciesMs.length} picks, p50 ${median(pick.latenciesMs).toFixed(1)} ms (${pick.nulls} background, ${pick.deferrals ?? 0} ring-deferred, last tile ${pick.lastTileLatencyMs.toFixed(1)} ms)`,
        );
        pushBench(
          groups,
          'pick: hover while panning',
          lane,
          toStats(pick.latenciesMs),
        );
      }

      await step('destroyInstance');

      // labels on: init + the two label pan views
      const initL = await create(side, true);

      pushBench(
        groups,
        'init: create + ready (labels)',
        benchSide,
        oneShotStats(initL.initMs),
      );

      for (const [view, groupName] of LABEL_VIEWS) {
        const r = await step('panScenario', view);
        if (ALPHA && r.frames === 0)
          throw new Error(
            `No label scene frames drawn during ${view} navigation`,
          );

        console.log(
          `  ${side} ${view} labels: wall p50 ${median(r.wallMs).toFixed(1)} ms`,
        );
        pushBench(
          groups,
          `${groupName} (labels)`,
          benchSide,
          toStats(r.wallMs),
        );

        if (side === 'gpu') {
          pushBench(
            groups,
            `${groupName} (labels)`,
            `${lane} (device)`,
            toStats(r.gpuMs),
          );
          pushBench(
            groups,
            `${groupName} (labels)`,
            `${lane} (main thread)`,
            toStats(r.cpuMs),
          );
        }
      }

      await step('destroyInstance');

      // slot compaction (round 19.5, gpu only, mutates the graph — a
      // fresh instance, destroyed after): peak-slot pan vs compacted pan
      if (side === 'gpu' && !ALPHA) {
        await create('gpu', false);

        const comp = await step('compactionScenario');

        console.log(
          `  gpu compaction: ${comp.live.nodes} live of ${comp.peakHighWater.nodes} peak slots; ` +
            `pan wall p50 ${median(comp.peakWallMs).toFixed(1)} → ${median(comp.compactedWallMs).toFixed(1)} ms, ` +
            `device ${median(comp.peakGpuMs).toFixed(1)} → ${median(comp.compactedGpuMs).toFixed(1)} ms; ` +
            `compact() ${comp.compactMs.toFixed(1)} ms one-shot`,
        );
        pushBench(
          groups,
          'compaction: pan fit-all, 10% live',
          `${lane} (peak slots)`,
          toStats(comp.peakWallMs),
        );
        pushBench(
          groups,
          'compaction: pan fit-all, 10% live',
          `${lane} (compacted)`,
          toStats(comp.compactedWallMs),
        );
        pushBench(
          groups,
          'compaction: pan fit-all, 10% live',
          `${lane} device (peak slots)`,
          toStats(comp.peakGpuMs),
        );
        pushBench(
          groups,
          'compaction: pan fit-all, 10% live',
          `${lane} device (compacted)`,
          toStats(comp.compactedGpuMs),
        );
        pushBench(
          groups,
          'compaction: compact() one-shot',
          lane,
          oneShotStats(comp.compactMs),
        );
        await step('destroyInstance');
      }
    }

    if (!ALPHA && !scene.page.gesture) {
      // gpu-only: the columnar-form init
      const initC = await create('gpu', false, 'columnar');

      pushBench(
        groups,
        'init: columnar form (gpu-only)',
        lane,
        oneShotStats(initC.initMs),
      );
      pushBench(
        groups,
        'init: columnar form (gpu-only)',
        'convert (toColumnarElements)',
        oneShotStats(initC.convertMs),
      );
      await step('destroyInstance');
    }

    if (pageError != null) {
      throw pageError;
    }

    // fixed group order: frames, pick, one-shots
    const order = [
      ...PAN_VIEWS.map(([, g]) => g),
      ...LABEL_VIEWS.map(([, g]) => `${g} (labels)`),
      'pick: hover while panning',
      'gesture: annotation detach feedback',
      'gesture: annotation snap feedback',
      'compaction: pan fit-all, 10% live',
      'compaction: compact() one-shot',
      'init: create + ready',
      'init: create + ready (labels)',
      'init: columnar form (gpu-only)',
      'export: png full (≤2048 px)',
    ];

    jobs.push({
      suite: `render — ${scene.label}`,
      n: counts.nodes,
      op: null,
      context: {
        arch: `${os.arch()}-${process.platform}`,
        runtime: 'chromium',
        cpu: `${os.cpus()[0]?.model ?? 'unknown cpu'} · GPU: ${adapterLabel}`,
      },
      note: NOTE,
      durationMs: Date.now() - t0,
      groups: order
        .filter((g) => groups.has(g))
        .map((g) => ({ name: g, benches: groups.get(g) })),
    });
  } catch (err) {
    console.error(`  scene FAILED: ${err?.message ?? err}`);
    failures.push({ job: `render-bench ${scene.key}`, exitCode: 1 });
    pageError = null;
    await step('destroyInstance').catch(() => {});
  }
}

await browser.close();
server.close();

function median(arr) {
  if (arr.length === 0) {
    return NaN;
  }

  const s = [...arr].sort((a, b) => a - b);

  return s[(s.length - 1) >> 1];
}

// -- output --------------------------------------------------------------------
// the harness that produced these rows, so the comparison can refuse a change
// across a methodology break (round 65.12); stamped before either output path
// so the bundle and the standalone file agree
stampHarness(jobs, 'render-bench.mjs');

if (jsonOut != null) {
  // bundle for report.mjs --renderer: jobs (+ failures for its meta, + the
  // adapter, which was captured above and discarded at this boundary until
  // round 46.5 — so a --renderer report could not say which GPU it measured)
  writeFileSync(resolve(jsonOut), JSON.stringify({ jobs, failures, adapter }));
  process.exit(failures.length > 0 && (ALPHA || jobs.length === 0) ? 1 : 0);
}

mkdirSync(RESULTS_DIR, { recursive: true });

const results = {
  meta: buildMeta({
    startedAt,
    profile: 'renderer',
    suiteFilter: sceneFilter,
    failures,
    context: { ...jobs[0]?.context, runtime: 'chromium' },
    adapter,
    // the browser is part of the measurement here in a way it never is for a
    // Node suite, so it rides along with the machine
    machine: {
      ...describeMachine(),
      browser: { name: 'chromium', version: browserVersion },
    },
  }),
  jobs,
};

const stamp = results.meta.date.replace(/[:.]/g, '-');
const resultsPath = join(RESULTS_DIR, `results-render-${stamp}.json`);

writeFileSync(resultsPath, JSON.stringify(results, null, 2));
writeFileSync(join(RESULTS_DIR, 'report.html'), renderReport(results));
console.log(`\nreport:  ${join(RESULTS_DIR, 'report.html')}`);
console.log(`results: ${resultsPath}`);
console.log(`total: ${(results.meta.totalMs / 60000).toFixed(1)} min`);

if (failures.length > 0) {
  console.error(`${failures.length} scene(s) failed`);
  process.exit(1);
}
