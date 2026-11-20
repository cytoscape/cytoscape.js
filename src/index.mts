import { annotationsFromCx, annotationsToCx } from './annotation-cx.mjs';
export { annotationsFromCx, annotationsToCx } from './annotation-cx.mjs';
import type { Core } from './core.mjs';
import type { DefaultEdgeData, Untyped } from './data-typing.mjs';
import { Renderer } from './render/renderer.mjs';
import { coreRenderHost } from './render/host.mjs';
import { createBrowserImageDecoder } from './render/image-decoder.mjs';
import { WorkerRenderer } from './render/worker-renderer.mjs';
import { runRenderWorker } from './render/worker-main.mjs';
import { runForceSimWorker } from './layout/force-worker.mjs';
import {
  _forceWorkerStats,
  _resetForceWorker,
} from './layout/force-remote.mjs';
import {
  _algoWorkerSource,
  _algoWorkersStats,
  _resetAlgoWorkers,
} from './algorithms/algo-workers.mjs';
import { PointerHandler } from './interact/pointer.mjs';
import { toColumnarElements } from './columnar.mjs';
import { CancelledError } from './algorithms/cancel.mjs';
import { deserializeElements, serializeElements } from './wire.mjs';
import { GpuUnfitError, registerGpu } from './algorithms/gpu-registry.mjs';
import { GPU_RUNTIME } from './algorithms/gpu-lanes.mjs';
import { headlessForceHost } from './gpu/headless-force-host.mjs';
import { createCore, NO_RENDERER_BUILD } from './factory.mjs';
import { requireHardwareGpu } from './gpu-context.mjs';
import { WebGL2Renderer } from './render/gl/renderer.mjs';
import type { CoreCaps } from './factory.mjs';
import type { CytoscapeOptions } from './public-types.mjs';

export type * from './public-exports.mjs';

/**
 * The full build's attach (lifted it out of the factory): a renderer —
 * same-thread or the worker host — and the pointer handler on a container.
 */
const attachRenderer = (
  cy: Core,
  container: HTMLElement,
  options: CytoscapeOptions,
): void => {
  const opts = { pixelRatio: options.pixelRatio, ...options.renderer };
  const backend = opts.backend ?? 'auto';
  const host = coreRenderHost(cy, () => createBrowserImageDecoder());
  const worker =
    opts.worker === true && backend !== 'webgl2'
      ? new WorkerRenderer(cy, container, opts)
      : null;
  const mountAttempt = new AbortController();
  cy._rendererMount = mountAttempt;
  const active = (): boolean => !mountAttempt.signal.aborted && !cy._destroyed;

  cy.ready = mount().then(() => {
    if (active() && !cy._readyHeld) cy._readyResolved = true;
    return cy;
  });

  async function mount(): Promise<void> {
    let chosen = backend;
    let gpuFailure: unknown;

    if (opts.worker === true) {
      // The worker negotiates in its own realm. Its WebGL2 port is a
      // separate stage; a worker request always stays in the worker.
      if (chosen === 'webgl2') {
        throw new Error('The WebGL2 renderer currently needs the main thread');
      }
      chosen = 'webgpu';
    } else if (chosen === 'auto') {
      try {
        await requireHardwareGpu();
        chosen = 'webgpu';
      } catch (error) {
        gpuFailure = error;
        chosen = 'webgl2';
      }
    }

    if (!active()) return;

    if (
      chosen === 'webgpu' &&
      worker == null &&
      globalThis.navigator?.gpu == null
    ) {
      throw new Error(
        'WebGPU is required to render but is unavailable in this browser; ' +
          'omit the container option to run headless',
      );
    }

    let renderer: Renderer | WorkerRenderer | WebGL2Renderer | null = null;
    try {
      renderer =
        chosen === 'webgl2'
          ? new WebGL2Renderer({ ...host, gpuMappers: null }, container, opts)
          : (worker ?? new Renderer(host, container, opts));
      renderer.onDeviceLost = (message: string, restored?: Promise<void>) =>
        cy._handleDeviceLost(message, restored);
      cy._renderer = renderer;
      cy._pointer = new PointerHandler(cy, renderer);
      await renderer.ready;
    } catch (error) {
      if (renderer != null && cy._renderer === renderer) {
        cy._pointer?.destroy();
        cy._pointer = null;
        renderer.destroy();
        cy._renderer = null;
        cy._gpuFit = null;
      }
      if (backend === 'auto' && chosen === 'webgl2') {
        const unavailable = new Error(
          `Neither WebGPU nor WebGL2 could render (${String(gpuFailure)}; ${String(error)})`,
        );
        throw Object.assign(unavailable, { cause: error });
      }
      throw error;
    }
  }
};

