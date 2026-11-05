# Supported environments

What Cytoscape.js v4 needs, and where it has been shown to run. Tier 1 rows are
gated by CI, so they stay true by construction; the others are measurements
and can go stale between releases.

## Requirements and support

**The capability ladder** — what each tier actually needs, so an
environment is judged against requirements:

| Tier | What it is | What it needs |
| --- | --- | --- |
| **T0** headless core | store, wire, style, collections, every layout, the CPU algorithms, events, `json()` | ES2022 (classes with private fields, `async`), typed arrays, `TextEncoder` with `encodeInto`, `TextDecoder`, `queueMicrotask` — the WinterTC baseline.  `TextDecoder`/`TextEncoder` are constructed **at module evaluation** (`store/id-map.mts`, every id goes through them), so an engine without them cannot even load the bundle.  The smoke needs no timers: QuickJS-ng and GraalJS have no `setTimeout` and pass. |
| **T1** + workers | the algorithm pool (`executor: 'workers'`, and `'auto'`'s lane) and the force sim worker | Node's `worker_threads` (Node and Bun), or a browser **page** with `Worker`, `Blob` and `URL.createObjectURL` |
| **T2** + WebGPU compute | the GPU algorithm lanes and the headless force integrator (`cytoscape/headless-gpu`, or the full entry) | `navigator.gpu` and an adapter; no canvas, no DOM |
| **T3** + rendering | the renderer, pointer, image export | a browser (or browser shell) page with WebGPU |

**The support tiers.**  **Tier 1 — CI-gated**: a job fails when it
breaks.  **Tier 2 — expected to work**: measured at least once, the
WinterTC-shaped or browser-shaped environments; the smoke is re-run
against them **at release time** and that cadence is the ceiling of the promise — a Tier-2 row
can be stale between releases.  **Tier 3 — not supported**: recorded
with the failing assertion named, so the answer is a link, not a shrug;
where named shims make it run, the shims are stated, and that is still
not a support claim.

| Environment | T0 | T1 | T2 | T3 | How it is known | Tier |
| --- | --- | --- | --- | --- | --- | --- |
| **Node ≥ 24** | yes | yes (`worker_threads`) | no — no `navigator.gpu`; `'gpu'` rejects, `'auto'` stays on the CPU | no | `ci-node`: the whole Node tier from source, and the smoke over all nine bundles | **1** |
| **Bun ≥ 1.4.0** | yes | yes (`worker_threads`) | no — no `navigator.gpu` in measured 1.4.0/1.4.3 | no | `ci-bun` gates full public/module/soak/throws verification and all nine bundle smokes at the floor and latest; exact Node parity measured on 1.4.0 and 1.4.3 | **1** |
| **Cloudflare Workers** (workerd) | yes, `cytoscape/headless` | no — no `Worker`; `'auto'` runs in-thread, asserted | no | no | the isolate smoke every Node-tier run; `ci-workerd` on the real runtime | **1** |
| **Vercel Edge** and other V8-isolate edges | expected: the same WinterTC surface, no `eval`/`new Function` (the bundles contain neither) | no | no | no | not run on Vercel; the isolate smoke is its shape.  Vercel now recommends Node functions over Edge, and Next.js 16.3 drops `runtime = 'edge'` — the Node row covers that path | 2 |
| **Chromium, WebKit** — a page | yes | yes (Blob workers) | where WebGPU exists | where WebGPU exists (reach table: ) | `ci-browser`: `renderer` (Chromium, SwiftShader) and `renderer-webkit` — the renderer, GPU-algorithm, workers and load specs; GPU specs soft-skip without an adapter | **1** |
| **Chromium, WebKit** — dedicated, shared and service workers | yes | **no** — the pool and the sim worker require a `document`; `'auto'` answers on the worker's own thread | not measured | no (the worker-hosted renderer is a page's `renderer: { worker: true }`) | `contexts.spec.js` in both projects | **1** (T0) |
| **Firefox** — page and workers | yes (151, page and all three worker kinds) | yes in a page, as above in workers | where WebGPU exists (Windows 141+, Apple Silicon 145+; **not Linux**) | same | measured locally this round; **no CI project** | 2 |
| **Worklets** (Audio; Paint not measured) | **no** — module evaluation fails: Chromium 149 and Firefox 151 have no `TextDecoder` there, WebKit 26.5 no `queueMicrotask` | no | no | no | measured this round | 3 |
| **Electron** | main process: yes (it is Node) | yes, main process | renderer: as Chromium, with the app's own switches | renderer: yes where an adapter is found — on Linux the app must opt in (below) | Electron 44.4.5 (Chromium 152, Node 24.21): the smoke on all nine bundles as Node, the pool in the main process, a mounted graph that picks and exports in a renderer | 2 |
| **Tauri** + a Node sidecar | the sidecar is the Node row | the sidecar's | the webview's | the webview's: WebView2 (Chromium) on Windows, WKWebView (Safari 26+) on macOS; WebKitGTK on Linux not measured | not run — composed from its parts, no claim of its own | 2 (by parts) |
| **React Native** (Hermes) | **only with a `TextDecoder` polyfill** — bare it fails `Property 'TextDecoder' doesn't exist` at module evaluation | no `Worker` | no | no | the Hermes React Native 0.87.1 pins (built from `hermes-v250829098.0.17`) with React Native's own `queueMicrotask`/`performance` installed: 56 assertions with the polyfill.  Hermes 0.13 (the last standalone release) cannot parse the bundle (`async`, class expressions), and React Native's Babel preset no longer lowers classes | 3 |
| **QuickJS-ng**, **GraalJS** | **only with shims** — bare, both fail `TextDecoder is not defined`; with a UTF-8 codec (and `queueMicrotask` on GraalJS's plain launcher) both pass | no | no | no | `test/runtimes/engines.mjs`, run at landing (QuickJS-ng 0.17.0, GraalJS 25.4.4.1.1) | 3 |

## What the rows mean in practice

- **At the edge the budget is CPU, not bytes.** Measured on workerd (median of
  15, the no-op request subtracted): a 227-node, 245-edge graph ingests in
  1.6 ms, lays out with `flow` in 5.6 ms and `force` in 30 ms, and takes
  `pageRank` plus betweenness in 6.1 ms. A 439-node, 510-edge graph takes 1.9,
  23, 83 and 12 ms, and a whole request of ingest, force, both metrics and
  `json()` takes 92 ms against Node's 84. So a 10 ms CPU limit fits ingest,
  metrics and `json()` for a few hundred nodes, but not a force layout. Check
  the platform's current limits; they change.
- **Electron on Linux: WebGPU is the app's decision.** Out of the box (Wayland)
  the renderer finds no adapter and `cytoscape()` rejects with the named
  message. With `--use-angle=vulkan --enable-features=Vulkan`, under X11
  because Electron refuses Vulkan on Wayland, it gets the hardware adapter;
  `--enable-unsafe-webgpu` alone gets SwiftShader. An app can set these with
  `app.commandLine.appendSwitch` before `ready`. A web page cannot.
- **A model hosted in a worker gets T0 and no pool.** The page-less contexts
  run everything on their own thread. That is already off the main thread, so
  the loss is parallelism, not responsiveness.
- **React Native gets the model, not a view:** T0 with one polyfill, no workers
  and no rendering.
- **Not promised anywhere:** a canvas renderer, rendering outside a browser or
  browser shell, GPU compute in a page-less worker (unmeasured), and any Tier 2
  row between releases.

## Keeping this page true

Tier 2 and 3 rows are re-measured at release time, with
`node test/runtimes/engines.mjs --qjs=… --hermes=… --graaljs=…` for the engines.
A row changes tier by measurement. The WebGL2 renderer is
planned, not built, so today a renderer needs WebGPU.
