# The renderer, the shaders and the debug harness

Read this before changing the WebGPU renderer, a shader, or anything
the debug harness draws.  The recurring lesson is that a renderer defect
looks plausible — a graph with no labels still renders — so the harness and
the fixtures need their own controls.

## Pipelines compile on first use

- **A pipeline a scene may never draw is built on first use** (`src/render/lazy-pipeline.mts`).  Every created pipeline compiles when the first frame submits, drawn or not, and on SwiftShader — the adapter the visual goldens pin — that is 0.1–1 s each: the pick, casing, layer and mid-arrow variants, the per-kind cull kernels and the tween/mapper kernels were ~60% of a curved scene's first frame, in every visual test.  Deferring them took `--project=visual` from 5:09 to 3:50 on a 16-thread box.  A new variant pipeline goes behind `lazyRenderPipeline`/`lazyComputePipeline`; `test/modules/lazy-pipelines.test.mjs` pins the existing ones.

## WGSL ships minified

- **The bundles ship minified WGSL, not the shader text as written** (round 52).  Multi-line WGSL literals carry the `wgsl` template tag (`src/gpu/wgsl.mts`; identity at runtime) and `scripts/wgsl-minify.mjs` strips comments/whitespace at build time with `${...}` kept byte-for-byte opaque — so when adding a shader, tag the literal, and never put an interpolation inside a WGSL comment (a build error; spell the name in prose).  The transform runs in dev builds too, deliberately: Playwright exercises the same transform that ships.
- **Round 126 measured the next step away: no identifier renaming, no WGSL-aware minifier.**  Every candidate needs a *complete* module (miniray 0.3.1 also cannot parse `array<atomic<u32>>` and panics in its dead-code pass; wgslender 1.4.1 handled all 23 complete shaders), and expanding each shader into its complete module duplicates the fragments (`COMMON`, `SDF`, the curve and arrow code) this representation ships once: the full minified bundle grew +49,960 bytes raw / +12,752 gzipped at best.  Renaming only function locals, fragments kept shared, measured −11% raw but +10% gzipped on the corpus — descriptive names repeat, and gzip was already taking them.  What shipped instead: float literals shortened (`1.0` -> `1.`), and `scripts/const-inline.mjs` splicing an interpolated module-level number (`${SHAPE_SHIFT}u`) into the text as the runtime join would, so the minifier collapses around it.  Re-measure before re-opening.
- **GLSL takes the same transform under a `glsl` tag** (round 126, for the WebGL2 renderer of round 137): block comments do not nest, and a preprocessor line keeps its newline with every whitespace run inside it kept as one space (`#define F(x)` and `#define F (x)` differ).  glslx 0.4.5 was measured against GLSL ES 3.00 and is **not** usable as written — it rejects uniform blocks, `switch` and `uintBitsToFloat`, and renames uniforms and inputs by default — even its `internal-only` mode renames a uniform struct's members, which WebGL looks up by name (`getUniformLocation(p, 'frame.viewport')`).

## Picking resolves in three stages, cheapest first

1. **Nodes pick synchronously on the CPU.**  Positions are CPU-canonical, and a columnar scan replicating the shader's semantics (flooring, plain-disc LOD, shape inside-tests, topmost-slot-wins) answers in ~0.1 ms with no GPU work.
2. **The last GPU pick tile doubles as a cache.**  While the cursor stays inside it and neither the viewport nor any pick-affecting geometry changed, edge and background answers are instant.  Colour- and opacity-only changes keep the cache.
3. **Otherwise the GPU draws a 64×64 cursor-centred tile, edges only.**  A pick-specific Frame uniform turns the cull's viewport test into cursor-region culling, O(region) not O(scene).  The tile is read back through a ring of 3 staging buffers, latest wins.  A frame that finds the ring exhausted defers the request to the next frame with a free slot, which adds bounded latency but never a spurious `null`.  `stats().pickDeferrals` counts it.

On ndex-x-large at dpr 2: node hovers ~0 ms, cold background or edge ~7 ms, cached ~0.2 ms.

## The curve budget is priced

`CURVE_SEGS` is 32 quads per curved edge.  24 left 0.384% mismatch with v3 on a many-point round route at zoom 3; 32 takes that to 0.003% while the 25k curved scene stays under the frame budget (9.6 → 13.2 ms on an RX 580).  48 cost 25.7 ms for no measurable gain and was declined, and the dash arc-length loop is O(`CURVE_SEGS`²) per edge.  Interior counts cap at 8 controls and 11 segment points (`MAX_MULTI_CTRL`).  Edge boundaries reuse the arrow shader's approximation tier, and two-sided bands in `test/curve-geometry.test.mjs` fail the build if a deviation moves in either direction.

## `debug/` — the manual harness

The status site publishes technical documentation and runnable previews.
Summary, Record, Feature direction, Features and the feature CSV download
are no longer published. References to those retired
documents render as text; the site does not load the deleted plan record.

