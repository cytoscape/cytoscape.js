# The repository, directory by directory

Where things live and why, for a change that has to be put in the
right place.  Moved out of `AGENTS.md` verbatim in round 108.1 — that file
routes, these files explain.

## The v3/v4 split

- **Round 42 split the repo in two.**  v4 is *the* package and lives at the
  repo root (`src/`, `test/`, `benchmark/`, `debug/`, `playwright-tests/`,
  `scripts/`).  v3 is kept whole, self-contained and buildable in **`v3/`** —
  its own `package.json`, build, tests and documentation site — because the
  comparison benchmarks and the v3-vs-v4 pixel-parity harness run against it.
  Nothing under `src/` imports outside `src/`, and a spec enforces that
  (`test/modules/import-graph.test.mjs`).  Everything in these notes describes the v4 project
  unless it says otherwise.

## `src/` — v4's source

- `src/`: v4's source — the columnar core and both rendering backends. Current behaviour is in `documentation/` and these notes.
  - `src/core.mts`, `src/collection.mts`: the core facade and the collection API.  Since round 130 each keeps the class — every signature and doc — and delegates its bodies to `src/core/` (batching, elements, query, events, viewport, export, graph-data, serialize, lifecycle, patch, clone, load) and `src/collection/` (see below).
  - `src/store/`: the columnar model — tables, indexes, sidecars, dirty tracking.  `graph-store.mts` is the facade; its curve reads, scans, compound hierarchy, compaction, mutation, layer/channel/image/label/position/flag writers are functions over the store in `src/store/graph-store/` (round 130), and `consumers.mts` there is the store half of the dirty stream's consumer cursors (round 106: the renderer's `takeDelta()` is the primary cursor; any other reader registers its own with `registerConsumer()`).
  - `src/render/`: the WebGPU frame graph, pipelines, shaders, culling, picking.  `renderer.mts` is the facade; the frame, scene, pick, export, force, targets, pipelines and lifecycle bodies are functions over the renderer in `src/render/renderer/` (round 130).
  - `src/render/gl/`: the WebGL2 frame loop, native textures, GLSL pipelines, pick and export buffers. Both renderers consume the model and worker host contracts in `src/render/host.mts`.
  - `src/interact/`: pointer, wheel and touch gestures.  `pointer.mts` holds the handler's fields and listener wiring; the DOM entry points, the press gesture, the touch gestures, box selection and hover/cursor are flat `pointer-*` siblings (round 130).
  - **A file that outgrew ~1,000 lines keeps its path as the facade and its implementation in a sibling directory of the same name** (round 130), the way `collection.mts` delegates to `src/algorithms/`: `src/render/shaders/` (one shader per file), `src/curve-geometry/` (`bezier`, `route`, `taxi`, `route-quads`), `src/style/` (the parsers, tables, defaults, `applyProp`, `MAPPABLE`, the compile, sheet and reader modules, and `StyleEngine`'s apply/refresh/read/write/txn/bypass/sheet sides as functions over the engine) , `src/animation/` (`handle`, `animation`, `manager` — one class each, listed in `PUBLIC_API` — plus `channels`, `capture`, `apply`), `src/collection/` (`shared`, then one module per section banner: `iteration`, `filtering`, `identity`, `position`, `animation`, `data`, `style`, `bounds`, `edge-geometry`, `state`, `manipulation`, `traversal`, `hierarchy`, `layout`, `degree`) — each facade re-exports what it exported before, and a class facade keeps every signature and doc.
  - `src/svg-export.mts` and `src/svg-export/` serialize CPU-side model geometry, style records and authored annotations. Keep the shared export view renderer-independent. The mounted label layer feeds its broken lines and baseline back through the label-dimensions sidecar.
  - **Three entries** (round 131): `src/index.mts` (the full build), `src/headless.mts` (cytoscape/headless: no renderer, no WebGPU code) and `src/headless-gpu.mts` (cytoscape/headless-gpu: the GPU executors, no renderer).  Each calls `createCore` in `src/factory.mts` (`@internal`, the capability seam) with the capabilities it carries, and assigns its own statics (the docs generator reads the full entry's).  Type re-exports live once, in `src/public-exports.mts`.  **A slim entry must not reach a higher tier** — `test/modules/import-graph.test.mjs` walks every import, type imports included, so a type a lower tier needs lives in that tier.
  - `src/gpu/`: the WebGPU device tier the renderer and cytoscape/headless-gpu share — the force integrator (`gpu-force.mts`), the `wgsl` tag, the WebGPU constants, and the headless force host (round 131.1 moved the first three out of `src/render/`).  The algorithm kernels (`src/algorithms/algo-gpu-*`) are reached only through `src/algorithms/gpu-registry.mts`, which an entry populates from `gpu-lanes.mts`.
  - `src/layout/`, `src/algorithms/`: built-in layouts (incl. the GPU force) and the graph algorithms.  The force family is flat siblings: `force.mts` (the layout object), `force-options`, `force-separate`, `force-run` (one run's preparation and dispatch), `force-executors` (live, worker, GPU), beside `force-sim`, `force-init`, `force-constraints`, `force-remote`, `force-worker` (round 130).
  - `src/style.mts`, `src/style-scales.mts`, `src/style-schemes.mts`: the sheet compiler and the mapper DSL.  `src/style-props.mts` is the property vocabulary — `PROP.BACKGROUND_COLOR` — the one place a property name is spelled (round 127).
  - `src/annotation-types.mts`, `src/annotations.mts`, `src/annotation-geometry.mts`, `src/annotation-pick.mts`, `src/annotation-view.mts`: the separate authored-object contract, public collection, CPU geometry/picking and transferable renderer snapshots. `src/store/annotation-table.mts` owns identities; graph groups remain nodes/edges. `src/annotation-cx.mts` bridges Desktop strings. The renderer reuses shape/arrow SDFs, its global glyph face and the image pool; `src/interact/annotation-gesture.mts` handles body drags and live anchor snapping.
  - `src/contract.mts`: the co-signed model↔renderer column/flag layout — change it first when the layout changes.  Column ids are `COL.NODE_POSITION`, never the literal, the reserved data keys are `DATA_ID`/`DATA_PARENT`/`DATA_SOURCE`/`DATA_TARGET`, and the groups are `GROUP_NODES`/`GROUP_EDGES` (`GroupName` derives from them); `test/modules/string-keys.test.mjs` rejects a literal anywhere else under `src/` (round 127).
  - `src/math.mts`, `src/types.mts`, `src/util/`: v4's own copies of the generic helpers it used to import from v3 (round 42).  `src/math.mts` is deliberately *lean* — the functions v4 calls, not v3's 1500-line geometry module.
  - The `gpu-` prefix survives only where it names the *device* half against a CPU counterpart: `gpu-context.mts`, `src/gpu/gpu-force.mts`, `src/render/gpu-tween.mts`, `src/render/gpu-timer.mts`.  (`gpu-types.mts` was **not** such a case — it holds the public option surface — and became `public-types.mts` in round 42.6.)

## Two contracts a change must not break

- **Synchronous reads reflect writes; staleness is scoped to motion, never to a frame.**  `data()` then `width()` or `bb()` in one tick must see the write, because layouts and extensions rely on it.  A frame-stale contract was considered and rejected: headless has no frame or readback, so it would need the full CPU implementation *plus* a weaker contract, and "a frame stale" is unbounded in a build-graph, query-bbs loop that never reaches a frame.  Staleness is admitted only where a value is already in frame-driven motion: the position tween lease, and `edge.bb()` inheriting it mid-tween.  A discrete write is never stale.  Callers who want GPU-exact geometry after a batch await a settle or flush.
- **Expensive GPU-computed geometry uses dual implementations, not readback.**  Where geometry is both expensive and read by `.bb()`, the model is two deterministic implementations that agree by construction, WGSL for the render path and a CPU one for reads, each run on the same inputs.  Neither reads back the other's result.  The OKLab LUT, mapper stop tables and easing curves follow the same discipline.  The cost is keeping the two bit-agreeable, and divergence shows up as a box that doesn't match the pixels; that is the real gate on whether the GPU is worth it per case.  Two consumer tiers keep it affordable: cull and fit read a cheap conservative CPU over-approximation guaranteed to contain the true box, and public `.bb()` runs the exact CPU compute lazily, memoized per element.

## `schemas/` — the shipped JSON schemas

- `schemas/`: the official JSON Schema (draft 2020-12) documents (round 79, #3487) — element, elements, stylesheet, layout options and the options envelope — shipped in the package and exported as `cytoscape/schemas/*.json`.  Hand-written, not generated: `test/modules/schemas.test.mjs` holds them to the running library (the stylesheet both ways against `PROP` and the compiler, every schema's names against `src/public-types.mts` through the TypeScript checker, paired probes where the library is strict), and `scripts/schemas.mjs` is the shared harness — the placeholder `$id` base (`SCHEMA_BASE`, finalized by round 46), the ajv loader (a devDependency; there is no runtime `validate()`) and the fixture run the status site's schemas page shows.  A round that adds a style property, a layout option or a factory option adds it to the schema, or that spec is red.

## `test/`

- `test/`: `node:test` suites (Mocha-shaped, see above). Add regression coverage here for API and logic changes; `test/modules/` holds internal-only and tooling coverage; `test/soak/` holds the round-48 robustness tier (leaks, churn, wire fuzzing, multi-instance isolation), run by `npm run test:soak` under Node `--expose-gc` or Bun's real `Bun.gc()`. `test/lib/` holds test preloads that are not themselves discovered as specs. `test/runtimes/` holds the round-98 Node/Bun bundle smoke plus the isolate and workerd checks; see `docs/agents/testing.md`.
- `playwright-tests/goldens/` holds approved reference PNGs;
  `playwright-tests/golden-current/` holds the latest tested PNG and timestamp
  for each scene, including failures. `scripts/golden-images.mjs` shares the
  comparison and capture code with the status gallery, which derives its
  neon diff images from those stored pairs.

## `documentation/` — v4 documentation source and site

- `documentation/`: Markdown prose written for v4 and API-parity audit sources, plus the plain Astro application under `documentation/site/`. The site reads authored prose and the current JSDoc API model at build time. `npm run docs:build` writes the complete static landing page, continuous reference and frozen v3 archive into gitignored root `site/` for future Cloudflare Pages hosting. It does not deploy or use gh-pages. The build leaves `v3/documentation/` unchanged; demo porting is separate work. `.npmignore` keeps both documentation tooling and generated output out of the runtime package.

## `typescript/`

- `typescript/`: TypeScript-related tests and fixtures (the compile-only consumer test).

## `scripts/` — the repo tooling

- `scripts/`: Repo tooling run by hand or by a spec — the v4 audits (`jsdoc-coverage.mjs`, `throw-coverage.mjs`, `bench-coverage.mjs`, and round 135's `golden-coverage.mjs` — which style properties no visual golden sets, counted from the records under `playwright-tests/golden-coverage/` and gated by `test/modules/golden-coverage.test.mjs`; it imports `src/`, so run it with `node --import tsx`), the Node/Bun test-tier adapter (`runtime-test-tier.mjs`, with event and JUnit normalization in `runtime-test-results.mjs`), the algorithm reference generators (`algorithm-references.py` and, since round 150, `algorithm-references.R`, run by hand in the locked pixi environment of `scripts/references/`: NetworkX, SciPy, scikit-learn, scikit-fuzzy and `markov_clustering` values for `test/algorithms-reference.test.mjs`, written to `test/fixtures/algorithm-references.json`, and igraph, `stats`, `cluster`, `e1071` and `MCL` values for `test/algorithms-reference-r.test.mjs`, written to `test/fixtures/algorithm-references-r.json`), the docs generator (`docs-generate.mjs`, round 45: `npm run docs:api`, gated by `test/docs-generate.test.mjs` against the shipped declaration), and round 46.5's status site. `oxlint src scripts` covers this directory since 46.5; it did not before.
  - `scripts/status-build.mjs` + `scripts/status/`: **`npm run status`** builds the gitignored `status/` — a deployable preview of the branch (the debug harness, the benchmark archive, the API reference, the repo documents, the golden gallery).  Split into a pure `buildPlan()` and a writing `executePlan()` so `test/modules/status-site.test.mjs` can check the intended output without copying 30 MiB of fixtures.  Serve it with `npm run status:serve` (port **3335** — 3333 is v4's harness, 3334 is v3's).
  - `scripts/docs-build.mjs`: **`npm run docs:build`** builds the plain Astro documentation application and assembles the frozen v3 archive into root `site/`. The output is static and gitignored; this is separate from the status artifact and from publishing.
  - `scripts/machine-info.mjs`: `npm run machine` — CPU/cores/clock, RAM, OS, and a GPU *inventory* with VRAM, for benchmark provenance.  Parsers are pure and exported; probes are separate and never throw.
  - `scripts/gpu-info.mjs`: `npm run gpu` — whether the harness-flagged Chromium reaches a real WebGPU adapter, with a one-line HARDWARE / SOFTWARE-ONLY / UNKNOWN verdict.  The card being present and the browser reaching it are different facts; twice a session has read SwiftShader and wrongly concluded "no GPU".  A failed probe reports UNKNOWN (exit 1), never "no GPU".
  - `scripts/benchmark-publish.mjs`: `npm run benchmark:publish` — promotes a local run into the tracked `benchmark/published/`.
  - `scripts/quiet-run.mjs`: the round-101 capture wrapper behind the `:quiet` scripts for tools with no quiet mode (rolldown, oxlint, tsc, playwright install) — green prints nothing, red replays the captured output byte-for-byte and preserves the exit code.  Its `node:test` twin is `test/quiet-reporter.mjs` (failures-only reporter; note in its header why it replays the failing *file's* output, not the failing test's) and its Playwright twin is `playwright-tests/quiet-reporter.mjs`.
  - `scripts/theme.mjs`: the design tokens and `esc`, shared by the benchmark report and the status site so the two read as one system.
  - `scripts/wgsl-minify.mjs`: the round-52 build transform behind the WGSL note in `docs/agents/rendering.md` — `minifyWgslTemplate`/`transformWgslTags` are pure and spec'd (`test/modules/wgsl-minify.test.mjs`); `wgslMinifyPlugin()` is what `rolldown.config.mjs` wires into every bundle.  Round 126 added float-literal shortening and the `glsl` tag.
  - `scripts/const-inline.mjs`: the round-126 build transform that runs before it, on the AST — `COL.X`/`PROP.X`/`TWEEN_COL.X` become their string literals (the tables no longer ship), and a module-level number interpolated into a `wgsl`/`glsl` literal is spliced into its text.  Spec'd by `test/modules/const-inline.test.mjs`, which evaluates every inlined shader module against the original.

## `.github/workflows/`

- `.github/workflows/`: CI and release workflows.  `tests.yml` runs both projects — v4's Node tier, Bun latest and the `renderer` / `renderer-webkit` projects on Linux, Windows and macOS (round 151), everything else on Linux only; the three release workflows are still v3's and are **marked as not yet adapted** (round 50 owns them) — they stay at the root only because GitHub reads workflows nowhere else.

## `v3/` — frozen (see `v3/AGENTS.md`)

- `v3/`: Cytoscape.js v3, whole and self-contained — `v3/src/`, `v3/test/`, `v3/benchmark/`, `v3/debug/`, `v3/documentation/`, `v3/playwright-tests/` (port **3334**, so a stray server cannot be mistaken for v4's on 3333), and its own build/tsconfig/package.json.


