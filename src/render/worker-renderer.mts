import { annotationViews } from '../annotation-view.mjs';
import {
  DEFAULT_HIDE_PX,
  DEFAULT_NODE_LOD_PX,
  pickNodeTierAt,
  type NodePickTier,
} from '../cpu-pick.mjs';
import { emptyGpuStats } from '../gpu/gpu-ledger.mjs';
import { EDGE_PICK_BIT } from '../contract.mjs';
import type { ColumnId } from '../contract.mjs';
import type { ChannelWrite, GpuTweenSink } from '../animation.mjs';
import type { EasingProgram } from '../easing.mjs';
import { TWEEN_DETACHED } from './gpu-tween.mjs';
import { resolveExportView } from './renderer.mjs';
import type { ExportedImage } from './renderer.mjs';
import { buildBatch, collectTransfers } from './worker-protocol.mjs';
import type {
  BatchBuilderState,
  MainMessage,
  StoreBatch,
  WireTweenWrite,
  WireForceInputs,
  WireForceUpdate,
  WorkerMessage,
} from './worker-protocol.mjs';
import type {
  ForceHostLike,
  ForceInputs,
  ForceRuntimeLike,
} from '../layout/force-host.mjs';
import { SELF_URL } from '../util/self-url.mjs';
import { rasterVectorInPage } from './image-decoder.mjs';
import type { DecodedImage } from '../image-registry.mjs';
import { wireFonts } from './worker-fonts.mjs';
import type { Core } from '../core.mjs';
import type {
  ExportOptions,
  RendererOptions,
  RendererStats,
  ViewportCounts,
} from '../public-types.mjs';

/*
The main-thread side of the worker-hosted renderer (round 86.3): a
proxy that satisfies everything the core and the pointer layer need
from a renderer — `RendererLike`, the gesture surface (canvas, sync
node pick, async pick), device-loss forwarding — while the real
`Renderer` runs in a worker against a `RemoteModelView`.

What stays on this thread, and why:

- **The canonical store, and every synchronous read.**  `pickNodeSync`
  (the pan-vs-grab decision on pointerdown) runs here over the
  canonical columns via `pickNodeAt` — current, never mirrored-stale.
- **The canvas element.**  It stays in the DOM receiving pointer
  events; only its rendering control transfers.
- **The animation clock, and a remote tween sink** (round 144).  The manager keeps its own rAF loop and the CPU reference;
  a position tween registers once with the worker's tween runtime
  (`RemoteTweenSink` — one message carrying the slots and endpoints,
  its start on the epoch clock) and the worker's device evaluates it
  every frame, where the CPU tick used to post a position span per
  frame (8.75 MB over a one-second 20k-node layout tween).  The settle
  crosses as the one span it writes.  Paint tweens keep the CPU path
  here (the sink is position-only).
- **The force integrator runs in the worker** (129.2, closing item 51's
  first deferral): `startForce` answers a `RemoteForceRuntime` at once
  and posts the run's inputs as one cloned message; the worker's
  engine runs the integrator it already owns, posts the run's state
  when converged / idle flip, answers the one readback with the
  positions transferred, and `finishForce` releases the lease there.
  The layout drives the proxy through the same three verbs it drives
  the same-thread renderer with, and `forceActive()` mirrors the run
  so compaction defers under it as it does on the same-thread host.
  Item 51 measured the CPU fallback this replaces at 12.8 s of frozen
  main thread on ndex-x-large against the integrator's 1.7 s.
- **Export view resolution** (container CSS size + model bounds), via
  `resolveExportView`; the worker validates against the device and
  renders.
- **The canonical image registry** (round 141, closing item 51's
  images): style application acquires and releases entries here, and
  the registry journals each create and free; the batch carries the
  journal and the worker's registry replays it by id and decodes — the
  fetch and `createImageBitmap` run in the worker.  SVG sources are the
  exception: they need an `<img>`, so the worker sends the fetched blob
  back here and takes the raster (`rasterVectorInPage`) transferred.
- **Nothing about fonts but the list** (round 141): the app's
  `renderer.fonts` crosses in the init message, urls resolved against
  the document, and the worker registers each face from its bytes.

Per-batch traffic is `buildBatch`'s drain of the store's own delta —
priced by the 86.1 gate at 0.035 ms/frame for the worst case at
harness scale, buffers transferred.
*/

/** the artifact's URL, captured at evaluation (shared with the force
 * sim worker since 129.3: `src/util/self-url.mts`) */
const SELF = SELF_URL;