/** Everything: the renderer, the pointer, the GPU executors (T3). */
const FULL: CoreCaps = {
  attach: attachRenderer,
  gpu: true,
  // a rendered instance hosts the GPU force run itself; an unmounted
  // one hosts an explicit 'gpu' run on the compute device (131.4), as
  // headless-gpu does — T3 carries T2
  forceHost: headlessForceHost,
  noRendererMessage: NO_RENDERER_BUILD,
};

/**
 * Create a graph instance for queries, analysis, layouts and optional
 * interactive rendering. Supply `container` to display the graph, or omit it
 * for headless use. Initial elements and the requested layout are applied
 * during construction.
 *
 * Rendering uses a hardware WebGPU adapter when available and falls back
 * to WebGL2 on the main thread. Set `renderer.backend` to require one
 * backend. `cy.ready` rejects if the requested backend cannot start.
 *
 * Use `cytoscape/headless` for CPU graph work without rendering, or
 * `cytoscape/headless-gpu` for headless GPU algorithms and force layouts.
 *
 * For typed application data, call `cytoscape<NodeData, EdgeData>(options)`.
 * Those shapes check element data, queries, mapper fields and event targets.
 * Without type arguments, keys remain unrestricted and reads return `unknown`.
 * Unknown constructor options are ignored at runtime; use TypeScript's
 * `CytoscapeOptions` to catch misspelled names.
 *
 * @param options — the instance options; every field is optional, and an
 * omitted `container` is what selects headless mode
 * @returns the new core, usable synchronously — reads and writes do not wait
 * on the device, and a rendered instance additionally resolves `cy.ready`
 *
 * @example
 * const graph = cytoscape({ headless: true, elements: [{ data: { id: 'start' } }] });
 * console.log(graph.nodes().length); // 1
 * graph.destroy();
 */
export default function cytoscape<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
>(
  options: CytoscapeOptions<NoInfer<NodeData>, NoInfer<EdgeData>> = {},
): Core<NodeData, EdgeData> {
  return createCore(options, FULL);
}

// the GPU executors (131.2): the full entry carries every kernel
registerGpu(GPU_RUNTIME);

// exposed as properties (v3-style, like cytoscape.use) so the UMD global
// stays a plain callable
cytoscape.toColumnarElements = toColumnarElements;
cytoscape.serializeElements = serializeElements;
cytoscape.deserializeElements = deserializeElements;
// the cancellation class (round 128), a static for the same reason: a
// `.catch` that wants `instanceof` needs the value, and the UMD global
// has no named exports to carry it
cytoscape.CancelledError = CancelledError;
// the device-fit class (round 138): `cy.add()` past the mounted device's
// limits, and a GPU algorithm whose input does not fit, throw it
cytoscape.GpuUnfitError = GpuUnfitError;
// the worker-side entry (round 86.3): the proxy's spawn bootstrap loads
// this same bundle inside a worker and calls it.  Underscored because it
// is the machinery's own hook, not API — and assigned through a cast so
// neither the shipped declaration nor the docs generator picks it up as
// a factory static
(cytoscape as unknown as { __runRenderWorker__: unknown }).__runRenderWorker__ =
  runRenderWorker;
// the force sim worker's entry (129.3), the same way: the layout's
// spawn bootstrap loads this bundle inside a worker and calls it, so
// the CPU simulation runs off the main thread on the very same code
(
  cytoscape as unknown as { __runForceSimWorker__: unknown }
).__runForceSimWorker__ = runForceSimWorker;
(
  cytoscape as unknown as { __resetForceWorker__: unknown }
).__resetForceWorker__ = _resetForceWorker;
(
  cytoscape as unknown as { __forceWorkerStats__: unknown }
).__forceWorkerStats__ = _forceWorkerStats;

// the algorithm worker's source text (round 74.2), attached the same
// way: `test/modules/algo-worker-body.test.mjs` pulls it out of each built
// bundle and evaluates it in a bare scope, which is the one place the
// "self-contained body" claim can actually break
(
  cytoscape as unknown as { __algoWorkerSource__: unknown }
).__algoWorkerSource__ = _algoWorkerSource;
// and the pool's counters and reset (74.5): the `algorithms-workers`
// benchmark runs through the built ESM (the hot-path rule) and its rows
// assert they ran where their names say
(
  cytoscape as unknown as { __algoWorkersStats__: unknown }
).__algoWorkersStats__ = _algoWorkersStats;
(
  cytoscape as unknown as { __resetAlgoWorkers__: unknown }
).__resetAlgoWorkers__ = _resetAlgoWorkers;

cytoscape.annotationsFromCx = annotationsFromCx;
cytoscape.annotationsToCx = annotationsToCx;