- `debug/`: The manual dev harness (`npm run watch` → http://localhost:3333/), rebuilt in round 43. It currently offers **twenty-five selectable networks**: checked-in exports, generated fixtures, and the curated `features` and `workflows` entries, with the earlier fixture list and provenance described below. Older drawing controls remain at `?network=v3-default`, `node-types`, `edge-types`, `edge-arrows`, and `labels`; they are useful for broad drawing checks, while Round 149's bounded scene routes pair labelled comparisons with focused controls. Use the harness for renderer, interaction and gesture changes that are hard to verify in unit tests alone.
  - **Renderer backend** defaults to Automatic. Selecting WebGPU or WebGL2 reloads the current demo with `?rendererBackend=webgpu` or `?rendererBackend=webgl2` alongside the other route parameters. After `cy.ready` resolves, the console and FPS readout report the active `cy.stats().backend`.
  - Round 149 feature scenes are routed by `?network=features&scene=<family>&view=<view>`. The catalog and family/view map live in `debug/feature-scenes.js`; pure builders live in `debug/feature-scenes-paint.js`, `feature-scenes-graph.js`, `feature-scenes-labels.js`, `feature-scenes-charts.js`, and `feature-scenes-compounds.js`. `?network=workflows&scene=<context>` selects algorithms, layouts, inspector, mutation, animation, gestures, export, or runtime panels over one deterministic fixture. The main page embeds the arrow and hull galleries as overlays and retains their standalone routes. Feature settings are URL-backed and Reset rebuilds the selected view. The runtime panel reports requested `rendererWorker` configuration and readiness; Cytoscape's public API does not report actual worker-host identity, so do not document the request as verified placement. Browser automation using mouse or synthetic touch does not stand in for physical touch/pinch acceptance. The status build copies the v3 UMD only when it already exists locally; otherwise it publishes a sentinel and explicit unavailable pane rather than installing/building v3.
  - Feature label scenes use four vendored Open Sans Latin WOFF2 faces (weights 400 and 700, normal and italic) from `@fontsource/open-sans` 5.3.0, with the package's OFL license at `debug/fonts/OPEN-SANS-OFL.txt`. The status planner copies nested font files referenced by the stylesheet into `debug/fonts/`; `test/modules/status-site.test.mjs` checks these local CSS assets are mirrored. A browser check of the published status copy should confirm the requests return successfully and `document.fonts.check()` passes before judging font-weight variants. These four faces match the new feature-scene capture setup; other weights can be synthesized by the browser and should not be described as separately vendored faces.
  - Round 114.7 gave the layout section four things a person judging a layout needs: **Preset restores the positions the graph loaded with** (a snapshot `init.js` takes synchronously after `cytoscape()` returns — the factory runs the load layout to completion first, flow included), a force-only **Live** box (`animateLive`; Animate now tweens every layout to its finished positions), a **layout-appropriate edge types** box that re-applies the sheet with the curve style the layout reads best with (taxi for flow and breadthfirst, bezier for the rings, haystack for force — the table is `debug/layout-config.js`), and a **Hover** select that emphasizes the hovered neighbourhood (`debug/hover.js`, timed in the console): **Emphasize** is round 102's `cy.emphasize()` — O(neighbourhood), on at any size, the one to hover on `ndex-x-large` — and Dim / Hide are the per-element spellings it replaced, kept for comparison and off above 100k elements.  The spiral extension example lives in `debug/spiral-layout.js`, written over the contract the way a built-in is (`nodeDimensions`, `packComponents` over its own array, `finish`), so it animates and avoids overlap.  All three files export for the module suite, which runs the spiral headless against the real library.
  - Round 125.10 made the page the layout audit's instrument: a **Live spacing** slider that rescales the current positions about their centre as it is dragged (`layoutConfig.scaledPositions` over a snapshot taken at each `layoutstop`; applied through `positions()`, not a preset run, so the layout's own stop does not re-base it), an **Airiness** readout (`debug/airiness.js` — nearest-box and edge gaps through a quadtree, shared with the quality suite; `test/modules/airiness.test.mjs` pins it against a brute-force twin), and edges coloured as their source node on the workflow, npm-deps and reactome scenes (the `source-band` derivation in `debug/fixtures.js`, which the generated networks now run through as the fetched ones do).
  - Round 125.11 put **every layout option on the page**: an **Options** panel generated from `debug/layout-options.js` for the selected layout (its own options, then the shared plumbing; the boxes' options — animate, seed, avoidOverlap, labels, pack, tidy, spacing — stay where they are and are `OWNED`; function-typed options are `EXCLUDED` with a reason), merged over the boxes' spelling on Apply with only the fields that differ from the library's default sent, and a **`cy.layout({...})` readout** of the exact call.  `test/modules/layout-options-panel.test.mjs` holds the table to the declaration: every member of every layout option interface in `src/public-types.mts` is in the table, owned or excluded, and nothing in the table is unknown to the interface.
  - Round 118.4 added the force-only **Infinite** box (`infinite: true` — the run keeps going at no cost at rest, a dragged node reflows its neighbourhood; **Stop** ends it and **Reheat** wakes it) and a **Force overlap by** select (`avoidOverlap: 'settle' | 'sim' | 'both'` — the settle's exact pass, a separation sweep every tick, or both; pinned to `sim` under Infinite, where there is no settle).  Both spellings are pure functions in `debug/layout-config.js` (`forceAnimation`, `forceOverlap`) with the module suite's specs.  **Driving the page by script under a live GPU run: `node.position()` and `renderedPosition()` read the CPU column, which is stale under the lease**, so a scripted pointer aimed by them lands on the background (a pan) rather than the node — find the node by hovering (`cy.on('mouseover')` fires from the GPU pick) or stop the run first, as 118's page drive and browser spec do.
  - Round 104 added two label knobs: **Declutter** (the core `label-declutter: cull`) and **Label priority: degree** (`fixtures.withDegree` writes each node's degree as `_degree`, mapped to `label-priority`).  The renderer-local winners are readable in the console: `cy._renderer.labelLayer.declutter` (`drawn(slot)`, `stats`).
  - Round 106 added the **Minimap** box in the View section (`?minimap=true` opens it): `debug/minimap.js` makes a following `cy.clone()` in its own container (`#minimap-cy`) with its own dots-and-hairlines sheet, every user gesture off, a refit after each sync, the main view's extent drawn as a rectangle and a tap that centres the main view — the proof that a second view is a second instance.  The clone is `window.minimap` for the console, and its syncs log their diff sizes.  The pure half (sheet, clone options, extent rectangle, tap pan) is exported for `test/modules/minimap.test.mjs`, which runs it headless against the library; the renderer project's "following clone" spec checks two live canvases on one page.
  - `debug/fixtures.js` holds the fixture conversion and the generators, split out so `test/modules/debug-harness*.test.mjs` can exercise the *same* code: `debug-harness-compile.test.mjs` asserts every fixture exists at the path the page will fetch, and that every sheet compiles against that fixture's real data. Round 149 adds `test/modules/feature-scenes.test.mjs`, `feature-workflows.mjs`, `schemas.mjs`, and `demo-coverage.mjs` for scene definitions, workflow controls, schema-valid canonical states, and the family-level coverage ledger. `playwright-tests/feature-workflows-renderer.spec.js` checks browser behavior; the visual golden suite captures canonical feature states. The 2026-08-05 review pass added three more, each pinning a defect a person had to open the page to find: the compound fixture lays out into **disjoint parent boxes** (grid places leaves in declaration order and parents derive from where their children land, so the node order and `cols` together decide readability), the event log reads layout **once per frame rather than once per event**, and `watch:sync` binds livereload on **every interface** (its `localhost` default resolves to `::1` here while `http-server -o` opens 127.0.0.1, so the client never connected).
  - **When the page does not come up, read the message on it: it names the phase.**  `debug/load-error.js` (round 65.13) writes it, and the phase — `network`, `http`, `decode`, `init` — is passed in by the caller rather than guessed, because guessing is what the previous version did: `init.js` called `loadNetwork` *inside* the fixture's promise chain, so every library error (sheet compile, `cytoscape()`, layout) was reported as a broken fixture, and for a wire-loaded network as "rebuild the site".  The generated networks build outside any promise and showed the real error, so a WebGPU failure read as *"the binary networks are broken, the built-in ones are fine"* — which is how it was reported.  A fatal message is also sticky now: `startStats` rewrites `#stats` twice a second and had been erasing the adapter error within half a second of it appearing.
  - `debug/slim-ndex.mjs` records how the 34 MB `ndex-x-large` fixture was derived from its 250 MB original, so the slim is re-runnable rather than a mystery blob.
  - **Round 105's GeneMANIA fixtures**: `node debug/genemania.mjs` runs the two canonical queries (the site's human example, and TP53) against genemania.org exactly as its search box does, pinned to the 2021 database, and converts them.  They were fetched per checkout and gitignored until 2026-10-05 (GeneMANIA publishes no licence for its data); the maintainer, a GeneMANIA coauthor, then approved committing them, so they are checked in, validated and hosted like any other real export, and the script is how they are regenerated.  `test/modules/genemania-fixture.test.mjs` pins each committed file to its query and the pinned database.  Its sheet is the web app's own, ported — the reference for the multi-edge idiom: haystack at radius 0.5, colour by network type through an `ordinal` mapper over the dictionary-encoded `group` column.
  - **The status build ships the fixtures as v4's own binary wire format** (round 46.5).  Measured over the five fetched fixtures: 102.5 MiB of JSON becomes **37.5 MiB**, and the largest goes 34.1 -> 9.5 MiB — which is what puts every one of them under Cloudflare Pages' 25 MiB per-file cap, so the deploy carries every network itself with no off-site bucket and no CORS rule.  Note what it is *not*: gzipped, binary and minified JSON are within **1%** of each other, so this is a file-at-rest win (which is what the cap measures) and a parse win, not a transfer one.  The build writes a manifest (`status-config.js`, generated into the output tree) naming each encoded fixture; `debug/init.js` prefers it and falls back to the JSON when it is absent, which is what `npm run watch` does — local development is unchanged.  The encoder runs `debug/fixtures.js`'s own `toGpuElements` and calls the **built UMD bundle** — `build/cytoscape.umd.js`, the one file `debug/index.html` loads — not `src/`, so the page decodes with exactly the code that encoded it.  It read the CJS bundle until 2026-08-11, which only looked equivalent: `npm run watch` rebuilds the UMD alone and `npm run status` builds nothing, so a tree can hold a fresh UMD beside a CJS from an earlier commit.  A spec pins the encoder's bundle against the page's script tag.

## Something has to open the page

- **A per-frame GPU readback that only ever returns zero looks exactly like a converged sim.**  The force runtime's convergence poll (round 18.3) mapped a staging buffer at frame start and the frame's encode skipped the copy while the buffer was mapped — so the copy was skipped on *every* frame, every readback was the staging buffer's initial zero, three zeros counted as settled, and every GPU force run with the default threshold stopped after nine iterations for the whole life of the integrator until round 116.1's spec needed a converged run.  The spectral seed made the result plausible, the settle's separation hid the pile, the lease spec ran with `threshold: 0` and the executor-invariants spec's bounds were loose enough to pass a nine-iteration run.  Two rules from it: a readback path needs a spec that asserts the *value moves* (finite, non-zero, changing across polls), not only that the run ends; and when a poll and a copy share a buffer, the poll must wait for a copy to have been encoded since its last map (`dispCopied`) rather than mapping whenever it is free — call order between the renderer's frame phases is not something a runtime should assume.
- **Something has to open the page.** `debug/` now has specs, and they are worth having, but round 43 shipped with its own risk note saying they prove sheets *compile* and not that anything still looks right — and one day later a maintainer opening the page found three defects, one of which (a conservative `fit()` inflating compound graphs ~2×) was in `src/` and visible in every app with a compound graph. When a change touches the harness, the renderer or bounds, drive the page: `npm run watch`, or a scripted browser that loads `debug/index.html`, screenshots it, and compares against `v3/debug/`'s equivalent.

## The adapter you got is not the GPU the box has

- **Run `npm run gpu` before writing "this environment has no GPU" or
  deferring hardware work.**  It launches Chromium with the harness's own
  WebGPU/Vulkan flags and prints a HARDWARE / SOFTWARE-ONLY / UNKNOWN
  verdict.  Twice a session has read a SwiftShader adapter label in an
  ad-hoc scripted browser and concluded the box had no GPU — on a machine
  with a discrete RX 580 — because its launch flags fell back to software
  (round 93.2 was the second time).  Two facts the script keeps separate:
  the *card being present* (lspci inventory) and the *browser reaching it*
  (adapter identity); only the second licenses a GPU benchmark number or a
  deferral.  Two footguns it encodes: `navigator.gpu` is unavailable on
  `about:blank` (the probe serves a loopback http page), and a failed probe
  reports UNKNOWN (exit 1) rather than "no GPU", so a broken environment
  cannot manufacture the very conclusion the script exists to prevent.
  Goldens stay pinned to SwiftShader regardless — the verdict governs
  benchmarks and hardware-only work, not the visual suite.

## A worker canvas remembers the first face it found

- **In Chromium, a font description resolved before its face registered stays on the fallback in that worker — on every canvas, for good.**  Round 141 measured it: set `ctx.font = '32px "F", sans-serif'` in a worker before `F` is in `self.fonts`, register `F` (from bytes or a url), and every later `ctx.font` of the same *description* — fresh canvases, whitespace variants, after `fonts.ready` — still measures the fallback; a different size, weight or family list re-resolves.  WebKit re-resolves.  The 2026-09-18 spike read this as "url faces never reach OffscreenCanvas": its url face was measured while still in flight.  Two rules from it: a worker font probe must never measure the family before registering it (use a *different* family for the control), and anything that re-rasters after a late face must change the description — the glyph atlas's font epoch appends an inert, never-registered family (`GlyphAtlas.reraster(true)`).  `playwright-tests/worker-renderer.spec.js`'s mechanics test pins both engines' behaviour with no adapter needed, so it runs on WebKit here too.

## A columnar payload can lose a whole column silently

- **A columnar payload can lose a whole column silently, and the page still looks plausible.**  Round 46.5 re-encoded the harness fixtures into the binary wire format, and the first reader treated a *dictionary* column (`{ dict, indices }`, 1-based, 0 = absent) as a plain array — so every string column in every fixture came back `undefined`.  The graph still rendered: right node count, right edges, right positions, no labels and no categorical colours.  Nothing throws on that.  When a format has more than one column encoding, the spec has to assert **each column still carries values after the round trip**, not that the payload parsed; the control (read the dict as an array) must fail on every fixture.


## Authored annotation tiers

`src/render/annotation-pipeline.mts` draws the small CPU-owned population directly:
background follows the opaque-node depth prepass and precedes graph bodies;
foreground follows labels. Keep insertion order within each tier. Shape SDFs,
the existing global glyph face and the shared image registry/arrays stay common
with the graph. CPU snapshots and a pure frustum predicate are the worker and
future WebGL2 seam; no annotation draw depends on compute-only state.

The feature gallery's annotations family has five bounded goldens. Run
`ANNOTATION_CONTROL=disable` against their visual tests to demonstrate every
scene detects absent draws; `ANNOTATION_CONTROL=flip` on the background scene
must detect the reversed tier. Mouse/touch body and live-attachment behavior is
in `playwright-tests/annotations-renderer.spec.js`, including the worker path.
Interactive handle editors and SVG export remain separate work.

## WebGL2 selection and data textures

The main thread defaults to `backend: 'auto'`. It tries a non-fallback
WebGPU adapter and a working device, then WebGL2. Explicit backends stay
pinned. The worker tries the same backends in its own realm. Goldens and
existing WebGPU-only fixtures explicitly request WebGPU, including on
SwiftShader. The WebGPU tween programs stay cold until used.

WebGL2 clears the canvas and rebuilds its textures from the
canonical store when the same browser context is restored. Use
`TextureMirror` for model columns and blobs, and `RecordTextures` for glyph,
label-gate and image-table uploads. The width is the highest power of two
within the smaller of 4096 and `MAX_TEXTURE_SIZE`. Most columns use one texel
per slot; an eight-word column uses two. `edge.width` and the chart blob
keep their mixed lanes as unsigned words. The current glyph format packs 18
words, so each glyph touches five texels in its dense RGBA texture.

Set `WEBGL2_MATRIX=1` to enable the focused projects `webgl2-chromium`,
`webgl2-firefox` and `webgl2-webkit`. They report the adapter and context
actually reached. Firefox can need a working host display even in headless
mode. Set `WEBGL2_SCENES=1` to replay the existing golden and v3-parity
fixtures through both v4 backends. Chromium runs this comparison in CI and
requires both contexts. Replay uses the live viewport. The harness draws
once, waits for pending vector and glyph raster promotions, then captures
a fresh frame so both backends compare at the settled raster tier.
Firefox CI runs the native WebGL2 checks alongside the dedicated, shared
and service-worker model tests using Mesa software GL under Xvfb. Each
WebGL2 project runs the ten recorded graph gestures. The existing parity
project keeps the WebGPU page and worker replays.
[Playwright documents the dependency installation and Xvfb launch](https://playwright.dev/docs/ci).

The live comparison uses a pixelmatch threshold of 0.05 and a maximum
mismatch ratio of 0.001. Pixelmatch discounts detected antialias pixels.
No fixture supplies a different threshold or masks parts of the image.
The 256×192 calibration counts zero differences for a 1/8-pixel edge shift
and 256 when an enlarged marker is absent on Chromium. WebGPU's self-diff
also requires all decoded RGBA bytes to match. The existing PNG golden
comparison remains exact.

`WEBGL2_CONTROL=skip-span` makes the dirty-span readback spec fail. A missing
WebGL2 context fails the browser gate. Tests that require both backends
report where WebGPU is absent. Chrome exposes experimental Linux WebGPU
behind flags, Safari ships WebGPU starting in version 26, and Firefox's WebGPU
release support depends on the platform. See [Chrome's troubleshooting
guide](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips),
[WebKit's Safari 26 notes](https://webkit.org/blog/17640/webkit-features-for-safari-26-2/),
and [Mozilla's feature status](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Experimental_features).

The style audit found four paintable properties without a non-default
golden setting. Focused fixtures compare the default and changed states
on both backends. They cover node and edge text transforms, edge text
justification and the minimum edge font size. The changed state moved
4,274, 3,330, 1,163 and 2,555 pixels in Chromium, respectively. Each
state compared at zero differing pixels across the backends.

### WebGL2 node passes

The GLSL node shaders use the shared unit polygon tables and the model's
packed border, gradient, and layer records. They draw indexed quads over
the node high-water mark. The vertex shader collapses hidden and
offscreen instances. Parent bodies draw in the store's shallow-to-deep
permutation, passed as an instanced integer attribute and uploaded only
when its identity changes. The depth pass writes window depth 0.5 for
opaque leaf interiors, then parents, edges, ghosts, underlays, leaves,
and overlays draw in that order. Background annotations will follow the
depth prepass.

`webgl2-nodes.spec.js` checks built-in and authored polygons, all three
compound hulls, parent order, strokes, gradient stops, ghosts, layers,
and depth using a fragment drawn behind the prepass. Run the underlay
case with `WEBGL2_NODE_CONTROL=skip-underlay` to prove it detects a missed
pass. The live comparison also covers the node-only golden and v3 parity
fixtures. The line-gradient fixture keeps its edge inside the replay
viewport.

On the Chromium hardware pair, all 22 enabled node and gesture-chrome
fixtures met the unchanged bound. The largest mismatch was 12 pixels
(0.0100%). Omitting the underlay moved 2,800 pixels (1.0167%) in the
focused decorations fixture.

The standalone WebGL2 checks read the default framebuffer inside
`render` on browsers without WebGPU. The headless WebKit screenshot
occasionally returned a blank surface. The framebuffer checks passed
eight repetitions of all five scenarios. Chromium's paired comparisons
continue to capture the displayed canvas.

### WebGL2 straight edges and arrows

Straight, haystack and straight-triangle edges draw from the shared store
columns using indexed, instanced quads. The vertex shader resolves the
node boundary and arrow trim, culls against the viewport and applies the
shared width floor and decimation rule. The fragment shader shades dash
caps and line gradients. The paired casing draw preserves the order of
each casing and its line, including where they cross other edges.

The end and midpoint heads use the same arrow point tables and packed
shape and width fields as WebGPU. The node outer geometry mirror uses
integer texels so the embedded polygon reference retains all its bits.
The straight vertex stage reads the endpoint visibility columns directly
and fits within WebGL2's 16 vertex texture units. Layers are drawn on
either side of the stroke and arrow passes, with the matching gap or
draw-trim span.

`webgl2-straight.spec.js` checks the shape tables, casing order, gradients,
dash caps, triangles and haystacks in the framebuffer. On Chromium the two
arrow scenes matched at every pixel within the shared per-pixel threshold,
and the stroke scene differed at 16 pixels (0.0052%). The existing inventory
now has 55 drawing checks within the common bound.
Running the midpoint scene with `WEBGL2_STRAIGHT_CONTROL=skip-mid` moved
14,698 pixels (4.8033%). Firefox and WebKit run the framebuffer assertions.

### Curved line and casing compositing

The curved stroke stream uses a separate depth rank for each casing and
line when it contains translucent paint. Overlapping quads of one stroke
share a rank and blend once. Zero-alpha fragments leave the pixel
available for later parts of the same stroke. The paired draw still
composites in slot order. Opaque-only streams use the original paint
path. The decision follows dirty paint and visibility records, with a
conservative depth path for paint columns owned by GPU mappers or tweens.

The depth band fits four million stroke instances before wrapping. A
paired draw can spend two instances per edge. At a fold, the first
covered fragment supplies the antialiased edge coverage. The depth-band
spec checks the separation from underlays, arrows, overlays, and opaque
node interiors.

The curved-line and casing regression changes authored opacity at runtime
and restores the original opaque image. Before the correction the two
folds darkened 1,863 and 1,560 pixels, respectively. Afterward neither
region had a pixel darker than one blend. The pinned WebGPU visual and
v3 parity inventories passed without updating their PNGs.

On the AMD GCN-4 adapter with Chromium at 1280×800, DPR 2 and render
scale 1, the translucent `gen-25k-curved` benchmark's fit-all device p50
rose from 14.08 to 18.89 ms and its wall p99 from 16.8 to 33.5 ms. The
hover-while-panning pick p50 rose from 19.4 to 28.2 ms and p99 from
20.5 to 38.4 ms. The zoomed-in device p50 rose from 3.78 to 7.88 ms,
and the far-zoom device p50 moved from 14.90 to 14.08 ms.

### WebGL2 curves and routes

The native GLSL curve evaluators read live node geometry and the model's
route blob. The same 32-step index buffer serves quadratic bends,
compound and self loops, the bend-weighted multibezier and rounded
routes, and taxi tracks. Curve strokes keep the shared casing order and
the translucent depth path. Underlays and overlays use the seven-segment
capsule neighbourhood and distinct fringe and interior depth ranks.
Curved arrows resolve the draw trim at their ends and the accessor gap at
their midpoint, with the same arrow SDFs as the straight stream.

`webgl2-curves.spec.js` checks curve and route ink, head roles, layers,
folded line and casing opacity, and compositing at a crossing. Chromium
paired the two scenes at 0 and 48 pixels. Firefox and WebKit passed both
framebuffer tests. `WEBGL2_CURVE_CONTROL=skip-curves` moved 35,197 pixels
(7.3327%) in the route scene. All 177 live inventory checks passed, with
81 drawing comparisons inside the shared bound.

### WebGL2 labels

Both renderers share the font watch, canvas raster and distance transform,
glyph run storage, wrapping, zoom promotion and label declutter pass. The
GL storage targets upload the atlas to `R8` and the four label streams to
integer data textures. Each 18-word glyph occupies parts of five texels.
Node, midpoint, source and target labels resolve their live anchors in
GLSL and draw all outlines under the fill streams.

On the Chromium adapter, both APIs sampled the same atlas bytes. Their
derivative groups used opposite window origins, which changed the
coverage at small glyph edges. The GLSL shader uses the sample at the
top-left of each 2×2 pixel group and its horizontal and vertical
neighbours to compute the same coverage at even and odd viewport sizes.

The three focused fixture checks passed on Chromium, Firefox and WebKit.
The two live Chromium pairs differed at zero pixels. Skipping the glyph
outline phase moved 1,957 pixels (0.6923%).

### WebGL2 images and charts

The registry, vector demand meter and image table packing serve both
backends. WebGL2 uploads RGBA to three native texture arrays and icon
distances to `R8`. It builds a mip chain for each RGBA layer and copies
the previous layers and mips when an array grows. Reused layers clear
pixels outside the incoming raster. A restored context re-uploads the
decoded entries still held by the registry.

Images and charts share the node surface quad and shape clip, drawing
parent surfaces and leaf surfaces in their existing tiers. GLSL uses
`textureGrad` for mapped and repeated images. Charts read the existing
integer records for pies, stripes, signed bars and heat regions.

The live browser pairs wait for pending SVG raster promotion on both
backends. Both Chromium fixtures differed at zero pixels. Omitting image
or chart drawing moved 25,596 or 17,592 pixels respectively. All three
engines passed the drawing, growth, zoom promotion and recovery checks.
The existing Chromium inventory now has 158 live pairs within the
common bound, including the compound miniature.

### WebGL2 interaction and remaining scene passes

Both backends use the same annotation instance records, caption layout,
and viewport cull. WebGL2 draws background annotations under the node
depth, and foreground annotations after the four graph label streams.
Its emphasis pass filters the existing flag in each vertex shader. A
fullscreen blend dims the lower tier before a fresh depth pass for the
raised tier. The backends share the scale controller. Below native scale,
WebGL2 renders into a smaller framebuffer and resamples it with the same
nine-tap Catmull-Rom filter. GPU timing samples are optional and are
discarded when the extension reports a disjoint clock.

Node picking remains synchronous. The edge lane draws lines and arrows
into a 64 by 64 `R32UI` tile with distance-ranked depth and a three-buffer
asynchronous readback ring. Pan, resize and model changes invalidate the
cached tile. The CPU scans the same cull inputs for `viewportCounts()`.

The 168 existing live visual pairs are now enabled in Chromium. The
annotation image pair differs by 136 pixels (0.0283%). The live pairs
wait for SVG and glyph-atlas promotion on both backends. This removed a
275-pixel SwiftShader close-up difference from comparing different
atlas tiers. Chromium's shared
gesture replay matched hit IDs and parts, joint drag, solo detachment,
the snapped attachment and final pixels. The nine original bundle hit
and stability checks passed in Chromium, Firefox and WebKit. A
last-draw-wins control failed the source-end bezier probe on 60 points.
Omitting the emphasis veil changed 9,239 pixels (3.2809%).

### WebGL2 export and worker runtime

The PNG and JPEG APIs use the existing export view and encoder. WebGL2
draws that view in framebuffer tiles, capped at 2,048 pixels per edge to
bound scratch storage. The pack pass flips each tile and converts
premultiplied colors to straight alpha. Tile rows go into one PBO at their
final offsets. A fence gates the readback. The figure's label declutter
gate is restored after the draw commands are queued.

The worker selects its backend in its own realm and reports the context
that reached readiness. WebGL2 draws directly to the transferred
OffscreenCanvas. Main-thread worker input, annotation state, viewport
updates, fonts and images use the same message protocol as WebGPU. The
measured Chromium and Firefox worker contexts passed the annotation and
export fixtures. Playwright WebKit 26.5 on Linux created WebGL2 on the
main thread and returned null for WebGL2 on a transferred worker canvas.
The browser fixtures check that a worker request reports that failure.

WebGL2 reports the texture layout's actual texel limit to the model.
Buffer offsets and instance counts use their signed API bounds. The
allocation ledger assigns native buffers, textures and depth storage to
the existing resource labels. GL allocation checks report their failure
through `gpuerror`. Optional scene resources degrade by the existing
family names. The same churn, leak control and five-loss recovery probes
check all three graphics engines. The soak prewarms the larger glyph
atlas and pins render scale before reading its allocation baseline. The
leak control still requires the exact leaked bytes and allocation count.

A full export matched WebGPU across forced 64-pixel framebuffer tiles in
Chromium. Worker and main-thread exports matched byte for byte in
Chromium and Firefox.

### Measured WebGPU and WebGL2 costs

The November 20, 2026 run used the same physical Radeon RX 580 on Linux
and Chromium 149.0.7827.55 for both backends. WebGPU reported AMD GCN4
with a non-fallback device. WebGL2 reported ANGLE with RADV Vulkan
1.4.328 and returned valid disjoint-timer-query samples. The published
`ndex-xlarge` (19.6k nodes, 465k edges), `gen-25k-wrap-outline` (25k
nodes, 50k edges) and annotation gesture ran in three serial pairs, with
the backend order reversed in the middle pair. Every run used 1280×800
at DPR 2 and fixed render scale 1. The table gives the median of the three
run percentiles, except for the single additional translucent
`gen-25k-curved` pair.

Pan rows used 700 ms of warmup and at least two seconds of frames per
view. Wall time includes vsync. Device time comes from elapsed GPU
queries, and CPU time measures the renderer frame's main-thread work.
Every hover run made 80 public pick calls during pan and recorded the
latest tile readback separately. Each annotation run used five warmups
and 30 scripted detach and snap samples. Feedback timing runs through
GPU completion and a subsequent compositor opportunity. The fixture
checks the attachment states and the final painted pixel. Its missing
paint control failed the pixel probe.

Times are milliseconds p50 / p99.

| Pan workload | WebGPU wall | WebGL2 wall | WebGPU device | WebGL2 device | WebGPU CPU | WebGL2 CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ndex fit-all | 33.40 / 50.10 | 16.80 / 33.50 | 36.30 / 36.62 | 23.84 / 24.00 | 0.20 / 0.30 | 0.20 / 0.30 |
| ndex 20× | 33.30 / 50.20 | 33.50 / 50.10 | 35.09 / 35.95 | 40.00 / 40.94 | 0.20 / 0.30 | 0.10 / 0.20 |
| Wrapped, outlined labels fit-all | 16.70 / 16.90 | 16.70 / 16.90 | 4.61 / 4.62 | 8.13 / 8.14 | 0.20 / 0.30 | 0.20 / 0.30 |
| Wrapped, outlined labels 20× | 16.70 / 16.90 | 16.70 / 16.90 | 6.09 / 6.12 | 9.12 / 9.14 | 0.10 / 0.30 | 0.10 / 0.30 |
| Translucent curves fit-all | 16.70 / 33.50 | 16.70 / 33.50 | 18.89 / 18.91 | 22.46 / 22.68 | 0.20 / 0.30 | 0.10 / 0.20 |
| Translucent curves 20× | 16.70 / 16.90 | 16.70 / 16.90 | 7.89 / 7.95 | 15.11 / 15.16 | 0.20 / 0.30 | 0.10 / 0.20 |

| Interaction | WebGPU | WebGL2 |
| --- | ---: | ---: |
| ndex hover | 0.40 / 72.30 | 0.30 / 50.20 |
| Wrapped, outlined graph hover | 17.30 / 17.60 | 33.40 / 33.50 |
| Translucent curves hover | 29.40 / 38.40 | 50.00 / 66.60 |
| Annotation detach | 33.20 / 33.30 | 33.20 / 33.30 |
| Annotation snap | 49.80 / 49.90 | 49.80 / 49.90 |

Wrapped-graph hover runs used labels hidden, matching the existing
hover scenario. The median of the latest tile timings was 41.8 ms for
WebGPU and 49.5 ms for WebGL2 on ndex, and 16.8 ms and 32.5 ms on the
wrapped graph. There were zero ring deferrals. Use
`npm run benchmark:renderer -- --backend webgl2 --alpha` and the
corresponding `--backend webgpu` command to repeat the named workloads.
Maintainer approval of workload-specific performance budgets is pending.

On the RX 580, the 244-case Chromium project took 70.43 seconds with
three workers. The 244-case SwiftShader shakedown took 538 seconds.
Two close-up label pairs reached different lazy atlas tiers in the
shakedown and both compared at zero pixels after the harness settled
glyph raster promotion. The expanded 258-case SwiftShader run took
804 seconds with other tests sharing the host. All 257 completed
assertions passed. The image layers pair timed out at 30 seconds in
that run. After raising the paired project's timeout to 60 seconds,
the pair finished in 8.9 seconds with one worker and zero differing
pixels. Across the run and retry, all 168 live scene pairs passed.
The largest mismatch was 0.0579% on hardware and 0.0562% on SwiftShader,
both on the edge paint gallery, against the fixed 0.1% bound.
Times cover Playwright on this machine. The CI job also installs the
browser and builds the project and v3 bundles.

On the same local Linux host, Firefox 151.0 under Xvfb and Mesa
llvmpipe ran 84 cases with two workers in 120.97 seconds. All 82
applicable tests passed, including page and worker WebGL2, the recorded
gestures and the three browser worker model contexts. The two skipped
comparisons require WebGPU, which this build did not expose. The GitHub
Actions job uses Ubuntu 24.04 and installs its display dependencies.