/**
 * Spawn the render worker from this bundle's own URL: a classic worker
 * that `importScripts` the UMD bundle, or a module worker that imports
 * the ESM one, then calls `cytoscape.__runRenderWorker__`.  One build
 * artifact serves both threads.
 *
 * @returns the worker
 * @throws when the bundle's URL could not be captured at load time
 */
const spawnRenderWorker = (): Worker => {
  if (SELF == null) {
    throw new Error(
      'renderer.worker requires the cytoscape bundle to be loaded from a ' +
        'URL (a script tag or an ES module import), so the worker can ' +
        'load the same bundle',
    );
  }

  const url = JSON.stringify(SELF.url);

  if (SELF.module) {
    // buffer messages until the async import lands, then replay
    const src =
      'const q=[];self.onmessage=(e)=>q.push(e);' +
      `import(${url}).then((m)=>{` +
      '(m.default??m).__runRenderWorker__();' +
      'for(const e of q){self.onmessage(e);}' +
      '});';

    return new Worker(
      URL.createObjectURL(new Blob([src], { type: 'text/javascript' })),
      { type: 'module' },
    );
  }

  const src =
    `importScripts(${url});` + 'self.cytoscape.__runRenderWorker__();';

  return new Worker(
    URL.createObjectURL(new Blob([src], { type: 'text/javascript' })),
  );
};

/**
 * The worker host's GPU tween sink (round 144): the animation manager
 * on this thread registers, detaches and releases batches as it does
 * with the same-thread renderer's runtime, and each verb crosses as one
 * message to the worker's runtime.  Position-only — the layout tween is
 * what item 68 priced.  The slots and endpoints are copied (the main
 * side settles from its own), a detached entry already the sentinel.
 */
class RemoteTweenSink implements GpuTweenSink {
  readonly positionOnly = true;
  private readonly send: (msg: MainMessage, transfer?: Transferable[]) => void;

  /** @param send — posts to the worker (a no-op once destroyed) */
  constructor(send: (msg: MainMessage, transfer?: Transferable[]) => void) {
    this.send = send;
  }

  /**
   * Post a batch: its writes, its start on the epoch clock, its easing.
   *
   * @param id — the batch id
   * @param writes — the animation's captured channels
   * @param start — the start on this thread's `performance.now()` clock
   * @param duration — ms
   * @param easing — the compiled easing
   */
  register(
    id: number,
    writes: readonly ChannelWrite[],
    start: number,
    duration: number,
    easing: EasingProgram,
  ): void {
    const wire: WireTweenWrite[] = [];
    const transfer: ArrayBuffer[] = [];

    for (const w of writes) {
      if (
        w.slots.length === 0 ||
        (w.kind !== 'position' && w.kind !== 'scalar' && w.kind !== 'color')
      ) {
        continue;
      }

      const slots = Uint32Array.from(w.slots);
      const data = Float32Array.from(w.data);

      if (w.off != null) {
        for (let i = 0; i < slots.length; i++) {
          if (w.off[i] !== 0) {
            slots[i] = TWEEN_DETACHED;
          }
        }
      }

      wire.push({
        column: w.column as ColumnId,
        kind: w.kind,
        slots: slots.buffer,
        data: data.buffer,
      });
      transfer.push(slots.buffer, data.buffer);
    }

    const points =
      easing.points == null ? null : Float32Array.from(easing.points).buffer;

    if (points != null) {
      transfer.push(points);
    }

    this.send(
      {
        kind: 'tweenregister',
        id,
        writes: wire,
        startEpoch: performance.timeOrigin + start,
        duration,
        easing: {
          kind: easing.kind,
          bezier:
            easing.bezier == null
              ? null
              : ([...easing.bezier] as [number, number, number, number]),
          points,
        },
      },
      transfer,
    );
  }

  /** @param id — the batch to release */
  unregister(id: number): void {
    this.send({ kind: 'tweenunregister', id });
  }

  /**
   * @param id — the batch
   * @param column — the channel's column
   * @param indices — the entries to stop writing
   */
  detach(id: number, column: string, indices: readonly number[]): void {
    this.send({ kind: 'tweendetach', id, column, indices: [...indices] });
  }
}

/**
 * A force run in the worker, as the layout drives it from this thread
 * (129.2): the verbs post messages, `converged()` / `idle()` read a
 * mirror the worker's state messages keep current, and
 * `readPositions()` is one request/reply with the positions transferred.
 */
