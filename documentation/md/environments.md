# Supported environments

Choose an entry according to the environment and the work it needs to do.
The headless entry supports graph data, queries, CPU algorithms and layouts.
Rendering requires a browser page with a usable WebGPU adapter.

## Requirements and support

| Capability | Entry | Requirements |
| --- | --- | --- |
| Headless graph operations | `cytoscape/headless` | ES2022, typed arrays, `TextEncoder` with `encodeInto`, `TextDecoder` and `queueMicrotask`. |
| Worker algorithms and force simulation | Any entry | Node/Bun `worker_threads`, or a browser page with `Worker`, `Blob` and `URL.createObjectURL`. |
| GPU algorithms and force simulation | `cytoscape/headless-gpu` or `cytoscape` | `navigator.gpu` and a usable adapter. No canvas is needed for compute. |
| Interactive rendering and image export | `cytoscape` | A browser page with WebGPU and a container with a non-zero size. |

The following support levels distinguish regularly tested environments from
those with limited compatibility testing. Browser and GPU capabilities also
depend on the operating system, drivers and browser settings.

| Environment | Headless graph work | Workers | Rendering / GPU compute | Support |
| --- | --- | --- | --- | --- |
| Node 24 or later | Yes | Yes | Unavailable without `navigator.gpu`. | Tested in CI. |
| Bun 1.4.0 or later | Yes | Yes, using `worker_threads` | No WebGPU in tested Bun 1.4.0 and 1.4.3. | Tested in CI. |
| Cloudflare Workers (workerd) | Yes, using `cytoscape/headless` | No worker pool; `auto` runs on the current thread. | No. | Tested in CI. |
| Other V8 isolate environments | Expected where the required APIs are present. | No worker pool. | No. | Compatibility must be checked in the target host. |
| Chromium and WebKit pages | Yes | Yes | Available where WebGPU and an adapter are available. | Browser tests run in CI; GPU coverage depends on adapter availability. |
| Chromium and WebKit dedicated, shared and service workers | Yes | No pool; work runs on the hosting worker's thread. | Rendering unavailable; GPU compute unmeasured. | Headless behaviour tested in CI. |
| Firefox pages and workers | Tested on Firefox 151. | In pages; no pool in worker contexts. | Depends on WebGPU availability; Linux WebGPU was unavailable in testing. | Limited compatibility testing. |
| Electron | Main process supports headless operations and workers. | Yes in the main process. | Renderer process needs WebGPU; Linux may require explicit flags. | Tested on Electron 44.4.5. |
| Tauri with a Node sidecar | The sidecar follows Node requirements. | The sidecar's workers. | Depends on the system webview. | No independent Tauri test. |
| React Native / Hermes | Requires a `TextDecoder` polyfill and compatible modern Hermes. | No. | No. | Experimental; not supported. |
| QuickJS-ng and GraalJS | Requires UTF-8 codec shims; GraalJS also needs `queueMicrotask`. | No. | No. | Experimental; not supported. |
| Audio worklets | Required APIs are missing in tested engines. | No. | No. | Not supported. |

## What the rows mean in practice

A headless instance does not become rendered when it runs in a browser.
Supply a container with the full entry to display a graph. When WebGPU is
absent, construction with a container throws. When adapter acquisition
fails later, `cy.ready` rejects. Handle both failures in your application.

A graph hosted inside a worker already runs off the page's main thread.
Its algorithms can execute on that thread without creating a nested pool.
The page's `renderer: { worker: true }` option is a separate feature: it
hosts rendering through an OffscreenCanvas belonging to the page.

Edge runtimes often impose CPU limits. Ingest, algorithms and layouts all
consume that budget, even when the library itself fits in the deployment.
Measure your actual graph and operation mix against the host's current limits.

Electron applications on Linux may need to configure WebGPU before the app's
`ready` event. Testing with X11 and
`--use-angle=vulkan --enable-features=Vulkan` reached a hardware adapter;
`--enable-unsafe-webgpu` alone used a software adapter. A web page cannot set
these application flags.

## Keeping this page true

Limited compatibility results describe the tested versions, not every future
release. Check the required APIs and test your target runtime before shipping.
Deno is outside the documented support scope. There is no canvas fallback: a rendered
instance currently requires WebGPU.