class RemoteForceRuntime implements ForceRuntimeLike {
  /** the run's id on the wire */
  readonly id: number;
  /** the worker could not open the run: converged at once, and the
   * readback rejects */
  failed = false;
  private state = { converged: false, idle: false };
  private readonly send: (msg: MainMessage) => void;
  private pendingRead: {
    resolve: (positions: Float32Array) => void;
    reject: (err: Error) => void;
  } | null = null;

  /**
   * @param id — the run's id
   * @param send — posts to the worker (a no-op once destroyed)
   */
  constructor(id: number, send: (msg: MainMessage) => void) {
    this.id = id;
    this.send = send;
  }

  /** @returns whether the worker reported the run converged */
  converged(): boolean {
    return this.state.converged;
  }

  /** @returns whether the worker reported the run idle */
  idle(): boolean {
    return this.state.idle;
  }

  /** @param alpha — the temperature to restore */
  reheat(alpha?: number): void {
    this.update({ op: 'reheat', alpha });
  }

  /**
   * @param i — the sim index
   * @param x — model x
   * @param y — model y
   */
  setPosition(i: number, x: number, y: number): void {
    this.update({ op: 'position', i, x, y });
  }

  /**
   * @param i — the sim index
   * @param pinned — pin or release
   */
  setPinned(i: number, pinned: boolean): void {
    this.update({ op: 'pinned', i, pinned });
  }

  /**
   * The one readback: the worker maps the sim's positions and transfers
   * them here.
   *
   * @returns the final positions, sim-indexed
   * @throws rejects when the run could not start, the worker lost the
   *   run, or the proxy was destroyed under it
   */
  readPositions(): Promise<Float32Array> {
    if (this.failed) {
      return Promise.reject(
        new Error('The render worker could not start the force run'),
      );
    }

    return new Promise<Float32Array>((resolve, reject) => {
      this.pendingRead = { resolve, reject };
      this.send({ kind: 'forceread', id: this.id });
    });
  }

  /** the worker's state message */
  _onState(started: boolean, converged: boolean, idle: boolean): void {
    if (!started) {
      this.failed = true;
    }

    this.state = { converged, idle };
  }

  /** the worker's readback, or null when the run is gone */
  _onPositions(positions: ArrayBuffer | null): void {
    const pending = this.pendingRead;

    this.pendingRead = null;

    if (pending == null) {
      return;
    }

    if (positions == null) {
      pending.reject(new Error('The render worker lost the force run'));
    } else {
      pending.resolve(new Float32Array(positions));
    }
  }

  /** the proxy went away under the run */
  _onDestroy(): void {
    this.state = { converged: true, idle: true };
    this._onPositions(null);
  }

  private update(update: WireForceUpdate): void {
    this.send({ kind: 'forceupdate', id: this.id, update });
  }
}

/**
 * The worker-hosted renderer's main-thread proxy, mounted by the
 * factory under `renderer: { worker: true }`.  Implements the core's
 * `RendererLike`, the pointer layer's gesture surface and the force
 * layout's host surface (129.2).
 */
export class WorkerRenderer implements ForceHostLike {
  /** resolves when the worker's device is acquired and the first frame
   * can draw; rejects when the worker has no WebGPU or no adapter */
  ready: Promise<void>;
  /** the DOM canvas (control transferred to the worker); pointer events
   * bind here exactly as on the same-thread path */
  canvas: HTMLCanvasElement;
  /** wired by the factory: an external device loss hands recovery to
   * the core, which re-mounts (respawning a fresh worker) */
  onDeviceLost: ((message: string) => void) | null = null;

  private cy: Core;
  private container: HTMLElement;
  private opts: RendererOptions;
  private worker: Worker;
  private dpr: number;
  /** live device-pixel-ratio tracking (91.2), as the same-thread
   * renderer: true when the ctor left `pixelRatio` 'auto' */
  private autoDpr: boolean;
  /** tears down the armed matchMedia resolution listener (91.2) */
  private offDprChange: (() => void) | null = null;
  private destroyed = false;
  private offInvalidate: () => void;
  private onViewport: () => void;
  private resizeObserver: ResizeObserver | null;
  private batchScheduled = false;
  private batchState: BatchBuilderState = { parentOrderRef: null };
  private lastStats: RendererStats;
  private nextRequestId = 1;
  private pendingPicks = new Map<number, (hit: number | null) => void>();
  private pendingCounts = new Map<
    number,
    (counts: ViewportCounts | null) => void
  >();
  private pendingExports = new Map<
    number,
    {
      resolve: (image: ExportedImage) => void;
      reject: (err: Error) => void;
    }
  >();
  /** resolves when the listed fonts have all landed or failed in the
   * worker (round 141) — internal, for specs and diagnostics */
  _fontsSettled: Promise<{ loaded: number; failed: number }>;
  private fontsResolve: (r: { loaded: number; failed: number }) => void =
    () => {};
  /** the worker acknowledged its device (the `ready` message) */
  private isReady = false;
  private remoteTweens = false;
  /** the force run open in the worker (129.2), or null */
  private forceRun: RemoteForceRuntime | null = null;

  /**
   * Create the canvas, transfer its control, spawn the worker from the
   * bundle's own URL and send the full-state init transfer.  Subscribes
   * to store invalidation (batch drains), viewport events and container
   * resizes, exactly where the same-thread renderer does.
   *
   * @param cy — the core; the canonical store stays here
   * @param container — the element the canvas is appended to
   * @param opts — renderer options (`worker` itself is ignored here)
   * @throws when OffscreenCanvas or Worker is unavailable, or the
   *   bundle URL could not be captured
   * @throws TypeError when a `fonts` entry has no family or no source
   */
  constructor(
    cy: Core,
    container: HTMLElement,
    opts: RendererOptions & { pixelRatio?: number | 'auto' } = {},
  ) {
    if (
      typeof Worker === 'undefined' ||
      typeof OffscreenCanvas === 'undefined' ||
      typeof HTMLCanvasElement === 'undefined' ||
      HTMLCanvasElement.prototype.transferControlToOffscreen == null
    ) {
      throw new Error(
        'renderer.worker requires Worker and OffscreenCanvas support; ' +
          'omit the worker option to render on the main thread',
      );
    }

    this.cy = cy;
    this.container = container;
    this.opts = opts;
    this.autoDpr = opts.pixelRatio == null || opts.pixelRatio === 'auto';
    this.dpr = this.autoDpr
      ? globalThis.devicePixelRatio || 1
      : (opts.pixelRatio as number);
    this.lastStats = {
      backend: opts.backend === 'webgl2' ? 'webgl2' : 'webgpu',
      frames: 0,
      cpuFrameMs: 0,
      gpuFrameMs: 0,
      gpuFrameReadings: 0,
      renderScale: 1,
      uploadedBytes: 0,
      nodes: 0,
      edges: 0,
      glyphs: 0,
      pickLatencyMs: 0,
      pickDeferrals: 0,
      mapperUploadedBytes: 0,
      mapperDispatches: 0,
      labelShapeHits: 0,
      labelShapeMisses: 0,
      glyphAtlasTier: 1,
      gpu: emptyGpuStats(),
    };

    const doc = container.ownerDocument as Document;
    // checked before anything is created, so a bad list throws clean
    const fonts = wireFonts(opts.fonts, doc.baseURI);

    this._fontsSettled = new Promise((resolve) => {
      this.fontsResolve = resolve;
    });

    if (fonts.length === 0) {
      this.fontsResolve({ loaded: 0, failed: 0 });
    }

    // fixed-px CSS rather than `100%`, as the same-thread renderer
    // (91.1): a worker frame is always at least a message late behind a
    // layout change, and a wrongly-*sized* canvas letterboxes where a
    // `100%` canvas stretches the stale presentation to the new box
    this.canvas = doc.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.top = '0';
    this.canvas.style.left = '0';
    this.canvas.style.display = 'block';

    if (
      doc.defaultView != null &&
      doc.defaultView.getComputedStyle(container).position === 'static'
    ) {
      container.style.position = 'relative';
    }

    container.appendChild(this.canvas);

    const cssW = container.clientWidth;
    const cssH = container.clientHeight;

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;

    const width = Math.max(1, Math.round(cssW * this.dpr));
    const height = Math.max(1, Math.round(cssH * this.dpr));
    const offscreen = this.canvas.transferControlToOffscreen();

    this.worker = spawnRenderWorker();

    let readyResolve!: () => void;
    let readyReject!: (err: Error) => void;

    this.ready = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });

    this.worker.onmessage = (e: MessageEvent) => {
      this.onMessage(e.data as WorkerMessage, readyResolve, readyReject);
    };
    this.worker.onerror = (e: ErrorEvent) => {
      readyReject(new Error(`The render worker failed to start: ${e.message}`));
    };

    // the registry journals entry lifecycle for the mirror from here
    // on; the full batch below carries every live entry (round 141)
    cy._store.images.setJournal(true);

    const batch = this.makeBatch(true);

    this.post(
      {
        kind: 'init',
        canvas: offscreen,
        width,
        height,
        dpr: this.dpr,
        opts: { ...opts, fonts: undefined, pixelRatio: this.dpr },
        batch,
        fonts,
      },
      [offscreen, ...collectTransfers(batch)],
    );

    this.offInvalidate = cy._store.onInvalidate(() => this.scheduleBatch());
    // position tweens evaluate on the worker's device (round 144); the
    // manager keeps its own clock (drives: false)
    if (opts.backend === 'webgpu') this.attachTweenDriver();
    this.onViewport = () => {
      const pan = cy._viewport.pan();

      this.post({
        kind: 'viewport',
        viewport: { panX: pan.x, panY: pan.y, zoom: cy._viewport.zoom() },
      });
    };
    cy.on('viewport', this.onViewport);

    // container auto-resize (round 75.1): as on the same-thread path,
    // the observer emits the core's 'resize' when the box changed
    this.resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.observedResize())
        : null;
    this.resizeObserver?.observe(container);
    this.armDprListener();
  }

  private attachTweenDriver(): void {
    if (this.remoteTweens || this.destroyed) return;
    this.remoteTweens = true;
    this.cy._animations.attachDriver(
      new RemoteTweenSink((msg, transfer) => this.post(msg, transfer)),
      false,
    );
  }

  /**
   * The latest frame's counters, mirrored from the worker: a snapshot
   * that trails the live values by up to a frame (`gpuFrameReadings`
   * transitions are the freshness signal, as its doc instructs).
   *
   * @returns the most recent stats snapshot
   */
  stats(): RendererStats {
    return this.lastStats;
  }

  /**
   * Post the container's current device-px size — and the re-resolved
   * device-pixel ratio when it is 'auto' (91.2) — to the worker, and
   * re-fit the canvas CSS box in fixed px (91.1).
   */
  resize(): void {
    if (this.destroyed) {
      return;
    }

    if (this.autoDpr) {
      this.dpr = globalThis.devicePixelRatio || 1;
    }

    const cssW = this.container.clientWidth;
    const cssH = this.container.clientHeight;

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.post({
      kind: 'resize',
      width: Math.max(1, Math.round(cssW * this.dpr)),
      height: Math.max(1, Math.round(cssH * this.dpr)),
      dpr: this.dpr,
    });
  }

  /**
   * The container observer's callback (round 75.1): re-measure, and
   * emit the core's `'resize'` when the canvas's CSS box changed — the
   * same one-emit-per-change rule as the same-thread renderer's
   * `observedResize`.
   */
  private observedResize(): void {
    const style = this.canvas.style;
    const before = `${style.width}x${style.height}`;

    this.resize();

    if (!this.destroyed && `${style.width}x${style.height}` !== before) {
      this.cy.emit('resize');
    }
  }

  /**
   * The same matchMedia resolution watch as the same-thread renderer
   * (91.2), re-armed per change: a `devicePixelRatio` change never moves
   * `clientWidth`, so the ResizeObserver misses it.  The handler
   * re-measures through `resize()` — which re-reads the live ratio and
   * posts it with the size — and emits `resize` on the core, v3's
   * `cy.resize()` semantics.
   */
  private armDprListener(): void {
    if (!this.autoDpr || typeof matchMedia === 'undefined') {
      return;
    }

    const query = matchMedia(`(resolution: ${this.dpr}dppx)`);
    const onChange = (): void => {
      if (this.destroyed) {
        return;
      }

      this.offDprChange?.(); // drop the stale-ratio query
      this.resize();
      this.cy.emit('resize');
      this.armDprListener(); // re-arm at the new ratio
    };

    query.addEventListener('change', onChange);
    this.offDprChange = () => {
      query.removeEventListener('change', onChange);
      this.offDprChange = null;
    };
  }

  /**
   * Whether a force run is open in the worker and not yet converged
   * (129.2): the mirror of the same-thread renderer's lease, so
   * compaction defers under a run as it does there.
   *
   * @returns true while a run is open and running
   */
  forceActive(): boolean {
    return this.forceRun != null && !this.forceRun.converged();
  }

  /**
   * Start the force integrator in the worker (129.2).  Answers a
   * runtime at once — the inputs cross as one cloned message and the
   * worker's engine opens the run — or null under the same two
   * conditions the same-thread renderer answers null: the device is
   * not ready yet, or a run is already open.
   *
   * @param inputs — the compacted simulation, as `Renderer.startForce`
   * @param stepsPerFrame — iterations per presented frame
   * @param present — publish into the mirror's position column (the
   *   lease) rather than a silent scratch buffer
   * @returns the remote runtime, or null
   */
  startForce(
    inputs: ForceInputs,
    stepsPerFrame: number,
    present: boolean = true,
  ): ForceRuntimeLike | null {
    if (
      this.destroyed ||
      !this.isReady ||
      this.forceRun != null ||
      this.lastStats.backend === 'webgl2'
    ) {
      return null;
    }

    const id = this.nextRequestId++;
    const run = new RemoteForceRuntime(id, (msg) => this.post(msg));
    const ext = inputs.extents ?? null;
    const wire: WireForceInputs = {
      n: inputs.n,
      edges: inputs.edges,
      edgeLength: inputs.edgeLength,
      positions: inputs.positions,
      pinned: inputs.pinned,
      anchors: inputs.anchors,
      extents:
        ext == null
          ? null
          : {
              n: ext.x1.length,
              x1: ext.x1,
              y1: ext.y1,
              x2: ext.x2,
              y2: ext.y2,
              maxW: ext.maxW,
              maxH: ext.maxH,
            },
      slots: Int32Array.from(inputs.slots),
      params: { ...inputs.params },
      cutoff: inputs.cutoff,
      frame: { ...inputs.frame },
      infinite: inputs.infinite === true,
    };

    this.forceRun = run;
    this.post({ kind: 'forcestart', id, inputs: wire, stepsPerFrame, present });

    return run;
  }

  /** Release the run in the worker after its readback (129.2). */
  finishForce(): void {
    const run = this.forceRun;

    if (run == null) {
      return;
    }

    this.forceRun = null;
    this.post({ kind: 'forcefinish', id: run.id });
  }

  /** Ask the worker for a frame so an idle run's reheat lands (129.2). */
  wakeForce(): void {
    if (this.forceRun != null) {
      this.post({ kind: 'forcewake' });
    }
  }

  /** Ask the worker for a redraw on its next frame. */
  requestRender(): void {
    this.post({ kind: 'render' });
  }

  /**
   * Async pick at a rendered (CSS px) position: nodes answer here,
   * synchronously current, over the canonical columns; edges cross to
   * the worker's GPU pick and come back as a packed id.
   *
   * The tiers are the same-thread renderer's — **leaf > edge > parent**
   * (round 97.1) — and they have to resolve here rather than in the
   * worker, because the worker only has the mirrored view while the node
   * columns are canonical on this thread: a leaf answers outright, a
   * parent is held while the worker's edge pick runs, and only an *edge*
   * id from the worker outranks it.
   *
   * @param x — rendered (CSS px) x
   * @param y — rendered (CSS px) y
   * @param pads — hit halos in CSS px (the gesture layer's thresholds)
   * @returns the packed pick id, or null for background
   */
  async pick(
    x: number,
    y: number,
    pads?: { edgePadPx?: number; nodePadPx?: number },
  ): Promise<number | null> {
    if (this.destroyed) {
      return null;
    }

    const nodeHit = this.pickNodeTierSync(x, y, pads?.nodePadPx ?? 0);

    if (nodeHit != null && !nodeHit.isParent) {
      return nodeHit.slot + 1;
    }

    const parentSlot = nodeHit?.slot ?? null;
    const epoch = this.cy._store.compactEpoch;
    const id = this.nextRequestId++;

    const answer = await new Promise<number | null>((resolve) => {
      this.pendingPicks.set(id, resolve);
      this.post({
        kind: 'pick',
        id,
        x,
        y,
        edgePadPx: pads?.edgePadPx ?? 0,
        nodePadPx: 0, // nodes already answered above
      });
    });

    if (answer != null && (answer & EDGE_PICK_BIT) !== 0) {
      return answer;
    }

    if (parentSlot == null || this.destroyed) {
      return null;
    }

    // slots move under compaction (19.4) — the held slot survives the
    // await only while the epoch does
    if (this.cy._store.compactEpoch !== epoch) {
      return this.pickNodeTierSync(x, y, pads?.nodePadPx ?? 0)?.slot ?? null;
    }

    return parentSlot + 1;
  }

  /**
   * Synchronous CPU node pick over the canonical columns — the same
   * math as the same-thread renderer's, never mirror-stale.
   *
   * @param x — rendered (CSS px) x
   * @param y — rendered (CSS px) y
   * @param padPx — hit halo in CSS px
   * @returns the node's slot, or null
   */
  pickNodeSync(x: number, y: number, padPx: number = 0): number | null {
    return this.pickNodeTierSync(x, y, padPx)?.slot ?? null;
  }

  /** the same scan, carrying the draw tier the hit came from (97.1) */
  private pickNodeTierSync(
    x: number,
    y: number,
    padPx: number = 0,
  ): NodePickTier | null {
    if (this.destroyed) {
      return null;
    }

    const cy = this.cy;
    const viewport = cy._viewport;
    const pan = viewport.pan();

    cy._store.flushDerived();

    return pickNodeTierAt(
      cy._store,
      {
        panXPx: pan.x * this.dpr,
        panYPx: pan.y * this.dpr,
        zoomDpr: viewport.zoom() * this.dpr,
        hidePx: this.opts.hidePx ?? DEFAULT_HIDE_PX,
        nodeLodPx: this.opts.nodeLodPx ?? DEFAULT_NODE_LOD_PX,
        padPx: padPx * this.dpr,
      },
      x * this.dpr,
      y * this.dpr,
    );
  }

  /**
   * The worker engine's next frame's visible counts (round 75.6), over
   * the message channel: the engine reads them back from its own cull.
   *
   * @returns the counts, or null when the worker or its device is gone
   */
  viewportCounts(): Promise<ViewportCounts | null> {
    if (this.destroyed) {
      return Promise.resolve(null);
    }

    const id = this.nextRequestId++;

    return new Promise((resolve) => {
      this.pendingCounts.set(id, resolve);
      this.post({ kind: 'counts', id });
    });
  }

  /**
   * Export an image: the view resolves here (container CSS size, model
   * bounds, viewport), the worker validates it against the device,
   * renders and transfers the pixels back.
   *
   * @param opts — the public export options
   * @returns straight-alpha RGBA pixels
   */
  async exportImage(opts: ExportOptions = {}): Promise<ExportedImage> {
    await this.ready;

    if (this.destroyed) {
      throw new Error('Cannot export an image: the renderer is destroyed');
    }

    this.cy._store.flushDerived();

    const view = resolveExportView(
      opts,
      this.container.clientWidth,
      this.container.clientHeight,
      () => this.cy._boundsOf(),
      this.cy._viewport,
    );
    // An export is a model snapshot, including an image/annotation added in
    // this very turn. Post pending lifecycle and geometry before the request.
    if (this.cy._store.hasDirty()) {
      const batch = this.makeBatch(false);
      this.post({ kind: 'batch', batch }, collectTransfers(batch));
    }
    const id = this.nextRequestId++;

    return new Promise<ExportedImage>((resolve, reject) => {
      this.pendingExports.set(id, { resolve, reject });
      this.post({ kind: 'export', id, view });
    });
  }

  /**
   * Tear the proxy down: unsubscribe, reject pending work, tell the
   * worker to destroy its engine, terminate it, and remove the canvas.
   * Idempotent, like the renderer it stands in for.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.offDprChange?.();
    this.offInvalidate();
    this.cy._store.images.setJournal(false);
    this.cy.off('viewport', this.onViewport);
    if (this.remoteTweens) this.cy._animations.detachDriver();

    for (const resolve of this.pendingPicks.values()) {
      resolve(null);
    }

    this.pendingPicks.clear();

    for (const resolve of this.pendingCounts.values()) {
      resolve(null);
    }

    this.pendingCounts.clear();

    for (const { reject } of this.pendingExports.values()) {
      reject(
        new Error(
          'The renderer was destroyed before the image export completed',
        ),
      );
    }

    this.pendingExports.clear();

    // a force run open under the destroy (129.2): its readback rejects,
    // so the layout's run resolves through its rejection branch
    // (128.4) rather than waiting on a worker that is gone
    const run = this.forceRun;

    this.forceRun = null;
    run?._onDestroy();
    this.worker.postMessage({ kind: 'destroy' } satisfies MainMessage);
    this.worker.terminate();
    this.canvas.remove();
  }

  private post(msg: MainMessage, transfer?: Transferable[]): void {
    if (!this.destroyed) {
      this.worker.postMessage(msg, transfer ?? []);
    }
  }

  private makeBatch(full: boolean): StoreBatch {
    const cy = this.cy;
    const pan = cy._viewport.pan();

    const batch = buildBatch(
      cy._store,
      {
        ends: cy._styleEngine.arrowEnds,
        mid: cy._styleEngine.midArrowEnds,
      },
      { panX: pan.x, panY: pan.y, zoom: cy._viewport.zoom() },
      this.batchState,
      full,
    );
    batch.annotations = annotationViews(cy);
    return batch;
  }

  /**
   * Raster a vector source for the worker (round 141): it fetched the
   * SVG but has no `<img>` to draw it through.  The raster (an
   * ImageBitmap, or the sdf alpha grid) goes back transferred; a failure
   * goes back as a message, and the worker's registry warns once per url
   * as for any failed decode.
   */
  private rasterForWorker(
    id: number,
    blob: Blob,
    targetPx: number,
    sdf: boolean,
  ): void {
    rasterVectorInPage(blob, targetPx, sdf).then(
      (image: DecodedImage) => {
        const data = image.data as
          | ImageBitmap
          | { alpha: Uint8ClampedArray }
          | null;
        const transfer: Transferable[] =
          typeof ImageBitmap !== 'undefined' && data instanceof ImageBitmap
            ? [data]
            : data != null && 'alpha' in data
              ? [data.alpha.buffer as ArrayBuffer]
              : [];

        this.post({ kind: 'rasterresult', id, image, message: null }, transfer);
      },
      (err: unknown) =>
        this.post({
          kind: 'rasterresult',
          id,
          image: null,
          message: err instanceof Error ? err.message : String(err),
        }),
    );
  }

  private scheduleBatch(): void {
    // the store's invalidation callback already coalesces to one call
    // per microtask burst; drain on a microtask so a burst of mutations
    // posts one batch
    if (this.batchScheduled || this.destroyed) {
      return;
    }

    this.batchScheduled = true;

    queueMicrotask(() => {
      this.batchScheduled = false;

      if (this.destroyed || !this.cy._store.hasDirty()) {
        return;
      }

      const batch = this.makeBatch(false);

      this.post({ kind: 'batch', batch }, collectTransfers(batch));
    });
  }

  private onMessage(
    msg: WorkerMessage,
    readyResolve: () => void,
    readyReject: (err: Error) => void,
  ): void {
    switch (msg.kind) {
      case 'ready': {
        this.lastStats = { ...this.lastStats, backend: msg.backend };
        if (msg.backend === 'webgpu') this.attachTweenDriver();
        this.isReady = true;
        readyResolve();
        break;
      }

      case 'initerror': {
        readyReject(new Error(msg.message));
        break;
      }

      case 'frame': {
        this.lastStats = msg.stats;
        // round 103: through the core, which wakes `_nextFrame()` first
        this.cy._frameDrawn();
        break;
      }

      case 'countsresult': {
        const resolve = this.pendingCounts.get(msg.id);

        this.pendingCounts.delete(msg.id);
        resolve?.(msg.counts);
        break;
      }

      case 'pickresult': {
        const resolve = this.pendingPicks.get(msg.id);

        this.pendingPicks.delete(msg.id);
        resolve?.(msg.hit);
        break;
      }

      case 'exportresult': {
        const job = this.pendingExports.get(msg.id);

        this.pendingExports.delete(msg.id);

        if (job == null) {
          break;
        }

        if (msg.ok && msg.data != null) {
          job.resolve({
            data: new Uint8ClampedArray(msg.data),
            width: msg.width,
            height: msg.height,
            unavailableImages: msg.unavailableImages,
          });
        } else {
          job.reject(new Error(msg.message ?? 'The image export failed'));
        }
        break;
      }

      case 'labeldims': {
        for (const [stream, slot, w, h, layout] of msg.dims) {
          this.cy._store.setLabelDims(slot, stream, w, h, layout);
        }
        break;
      }

      case 'devicelost': {
        if (this.onDeviceLost != null) {
          this.onDeviceLost(msg.message);
        } else {
          this.cy.emit({ type: 'error' }, [
            `WebGPU device lost: ${msg.message}`,
          ]);
        }
        break;
      }

      case 'error': {
        this.cy.emit({ type: 'error' }, [msg.message]);
        break;
      }

      case 'gpuerror': {
        this.cy.emit({ type: 'gpuerror' }, [msg.info]);
        break;
      }

      case 'devicefit': {
        // round 138: the model's add paths check the worker's device
        this.cy._gpuFit = msg.fit;
        break;
      }

      case 'forcestate': {
        if (this.forceRun?.id === msg.id) {
          this.forceRun._onState(msg.started, msg.converged, msg.idle);
        }
        break;
      }

      case 'forcepositions': {
        if (this.forceRun?.id === msg.id) {
          this.forceRun._onPositions(msg.positions);
        }
        break;
      }

      case 'raster': {
        const r = msg.request;

        this.rasterForWorker(r.id, r.blob, r.targetPx, r.sdf);
        break;
      }

      case 'fonts': {
        this.fontsResolve({ loaded: msg.loaded, failed: msg.failed });
        break;
      }
    }
  }
}
