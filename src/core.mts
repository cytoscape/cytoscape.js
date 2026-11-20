import { annotationHitAt } from './annotation-pick.mjs';
import {
  AnnotationCollection,
  annotationHandle,
  detachAnnotationTarget,
  loadAnnotations,
} from './annotations.mjs';
import type {
  AnnotationDefinition,
  AnnotationQuery,
} from './annotation-types.mjs';
import type { AnnotationPredicate } from './annotations.mjs';
import {
  annotationStyle,
  validateAttachments,
} from './annotation-geometry.mjs';
import { GraphStore } from './store/graph-store.mjs';
import type { DefaultEdgeData, Untyped } from './data-typing.mjs';
import { Collection } from './collection.mjs';
import { refreshReparentedGeometry } from './collection/hierarchy.mjs';
import { hasListeners, makeCoreEmitter } from './events.mjs';
import type { ElePredicate, Qualifier } from './events.mjs';
import { Event } from './event.mjs';
import type { Query } from './matcher.mjs';
import type { DeviceFit } from './device-fit.mjs';
import { Viewport, type ZoomOptions, type Extent } from './viewport.mjs';
import { StyleEngine } from './style.mjs';
import { Animation, AnimationManager } from './animation.mjs';
import type { AnimateOptions, AnimationHandle } from './animation.mjs';
import type { CustomLayout } from './layout/contract.mjs';
import type { GridLayout } from './layout/grid.mjs';
import type { PresetLayout } from './layout/preset.mjs';
import type { CircleLayout } from './layout/circle.mjs';
import type { ConcentricLayout } from './layout/concentric.mjs';
import type { BreadthFirstLayout } from './layout/breadthfirst.mjs';
import type { RandomLayout } from './layout/random.mjs';
import type { RadialLayout } from './layout/radial.mjs';
import type { PackLayout } from './layout/pack-layout.mjs';

export type Layout =
  | CustomLayout
  | GridLayout
  | PresetLayout
  | CircleLayout
  | ConcentricLayout
  | BreadthFirstLayout
  | RandomLayout
  | RadialLayout
  | PackLayout;
import type { LayoutRun } from './layout/run-state.mjs';
import type { AlgoRun } from './algorithms/cancel.mjs';
import type { Emitter } from './emitter.mjs';
import type { EventHandler } from './emitter.mjs';
import type { EventProps } from './event.mjs';
import { GROUP_EDGES, GROUP_NODES } from './contract.mjs';
import type { GroupName, Ref } from './contract.mjs';
import type {
  BoxSelectionMode,
  CursorMap,
  CytoscapeOptions,
  ElementDefinition,
  ElementsInput,
  ExportOptions,
  ExportResult,
  SvgExportOptions,
  LayoutOptions,
  Stylesheet,
  Legend,
  Position,
  RendererStats,
  ViewportCounts,
  WheelBehavior,
} from './public-types.mjs';
import type { EleFilterFn, FilterLike } from './collection.mjs';
import * as batchingImpl from './core/batching.mjs';
import * as elementsImpl from './core/elements.mjs';
import * as queryImpl from './core/query.mjs';
import * as eventsImpl from './core/events.mjs';
import * as viewportImpl from './core/viewport.mjs';
import * as exportImpl from './core/export.mjs';
import { exportSvg } from './svg-export.mjs';
import * as graphDataImpl from './core/graph-data.mjs';
import * as serializeImpl from './core/serialize.mjs';
import * as lifecycleImpl from './core/lifecycle.mjs';
import * as patchImpl from './core/patch.mjs';
import { buildLegend } from './core/legend.mjs';
import type { PatchDiff, PatchOptions } from './core/patch.mjs';
import * as cloneImpl from './core/clone.mjs';
import type { CloneOptions } from './core/clone.mjs';
import * as loadImpl from './core/load.mjs';
import * as emphasisImpl from './core/emphasis.mjs';
import * as hierarchyImpl from './collection/hierarchy.mjs';
import type { LoadOptions, LoadRun, LoadState } from './core/load.mjs';
import type { CoreCaps } from './factory.mjs';

/** What the core needs from the renderer (wired by the factory), plus the
 * documented public surface reachable via `cy.renderer()` (e.g. `stats()`). */
export interface RendererLike {
  destroy(): void;
  /**
   * resolves with the packed pick id under the point (a slot + 1, with the
   * edge namespace bit for edges), or null for background — decoded and
   * re-validated by {@link Core._decodePick}
   */
  pick(x: number, y: number): Promise<number | null>;
  /**
   * the synchronous CPU node pick at a rendered point: the node's slot, or
   * null — what the pointer's pan-vs-grab uses, public as {@link Core.nodeAt}
   */
  pickNodeSync(x: number, y: number, padPx?: number): number | null;
  /**
   * the next drawn frame's visible counts, read back from the cull — public
   * as {@link Core.viewportCounts}
   */
  viewportCounts(): Promise<ViewportCounts | null>;
  requestRender(): void;
  resize(): void;
  stats(): RendererStats;
  /** true while a GPU force-layout run owns the position column (18.3) */
  forceActive(): boolean;
  exportImage(options: ExportOptions): Promise<{
    data: Uint8ClampedArray<ArrayBuffer>;
    width: number;
    height: number;
    unavailableImages?: string[];
  }>;
}

export interface LayoutLike {
  run(): LayoutLike;
}

const DEFAULT_HEADLESS_WIDTH = 800;
const DEFAULT_HEADLESS_HEIGHT = 600;

/** dead slots below this never auto-compact (small graphs don't churn) */
export const COMPACT_FLOOR = 1024;

/**
 * The hosting window, resolved once at module load — its existence cannot
 * change at runtime, and `cy.window()` is called often enough in extensions
 * that the per-call typeof test showed.
 */
const GLOBAL_WINDOW: (Window & typeof globalThis) | null =
  typeof window !== 'undefined' ? window : null;

/** The memoized unfiltered collections and the structure epoch they belong to. */
export interface AllCache {
  epoch: number;
  all: Collection | null;
  nodes: Collection | null;
  edges: Collection | null;
}

/** Style work deferred by an open batch (flushed once at the outermost endBatch). */
export interface BatchPending {
  /** the sheet changed during the batch: one diffed apply at the outermost endBatch  */
  sheet: boolean;
  /** freshly-added elements awaiting their first style apply */
  style: Ref[];
  /** elements whose data()-mapped style channels need re-deriving */
  mapped: Ref[];
  /** the data keys those writes touched (refresh gates per group on them) */
  mappedKeys: Set<string>;
}

/**
 * The Core facade: the familiar synchronous core API over the columnar
 * store (#3486): viewport, events, graph manipulation, compounds, style/mappers/
 * transitions, layouts, animation, algorithms, image export,
 * mount/unmount.
 */
export class Core<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  _store: GraphStore;
  _emitter: Emitter<Core, Qualifier>;
  _styleEngine: StyleEngine;
  _renderer: RendererLike | null;
  /** the pointer handler paired with the renderer (torn down on unmount) */
  _pointer: { destroy(): void; applyCursor(): void } | null;
  /** wired by the factory: (re)attaches a renderer + pointer to a container */
  _attachFn: ((container: HTMLElement) => void) | null;
  /** @internal Cancel adapter acquisition when this mount is replaced. */
  _rendererMount: AbortController | null = null;
  /** what the entry that built this instance carries (round 131.3), or
   * null for a bare `new Core` — the factory seam's record
   * @internal */
  _caps: CoreCaps | null;
  /** the headless GPU force host (131.4), made on first explicit
   * `executor: 'gpu'` force run where no renderer is attached — the
   * compaction guard asks it, as it asks the renderer
   * @internal */
  _forceHost: { active(): boolean } | null;
  /** @internal */
  _recoveringDevice: boolean;
  /** the mounted renderer's device limits and widest columns (round
   * 138), reported once its device is in hand; null headless and
   * before readiness — the add paths' pre-flight reads it
   * @internal */
  _gpuFit: DeviceFit | null;
  /** the zoom/pan state object — reach it through cy's own viewport
   * surface
   * @internal */
  _viewport: Viewport;

  // -- lifecycle --

  /**
   * Resolves once the render pipeline is usable (immediately when headless) —
   * and, under an initial `cy.load()`, once its **first chunk is drawn**
   * (headless, once it is in the model). Rejects when no adapter can be had.
   *
   * @example
   * await cy.ready;
   * console.log(cy.isReady()); // true
   */
  ready: Promise<Core<NodeData, EdgeData>>;

  /** true once `ready` has resolved (immediately when headless) */
  _readyResolved: boolean;
  /** an initial `cy.load()` holds `ready` until its first chunk is
   * drawn (round 103): the renderer's own readiness must not flip
   * `_readyResolved` meanwhile
   * @internal */
  _readyHeld: boolean;
  /** the load in flight (round 103), or null
   * @internal */
  _load: LoadState | null;
  /** resolved at the next drawn frame, or at once where none will come
   * (round 103: "the first chunk drawn")
   * @internal */
  _frameWaiters: (() => void)[];

  /** interned singleton handles, dense by slot (slots are dense, so an array beats a Map) */
  _pool: {
    nodes: (Collection | undefined)[];
    edges: (Collection | undefined)[];
  };
  /** @internal */
  _container: HTMLElement | null;
  /** the options it was built with (a clone's: the merged ones, no buffer)
   * @internal */
  _options: CytoscapeOptions;
  private _headlessWidth: number;
  private _headlessHeight: number;
  /** @internal */
  _destroyed: boolean;
  /** @internal */
  _idCounter: number;
  private _scratch: Record<string, unknown>;
  /** @internal */
  _graphData: Record<string, unknown>;
  /** @internal */
  _autolock: boolean;
  /** @internal */
  _autoungrabify: boolean;
  /** @internal */
  _autounselectify: boolean;
  /** @internal */
  _panningEnabled: boolean;
  /** @internal */
  _userPanningEnabled: boolean;
  /** @internal */
  _zoomingEnabled: boolean;
  /** @internal */
  _userZoomingEnabled: boolean;
  /** @internal */
  _boxSelectionEnabled: boolean;
  /** box selection considers label boxes too (16.5; default off — v3).
   * Narrows a 'contain' selection, widens an 'overlap' one (39.1).
   * @internal */
  _boxSelectionIncludesLabels: boolean;
  /** @internal */
  _boxSelectionMode: BoxSelectionMode;
  /** round 89: whether — and how — the canvas writes gesture cursors */
  private _pointerCursors: boolean | Partial<CursorMap>;
  /** @internal */
  _selectionType: 'single' | 'additive';
  private _multiClickDebounceTime: number;
  /** round 20.1: the interaction option quartet (v3 defaults) */
  private _wheelSensitivity: number;
  private _wheelSensitivityWarned: boolean;
  private _wheelBehavior: WheelBehavior;
  private _desktopTapThreshold: number;
  private _touchTapThreshold: number;
  private _tapholdDuration: number;
  /** @internal */
  _batchDepth: number;
  /** @internal */
  _batchPending: BatchPending | null;
  /** Cached serialized legend snapshot; rebuilt only after style-affecting commits. @internal */
  _legendJSON: string | null;
  /** round 34.2: the memoized unfiltered collections, keyed by store structure epoch @internal */
  _allCache: AllCache | null = null;
  /** round 62.6: the whole-graph memo flattened to one field, so the
   * `elements()` hit is a single load — nulled by
   * the same push-invalidation as `_allCache`
   * @internal */
  _allEles: Collection | null = null;
  _animations: AnimationManager;
  /**
   * The runs in flight on this instance (round 128): every pending
   * async algorithm handle and every running layout registers here and
   * leaves on settle, so `destroy()` can cancel whatever is still
   * running before the renderer goes.
   */
  _inflight: Set<{ cancel(): unknown }>;
  /** the follow links (round 106) this instance is either end of —
   * `destroy()` stops them
   * @internal */
  _follows: Set<{ stop(): void }>;
  /** the open layout run per layout object (round 128), for `cancel()` */
  _layoutRuns: Map<object, LayoutRun>;
  /** the emphasized set's refs while an emphasis is set, null while none
   * is (round 102) — what `unemphasize()` clears, O(set)
   * @internal */
  _emphasis: Ref[] | null;

  /**
   * Build a core over a fresh columnar store. Prefer the `cytoscape(
   * options)` factory: it is the documented entry point and additionally
   * ingests `options.elements`, runs `options.layout`, and attaches a
   * renderer when a `container` is given. Constructing directly yields a
   * headless, empty instance regardless of those options.
   *
   * **Unknown options are ignored, deliberately** (decided 2026-08-04, fifth
   * design sitting). This is the one v4 entry point that does not fail loudly
   * on a name it does not know — an unknown sheet key, style property or
   * query key all throw — because strictness here resolves at the *type*
   * layer: TypeScript's excess-property check rejects `{ motionBlur: true }`
   * and any other typo against `CytoscapeOptions`, and v4 does not replicate
   * at runtime what the build already checks. The boundary is TypeScript's:
   * excess-property checking applies to object literals, so options assembled
   * into a variable first are widened and pass. Pinned by the compile-only
   * consumer test in `typescript/tests/gpu.test-d.ts`.
   *
   * @param options — the instance options (see `CytoscapeOptions`); viewport,
   * interaction-gating and interaction-tuning options are applied here, and
   * `style` compiles immediately. Unrecognized keys are kept as given and
   * returned by `options()`, never validated.
   * @throws for invalid annotation snapping distances or annotation styles
   */
  constructor(options: CytoscapeOptions = {}) {
    this._store = new GraphStore();
    this._store.beforeTargetRemove = (id) => detachAnnotationTarget(this, id);
    for (const value of Object.values(options.annotationStyle ?? {}))
      annotationStyle(value);
    const snap = options.annotationSnapDistance;
    if (
      snap != null &&
      (typeof snap === 'number'
        ? !Number.isFinite(snap) || snap < 0
        : !Number.isFinite(snap.desktop) ||
          snap.desktop < 0 ||
          !Number.isFinite(snap.touch) ||
          snap.touch < 0)
    )
      throw new Error(
        'annotationSnapDistance must contain non-negative finite CSS-pixel distances',
      );
    this._emitter = makeCoreEmitter<Core>(this);
    this._styleEngine = new StyleEngine(this._store);

    // the compounds 0 <-> >0 transitions change paint eval config (the
    // opacity fold demotes the GPU opacity mapper, round 14.4)
    this._store.onCompoundsToggled = () => {
      this._styleEngine.paintVersion++;
    };

    // a leaf <-> parent flip restyles the slot against the right sheet
    // group (nodes vs the parents overlay, round 14.6); the label entry
    // re-bakes through the same apply
    this._store.onParentFlip = (slot) => {
      if (this._batchDepth === 0) {
        this._styleEngine.refreshAutoDomains();
      }
      this._styleEngine.applyBulk(GROUP_NODES, [slot]);
      if (this._batchDepth === 0) {
        this._checkLegendChange();
      }
    };

    // a reparented subtree re-evaluates inherited size factors and
    // structural cases, including its incident edges (14.7); any live GPU
    // tween leaves the device first because these slots now sit under
    // CPU-side derivations (auto-bounds, folds; 14.11).
    // Round 144: demoted, not settled, so a layout tween runs on to its
    // targets on the CPU rather than stopping where the reparent found it
    this._store.onReparented = (slot) => {
      const affected = [this._store.ref(GROUP_NODES, slot)];
      const parent = this._store.parentOf(slot);

      if (parent >= 0) {
        affected.push(this._store.ref(GROUP_NODES, parent));
      }

      this._animations.interruptCollapsedRefs(affected);
      this._animations.demoteGpuAll();
      refreshReparentedGeometry(this.collection(), [slot]);
    };
    // A styled state bit flipped (round 57.1): re-evaluate the mappers
    // that read it, on the slots that changed.  The store notifies only
    // for bits some `case` condition actually mentions, so a sheet that
    // says nothing about selection or press never reaches here.  Round
    // 61 routes the flip through the partition-diff fast path — a
    // default-sheet select writes one channel per slot, not the element
    // (the 60.4 regression's fix).
    this._store.onStateChange = (group, key, slots) => {
      this._styleEngine.refreshState(group, key, slots);
    };
    // round 62.5b: push-invalidate the whole-graph collection cache, so
    // the memo-hit read (`elements()`) needs no epoch
    // compare at all
    this._store.onStructureChange = () => {
      this._allCache = null;
      this._allEles = null;
    };
    this._animations = new AnimationManager(() =>
      viewportImpl._afterAnimationTick(this),
    );
    this._styleEngine.onCollapseScaleChange = (slot) =>
      hierarchyImpl.retargetCollapsedScale(this.nodes(), slot);

    // round 24.1: the engine's transition diffs spawn preset bulk tweens
    // through the manager — the round-21 channel eviction gives uniform
    // latest-wins between transitions and user animations
    this._styleEngine.transitionSink = (refs, writes, opts) => {
      this._animations.start(Animation.preset(this._store, refs, writes, opts));
    };
    this._renderer = null;
    this._pointer = null;
    this._attachFn = null;
    this._caps = null;
    this._forceHost = null;
    this._recoveringDevice = false;
    this._gpuFit = null;
    this._pool = { nodes: [], edges: [] };
    this._container = options.container ?? null;
    this._options = options;
    this._headlessWidth = options.headlessWidth ?? DEFAULT_HEADLESS_WIDTH;
    this._headlessHeight = options.headlessHeight ?? DEFAULT_HEADLESS_HEIGHT;
    this._destroyed = false;
    this._idCounter = 0;
    this._scratch = {};
    this._graphData = {};
    this._autolock = options.autolock ?? false;
    this._autoungrabify = options.autoungrabify ?? false;
    this._autounselectify = options.autounselectify ?? false;
    this._panningEnabled = options.panningEnabled ?? true;
    this._userPanningEnabled = options.userPanningEnabled ?? true;
    this._zoomingEnabled = options.zoomingEnabled ?? true;
    this._userZoomingEnabled = options.userZoomingEnabled ?? true;
    this._boxSelectionEnabled = options.boxSelectionEnabled ?? true;
    this._boxSelectionIncludesLabels =
      options.boxSelectionIncludesLabels ?? false;
    this._boxSelectionMode = 'contain';
    this._pointerCursors = options.pointerCursors ?? true;
    this._selectionType = 'single';
    this._multiClickDebounceTime = 250; // v3's default
    this._wheelSensitivity = 1; // v3's default (a multiplier on the zoom rate)
    this._wheelSensitivityWarned = false;
    this._wheelBehavior = 'zoom'; // v3's (and v4's until round 75.5)
    this._desktopTapThreshold = 4; // v3's defaults: css px of movement
    this._touchTapThreshold = 8; // before a press stops being a tap
    this._tapholdDuration = 500; // v3's (hardcoded) press-and-hold duration
    this._batchDepth = 0;
    this._inflight = new Set();
    this._follows = new Set();
    this._layoutRuns = new Map();
    this._emphasis = null;
    this._batchPending = null;
    this._legendJSON = null;

    if (options.boxSelectionMode != null) {
      this.boxSelectionMode(options.boxSelectionMode);
    }

    if (options.selectionType != null) {
      this.selectionType(options.selectionType);
    }

    if (options.multiClickDebounceTime != null) {
      this.multiClickDebounceTime(options.multiClickDebounceTime);
    }

    if (options.wheelSensitivity != null) {
      this.wheelSensitivity(options.wheelSensitivity);
    }

    if (options.wheelBehavior != null) {
      this.wheelBehavior(options.wheelBehavior);
    }

    if (options.desktopTapThreshold != null) {
      this.desktopTapThreshold(options.desktopTapThreshold);
    }

    if (options.touchTapThreshold != null) {
      this.touchTapThreshold(options.touchTapThreshold);
    }

    if (options.tapholdDuration != null) {
      this.tapholdDuration(options.tapholdDuration);
    }
    this._readyResolved = this._container == null; // headless is ready immediately
    this._readyHeld = false;
    this._load = null;
    this._frameWaiters = [];
    this._viewport = new Viewport(this, {
      zoom: options.zoom,
      pan: options.pan,
      minZoom: options.minZoom,
      maxZoom: options.maxZoom,
    });
    this.ready = Promise.resolve(this);

    if (options.style != null) {
      this._styleEngine.setSheet(options.style);
    }

    this._primeLegend();
  }

  // -- style --

  /**
   * Read the style engine for this graph.
   * @returns this graph's style engine
   * @example
   * console.log(typeof cy.style().update); // 'function'
   */
  style(): StyleEngine;
  /**
   * Get the style engine, or set the stylesheet and return it.
   *
   * The sheet is a plain `{ nodes, edges, parents, core }` object of prop
   * objects — there are no selector blocks and no style functions.  All
   * per-element variation is declarative: mapper objects (`{ data, scale,
   * … }`) and `case` conditionals, which is what keeps every value
   * analyzable, serializable and GPU-evaluable.
   *
   * Inside a batch the sheet is compiled and validated immediately (so
   * errors still throw at the call site) but applied once at the outermost
   * `endBatch()`.
   *
   * @param sheet — the stylesheet to install
   * @returns the style engine (also reachable as the return value when
   *   setting, so calls chain)
   * @throws if the sheet references an unknown property or an invalid
   *   value
   *
   * @example
   * cy.style({ nodes: { 'background-color': '#369', width: 40 } });
   * console.log(cy.nodes().first().numericStyle('width')); // 40
   */
  style(sheet: Stylesheet<NodeData, EdgeData>): StyleEngine;
  /**
   * Get the style engine, or set the stylesheet and return it.
   *
   * The sheet is a plain `{ nodes, edges, parents, core }` object of prop
   * objects — there are no selector blocks and no style functions.  All
   * per-element variation is declarative: mapper objects (`{ data, scale,
   * … }`) and `case` conditionals, which is what keeps every value
   * analyzable, serializable and GPU-evaluable.
   *
   * Inside a batch the sheet is compiled and validated immediately (so
   * errors still throw at the call site) but applied once at the outermost
   * `endBatch()`.
   *
   * @param sheet — the stylesheet to install; omit to read the engine
   * @returns the style engine (also reachable as the return value when
   *   setting, so calls chain)
   * @throws if the sheet references an unknown property or an invalid
   *   value
   *
   * @example
   * cy.style({ nodes: { 'background-color': '#369', width: 40 } });
   * console.log(cy.nodes().first().numericStyle('width')); // 40
   */
  style(sheet?: Stylesheet<NodeData, EdgeData>): StyleEngine;
  style(sheet?: Stylesheet<NodeData, EdgeData>): StyleEngine {
    if (sheet != null) {
      if (this._batchPending != null) {
        // compile (and validate) now; apply once at the outermost endBatch
        this._styleEngine.setSheet(sheet, false);
        this._batchPending.sheet = true;
      } else {
        this._styleEngine.setSheet(sheet);
      }

      if (this._batchDepth === 0) {
        this._checkLegendChange();
      }
      this.emit('style');
    }

    return this._styleEngine;
  }

  /**
   * Read the application's shared mapping and chart metadata. The returned
   * JSON object is detached; changing it never alters this instance.
   * Automatic domains expose their authored `auto` stops in the stylesheet
   * and their current numeric stops here. `legendchange` fires after a
   * committed snapshot changes, before `batchend` for a batch.
   *
   * @returns detached legend entries in stylesheet definition/property order
   *
   * @example
   * console.log(cy.legend().entries.length); // 0
   */
  legend(): Legend {
    if (this._legendJSON == null) {
      this._primeLegend();
    }

    return JSON.parse(this._legendJSON as string) as Legend;
  }

  /** Establish the current state as the event comparison baseline. @internal */
  _primeLegend(): void {
    this._legendJSON = JSON.stringify(buildLegend(this));
  }

  /** Refresh the legend snapshot and emit only for an observable change. @internal */
  _checkLegendChange(): void {
    if (this._destroyed || this._batchDepth > 0) return;

    const next = JSON.stringify(buildLegend(this));
    const previous = this._legendJSON;
    this._legendJSON = next;

    if (
      previous != null &&
      previous !== next &&
      this._hasListeners('legendchange')
    ) {
      this.emit('legendchange');
    }
  }

  // -- batching --

  /*
  Batch semantics (as in v3): a batch defers *style application* — the
  first style apply of added elements, sheet re-application, and
  data-mapped label refresh — until the outermost endBatch(), where the
  deferred work flushes as one bulk pass.  Events still fire during the
  batch, and reads of style-derived state (width(), label(), ...) may be
  stale inside it.  Renderer scheduling needs no deferral: the dirty
  tracker already coalesces per microtask, after the batch's synchronous
  block.

  Transaction events (round 139): the outermost pair is
  a transaction, bracketed by `batchstart` and `batchend` on the core —
  the hooks an app's undo stack records against.  batching.mts carries
  the ordering contract.
  */

  /**
   * True while inside a startBatch()/endBatch() pair.
   *
   * @returns whether a batch is open at *any* depth — nesting is counted,
   *   and only the outermost `endBatch` flushes the deferred style work
   * @internal
   */
  batching(): boolean {
    return this._batchDepth > 0;
  }

  /**
   * Reclaim unused storage after removing many elements. Existing element
   * handles, listeners and drawing order are preserved.
   *
   * Compaction normally happens automatically. Call this method to choose
   * when its work occurs, for example after a bulk removal. It throws during
   * a batch and defers with a warning while a GPU force layout is running.
   * @example
   * cy.remove(cy.getElementById('c'));
   * cy.compact();
   * console.log(cy.nodes().map(node => node.id())); // ['a', 'b']
   */
  compact(): this {
    this._compact();

    return this;
  }

  /**
   * Alias of `compact()`. Reclaims unused storage while preserving live
   * handles, listeners and drawing order.
   *
   * @see Core#compact — the documented form, and where the semantics live
   */
  declare gc: this['compact'];

  /**
   * The automatic trigger (19.5), checked at safe boundaries — a
   * completed removal, the outermost endBatch: compact when a group's
   * dead slots exceed its live count (the round-11 waste-over-half
   * policy) past a floor that keeps small graphs from churning.  Defers
   * silently while batching or while a GPU force run owns positions.
   */
  _maybeCompact(): void {
    batchingImpl._maybeCompact(this);
    if (this._batchDepth === 0 && !this._destroyed) {
      this._styleEngine.refreshAutoDomains();
      this._checkLegendChange();
    }
  }

  /**
   * Slot compaction, core tier (round 19.3; the public trigger policy is
   * 19.5): settle any GPU-driven tweens (the reparent precedent), compact
   * the store, then repair the core-held slot-keyed state — the interned
   * handle pool moves with its elements (handle identity and scratch
   * survive), element-bound listener qualifiers repair in place and
   * re-key so later off() calls match, and the animation queues re-key
   * with their slot arrays re-pointed.  Throws mid-batch: the deferred
   * style refs hold slots and the flush must not straddle a remap.
   */
  _compact(): void {
    batchingImpl._compact(this);
  }

  /**
   * Open a batch: defer style application until the matching `endBatch()`.
   * Pairs nest — only the outermost `endBatch()` flushes. Prefer `batch(
   * fn)`, which cannot leak a depth on an exception.
   *
   * The outermost open is a **transaction** and fires **`batchstart`** on the
   * core — before any of the batch's mutations, with `batching()` already
   * true, so a listener sees the state the transaction starts from (the place
   * to take an undo snapshot) and anything it mutates belongs to the
   * transaction. A nested open fires nothing.
   *
   * @returns this core, for chaining
   *
   * @example
   * cy.startBatch();
   * try { cy.getElementById('a').data('score', 5); }
   * finally { cy.endBatch(); }
   * console.log(cy.getElementById('a').data('score')); // 5
   */
  startBatch(): this {
    return batchingImpl.startBatch(this) as this;
  }

  /**
   * Close a batch. Only the outermost close applies deferred styles and fires
   * `batchend`. After that event, style reads reflect the completed batch.
   * Nested closes and calls without an open batch do nothing.
   *
   * `batchend` follows all element events and any `patch` summary produced by
   * the batch. It carries no diff: listen to the events between `batchstart`
   * and `batchend` to collect the changes.
   *
   * @returns this core, for chaining
   *
   * @example
   * cy.startBatch();
   * cy.getElementById('a').data('score', 5);
   * cy.endBatch();
   * console.log(cy.getElementById('a').data('score')); // 5
   */
  endBatch(): this {
    return batchingImpl.endBatch(this) as this;
  }

  /**
   * Run `fn` inside a `startBatch()`/`endBatch()` pair. The batch closes even
   * if `fn` throws, so this is the form to prefer. As the outermost pair it
   * is one transaction, `batchstart` … `batchend`; there is no rollback, so a
   * throwing `fn` still ends in `batchend`, with the mutations that landed
   * before the throw.
   *
   * @param fn — the mutations to batch; its return value is discarded
   * @returns this core, for chaining
   * @example
   * cy.batch(() => { cy.nodes().unselect(); cy.getElementById('a').select(); });
   * console.log(cy.getElementById('a').selected()); // true
   */
  batch(fn: () => void): this {
    this.startBatch();

    try {
      fn();
    } finally {
      this.endBatch();
    }

    return this;
  }

  // -- layout --

  /**
   * Make a layout over the whole graph. The layout does not run until you
   * call `.run()` on it.
   *
   * Built-ins: `grid`, `preset`, `circle`, `concentric`, `breadthfirst`,
   * `random`, `radial`, `pack`, `force` (the GPU-capable spring–electric
   * layout) and `flow` (the layered layout) — the set
   * `schemas/layout-options.schema.json` describes. An external layout is
   * passed **directly** rather than registered — without a string registry — by
   * giving `impl`: a class or object implementing
   * `{ run( ctx), stop?() }` (see `layout/contract.mts` for the
   * `LayoutContext` it receives).
   *
   * Lifecycle events (`layoutstart`/`layoutready`/`layoutstop`) fire on the
   * core, once per run; layout instances are not emitters.
   *
   * @param options — `{ name }` for a built-in or `{ impl }` for an
   * extension, plus that layout's own options and the shared
   * `layoutPositions` plumbing (`animate`, `spacingFactor`, `transform`,
   * `fit`, `padding`, …)
   * @returns the layout instance, unstarted
   * @throws if neither a known `name` nor an `impl` is given
   * @see Collection#layout to lay out a subset
   *
   * @example
   * const handle = cy.layout({ name: 'grid', fit: false });
   * handle.run();
   * console.log(cy.nodes().length); // 3
   */
  layout(options: LayoutOptions): Layout {
    return lifecycleImpl.layout(this, options);
  }

  declare makeLayout: this['layout'];
  declare createLayout: this['layout'];

  // -- graph manipulation --

  /**
   * Add elements to the graph and return them as a collection.
   *
   * Takes all three input forms: the element-definition form (one object,
   * an array, or `{ nodes, edges }`), the columnar bulk form (typed-array
   * columns with edge endpoints as node *indices*), and the binary wire
   * buffer produced by `serializeElements`/`cy.serialize()`. Nodes are added
   * before edges, so an edge may reference a node added in the same call.
   * Wire and columnar inputs may carry miniature state with current
   * positions; adding them does not rescale those coordinates.
   *
   * Fires `add` per element. Inside a batch the first style application of
   * the new elements defers to the outermost `endBatch()`, so style-derived
   * reads (`width()`, `label()`) may be stale until then.
   *
   * **Graph-level `data()` in a wire buffer is ignored here**, where
   * `options.elements` applies it: adding elements to a populated graph must
   * not overwrite that graph's own `data()`. Apply it explicitly with
   * `cy.data( deserializeElements( buf).data)` if that is what you want.
   *
   * **Any iterable of element definitions** is accepted too — a generator, a
   * `Set`, a `Map`'s `values()` — and is read once into an array, then added
   * exactly as that array would be. A wire buffer's typed-array view is
   * iterable as well, and is decoded as a wire payload, never walked as
   * definitions.
   *
   * @param input — elements in definition, columnar or wire form, or an
   * iterable of element definitions
   * @returns a collection of the added elements
   * @throws if `input` is a collection: removed elements cannot be restored
   * (MIGRATING.md, "Removed elements are terminally dead") — add the
   * definitions you kept, e.g. from `eles.jsons()` taken before the removal
   *
   * @example
   * const added = cy.add([
   *   { data: { id: 'd' } },
   *   { data: { id: 'cd', source: 'c', target: 'd' } },
   * ]);
   * console.log(added.length); // 2
   */
  add(
    input:
      | ElementsInput<NodeData, EdgeData>
      | Iterable<ElementDefinition<NodeData | EdgeData>>,
  ): Collection<NodeData, EdgeData> {
    return elementsImpl.add(this, input);
  }

  /**
   * Bulk load path (the factory's `options.elements`): adds without
   * materializing per-element handles or a return collection — on a
   * 500k-element load the handle layer costs more than the model writes
   * and the caller uses none of it.  `add` events still fire per element
   * when anyone is listening (never the case at construction time).
   *
   * **A definition-form payload loads through the columnar ingest too**
   * (round 66): it is converted first, because convert-then-ingest is
   * cheaper than the def loop — measured 1.2-1.8x end to end, from 4k to
   * 800k elements and on the ndex-x-large renderer scene (1696 -> 980 ms).
   * The def loop pays a `Table.alloc` per element and two
   * `IdIndex` lookups per edge, where the columnar path takes one
   * contiguous `allocBulk` run and resolves endpoints by index; the
   * conversion costs about a tenth of what that saves.  The route is
   * taken only when the payload is self-contained (every edge endpoint
   * names a node in the same payload) — otherwise `buildColumnar` answers
   * null and the def path runs, and reports the error, as before.
   */
  _bulkAdd(input: ElementsInput): void {
    elementsImpl._bulkAdd(this, input);
  }

  /**
   * Remove elements from the graph.  Removing a node removes its
   * connected edges, and removing a compound parent removes its
   * descendants.  Equivalent to `eles.remove()`.
   *
   * @param eles — the elements to remove
   * @returns the removed elements
   *
   * @example
   * cy.remove(cy.getElementById('c'));
   * console.log(cy.hasElementWithId('c')); // false
   */
  remove<Data>(
    eles: Collection<NodeData, EdgeData, Data>,
  ): Collection<NodeData, EdgeData, Data> {
    return eles.remove();
  }

  /**
   * Reconcile a fresh payload into the live graph **by id**: the payload is
   * the next state of the *same* graph — the next query result, a server's
   * refresh — and the patch computes what to add, remove and update, applies
   * it as one batch, and returns what it did. A surviving element keeps
   * selection, bypasses, running animations, listeners and scratch. Position
   * follows the payload when carried; miniature state and its applied factor
   * are adopted together with those current positions. The sheet, viewport
   * and graph-level `data()` are never touched — elements only.
   *
   * `cy.json()` is export-only; use a fresh core to restore a serialized
   * session. `patch()` updates an existing graph. It reconciles a data
   * refresh, and it takes all three input forms — definition, columnar and
   * wire — through the load path's one funnel.
   *
   * The rules, per payload element, keyed on its id: - **Survives** when the
   * graph holds the id in the same group (and, for an edge, the same source
   * and target). Its data record is **replaced**, not deep-merged: a key the
   * payload element lacks is cleared, and a value compares structurally, so a
   * fresh payload equal to the state changes nothing. Its position is written
   * when the payload carries one and kept when it does not — except that a
   * locked node (or every node, under `autolock`) holds its position and a
   * compound parent's derives from its children, as at load. Its parent
   * follows the payload (none means an orphan). Its miniature state follows
   * when carried; the payload's applied factor is installed without rescaling
   * its already-current positions. Its selection and
   * `selectable`/`locked`/`grabbable`/`pannable` flags are session state and
   * are never read from the payload. - **Added** when the id is new, and when
   * the payload element has no id — exactly as `cy.add()` would add it, flags
   * included. - **Removed and re-added** when an edge's source or target
   * changed identity (rewiring is not a patch), or when the id changed group.
   * - **Removed** when the graph holds an id the payload does not name — in
   * `'reconcile'` mode, the default. In `'merge'` mode it is kept, and a
   * definition-form payload may name kept nodes as endpoints and parents.
   * Removal cascades as `remove()` does.
   *
   * Events: `remove`, `add`, `moveout` + `move` (a reparented survivor),
   * `data`, `position`, and committed `collapse`/`expand` state changes fire
   * once per element, inside the batch and after every mutation has landed;
   * then one core-level **`patch`** event carries the diff as `event.diff` —
   * for an app that only wants the summary. A patch whose payload equals the
   * state fires no element event, writes nothing and returns an empty diff
   * (its `patch` event still fires). The patch is one transaction:
   * `batchstart`, the element events, `patch`, then `batchend`; inside an
   * app's batch it joins that one, and `patch` fires before the app's
   * `batchend`.
   *
   * @param input — the payload, in definition, columnar or wire form
   * @param options — `{ mode }`: `'reconcile'` (default) or `'merge'`
   * @returns the diff: the `added`, `removed` and `updated` collections
   * @throws before anything is mutated, if the payload names an id twice, if
   * an edge lacks a source or target or names one that is not a node (in the
   * payload, or — merge mode — in the graph), if a column does not fit the
   * payload's counts, or on an unknown option or mode
   *
   * @example
   * cy.patch([{ data: { id: 'a', score: 10 } }]);
   * console.log(cy.getElementById('a').data('score')); // 10
   */
  patch(
    input: ElementsInput<NodeData, EdgeData>,
    options?: PatchOptions,
  ): PatchDiff<NodeData, EdgeData> {
    return patchImpl.patch(this, input, options);
  }

  /**
   * **Progressive ingest**: load the graph chunk by chunk from an async
   * iterable — a streamed response, a server's pages — and show a correct
   * partial graph before the last byte arrives. Each chunk is any input form
   * (definition, columnar or wire); a chunk may name nodes an earlier chunk
   * loaded — by id in the definition form, and through node references
   * (`refs`) in the columnar and wire forms, which is what keeps a chunk's
   * cut edges as cheap as its own. A plain iterable (an array of chunks)
   * works too.
   *
   * Every chunk lands through the bulk load path — one bulk style pass, no
   * per-element handle — and the renderer gets a turn between chunks, even
   * when the source hands them over synchronously; the second chunk is not
   * asked for until the first is drawn. **Every element drawn is correct;
   * completeness arrives** — a frame may show some of the graph, never a
   * wrong piece of it.
   *
   * **An initial load** — one that starts on an instance holding no elements,
   * the streamed counterpart of `options.elements` — holds **`cy.ready` until
   * its first chunk is drawn** (headless: until it is in the model), fits the
   * viewport **once** to that chunk and then holds it (never a re-fit per
   * chunk; `fit: false` keeps the viewport as it is), and applies the
   * graph-level `data()` a wire chunk carries. The load re-points `cy.ready`,
   * so read it after calling `load()` — a reference taken before resolves on
   * the renderer alone. A load into a populated graph is a streamed
   * `cy.add()`: `cy.ready`, the viewport and `data()` are left alone.
   * Positions are the payload's (the preset layout case); a layout cannot
   * start while a load runs — run it once the promise resolves.
   *
   * Events: `loadstart`; `loadchunk` after each chunk (with `add` per element
   * while anyone listens for it, as the bulk path emits them); `loadready`
   * once the first chunk is drawn; `loadstop` when the load ends — completed,
   * failed or cancelled (`event.cancelled`). Each carries `event.progress`:
   * `{ chunks, nodes, edges }` so far.
   *
   * **Completion is the returned promise**, resolving with the final
   * progress; it carries `cancel()` (contract): cancelling stops pulling
   * chunks, closes the source's iterator, keeps what has landed, and rejects
   * with a `CancelledError`. `cy.destroy()` cancels a running load. A chunk
   * that fails to ingest rejects the load; the chunks before it stay, and a
   * node reference that names no node fails its chunk before anything of it
   * is added.
   *
   * @param source — an async iterable (or iterable) of chunks, each a
   * definition, columnar or wire payload
   * @param options — `{ fit, padding }`: fit once to the first chunk
   * (default: on for an initial load), and that fit's padding
   * @returns the load's completion: a promise of the final `{ chunks, nodes,
   * edges }`, with `cancel()`
   * @throws synchronously, when `source` is not an (async) iterable of chunks
   * (a single payload is refused — pass `[ payload ]`), on an unknown option,
   * while another load is running on this instance, or on a destroyed
   * instance
   * @example
   * await cy.load([[{ data: { id: 'd' } }]]);
   * console.log(cy.hasElementWithId('d')); // true
   */
  load(
    source:
      | AsyncIterable<ElementsInput<NodeData, EdgeData>>
      | Iterable<ElementsInput<NodeData, EdgeData>>,
    options?: LoadOptions,
  ): LoadRun {
    return loadImpl.load(this, source, options);
  }

  /**
   * A promise of the next drawn frame — or of nothing, at once, where no
   * frame will come (headless, unmounted, destroyed).
   *
   * @returns resolves after the next frame is drawn
   * @internal
   */
  _nextFrame(): Promise<void> {
    if (this._renderer == null || this._destroyed) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this._frameWaiters.push(resolve);
    });
  }

  /**
   * A frame was drawn: wake `_nextFrame()`'s waiters, then emit `render`.
   * The render host calls this rather than emitting directly.
   *
   * @internal
   */
  _frameDrawn(): void {
    this._wakeFrameWaiters();
    this.emit('render');
  }

  /**
   * Resolve every `_nextFrame()` waiter — at a drawn frame, and when the
   * renderer goes (unmount, destroy), since no frame will follow.
   *
   * @internal
   */
  _wakeFrameWaiters(): void {
    if (this._frameWaiters.length > 0) {
      const waiters = this._frameWaiters;

      this._frameWaiters = [];

      for (const wake of waiters) {
        wake();
      }
    }
  }

  // -- collections --

  /**
   * Create an empty collection bound to this core. Use it as an accumulator,
   * for example `cy.collection().union(cy.nodes({ selected: true }))`.
   *
   * This method takes no arguments. Query with `cy.elements(query)` or build
   * a collection with `union()` to include existing elements.
   *
   * @returns a collection of zero elements
   * @throws if called with any argument — use `cy.add()` to insert definitions
   * or set operations to build collections
   *
   * @example
   * console.log(cy.collection().map(ele => ele.id())); // []
   */
  collection(): Collection<NodeData, EdgeData> {
    if (arguments.length > 0) {
      throw new Error(
        'cy.collection() takes no arguments in v4 — it is the empty ' +
          'accumulator.  Build from elements with union() ' +
          '(eles.union( other )), or query with cy.$( query ) / ' +
          'cy.filter( query )',
      );
    }

    return new Collection(this, []);
  }

  /**
   * Look up one element by id through the O(1) id index.
   *
   * @param id — the element id
   * @returns a collection of one element, or an empty collection when no element has that id
   * @example
   * console.log(cy.getElementById('a').id()); // 'a'
   */
  getElementById(id: string): Collection<NodeData, EdgeData> {
    // the packed-code lookup (round 62.3): no IdEntry, no Ref — the
    // probe answers an integer and the pool answers the handle
    const code = this._store.lookupCode(id);

    return code < 0
      ? this.collection()
      : this._ele((code & 1) === 1 ? GROUP_EDGES : GROUP_NODES, code >>> 1);
  }

  /**
   * Get all nodes and edges, or only those matching a query. Nodes appear
   * first, in insertion order, followed by edges.
   *
   * Pass a query object such as `{ selected: true, data: { score: { gt: 2 } }
   * }` or a predicate such as `ele => ele.data('score') > 2`. Unknown query
   * keys and selector strings throw.
   *
   * Collections preserve their membership while reading current element
   * values. Query again to include newly matching elements. Calls without a
   * query return the same collection object until an element is added or
   * removed.
   *
   * @param query — a query object or an `( ele) => boolean` predicate; omit
   * for everything
   * @returns the matching elements
   *
   * @example
   * console.log(cy.elements().map(ele => ele.id())); // ["a","b","c","ab","bc"]
   */
  elements(
    query?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return query === undefined
      ? (this._allEles ?? this._allOf(null))
      : this._query(query, null);
  }

  /**
   * The graph's nodes, optionally filtered. Same query forms as `elements()`,
   * restricted to the node group — and, with no query, the same cached
   * collection behaviour.
   *
   * @param query — a query object or an `( ele) => boolean` predicate
   * @returns the matching nodes
   *
   * @example
   * console.log(cy.nodes().map(ele => ele.id())); // ["a","b","c"]
   */
  nodes(
    query?: FilterLike<NodeData, EdgeData, NodeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return query === undefined
      ? this._allOf(GROUP_NODES)
      : this._query(query, GROUP_NODES);
  }

  /**
   * The graph's edges, optionally filtered. Same query forms as `elements()`,
   * restricted to the edge group — and, with no query, the same cached
   * collection behaviour.
   *
   * @param query — a query object or an `( ele) => boolean` predicate
   * @returns the matching edges
   *
   * @example
   * console.log(cy.edges().map(ele => ele.id())); // ["ab","bc"]
   */
  edges(
    query?: FilterLike<NodeData, EdgeData, EdgeData>,
  ): Collection<NodeData, EdgeData, EdgeData> {
    return query === undefined
      ? this._allOf(GROUP_EDGES)
      : this._query(query, GROUP_EDGES);
  }

  /**
   * Filter the whole graph. Identical to `elements( query)`, kept for
   * symmetry with `eles.filter()`.
   *
   * @param query — a query object or an `( ele) => boolean` predicate
   * @returns the matching elements
   *
   * @example
   * console.log(cy.filter(ele => ele.isNode()).length); // 3
   */
  filter(
    query: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return this._query(query, null);
  }

  // round 64: cy.$ returns, as a plain alias of filter() over the v4
  // query API — in line with cy.$id().  Selector strings still throw,
  // through filter's own rejection.
  declare $: this['filter'];

  /**
   * The unfiltered whole-graph collections (`elements()`, `nodes()`,
   * `edges()` with no query), memoized against the store's structure
   * epoch (round 34.2).
   *
   * These are the calls an app makes in a loop, and each one was an
   * O(V+E) scan plus a handle intern per element — the whole-graph read
   * measured 121 µs at 2000 nodes against v3's 18 ns, because v3 hands
   * back a live internal collection and v4 built a fresh one every
   * time.  A v4 collection is an immutable snapshot, so the only thing
   * that can invalidate it is an element entering or leaving the graph,
   * which is exactly what the epoch counts.  Style, flag, position and
   * data writes do not move it, and a compaction does — refs would
   * self-repair anyway (19.3), but the cache drops rather than relying
   * on that.
   *
   * The visible consequence, deliberate: two calls with no structural
   * change between them now return **the same collection object**
   * where they used to return two equal ones.  Collections are
   * immutable, so nothing can observe the difference except identity
   * itself.
   * @internal
   */
  _allOf(restrict: GroupName | null): Collection {
    return queryImpl._allOf(this, restrict);
  }

  /**
   * Resolve a whole-graph query.  Structured queries compile to per-group
   * (mask, want) flag tests answered by one columnar scan — no element
   * handles, no per-element matching.  Predicate functions materialize
   * the group(s) and filter per element.  `restrict` narrows the result
   * to one group (for `cy.nodes(q)` / `cy.edges(q)`).
   * @internal
   */
  _query(
    query: Query | EleFilterFn | undefined,
    restrict: GroupName | null,
  ): Collection {
    return queryImpl._query(this, query, restrict);
  }

  /**
   * Live, visible elements contained in the model-coordinate box (corners in
   * any order): the box-selection query, answered by one columnar scan. Nodes
   * count when their bounding box lies fully inside; edges when both endpoint
   * node centers do (straight-edge endpoints are taken at the node centers).
   *
   * **`boxSelectionMode` does not reach here**: this stays the pure geometric
   * containment query whatever the *gesture* is set to. For the overlap
   * question, `boxSelectionMode( 'overlap')` and drag a box, or test
   * intersection yourself against `eles.boundingBox()`.
   * (`boxSelectionIncludesLabels` is the one interaction setting that *does*
   * reach here: with it on, a node's label box must be contained too.)
   *
   * @param x1 — one corner's model x
   * @param y1 — that corner's model y
   * @param x2 — the opposite corner's model x
   * @param y2 — that corner's model y
   * @returns the contained elements
   *
   * @example
   * console.log(cy.elementsInBox(-50, -50, 50, 50).length); // 2
   */
  elementsInBox(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): Collection<NodeData, EdgeData> {
    return new Collection(
      this,
      this._store.refsInBox(x1, y1, x2, y2, this._boxSelectionIncludesLabels),
      { unique: true, live: true },
    );
  }

  /**
   * The *gesture's* box query: `elementsInBox` with this instance's
   * `boxSelectionMode` applied (round 39.1).  Internal because the mode
   * is an interaction preference — the public query stays geometric, and
   * both pointer paths (mouse/pen release and the three-finger touch box)
   * come through here so they cannot drift apart.
   */
  _elementsInGestureBox(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): Collection {
    return queryImpl._elementsInGestureBox(this, x1, y1, x2, y2);
  }

  // -- emphasis (round 102) --

  /**
   * Emphasize the given elements and dim the rest of the graph. Use a node's
   * neighbourhood to highlight a local part of the network.
   *
   * Emphasized elements match `{ emphasized: true }` in queries and style
   * conditions. The rest are composited using the core's `dim-opacity`
   * (default 0.15), while emphasized elements appear above them at full
   * opacity. Dimming does not change individual element style values.
   *
   * @param eles — the elements to emphasize, from this instance
   * @returns this core, for chaining
   * @throws when `eles` is not a collection, or is one from another instance
   *
   * @example
   * cy.emphasize(cy.getElementById('a').closedNeighborhood());
   * console.log(cy.getElementById('b').emphasized()); // true
   */
  emphasize(eles: Collection): this {
    emphasisImpl.emphasize(this, eles);

    return this;
  }

  /**
   * End the emphasis: clear the emphasized set and stop dimming.  A
   * no-op when no emphasis is set.
   *
   * @returns this core, for chaining
   * @example
   * cy.emphasize(cy.getElementById('a'));
   * cy.unemphasize();
   * console.log(cy.getElementById('a').emphasized()); // false
   */
  unemphasize(): this {
    emphasisImpl.unemphasize(this);

    return this;
  }

  // -- events --

  /**
   * Listen for core and bubbled element events: `cy.on('tap', handler)`. For
   * delegation, use `cy.on('tap', ele => ele.isNode(), handler)`. Event names
   * match literally; `'tap.ns'` is different from `'tap'`. Custom names are
   * allowed and fire when your application emits them.
   *
   * @param events — one or more space-separated event names
   * @param callback — the event handler
   * @returns this core, for chaining
   * @see Core#off — remove listeners using the same function objects
   *
   * @example
   * const seen = [];
   * const handler = event => seen.push(event.type);
   * cy.on('example', handler);
   * cy.emit('example');
   * cy.off('example', handler);
   * console.log(seen); // ['example']
   */
  on(events: string, callback: EventHandler<NodeData, EdgeData>): this;
  /**
   * Listen for events on the core. Use `cy.on('tap', handler)` for core and
   * bubbled element events. To delegate, use `cy.on('tap', ele =>
   * ele.isNode(), handler)`.
   *
   * Custom event names are accepted; a name the library never emits fires
   * only when your application emits it. Event names match literally:
   * `'tap.ns'` is different from `'tap'`. See the event reference for emitted
   * names.
   *
   * To remove a delegated listener, pass the same predicate and handler
   * objects to `off()`.
   *
   * @param events — one or more space-separated event names
   * @param predicate — `( ele) => boolean` over the event target; only runs
   * for element targets
   * @param callback — the handler
   * @returns this core, for chaining
   * @example
   * const seen = [];
   * const handler = event => seen.push(event.target.id());
   * cy.on('example', node => node.isNode(), handler);
   * cy.getElementById('a').emit('example');
   * console.log(seen); // ['a']
   */
  on(
    events: string,
    predicate: ElePredicate<NodeData, EdgeData>,
    callback: EventHandler<NodeData, EdgeData>,
  ): this;
  on(
    events: string,
    predicateOrCb?: ElePredicate | EventHandler,
    callback?: EventHandler,
  ): this {
    return eventsImpl.on(this, events, predicateOrCb, callback) as this;
  }

  declare addListener: this['on'];

  /**
   * Like `on()`, but the handler runs at most once and then removes
   * itself.
   *
   * @param events — one or more space-separated event names
   * @param predicateOrCb — the delegation predicate when `callback` is
   *   given, otherwise the handler itself
   * @param callback — the handler, when delegating
   * @returns this core, for chaining
   *
   * @example
   * let count = 0;
   * cy.one('example', () => count++);
   * cy.emit('example');
   * cy.emit('example');
   * console.log(count); // 1
   */
  one(events: string, callback: EventHandler<NodeData, EdgeData>): this;
  /**
   * Like `on()` with delegation, but the handler runs at most once.
   *
   * @param events — one or more space-separated event names
   * @param predicate — `( ele) => boolean` over the event target
   * @param callback — the handler
   * @returns this core, for chaining
   * @example
   * const seen = [];
   * const handler = event => seen.push(event.target.id());
   * cy.one('example', node => node.isNode(), handler);
   * cy.getElementById('a').emit('example');
   * console.log(seen); // ['a']
   */
  one(
    events: string,
    predicate: ElePredicate<NodeData, EdgeData>,
    callback: EventHandler<NodeData, EdgeData>,
  ): this;
  one(
    events: string,
    predicateOrCb?: ElePredicate | EventHandler,
    callback?: EventHandler,
  ): this {
    return eventsImpl.one(this, events, predicateOrCb, callback) as this;
  }

  declare once: this['one'];

  /**
   * Stop listening. Removing a delegated handler takes the same `( events,
   * predicate, handler)` triple it was added with — predicates compare by
   * function identity, so the predicate must be the same function object, not
   * an equivalent one.
   *
   * @param events — one or more space-separated event names
   * @param predicateOrCb — the delegation predicate when `callback` is given,
   * otherwise the handler itself; omit both to remove every handler for
   * `events`
   * @param callback — the handler, when delegating
   * @returns this core, for chaining
   *
   * @example
   * let count = 0;
   * const handler = () => count++;
   * cy.on('example', handler);
   * cy.off('example', handler);
   * cy.emit('example');
   * console.log(count); // 0
   */
  off(events: string, callback?: EventHandler<NodeData, EdgeData>): this;
  /**
   * Remove a delegated handler.  The predicate must be the *same
   * function object* it was registered with — predicates compare by
   * identity, not by structure.
   *
   * @param events — one or more space-separated event names
   * @param predicate — the predicate the handler was added with
   * @param callback — the handler to remove
   * @returns this core, for chaining
   * @example
   * const seen = [];
   * const handler = event => seen.push(event.target.id());
   * cy.on('example', node => node.isNode(), handler);
   * const predicate = node => node.isNode();
   * cy.on('removed', predicate, handler);
   * cy.off('removed', predicate, handler);
   * cy.getElementById('a').emit('removed');
   * console.log(seen); // []
   */
  off(
    events: string,
    predicate: ElePredicate<NodeData, EdgeData>,
    callback: EventHandler<NodeData, EdgeData>,
  ): this;
  off(
    events: string,
    predicateOrCb?: ElePredicate | EventHandler,
    callback?: EventHandler,
  ): this {
    return eventsImpl.off(this, events, predicateOrCb, callback) as this;
  }

  declare removeListener: this['off'];

  /**
   * Remove every listener on the core, including element-bound and
   * delegated ones.
   *
   * @returns this core, for chaining
   * @example
   * let calls = 0;
   * cy.on('example', () => calls++);
   * cy.removeAllListeners();
   * cy.emit('example');
   * console.log(calls); // 0
   */
  removeAllListeners(): this {
    this._emitter.removeAllListeners();

    return this;
  }

  /**
   * Emit an event on the core.
   *
   * **Custom event names are supported API**, which is why `on()` validates
   * none: `cy.emit( 'myevent')` runs handlers registered for `'myevent'`, and
   * the same holds on elements. Names the library itself never emits are
   * therefore
   * legal to register and simply never fire — see `on()` for which those are.
   *
   * @param events — one or more space-separated event names, or an event
   * props object
   * @param extraParams — extra arguments passed to each handler after the
   * event object
   * @returns this core, for chaining
   *
   * @example
   * let observed;
   * cy.one('example', event => { observed = event.type; });
   * cy.emit('example');
   * console.log(observed); // 'example'
   */
  emit(events: string | EventProps, extraParams?: unknown[]): this {
    this._emitter.emit(events, extraParams);

    return this;
  }

  declare trigger: this['emit'];

  /**
   * Resolve once the next matching event fires — the promise form of
   * `one()`.
   *
   * @param events — one or more space-separated event names
   * @param predicate — an optional delegation predicate over the target
   * @returns a promise for the event object
   *
   * @example
   * const next = cy.promiseOn('example');
   * cy.emit('example');
   * console.log((await next).type); // 'example'
   */
  promiseOn(
    events: string,
    predicate?: ElePredicate<NodeData, EdgeData>,
  ): Promise<Event<NodeData, EdgeData>> {
    return new Promise((resolve) => {
      if (predicate != null) {
        this.one(events, predicate, (event) => resolve(event));
      } else {
        this.one(events, (event: Event) => resolve(event));
      }
    });
  }

  declare pon: this['promiseOn'];

  // -- viewport --

  /**
   * Read the current zoom level.
   * @returns the current zoom level as a number
   * @example
   * cy.zoom(1);
   * console.log(cy.zoom()); // 1
   */
  zoom(): number;
  /**
   * Set the zoom level, clamped to zoomRange(). Does nothing when zoomingEnabled() is false.
   * A changed viewport emits a zoom event and a viewport event.
   * @param level — the new zoom level
   * @returns this core, for chaining
   * @example
   * const result = cy.zoom(2);
   * console.log(result === cy); // true
   */
  zoom(level: number): this;
  /**
   * Zoom about a fixed model or rendered position. Does nothing when zoomingEnabled() is false.
   * A changed viewport emits a zoom event and a viewport event.
   * @param options — the level and the position to keep fixed
   * @returns this core, for chaining
   * @example
   * cy.zoom({ level: 2, renderedPosition: { x: 0, y: 0 } });
   * console.log(cy.zoom()); // 2
   */
  zoom(options: ZoomOptions): this;
  /**
   * Read or set zoom when the argument is optional or has a union type.
   * @param zoom — the new level or options; undefined reads the level
   * @returns the current level when reading, this core when setting
   * @example
   * cy.zoom(1);
   * console.log(cy.zoom(undefined)); // 1
   */
  zoom(zoom?: number | ZoomOptions): number | this;
  zoom(zoom?: number | ZoomOptions): number | this {
    if (zoom === undefined) {
      return this._viewport.zoom();
    }

    if (this._zoomingEnabled && this._viewport.setZoom(zoom)) {
      this._emitViewportEvents(['zoom']);
    }

    return this;
  }

  /**
   * Read the current pan offset in rendered CSS pixels.
   * @returns the rendered-space offset
   * @example
   * cy.pan({ x: 40, y: 20 });
   * console.log(cy.pan()); // { x: 40, y: 20 }
   */
  pan(): Position;
  /**
   * Set the pan offset. A no-op while panningEnabled() is false.
   * @param pan — the new rendered-space offset
   * @returns this core, for chaining
   * @example
   * const result = cy.pan({ x: 40, y: 20 });
   * console.log(result === cy); // true
   */
  pan(pan: Position): this;
  /**
   * Get the pan offset, or set it.  Setting is a no-op while
   * `panningEnabled()` is false.
   *
   * @param pan — the new rendered-space offset; omit to read
   * @returns the current pan when reading, this core when setting
   *
   * @example
   * cy.pan({ x: 40, y: 20 });
   * console.log(cy.pan()); // { x: 40, y: 20 }
   */
  pan(pan: Position | undefined): Position | this;
  pan(pan?: Position): Position | this {
    if (pan === undefined) {
      return this._viewport._pan;
    }

    if (this._panningEnabled && this._viewport.setPan(pan)) {
      this._emitViewportEvents(['pan']);
    }

    return this;
  }

  /**
   * Shift the pan by a delta.  A no-op while `panningEnabled()` is false.
   *
   * @param delta — the rendered-space offset to add
   * @returns this core, for chaining
   *
   * @example
   * cy.pan({ x: 0, y: 0 });
   * cy.panBy({ x: 10, y: 5 });
   * console.log(cy.pan()); // { x: 10, y: 5 }
   */
  panBy(delta: Position): this {
    if (this._panningEnabled && this._viewport.panBy(delta)) {
      this._emitViewportEvents(['pan']);
    }

    return this;
  }

  /**
   * Pan and zoom so the given elements fill the viewport.
   *
   * Bounds **include labels by default**, so a fit never clips the text it
   * was asked to show; edge-label terms are conservative, so a fit may
   * slightly over-fit but never under-fits.
   *
   * @param eles — the elements to fit; omit for the whole graph
   * @param padding — rendered-space padding around the box
   * @param options — set includeAnnotations false to fit graph elements alone
   * @returns this core, for chaining
   * @example
   * cy.fit(cy.nodes(), 20);
   * console.log(cy.zoom() > 0); // true
   */
  fit(
    eles?: Collection,
    padding: number = 0,
    options: { includeAnnotations?: boolean } = {},
  ): this {
    return viewportImpl.fit(this, eles, padding, options) as this;
  }

  /**
   * Pan so the given elements are centred, leaving the zoom alone.
   * Bounds include labels, as in `fit()`.
   *
   * @param eles — the elements to centre on; omit for the whole graph
   * @returns this core, for chaining
   * @example
   * cy.center(cy.nodes());
   * console.log(Number.isFinite(cy.pan().x)); // true
   */
  center(eles?: Collection): this {
    return viewportImpl.center(this, eles) as this;
  }

  declare centre: this['center'];

  // -- animation (viewport) --

  /**
   * Animate the viewport (`pan`/`zoom`) over `duration` ms.  Element
   * animation is on the collection (`eles.animate`).  Tweens are
   * CPU-canonical; a data write / manual pan mid-animation is not
   * prevented but will be overwritten by the next tick.
   *
   * @param opts — the viewport targets (`pan`, `panBy`, `zoom`, `fit`,
   *   `center`) plus `duration`, `easing` and `complete`; `fit` beats
   *   `center` beats `panBy` beats `pan`, and `panBy` with `pan` throws
   * @returns this core, for chaining
   * @example
   * cy.animate({ pan: { x: 20, y: 10 }, duration: 100 });
   * cy.stop(true);
   * console.log(cy.pan().x); // 20
   */
  animate(opts: AnimateOptions): this {
    return viewportImpl.animate(this, opts) as this;
  }

  /**
   * Like `animate`, but returns a handle with `play`/`stop`/`promise` —
   * the viewport counterpart of `eles.animation`.
   *
   * @param opts — as {@link animate}; the animation does not start until
   *   `play()`
   * @returns the handle
   *
   * @example
   * const handle = cy.animation({ pan: { x: 20, y: 10 }, duration: 1 });
   * await handle.play();
   * console.log(handle.progress()); // 1
   */
  animation(opts: AnimateOptions): AnimationHandle {
    return viewportImpl.animation(this, opts);
  }

  /**
   * True while the viewport is animating.
   *
   * @returns whether a *viewport* animation (pan/zoom/fit/center) is
   *   running; element animations do not count here — those are
   *   `eles.animated()`
   *
   * @example
   * console.log(cy.animated()); // false
   */
  animated(): boolean {
    return this._animations.isViewportAnimating();
  }

  /**
   * Stop every running viewport animation (animations have no queue).
   *
   * @param jumpToEnd — apply each animation's final values instead of
   * freezing the viewport where the tween reached
   * @returns this core, for chaining
   * @example
   * cy.animate({ pan: { x: 20, y: 10 }, duration: 100 });
   * cy.stop(true);
   * console.log(cy.animated()); // false
   */
  stop(jumpToEnd: boolean = false): this {
    this._animations.stopViewport(jumpToEnd);

    return this;
  }

  /**
   * The model-space rectangle currently visible, as
   * `{ x1, y1, x2, y2, w, h }` — the inverse of the pan/zoom transform
   * applied to the viewport box.
   *
   * @returns the visible extent in model coordinates
   * @see Core#renderedExtent for the same box in rendered coordinates
   *
   * @example
   * cy.zoom(1); cy.pan({ x: 0, y: 0 });
   * console.log(cy.extent().w); // 800
   */
  extent(): Extent {
    return this._viewport.extent();
  }

  /**
   * The rendered (on-screen) viewport rectangle.
   *
   * @returns the container's box in rendered px, anchored at the origin —
   *   the rendered-space counterpart of `extent()`, which is the same box
   *   projected into model coordinates
   * @see Core#extent for the model-coordinate form
   *
   * @example
   * console.log(cy.renderedExtent().w); // 800
   */
  renderedExtent(): Extent {
    return this._viewport.renderedExtent();
  }

  /**
   * Rendered dimensions as { width, height }.
   *
   * @example
   * console.log(cy.size()); // { width: 800, height: 600 }
   */
  size(): { width: number; height: number } {
    return { width: this.width(), height: this.height() };
  }

  /**
   * Get the minimum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @returns the current minZoom value
   *
   * @example
   * console.log(cy.minZoom()); // 1e-50
   */
  minZoom(): number;
  /**
   * Get the minimum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @param zoom — the new minimum
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.minZoom(1e-50);
   * console.log(result === cy); // true
   */
  minZoom(zoom: number): this;
  /**
   * Get the minimum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @param zoom — the new minimum; omit to read
   * @returns the current minimum when reading, this core when setting
   *
   * @example
   * console.log(cy.minZoom()); // 1e-50
   */
  minZoom(zoom?: number): number | this;
  minZoom(zoom?: number): number | this {
    if (zoom === undefined) {
      return this._viewport.minZoom;
    }

    if (this._viewport.setMinZoom(zoom)) {
      this._emitViewportEvents(['zoom']);
    }

    return this;
  }

  /**
   * Get the maximum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @returns the current maxZoom value
   *
   * @example
   * console.log(cy.maxZoom()); // 1e+50
   */
  maxZoom(): number;
  /**
   * Get the maximum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @param zoom — the new maximum
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.maxZoom(1e+50);
   * console.log(result === cy); // true
   */
  maxZoom(zoom: number): this;
  /**
   * Get the maximum zoom, or set it.  Setting re-clamps the current zoom.
   *
   * @param zoom — the new maximum; omit to read
   * @returns the current maximum when reading, this core when setting
   *
   * @example
   * console.log(cy.maxZoom()); // 1e+50
   */
  maxZoom(zoom?: number): number | this;
  maxZoom(zoom?: number): number | this {
    if (zoom === undefined) {
      return this._viewport.maxZoom;
    }

    if (this._viewport.setMaxZoom(zoom)) {
      this._emitViewportEvents(['zoom']);
    }

    return this;
  }

  /**
   * Set both zoom bounds; accepts (min, max) or { min, max }.
   *
   *
   * @param min — the minimum zoom, or an object carrying both bounds
   * @param max — the maximum zoom, when `min` is a number
   * @returns this core, for chaining
   *
   * @example
   * cy.zoomRange(0.5, 4);
   * console.log([cy.minZoom(), cy.maxZoom()]); // [0.5, 4]
   */
  zoomRange(min: number | { min?: number; max?: number }, max?: number): this {
    return viewportImpl.zoomRange(this, min, max) as this;
  }

  /**
   * Set zoom and/or pan together, emitting once.
   *
   * @param opts — the `zoom` and/or `pan` to apply; omitted keys are left
   *   as they are
   * @returns this core, for chaining
   *
   * @example
   * cy.viewport({ zoom: 2, pan: { x: 40, y: 20 } });
   * console.log(cy.zoom()); // 2
   */
  viewport(opts: { zoom?: number; pan?: Position }): this {
    return viewportImpl.viewport(this, opts) as this;
  }

  /**
   * Reset the viewport to zoom 1, pan (0, 0).
   * @example
   * cy.pan({ x: 40, y: 20 });
   * cy.zoom(2);
   * cy.reset();
   * cy.zoom(1);
   * console.log(cy.zoom()); // 1
   */
  reset(): this {
    return this.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
  }

  /**
   * The { zoom, pan } that would fit the given elements — computed, not
   * applied.
   *
   * @param eles — the elements to fit; omit for the whole graph
   * @param padding — rendered px of margin to leave on every side
   * @returns the viewport, or null when there is nothing to fit
   * @internal
   */
  getFitViewport(
    eles?: Collection,
    padding: number = 0,
  ): { zoom: number; pan: Position } | null {
    const bb = this._boundsOf(eles);

    return bb == null ? null : this._viewport.fitViewport(bb, padding);
  }

  /**
   * The pan that would center the given elements.
   *
   * @param eles — the elements to center; omit for the whole graph
   * @param zoom — the zoom to center at; defaults to the current one
   * @returns the pan, or null when there is nothing to center
   * @internal
   */
  getCenterPan(eles?: Collection, zoom?: number): Position | null {
    const bb = this._boundsOf(eles);

    return bb == null ? null : this._viewport.centerPan(bb, zoom);
  }

  /**
   * Async GPU pick at a rendered (CSS px) position; resolves with the element
   * under the point or null (always null when headless — the sync, node-only
   * `cy.nodeAt()` computes headless).
   *
   * Exact: a hit is a point on the drawn element. The pointer gestures
   * additionally apply hit halos (8 rendered px around edges for a
   * mouse, 24 for touch; 2/8 around nodes), so a press can land where this
   * method answers null; the halo belongs to the gesture, not the API.
   *
   * **What wins when elements overlap, as contract**: a non-parent node, then
   * an edge, then a compound parent — the reverse of the drawing order
   * in (parents, edges, leaves), so the answer is always the topmost thing
   * drawn at that point. Nesting depth does not change it: a parent inside
   * another parent still draws under every edge, and among parents the
   * deepest wins. Drawing order is structural; there are no `z-index` or
   * `z-compound-depth` properties.
   *
   * @param x — rendered (CSS px) x, relative to the container
   * @param y — rendered (CSS px) y
   * @returns the element under the point, or null
   *
   * @example
   * // Exact GPU picking returns null on a headless core.
   * console.log(await cy.pick(100, 100)); // null
   */
  async pick(
    x: number,
    y: number,
  ): Promise<Collection<NodeData, EdgeData> | null> {
    return this._renderer != null
      ? this._decodePick(await this._renderer.pick(x, y))
      : null;
  }

  /**
   * Find the topmost node at a rendered position, measured in CSS pixels from
   * the container's top-left corner. Returns null when no node is hit. Use
   * `pick()` to test both nodes and edges asynchronously.
   *
   * Node visibility and level of detail affect the result. In a headless
   * core, the calculation uses the viewport and default rendering thresholds
   * at a device-pixel ratio of 1.
   *
   * @param x — rendered (CSS px) x, relative to the container
   * @param y — rendered (CSS px) y
   * @returns the node under the point, or null (background, an edge only, or
   * a destroyed instance)
   * @see Core#pick for edges and the full draw-order answer
   *
   * @example
   * cy.zoom(1); cy.pan({ x: 0, y: 0 });
   * console.log(cy.nodeAt(0, 0)?.id()); // 'a'
   */
  nodeAt(
    x: number,
    y: number,
  ): Collection<NodeData, EdgeData, NodeData> | null {
    return exportImpl.nodeAt(this, x, y);
  }

  declare pickNode: this['nodeAt'];

  /**
   * Count visible nodes and edges at each level of detail in the current
   * viewport. Resolves after the renderer computes the counts for a frame.
   * Resolves null when headless, destroyed, or when the device is lost before
   * that frame completes.
   *
   * For synchronous geometric containment, use `elementsInBox()` with the
   * bounds returned by `extent()`. That query includes elements regardless of
   * whether they are large enough to draw.
   *
   * @returns `{ nodes, edges }` for the next frame drawn, or null
   *
   * @example
   * // A headless core has no rendered frame to count.
   * console.log(await cy.viewportCounts()); // null
   */
  viewportCounts(): Promise<ViewportCounts | null> {
    return this._renderer?.viewportCounts() ?? Promise.resolve(null);
  }

  /**
   * Decode a renderer pick id to a live element (round 86.2, moved here
   * from the renderer so it speaks slots and ids only).  A GPU pick can
   * be up to two frames stale, so the slot is re-validated against the
   * model before an element handle is made.
   *
   * @param id — the packed pick id (slot + 1; edges carry the namespace
   *   bit), or null/0 for background
   * @returns the element, or null when the id is background or stale
   * @internal
   */
  _decodePick(id: number | null): Collection | null {
    return exportImpl._decodePick(this, id);
  }

  // -- renderer --

  /**
   * The renderer, or null when headless.  Demoted from the public surface
   * in round 90 — v3 marks its equivalent `@internal`, and the one piece
   * of it a consumer was documented to reach, `stats()`, is public as
   * `cy.stats()`.
   *
   * @returns the renderer, or null on a headless instance
   * @internal
   */
  renderer(): RendererLike | null {
    return this._renderer;
  }

  /**
   * The renderer's frame statistics, or null when headless.  The snapshot
   * carries the frame timings, cache hit rates and pass counters — note
   * that `cpuFrameMs` is encode/submit cost only (submission is
   * fire-and-forget), so reconcile fps against `gpuFrameMs`.
   *
   * @returns a {@link RendererStats} snapshot, or null on a headless
   *   instance
   *
   * @example
   * console.log(cy.stats()); // null
   */
  stats(): RendererStats | null {
    return this._renderer?.stats() ?? null;
  }

  /**
   * Re-measure the container, redraw and emit `'resize'` (the redraw is a
   * no-op when headless; the event still fires).
   *
   * **Rarely needed**: a `ResizeObserver` on the container re-measures
   * on every size change and emits `'resize'` itself — once per change, and
   * not again for a change this call already applied — so container size
   * changes are handled automatically. Call it where
   * no observer exists or none can see the change.
   *
   * @returns this core
   * @example
   * // After the graph container changes size, refresh viewport dimensions.
   * cy.resize();
   * console.log(cy.width() > 0); // true
   */
  resize(): this {
    this._renderer?.resize();
    this.emit('resize');

    return this;
  }

  declare invalidateSize: this['resize'];

  // -- image export --

  /**
   * Export editable SVG from a mounted or headless graph. The export uses
   * CPU model positions and styles and includes visible annotations. If a
   * resource is unavailable, the returned warnings describe the fallback.
   *
   * @param options — export dimensions, output, resources and headless metrics
   * @returns the SVG and structured warnings
   * @throws if the options are invalid, the instance is destroyed, or the export is cancelled
   *
   * @example
   * const { output, warnings } = await cy.svg({ full: true });
   * console.log(output.startsWith('<svg') && warnings.length === 0); // true
   */
  svg<O extends SvgExportOptions['output'] = 'string'>(
    options: SvgExportOptions & { output?: O } = {},
  ): Promise<ExportResult<O extends 'blob' ? Blob : string>> {
    return exportSvg(this, options) as Promise<
      ExportResult<O extends 'blob' ? Blob : string>
    >;
  }

  /**
   * Export the rendered graph as a PNG.  Async — the pixels live on the
   * GPU (offscreen render + readback); every output form resolves through the
   * returned promise.
   * Options: `bg`, `full`, `scale` or `maxWidth`/`maxHeight`,
   * `output` ('base64uri' default | 'base64' | 'blob'; 'blob-promise' is
   * an accepted alias of 'blob').  Headless instances reject — there is
   * no renderer to export from.
   *
   * @param options — the export options named above
   * @returns the encoded image and any resource warnings
   *
   * @example
   * // Use a mounted, renderer-ready core.
   * await cy.ready;
   * const { output } = await cy.png({ output: 'blob' });
   * console.log(output.type); // image/png
   */
  png<O extends ExportOptions['output'] = 'base64uri'>(
    options: ExportOptions & { output?: O } = {},
  ): Promise<ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>> {
    return exportImpl._exportImage(this, 'image/png', options) as Promise<
      ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>
    >;
  }

  /**
   * Export as JPEG: as {@link png}, plus `quality` (0..1) and a white
   * default `bg` (JPEG has no alpha channel).
   *
   * @param options — as {@link png}, plus `quality`
   * @returns the encoded image and any resource warnings
   *
   * @example
   * // Use a mounted, renderer-ready core.
   * await cy.ready;
   * const { output } = await cy.jpg({ output: 'blob' });
   * console.log(output.type); // image/jpeg
   */
  jpg<O extends ExportOptions['output'] = 'base64uri'>(
    options: ExportOptions & { output?: O } = {},
  ): Promise<ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>> {
    return exportImpl._exportImage(this, 'image/jpeg', {
      bg: '#fff',
      ...options,
    }) as Promise<
      ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>
    >;
  }

  declare jpeg: this['jpg'];

  // -- graph-level data & scratch (plain objects, not columns) --

  /**
   * Read all graph-level data. Graph data is separate from element data.
   * Binary serialization includes it; constructor loading restores it,
   * while cy.add(buffer) leaves the destination graph's data unchanged.
   * @returns the graph's data object
   * @example
   * cy.data('title', 'Example graph');
   * console.log(cy.data().title); // 'Example graph'
   */
  data(): Record<string, unknown>;
  /**
   * Read one graph-level data value.
   * @param key — the application field to read or write
   * @returns the value, or undefined when the key is unset
   * @example
   * cy.data('title', 'Example graph');
   * console.log(cy.data('title')); // 'Example graph'
   */
  data(key: string): unknown;
  /**
   * Write one graph-level data value. Writes emit a data event.
   * @param key — the application field to read or write
   * @param value — the value to store
   * @returns this core, for chaining
   * @example
   * const result = cy.data('title', 'Example graph');
   * console.log(result === cy); // true
   */
  data(key: string, value: unknown): this;
  /**
   * Merge several graph-level data fields. Writes emit a data event.
   * @param patch — the fields to merge; other fields stay unchanged
   * @returns this core, for chaining
   * @example
   * cy.data({ title: 'Example graph' });
   * console.log(cy.data('title')); // 'Example graph'
   */
  data(patch: Record<string, unknown>): this;
  /**
   * Read or write graph-level data with a tuple of arguments.
   * @param args — no arguments to read the object, a key to read a value,
   * or a key and value or patch object to write
   * @returns the object or value when reading, this core when writing
   * @example
   * console.log(cy.data('missing')); // undefined
   */
  data(
    ...args:
      | []
      | [key: string]
      | [key: string, value: unknown]
      | [patch: Record<string, unknown>]
  ): unknown;
  data(
    ...args: [] | [string] | [string, unknown] | [Record<string, unknown>]
  ): unknown {
    return graphDataImpl._objectAccess(this, this._graphData, args, 'data');
  }

  /**
   * Delete graph-level data keys.  Emits `data` when anything was
   * removed.
   *
   * @returns this core, for chaining
   *
   * @example
   * cy.data('temporary', 1);
   * cy.removeData();
   * console.log(cy.data('temporary')); // undefined
   */
  removeData(): this;
  /**
   * Delete graph-level data keys.  Emits `data` when anything was
   * removed.
   *
   * @param names — space-separated key names; omit to clear everything
   * @returns this core, for chaining
   *
   * @example
   * cy.data('temporary', 1);
   * cy.removeData('temporary');
   * console.log(cy.data('temporary')); // undefined
   */
  removeData(names: string): this;
  /**
   * Delete graph-level data keys.  Emits `data` when anything was
   * removed.
   *
   * @param names — space-separated key names; omit to clear everything
   * @returns this core, for chaining
   *
   * @example
   * cy.data('temporary', 1);
   * cy.removeData('temporary');
   * console.log(cy.data('temporary')); // undefined
   */
  removeData(names?: string): this;
  removeData(names?: string): this {
    return graphDataImpl._objectRemove(
      this,
      this._graphData,
      names,
      'data',
    ) as this;
  }

  declare attr: this['data'];
  declare removeAttr: this['removeData'];

  /**
   * Read all graph-level scratch data. Namespace extension keys, for example
   * '_myExtension'. Scratch is transient, never exported, and emits no events.
   * @returns the graph's scratch data object
   * @example
   * cy.scratch('title', 'Example graph');
   * console.log(cy.scratch().title); // 'Example graph'
   */
  scratch(): Record<string, unknown>;
  /**
   * Read one graph-level scratch data value.
   * @param key — the application field to read or write
   * @returns the value, or undefined when the key is unset
   * @example
   * cy.scratch('title', 'Example graph');
   * console.log(cy.scratch('title')); // 'Example graph'
   */
  scratch(key: string): unknown;
  /**
   * Write one graph-level scratch data value. Scratch writes do not emit events and are never exported.
   * @param key — the application field to read or write
   * @param value — the value to store
   * @returns this core, for chaining
   * @example
   * const result = cy.scratch('title', 'Example graph');
   * console.log(result === cy); // true
   */
  scratch(key: string, value: unknown): this;
  /**
   * Merge several graph-level scratch data fields. Scratch writes do not emit events and are never exported.
   * @param patch — the fields to merge; other fields stay unchanged
   * @returns this core, for chaining
   * @example
   * cy.scratch({ title: 'Example graph' });
   * console.log(cy.scratch('title')); // 'Example graph'
   */
  scratch(patch: Record<string, unknown>): this;
  /**
   * Read or write graph-level scratch data with a tuple of arguments.
   * @param args — no arguments to read the object, a key to read a value,
   * or a key and value or patch object to write
   * @returns the object or value when reading, this core when writing
   * @example
   * console.log(cy.scratch('missing')); // undefined
   */
  scratch(
    ...args:
      | []
      | [key: string]
      | [key: string, value: unknown]
      | [patch: Record<string, unknown>]
  ): unknown;
  scratch(
    ...args: [] | [string] | [string, unknown] | [Record<string, unknown>]
  ): unknown {
    return graphDataImpl._objectAccess(this, this._scratch, args, null);
  }

  /**
   * Delete graph-level scratch keys.
   *
   * @returns this core, for chaining
   *
   * @example
   * cy.scratch('temporary', 1);
   * cy.removeScratch();
   * console.log(cy.scratch('temporary')); // undefined
   */
  removeScratch(): this;
  /**
   * Delete graph-level scratch keys.
   *
   * @param names — space-separated key names; omit to clear everything
   * @returns this core, for chaining
   *
   * @example
   * cy.scratch('temporary', 1);
   * cy.removeScratch('temporary');
   * console.log(cy.scratch('temporary')); // undefined
   */
  removeScratch(names: string): this;
  /**
   * Delete graph-level scratch keys.
   *
   * @param names — space-separated key names; omit to clear everything
   * @returns this core, for chaining
   *
   * @example
   * cy.scratch('temporary', 1);
   * cy.removeScratch('temporary');
   * console.log(cy.scratch('temporary')); // undefined
   */
  removeScratch(names?: string): this;
  removeScratch(names?: string): this {
    return graphDataImpl._objectRemove(
      this,
      this._scratch,
      names,
      null,
    ) as this;
  }

  // -- interaction gating --

  /**
   * Read whether every node is locked (immovable) regardless of its own
   * `locked` flag — the graph-wide override. Turned on mid-tween, every
   * running position tween holds where it got to, as a node locked mid-tween
   * does.
   *
   * @returns the current autolock value
   *
   * @example
   * console.log(cy.autolock()); // false
   */
  autolock(): boolean;
  /**
   * Set whether every node is locked (immovable) regardless of its own
   * `locked` flag — the graph-wide override. Turned on mid-tween, every
   * running position tween holds where it got to, as a node locked mid-tween
   * does.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.autolock(false);
   * console.log(result === cy); // true
   */
  autolock(bool: boolean): this;
  /**
   * Get or set whether every node is locked (immovable) regardless of its own
   * `locked` flag — the graph-wide override. Turned on mid-tween, every
   * running position tween holds where it got to, as a node locked mid-tween
   * does.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.autolock()); // false
   */
  autolock(bool?: boolean): boolean | this;
  autolock(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._autolock;
    }

    if (bool === true && this._autolock !== true) {
      this._animations.lockRefs(null);
    }

    this._autolock = bool;

    return this;
  }

  /**
   * Read whether every node is ungrabbable regardless of its own
   * `grabbable` flag.  Unlike `autolock()`, this blocks only user
   * dragging; programmatic position writes still apply.
   *
   * @returns the current autoungrabify value
   *
   * @example
   * console.log(cy.autoungrabify()); // false
   */
  autoungrabify(): boolean;
  /**
   * Set whether every node is ungrabbable regardless of its own
   * `grabbable` flag.  Unlike `autolock()`, this blocks only user
   * dragging; programmatic position writes still apply.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.autoungrabify(false);
   * console.log(result === cy); // true
   */
  autoungrabify(bool: boolean): this;
  /**
   * Get or set whether every node is ungrabbable regardless of its own
   * `grabbable` flag.  Unlike `autolock()`, this blocks only user
   * dragging; programmatic position writes still apply.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.autoungrabify()); // false
   */
  autoungrabify(bool?: boolean): boolean | this;
  autoungrabify(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._autoungrabify;
    }

    this._autoungrabify = bool;

    return this;
  }

  /**
   * Read whether every element is unselectable regardless of its
   * own `selectable` flag.  Programmatic `select()` still applies.
   *
   * @returns the current autounselectify value
   *
   * @example
   * console.log(cy.autounselectify()); // false
   */
  autounselectify(): boolean;
  /**
   * Set whether every element is unselectable regardless of its
   * own `selectable` flag.  Programmatic `select()` still applies.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.autounselectify(false);
   * console.log(result === cy); // true
   */
  autounselectify(bool: boolean): this;
  /**
   * Get or set whether every element is unselectable regardless of its
   * own `selectable` flag.  Programmatic `select()` still applies.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.autounselectify()); // false
   */
  autounselectify(bool?: boolean): boolean | this;
  autounselectify(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._autounselectify;
    }

    this._autounselectify = bool;

    return this;
  }

  declare autolockNodes: this['autolock'];
  declare autoungrabifyNodes: this['autoungrabify'];

  /**
   * Read whether panning is allowed at all — programmatic `pan()`
   * included.  Use `userPanningEnabled()` to block only the gesture.
   *
   * @returns the current panningEnabled value
   *
   * @example
   * console.log(cy.panningEnabled()); // true
   */
  panningEnabled(): boolean;
  /**
   * Set whether panning is allowed at all — programmatic `pan()`
   * included.  Use `userPanningEnabled()` to block only the gesture.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.panningEnabled(true);
   * console.log(result === cy); // true
   */
  panningEnabled(bool: boolean): this;
  /**
   * Get or set whether panning is allowed at all — programmatic `pan()`
   * included.  Use `userPanningEnabled()` to block only the gesture.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.panningEnabled()); // true
   */
  panningEnabled(bool?: boolean): boolean | this;
  panningEnabled(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._panningEnabled;
    }

    this._panningEnabled = bool;

    return this;
  }

  /**
   * Read whether the user may pan by dragging.  Programmatic
   * `pan()` is unaffected.
   *
   * @returns the current userPanningEnabled value
   *
   * @example
   * console.log(cy.userPanningEnabled()); // true
   */
  userPanningEnabled(): boolean;
  /**
   * Set whether the user may pan by dragging.  Programmatic
   * `pan()` is unaffected.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.userPanningEnabled(true);
   * console.log(result === cy); // true
   */
  userPanningEnabled(bool: boolean): this;
  /**
   * Get or set whether the user may pan by dragging.  Programmatic
   * `pan()` is unaffected.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.userPanningEnabled()); // true
   */
  userPanningEnabled(bool?: boolean): boolean | this;
  userPanningEnabled(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._userPanningEnabled;
    }

    this._userPanningEnabled = bool;

    return this;
  }

  /**
   * Read whether zooming is allowed at all — programmatic `zoom()`
   * included.  Use `userZoomingEnabled()` to block only the gesture.
   *
   * @returns the current zoomingEnabled value
   *
   * @example
   * console.log(cy.zoomingEnabled()); // true
   */
  zoomingEnabled(): boolean;
  /**
   * Set whether zooming is allowed at all — programmatic `zoom()`
   * included.  Use `userZoomingEnabled()` to block only the gesture.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.zoomingEnabled(true);
   * console.log(result === cy); // true
   */
  zoomingEnabled(bool: boolean): this;
  /**
   * Get or set whether zooming is allowed at all — programmatic `zoom()`
   * included.  Use `userZoomingEnabled()` to block only the gesture.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.zoomingEnabled()); // true
   */
  zoomingEnabled(bool?: boolean): boolean | this;
  zoomingEnabled(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._zoomingEnabled;
    }

    this._zoomingEnabled = bool;

    return this;
  }

  /**
   * Read whether the user may zoom by wheel or pinch.
   * Programmatic `zoom()` is unaffected.
   *
   * @returns the current userZoomingEnabled value
   *
   * @example
   * console.log(cy.userZoomingEnabled()); // true
   */
  userZoomingEnabled(): boolean;
  /**
   * Set whether the user may zoom by wheel or pinch.
   * Programmatic `zoom()` is unaffected.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.userZoomingEnabled(true);
   * console.log(result === cy); // true
   */
  userZoomingEnabled(bool: boolean): this;
  /**
   * Get or set whether the user may zoom by wheel or pinch.
   * Programmatic `zoom()` is unaffected.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.userZoomingEnabled()); // true
   */
  userZoomingEnabled(bool?: boolean): boolean | this;
  userZoomingEnabled(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._userZoomingEnabled;
    }

    this._userZoomingEnabled = bool;

    return this;
  }

  /**
   * Whether box selection considers label boxes as well as node bodies (default
   * off). Its sense
   * **follows `boxSelectionMode`**: under `'contain'` the label box must
   * *also* be inside the band, under `'overlap'` a label that merely crosses
   * the band is *enough*.
   *
   * @returns the current boxSelectionIncludesLabels value
   *
   * @example
   * console.log(cy.boxSelectionIncludesLabels()); // false
   */
  boxSelectionIncludesLabels(): boolean;
  /**
   * Whether box selection considers label boxes as well as node bodies (default
   * off). Its sense
   * **follows `boxSelectionMode`**: under `'contain'` the label box must
   * *also* be inside the band, under `'overlap'` a label that merely crosses
   * the band is *enough*.
   *
   * @param bool — the setting to apply
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.boxSelectionIncludesLabels(false);
   * console.log(result === cy); // true
   */
  boxSelectionIncludesLabels(bool: boolean): this;
  /**
   * Whether box selection considers label boxes as well as node bodies (default
   * off). Its sense
   * **follows `boxSelectionMode`**: under `'contain'` the label box must
   * *also* be inside the band, under `'overlap'` a label that merely crosses
   * the band is *enough*.
   *
   * @param bool — the setting to apply; omit to read it
   * @returns the setting, or this when setting
   *
   * @example
   * console.log(cy.boxSelectionIncludesLabels()); // false
   */
  boxSelectionIncludesLabels(bool?: boolean): boolean | this;
  boxSelectionIncludesLabels(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._boxSelectionIncludesLabels;
    }

    this._boxSelectionIncludesLabels = bool;

    return this;
  }

  /**
   * What the box-selection gesture counts as caught: `'contain'` (default)
   * selects only elements wholly inside the band; `'overlap'` selects
   * anything the band touches — a node whose box intersects it, an edge any
   * part of whose drawn path crosses it..
   *
   * Two notes on the boundary. This setting is read by the **gesture** only:
   * `cy.elementsInBox()` stays the pure geometric containment query it has
   * always been, so a programmatic caller's results do not change under
   * *this* setting. And `boxSelectionIncludesLabels` reverses sense with the
   * mode, because it can only mean one thing in each: under 'contain' the
   * label box must *also* be inside, under 'overlap' a label that crosses the
   * band is *enough*.
   *
   * @returns the current boxSelectionMode value
   *
   * @example
   * console.log(cy.boxSelectionMode()); // "contain"
   */
  boxSelectionMode(): BoxSelectionMode;
  /**
   * What the box-selection gesture counts as caught: `'contain'` (default)
   * selects only elements wholly inside the band; `'overlap'` selects
   * anything the band touches — a node whose box intersects it, an edge any
   * part of whose drawn path crosses it..
   *
   * Two notes on the boundary. This setting is read by the **gesture** only:
   * `cy.elementsInBox()` stays the pure geometric containment query it has
   * always been, so a programmatic caller's results do not change under
   * *this* setting. And `boxSelectionIncludesLabels` reverses sense with the
   * mode, because it can only mean one thing in each: under 'contain' the
   * label box must *also* be inside, under 'overlap' a label that crosses the
   * band is *enough*.
   *
   * @param mode — the new mode
   * @returns this core, for chaining
   * @throws if `mode` is neither 'contain' nor 'overlap'
   *
   * @example
   * const result = cy.boxSelectionMode("contain");
   * console.log(result === cy); // true
   */
  boxSelectionMode(mode: BoxSelectionMode): this;
  /**
   * What the box-selection gesture counts as caught: `'contain'` (default)
   * selects only elements wholly inside the band; `'overlap'` selects
   * anything the band touches — a node whose box intersects it, an edge any
   * part of whose drawn path crosses it..
   *
   * Two notes on the boundary. This setting is read by the **gesture** only:
   * `cy.elementsInBox()` stays the pure geometric containment query it has
   * always been, so a programmatic caller's results do not change under
   * *this* setting. And `boxSelectionIncludesLabels` reverses sense with the
   * mode, because it can only mean one thing in each: under 'contain' the
   * label box must *also* be inside, under 'overlap' a label that crosses the
   * band is *enough*.
   *
   * @param mode — the mode to set; omit to read the current one
   * @returns the mode, or this when setting
   * @throws if `mode` is neither 'contain' nor 'overlap'
   *
   * @example
   * console.log(cy.boxSelectionMode()); // "contain"
   */
  boxSelectionMode(mode?: BoxSelectionMode): BoxSelectionMode | this;
  /**
   * What the box-selection gesture counts as caught: `'contain'` (default)
   * selects only elements wholly inside the band; `'overlap'` selects
   * anything the band touches — a node whose box intersects it, an edge any
   * part of whose drawn path crosses it..
   *
   * Two notes on the boundary. This setting is read by the **gesture** only:
   * `cy.elementsInBox()` stays the pure geometric containment query it has
   * always been, so a programmatic caller's results do not change under
   * *this* setting. And `boxSelectionIncludesLabels` reverses sense with the
   * mode, because it can only mean one thing in each: under 'contain' the
   * label box must *also* be inside, under 'overlap' a label that crosses the
   * band is *enough*.
   *
   * @param mode — the mode to set; omit to read the current one
   * @returns the mode, or this when setting
   * @throws if `mode` is neither 'contain' nor 'overlap'
   *
   * @example
   * console.log(cy.boxSelectionMode()); // "contain"
   */

  boxSelectionMode(mode?: BoxSelectionMode): BoxSelectionMode | this {
    if (mode === undefined) {
      return this._boxSelectionMode;
    }

    if (mode !== 'contain' && mode !== 'overlap') {
      throw new Error(
        `Invalid box selection mode '${String(mode)}'; use 'contain' or 'overlap'`,
      );
    }

    this._boxSelectionMode = mode;

    return this;
  }

  /**
   * Read whether the box-selection gesture is available.
   *
   * @returns the current boxSelectionEnabled value
   *
   * @example
   * console.log(cy.boxSelectionEnabled()); // true
   */
  boxSelectionEnabled(): boolean;
  /**
   * Set whether the box-selection gesture is available.
   *
   * @param bool — the new setting
   * @returns this core, for chaining
   *
   * @example
   * const result = cy.boxSelectionEnabled(true);
   * console.log(result === cy); // true
   */
  boxSelectionEnabled(bool: boolean): this;
  /**
   * Get or set whether the box-selection gesture is available.
   *
   * @param bool — the new setting; omit to read
   * @returns the current setting when reading, this core when setting
   *
   * @example
   * console.log(cy.boxSelectionEnabled()); // true
   */
  boxSelectionEnabled(bool?: boolean): boolean | this;
  boxSelectionEnabled(bool?: boolean): boolean | this {
    if (bool === undefined) {
      return this._boxSelectionEnabled;
    }

    this._boxSelectionEnabled = bool;

    return this;
  }

  /**
   * Read the pointer cursor settings.
   * @returns true or false for built-in cursors, or the custom cursor configuration
   * @example
   * console.log(cy.pointerCursors()); // true
   */
  pointerCursors(): boolean | Partial<CursorMap>;
  /**
   * Set the pointer cursors used by gestures.
   * @param cursors — true for built-in cursors, false to disable, or custom cursors
   * @returns this core, for chaining
   * @example
   * const result = cy.pointerCursors(false);
   * console.log(result === cy); // true
   */
  pointerCursors(cursors: boolean | Partial<CursorMap>): this;
  /**
   * Get or set whether the canvas writes CSS cursors for the gesture
   * affordances: `grab` over a draggable node and `grabbing` while it or the
   * background is being dragged, `pointer` over any other interactive
   * element, `crosshair` while box-selecting.
   *
   * Three shapes. `true` (the default) takes the built-in map; `false` means
   * the interaction layer never touches `style.cursor` at all — for an app that
   * sets its own cursors. An object overrides
   * individual entries (`{ pan: 'move' }`) and falls back to the defaults for
   * the rest, where `''` means inherit.
   *
   * Idle over background is `''` rather than `default` for that same reason:
   * the canvas fills its container, so an inline cursor would override the
   * app's own, and an instance with nothing to say says nothing. A touch
   * pointer never gets a cursor either way.
   *
   * @param cursors — the setting to apply; omit to read the current one
   * @returns the setting, or this core when setting
   *
   * @example
   * console.log(cy.pointerCursors()); // true
   */
  pointerCursors(
    cursors?: boolean | Partial<CursorMap>,
  ): boolean | Partial<CursorMap> | this;
  pointerCursors(
    cursors?: boolean | Partial<CursorMap>,
  ): boolean | Partial<CursorMap> | this {
    if (cursors === undefined) {
      return this._pointerCursors;
    }

    this._pointerCursors = cursors;
    // a runtime flip has to reach the canvas now, not at the next pointer
    // event: turning cursors off while one reads `grab` must clear it
    this._pointer?.applyCursor();

    return this;
  }

  /**
   * How user selection composes: 'single' (a tap or box replaces the
   * selection) or 'additive' (taps toggle and boxes add, as if a
   * multiple-select key were always held).
   *
   * @returns the current selectionType value
   * @throws if `type` is neither 'single' nor 'additive'
   *
   * @example
   * console.log(cy.selectionType()); // "single"
   */
  selectionType(): 'single' | 'additive';
  /**
   * How user selection composes: 'single' (a tap or box replaces the
   * selection) or 'additive' (taps toggle and boxes add, as if a
   * multiple-select key were always held).
   *
   * @param type — the new mode
   * @returns this core, for chaining
   * @throws if `type` is neither 'single' nor 'additive'
   *
   * @example
   * const result = cy.selectionType("single");
   * console.log(result === cy); // true
   */
  selectionType(type: 'single' | 'additive'): this;
  /**
   * How user selection composes: 'single' (a tap or box replaces the
   * selection) or 'additive' (taps toggle and boxes add, as if a
   * multiple-select key were always held).
   *
   * @param type — the mode to set; omit to read the current one
   * @returns the mode, or this when setting
   * @throws if `type` is neither 'single' nor 'additive'
   *
   * @example
   * console.log(cy.selectionType()); // "single"
   */
  selectionType(type?: 'single' | 'additive'): ('single' | 'additive') | this;
  /**
   * How user selection composes: 'single' (a tap or box replaces the
   * selection) or 'additive' (taps toggle and boxes add, as if a
   * multiple-select key were always held).
   *
   * @param type — the mode to set; omit to read the current one
   * @returns the mode, or this when setting
   * @throws if `type` is neither 'single' nor 'additive'
   *
   * @example
   * console.log(cy.selectionType()); // "single"
   */

  selectionType(type?: 'single' | 'additive'): ('single' | 'additive') | this {
    if (type === undefined) {
      return this._selectionType;
    }

    if (type !== 'single' && type !== 'additive') {
      throw new Error(
        `Invalid selection type '${String(type)}'; use 'single' or 'additive'`,
      );
    }

    this._selectionType = type;

    return this;
  }
  /**
   * The dbltap/onetap debounce window in ms (default 250).
   *
   *
   * @returns the current multiClickDebounceTime value
   *
   * @example
   * console.log(cy.multiClickDebounceTime()); // 250
   */
  multiClickDebounceTime(): number;
  /**
   * The dbltap/onetap debounce window in ms (default 250).
   *
   *
   * @param ms — the window to set
   * @returns this core, for chaining
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * const result = cy.multiClickDebounceTime(250);
   * console.log(result === cy); // true
   */
  multiClickDebounceTime(ms: number): this;
  /**
   * The dbltap/onetap debounce window in ms (default 250).
   *
   *
   * @param ms — the window to set; omit to read it
   * @returns the window, or this when setting
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * console.log(cy.multiClickDebounceTime()); // 250
   */
  multiClickDebounceTime(ms?: number): number | this;
  /**
   * The dbltap/onetap debounce window in ms (default 250).
   *
   *
   * @param ms — the window to set; omit to read it
   * @returns the window, or this when setting
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * console.log(cy.multiClickDebounceTime()); // 250
   */

  multiClickDebounceTime(ms?: number): number | this {
    if (ms === undefined) {
      return this._multiClickDebounceTime;
    }

    if (typeof ms !== 'number' || !isFinite(ms) || ms < 0) {
      throw new Error(
        `multiClickDebounceTime must be a non-negative number; got '${String(ms)}'`,
      );
    }

    this._multiClickDebounceTime = ms;

    return this;
  }

  /**
   * Wheel-zoom sensitivity: a multiplier on the zoom-per-wheel-tick
   * exponent (default 1).  Non-default values warn once per
   * instance — a custom sensitivity tuned on one mouse/OS
   * zooms unnaturally on others.
   *
   * @returns the current wheelSensitivity value
   *
   * @example
   * console.log(cy.wheelSensitivity()); // 1
   */
  wheelSensitivity(): number;
  /**
   * Wheel-zoom sensitivity: a multiplier on the zoom-per-wheel-tick
   * exponent (default 1).  Non-default values warn once per
   * instance — a custom sensitivity tuned on one mouse/OS
   * zooms unnaturally on others.
   *
   * @param mult — the multiplier to set
   * @returns this core, for chaining
   * @throws if `mult` is not a finite positive number (0 would freeze the
   *   zoom, so the bound is strict where the threshold setters allow 0)
   *
   * @example
   * const result = cy.wheelSensitivity(1);
   * console.log(result === cy); // true
   */
  wheelSensitivity(mult: number): this;
  /**
   * Wheel-zoom sensitivity: a multiplier on the zoom-per-wheel-tick
   * exponent (default 1).  Non-default values warn once per
   * instance — a custom sensitivity tuned on one mouse/OS
   * zooms unnaturally on others.
   *
   * @param mult — the multiplier to set; omit to read it
   * @returns the multiplier, or this when setting
   * @throws if `mult` is not a finite positive number (0 would freeze the
   *   zoom, so the bound is strict where the threshold setters allow 0)
   *
   * @example
   * console.log(cy.wheelSensitivity()); // 1
   */
  wheelSensitivity(mult?: number): number | this;
  /**
   * Wheel-zoom sensitivity: a multiplier on the zoom-per-wheel-tick
   * exponent (default 1).  Non-default values warn once per
   * instance — a custom sensitivity tuned on one mouse/OS
   * zooms unnaturally on others.
   *
   * @param mult — the multiplier to set; omit to read it
   * @returns the multiplier, or this when setting
   * @throws if `mult` is not a finite positive number (0 would freeze the
   *   zoom, so the bound is strict where the threshold setters allow 0)
   *
   * @example
   * console.log(cy.wheelSensitivity()); // 1
   */

  wheelSensitivity(mult?: number): number | this {
    if (mult === undefined) {
      return this._wheelSensitivity;
    }

    if (typeof mult !== 'number' || !isFinite(mult) || mult <= 0) {
      throw new Error(
        `wheelSensitivity must be a positive number; got '${String(mult)}'`,
      );
    }

    if (mult !== 1 && !this._wheelSensitivityWarned) {
      this._wheelSensitivityWarned = true;
      console.warn(
        'You have set a custom wheel sensitivity.  This will make your app zoom unnaturally when using mainstream mice.  You should change this value from the default only if you can guarantee that all your users will use the same hardware and OS configuration as your current machine.',
      );
    }

    this._wheelSensitivity = mult;

    return this;
  }

  /**
   * What a wheel over the canvas does: `'zoom'` (the default) zooms
   * about the cursor; `'pan'` pans by the wheel's delta and emits
   * `scrollpan`, while a ctrl- or meta-wheel — the encoding a trackpad pinch
   * arrives in — still zooms; `'modifier-zoom'` leaves the plain wheel to the
   * page (it scrolls past the graph) and zooms only on a ctrl- or meta-wheel.
   * Every mode honours the toggles (`userZoomingEnabled` gates a zoom,
   * `userPanningEnabled` a pan), and a wheel the settings leave inert is
   * **not** `preventDefault()`ed, so the page scrolls in every mode.
   *
   * @returns the current wheelBehavior value
   * @throws if `mode` is not 'zoom', 'pan' or 'modifier-zoom'
   *
   * @example
   * console.log(cy.wheelBehavior()); // "zoom"
   */
  wheelBehavior(): WheelBehavior;
  /**
   * What a wheel over the canvas does: `'zoom'` (the default) zooms
   * about the cursor; `'pan'` pans by the wheel's delta and emits
   * `scrollpan`, while a ctrl- or meta-wheel — the encoding a trackpad pinch
   * arrives in — still zooms; `'modifier-zoom'` leaves the plain wheel to the
   * page (it scrolls past the graph) and zooms only on a ctrl- or meta-wheel.
   * Every mode honours the toggles (`userZoomingEnabled` gates a zoom,
   * `userPanningEnabled` a pan), and a wheel the settings leave inert is
   * **not** `preventDefault()`ed, so the page scrolls in every mode.
   *
   * @param mode — the behaviour to set
   * @returns this core, for chaining
   * @throws if `mode` is not 'zoom', 'pan' or 'modifier-zoom'
   *
   * @example
   * const result = cy.wheelBehavior("zoom");
   * console.log(result === cy); // true
   */
  wheelBehavior(mode: WheelBehavior): this;
  /**
   * What a wheel over the canvas does: `'zoom'` (the default) zooms
   * about the cursor; `'pan'` pans by the wheel's delta and emits
   * `scrollpan`, while a ctrl- or meta-wheel — the encoding a trackpad pinch
   * arrives in — still zooms; `'modifier-zoom'` leaves the plain wheel to the
   * page (it scrolls past the graph) and zooms only on a ctrl- or meta-wheel.
   * Every mode honours the toggles (`userZoomingEnabled` gates a zoom,
   * `userPanningEnabled` a pan), and a wheel the settings leave inert is
   * **not** `preventDefault()`ed, so the page scrolls in every mode.
   *
   * @param mode — the behaviour to set; omit to read it
   * @returns the behaviour, or this when setting
   * @throws if `mode` is not 'zoom', 'pan' or 'modifier-zoom'
   *
   * @example
   * console.log(cy.wheelBehavior()); // "zoom"
   */
  wheelBehavior(mode?: WheelBehavior): WheelBehavior | this;
  /**
   * What a wheel over the canvas does: `'zoom'` (the default) zooms
   * about the cursor; `'pan'` pans by the wheel's delta and emits
   * `scrollpan`, while a ctrl- or meta-wheel — the encoding a trackpad pinch
   * arrives in — still zooms; `'modifier-zoom'` leaves the plain wheel to the
   * page (it scrolls past the graph) and zooms only on a ctrl- or meta-wheel.
   * Every mode honours the toggles (`userZoomingEnabled` gates a zoom,
   * `userPanningEnabled` a pan), and a wheel the settings leave inert is
   * **not** `preventDefault()`ed, so the page scrolls in every mode.
   *
   * @param mode — the behaviour to set; omit to read it
   * @returns the behaviour, or this when setting
   * @throws if `mode` is not 'zoom', 'pan' or 'modifier-zoom'
   *
   * @example
   * console.log(cy.wheelBehavior()); // "zoom"
   */

  wheelBehavior(mode?: WheelBehavior): WheelBehavior | this {
    if (mode === undefined) {
      return this._wheelBehavior;
    }

    if (mode !== 'zoom' && mode !== 'pan' && mode !== 'modifier-zoom') {
      throw new Error(
        `Invalid wheel behavior '${String(mode)}'; use 'zoom', 'pan' or 'modifier-zoom'`,
      );
    }

    this._wheelBehavior = mode;

    return this;
  }

  /**
   * Css px a mouse/pen press may move and still count as a tap (default 4).
   *
   * @returns the current desktopTapThreshold value
   *
   * @example
   * console.log(cy.desktopTapThreshold()); // 4
   */
  desktopTapThreshold(): number;
  /**
   * Css px a mouse/pen press may move and still count as a tap (default 4).
   *
   * @param px — the new threshold
   * @returns this core, for chaining
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * const result = cy.desktopTapThreshold(4);
   * console.log(result === cy); // true
   */
  desktopTapThreshold(px: number): this;
  /**
   * Css px a mouse/pen press may move and still count as a tap (default 4).
   *
   * @param px — the threshold to set; omit to read it
   * @returns the threshold, or this when setting
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * console.log(cy.desktopTapThreshold()); // 4
   */
  desktopTapThreshold(px?: number): number | this;
  /**
   * Css px a mouse/pen press may move and still count as a tap (default 4).
   *
   * @param px — the threshold to set; omit to read it
   * @returns the threshold, or this when setting
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * console.log(cy.desktopTapThreshold()); // 4
   */

  desktopTapThreshold(px?: number): number | this {
    if (px === undefined) {
      return this._desktopTapThreshold;
    }

    if (typeof px !== 'number' || !isFinite(px) || px < 0) {
      throw new Error(
        `desktopTapThreshold must be a non-negative number; got '${String(px)}'`,
      );
    }

    this._desktopTapThreshold = px;

    return this;
  }

  /**
   * Css px a touch press may move and still count as a tap (default 8).
   *
   * @returns the current touchTapThreshold value
   *
   * @example
   * console.log(cy.touchTapThreshold()); // 8
   */
  touchTapThreshold(): number;
  /**
   * Css px a touch press may move and still count as a tap (default 8).
   *
   * @param px — the new threshold
   * @returns this core, for chaining
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * const result = cy.touchTapThreshold(8);
   * console.log(result === cy); // true
   */
  touchTapThreshold(px: number): this;
  /**
   * Css px a touch press may move and still count as a tap (default 8).
   *
   * @param px — the threshold to set; omit to read it
   * @returns the threshold, or this when setting
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * console.log(cy.touchTapThreshold()); // 8
   */
  touchTapThreshold(px?: number): number | this;
  /**
   * Css px a touch press may move and still count as a tap (default 8).
   *
   * @param px — the threshold to set; omit to read it
   * @returns the threshold, or this when setting
   * @throws if `px` is not a finite non-negative number
   *
   * @example
   * console.log(cy.touchTapThreshold()); // 8
   */

  touchTapThreshold(px?: number): number | this {
    if (px === undefined) {
      return this._touchTapThreshold;
    }

    if (typeof px !== 'number' || !isFinite(px) || px < 0) {
      throw new Error(
        `touchTapThreshold must be a non-negative number; got '${String(px)}'`,
      );
    }

    this._touchTapThreshold = px;

    return this;
  }

  /**
   * Unmoved-press duration before 'taphold' fires, ms (default 500).
   *
   * @returns the current tapholdDuration value
   *
   * @example
   * console.log(cy.tapholdDuration()); // 500
   */
  tapholdDuration(): number;
  /**
   * Unmoved-press duration before 'taphold' fires, ms (default 500).
   *
   * @param ms — the new duration
   * @returns this core, for chaining
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * const result = cy.tapholdDuration(500);
   * console.log(result === cy); // true
   */
  tapholdDuration(ms: number): this;
  /**
   * Unmoved-press duration before 'taphold' fires, ms (default 500).
   *
   * @param ms — the duration to set; omit to read it
   * @returns the duration, or this when setting
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * console.log(cy.tapholdDuration()); // 500
   */
  tapholdDuration(ms?: number): number | this;
  /**
   * Unmoved-press duration before 'taphold' fires, ms (default 500).
   *
   * @param ms — the duration to set; omit to read it
   * @returns the duration, or this when setting
   * @throws if `ms` is not a finite non-negative number
   *
   * @example
   * console.log(cy.tapholdDuration()); // 500
   */

  tapholdDuration(ms?: number): number | this {
    if (ms === undefined) {
      return this._tapholdDuration;
    }

    if (typeof ms !== 'number' || !isFinite(ms) || ms < 0) {
      throw new Error(
        `tapholdDuration must be a non-negative number; got '${String(ms)}'`,
      );
    }

    this._tapholdDuration = ms;

    return this;
  }

  // -- environment --

  /**
   * The type tag `'core'` — the counterpart of a collection's
   * `'collection'`, for code that accepts either.  Demoted in round 90:
   * v3 never documented it (it fed v3's is-checks), and v4 has no
   * caller.
   *
   * @returns `'core'`
   * @internal
   */
  instanceString(): string {
    return 'core';
  }

  /**
   * Whether the render pipeline is usable yet. Always true on a headless
   * instance; on a rendered one this flips when `cy.ready` resolves.
   *
   *
   * @returns true once rendering can proceed
   *
   * @example
   * console.log(cy.isReady()); // true
   */
  isReady(): boolean {
    return this._readyResolved;
  }

  /**
   * Whether this instance has no container and therefore no GPU — the
   * Node-testable mode, in which every model API works and the render, pick
   * and image-export paths are no-ops or reject.
   *
   *
   * @returns true when running headless
   *
   * @example
   * console.log(cy.headless()); // true
   */
  headless(): boolean {
    return this._container == null;
  }

  /**
   * Always true: there is no style-disabled mode, since the columnar model
   * derives geometry from stored style channels rather than treating style as
   * an optional layer. Use this to inspect the instance's style capability.
   *
   *
   * @returns true
   *
   * @example
   * console.log(cy.styleEnabled()); // true
   */
  styleEnabled(): boolean {
    return true;
  }

  /**
   * Whether any node currently has a parent. Worth checking because the
   * compound tier changes paint evaluation and draw order; the renderer pays
   * nothing for compounds while this is false.
   *
   *
   * @returns true when the graph has at least one parent/child relation
   *
   * @example
   * console.log(cy.hasCompoundNodes()); // false
   */
  hasCompoundNodes(): boolean {
    return this._store.hasCompounds();
  }

  /**
   * Whether an element with this id exists, via the O(1) id index — cheaper
   * than `getElementById( id).nonempty()` because no handle is materialized.
   *
   *
   * @param id — the element id
   * @returns true when the graph holds that element
   *
   * @example
   * console.log(cy.hasElementWithId('a')); // true
   */
  hasElementWithId(id: string): boolean {
    return this._store.lookupCode(id) >= 0;
  }

  declare $id: this['getElementById'];

  // round 64: a brevity alias of getElementById, beside $id
  declare byId: this['getElementById'];

  /**
   * The `window` this instance renders into, or null when there is no DOM
   * (Node). Useful for extensions that need the hosting realm.
   *
   *
   * @returns the global window, or null outside a browser
   *
   * @example
   * console.log(cy.window()); // null
   */
  window(): (Window & typeof globalThis) | null {
    return GLOBAL_WINDOW;
  }

  /**
   * The options the instance was constructed with.
   *
   *
   * @returns the caller's own options object, held by reference — not a copy
   * and not a defaults-resolved view, so an option the caller omitted reads
   * back absent rather than as the default in force
   * @example
   * console.log(cy.options().headless); // true
   */
  options(): CytoscapeOptions<NodeData, EdgeData> {
    return this._options;
  }

  /**
   * Export graph elements and graph-level data as a binary buffer. Load it
   * into a new instance with `cytoscape({ elements: buffer })`, or add its
   * elements to an existing instance with `cy.add(buffer)`.
   *
   * The buffer carries element identity, positions, topology, selection and
   * data. It excludes stylesheet, viewport and scratch. Constructor loading
   * applies its graph-level data; `add()` leaves the destination's graph data
   * unchanged.
   *
   * @returns a fresh little-endian buffer, self-contained (every edge
   * endpoint indexes a node in the same payload) and directly loadable —
   * derived geometry is flushed first, so parent boxes are the current ones
   * rather than whatever was last materialized
   *
   * @example
   * const buffer = cy.serialize();
   * const restored = cytoscape({ headless: true, elements: buffer });
   * console.log(restored.nodes().length); // 3
   * restored.destroy();
   */
  serialize(): ArrayBuffer {
    return serializeImpl.serialize(this);
  }

  /**
   * Export a plain-object snapshot containing elements, stylesheet, viewport,
   * interaction settings and graph-level data.
   *
   * This method is export-only: `json(object)` is not supported. Use
   * `patch()` to reconcile incoming element data, `clone()` to copy a live
   * instance, or `serialize()` to save a compact element payload for later
   * loading.
   *
   * @param flat — when true, elements export as one flat array instead of `{
   * nodes, edges }`
   * @returns the exported graph
   * @throws if given anything but a boolean — the guard that catches an
   * attempted `json( obj)` import
   *
   * @example
   * console.log(cy.json().elements.nodes.length); // 3
   */
  json(flat?: boolean): Record<string, unknown> {
    return serializeImpl.json(this, flat);
  }

  /**
   * Make an independent instance holding a copy of this graph — the way to
   * show one graph in two places, e.g. a minimap beside the main view. A
   * second view is a second instance, never a second renderer over one model:
   * each clone has its own sheet, viewport, selection, hover, listeners and
   * `png()`.
   *
   * What is carried: every element through the wire format — ids, data,
   * positions, parents, endpoints, `selected`/`selectable` — plus each
   * element's `locked`/`grabbable`/`pannable` flags, graph-level `data()`,
   * the stylesheet with its bypasses, the viewport (zoom, pan, limits), the
   * gating flags and interaction settings, and the options this instance was
   * built with. `options` overrides any of it: a `container` for the clone
   * (never carried; one container, one renderer), a `style` (the minimap's
   * simplified sheet — which replaces the bypasses too), a `zoom` or `pan`, a
   * `layout` to run on the copy. What is not carried, by design: scratch,
   * running animations and layouts, listeners, and the transient
   * hover/active/grabbed state.
   *
   * `follow` keeps the clone current: each sync is `clone.patch(
   * this.serialize())`, driven by a dirty-stream consumer on this instance
   * and throttled (`{ throttle }` ms, default 50, and never more often than
   * the last sync took). A sync runs only after a change the payload carries
   * — an add, remove, move, data write or reparent; a restyle, hover or
   * selection here costs the clone nothing. The clone **owns its state**:
   * patch never reads selection or flags for a surviving element, so
   * selecting in one view does not select in the other (linked brushing is
   * app wiring over the two instances' events). Positions are this instance's
   * to set: a sync moves a clone's node even where the clone locks it
   * (`autolock`, a locked node). Its own edits to elements are reconciled
   * away at the next sync; its sheet, viewport, bypasses and graph data are
   * never touched. Following stops when either instance is destroyed.
   *
   * @param options — construction options over the carried ones, plus
   * `follow` (`true` or `{ throttle }`)
   * @returns the new instance, built by the same entry as this one
   * @throws if `options` carries `elements` (a clone's elements are this
   * instance's), on a malformed `follow`, and wherever construction throws —
   * a `container` in a build with no renderer, or without WebGPU
   * @example
   * const copy = cy.clone();
   * copy.getElementById('a').data('score', 99);
   * console.log(cy.getElementById('a').data('score')); // 1
   * copy.destroy();
   */
  clone(options?: CloneOptions<NodeData, EdgeData>): Core<NodeData, EdgeData> {
    return cloneImpl.clone(this, options);
  }

  /**
   * Detach the renderer: the instance becomes headless (the model is
   * CPU-canonical, so nothing is lost).  No-op when already headless.
   * @example
   * // Detach a rendered core without removing its graph data.
   * cy.unmount();
   * console.log(cy.nodes().length); // 3
   */
  unmount(): this {
    return lifecycleImpl.unmount(this) as this;
  }

  /**
   * (Re)attach a renderer to a container. Re-mounting to a different
   * container unmounts first; the fresh renderer re-uploads every column from
   * the CPU-canonical model and rebuilds all glyph runs.
   *
   * @param container — the element to render into
   * @returns this
   * @throws if no container is given, if the instance was built directly
   * rather than through the `cytoscape` factory (there is no renderer to
   * attach), if it was built by `cytoscape/headless` or
   * `cytoscape/headless-gpu` (a build with no renderer), or if WebGPU is
   * unavailable — mounting is the one way a headless instance can demand a
   * GPU after construction
   *
   * @example
   * // container is an existing, sized HTML element.
   * cy.mount(document.getElementById('graph'));
   * await cy.ready;
   */
  mount(container: HTMLElement): this {
    return lifecycleImpl.mount(this, container) as this;
  }

  /**
   * Device-loss recovery (round 10 policy): auto-recover once per loss —
   * emit 'devicelost', re-mount a fresh renderer against the same
   * container (the model is CPU-canonical, so everything rebuilds), then
   * emit 'devicerestored'.  If a loss arrives while a recovery is already
   * in flight, or re-acquisition fails, the instance goes headless-dead
   * and emits 'error' (the pre-round-10 behavior).
   */
  _handleDeviceLost(message: string, restored?: Promise<void>): void {
    lifecycleImpl._handleDeviceLost(this, message, restored);
  }

  /**
   * The DOM element this instance renders into, or null when headless or
   * unmounted.
   *
   * @returns the container element, or null
   *
   * @example
   * console.log(cy.container()); // null
   */
  container(): HTMLElement | null {
    return this._container;
  }

  /**
   * The rendered width in CSS px.  Headless instances report the
   * configured `headlessWidth` (default 800), so viewport maths works
   * without a DOM.
   *
   * @returns the viewport width in CSS px
   *
   * @example
   * console.log(cy.width()); // 800
   */
  width(): number {
    return this._container != null
      ? this._container.clientWidth || this._headlessWidth
      : this._headlessWidth;
  }

  /**
   * The rendered height in CSS px.  Headless instances report the
   * configured `headlessHeight` (default 600).
   *
   * @returns the viewport height in CSS px
   *
   * @example
   * console.log(cy.height()); // 600
   */
  height(): number {
    return this._container != null
      ? this._container.clientHeight || this._headlessHeight
      : this._headlessHeight;
  }

  /**
   * Tear the instance down: emit `destroy`, drop every listener, and
   * release the pointer handler and the renderer (with its GPU
   * resources).  Idempotent.  The store is left intact but the instance
   * must not be used afterwards.
   *
   * @returns this core
   * @example
   * cy.destroy();
   * console.log(cy.destroyed()); // true
   */
  destroy(): this {
    return lifecycleImpl.destroy(this) as this;
  }

  /**
   * Whether `destroy()` has run.
   *
   * @returns true once destroyed
   * @example
   * console.log(cy.destroyed()); // false
   * cy.destroy();
   * console.log(cy.destroyed()); // true
   */
  destroyed(): boolean {
    return this._destroyed;
  }

  /**
   * Register an async algorithm run for `destroy()` to cancel (round
   * 128); it leaves the registry when it settles either way.
   *
   * @param run — the handle an algorithm entry returned
   * @returns the same handle
   * @internal
   */
  _trackRun<T>(run: AlgoRun<T>): AlgoRun<T> {
    return lifecycleImpl._trackRun(this, run);
  }

  // -- internals --

  /** Interned singleton handle for a live slot. */
  _ele(group: GroupName, slot: number): Collection {
    const pool = this._pool[group];
    const gen = this._store.table(group).gen[slot];
    let ele = pool[slot];

    if (ele == null || ele._refs[0].gen !== gen) {
      ele = new Collection(this, [this._store.ref(group, slot)], {
        singleton: true,
      });
      pool[slot] = ele;
    }

    return ele;
  }

  /** Handle for a ref that may be stale (prefers the interned pre-removal handle). */
  _eleFromRef(ref: Ref): Collection {
    if (this._store.isCurrent(ref)) {
      return this._ele(ref.group, ref.slot);
    }

    const pooled = this._pool[ref.group][ref.slot];

    if (pooled != null && pooled._refs[0].gen === ref.gen) {
      return pooled;
    }

    return new Collection(this, [ref], { singleton: true });
  }

  /** True when writing any of these data() keys can change the group's computed style. */
  _stylesDependOnData(group: GroupName, keys: string[]): boolean {
    return this._styleEngine.stylesDependOnData(group, keys);
  }

  /** Refresh style channels computed from data() (mapped channels + labels), deferred while batching. */
  _refreshMappedStyles(
    group: GroupName,
    slots: number[],
    keys: string[],
  ): void {
    batchingImpl._refreshMappedStyles(this, group, slots, keys);
    this._checkLegendChange();
  }

  _emitOnEle(
    type: string,
    ele: Collection,
    extraParams?: unknown[],
    props?: Partial<EventProps>,
  ): void {
    eventsImpl._emitOnEle(this, type, ele, extraParams, props);
  }

  // -- annotations --

  /** Add one authored object without joining graph selectors or algorithms.
   * @param definition — kind, geometry, content, application data and optional live links
   * @returns its stable one-annotation collection
   * @throws for duplicate identity, invalid geometry/style or invalid attachments
   * @example
   * const caption = cy.addAnnotation({ kind: 'text', data: { id: 'note' }, text: 'Hello' });
   * console.log(caption.id()); // 'note'
   */
  addAnnotation(definition: AnnotationDefinition): AnnotationCollection {
    const id =
      definition.data?.id == null
        ? elementsImpl._newId(this)
        : String(definition.data.id);
    if (this._store.ids.has(id) || this._store.annotations.records.has(id))
      throw new Error(`Can not create second object with id '${id}'`);
    const d = this._store.annotations.prepare(
      { ...definition, style: annotationStyle(definition.style) },
      id,
    );
    const row = {
      definition: d,
      alive: true,
      selected: false,
      active: false,
      generation: 0,
    };
    validateAttachments(this, row, d);
    const saved = this._store.annotations.add(d);
    const handle = annotationHandle(this, saved);
    this._emitter.emit({ type: 'annotationadd', target: handle });
    return handle;
  }

  /** Read the separate annotation collection in structural paint order.
   * @param query — optional predicate or structured kind/layer/state/data filter
   * @returns annotations, separate from elements()
   * @throws for unknown annotation query keys
   * @example
   * console.log(cy.annotations().length); // 0
   */
  annotations(
    query?: AnnotationPredicate | AnnotationQuery,
  ): AnnotationCollection {
    const all = new AnnotationCollection(this, this._store.annotations.list());
    return query == null ? all : all.filter(query);
  }

  /** Pick an authored object at a model-space point in structural paint order.
   * @param position — model pixels
   * @returns owning annotation or null; visible caption overflow belongs to its owner
   * @example
   * console.log(cy.annotationAt({ x: 10000, y: 10000 })); // null
   */
  annotationAt(position: Position): AnnotationCollection | null {
    return annotationHitAt(this, position)?.annotation ?? null;
  }

  /** Whole-graph visible bounds, including authored objects by default.
   * @param options — set includeAnnotations false to count only graph elements
   * @returns visible model rectangle, or null for an empty view
   * @example
   * console.log(cy.boundingBox({ includeAnnotations: false }).w > 0); // true
   */
  boundingBox(
    options: { includeAnnotations?: boolean } = {},
  ): ReturnType<Collection['boundingBox']> | null {
    return options.includeAnnotations === false
      ? this._store.boundingBox()
      : this._boundsOf();
  }

  /** @internal */
  _loadAnnotations(definitions: AnnotationDefinition[]): void {
    loadAnnotations(this, definitions);
  }

  _hasListeners(type: string): boolean {
    return hasListeners(this._emitter, type);
  }

  _emitViewportEvents(types: string[]): void {
    for (const type of [...types, 'viewport']) {
      this.emit(type);
    }
  }

  /** @internal */
  _boundsOf(eles?: Collection): ReturnType<Collection['boundingBox']> | null {
    return viewportImpl._boundsOf(this, eles);
  }
}

Core.prototype.centre = Core.prototype.center;
Core.prototype.$ = Core.prototype.filter;
Core.prototype.byId = Core.prototype.getElementById;
Core.prototype.addListener = Core.prototype.on;
Core.prototype.removeListener = Core.prototype.off;
Core.prototype.once = Core.prototype.one;
Core.prototype.pon = Core.prototype.promiseOn;
Core.prototype.trigger = Core.prototype.emit;
Core.prototype.$id = Core.prototype.getElementById;
Core.prototype.makeLayout = Core.prototype.layout;
Core.prototype.createLayout = Core.prototype.layout;
Core.prototype.invalidateSize = Core.prototype.resize;
Core.prototype.pickNode = Core.prototype.nodeAt;
Core.prototype.attr = Core.prototype.data;
Core.prototype.removeAttr = Core.prototype.removeData;
Core.prototype.autolockNodes = Core.prototype.autolock;
Core.prototype.autoungrabifyNodes = Core.prototype.autoungrabify;
Core.prototype.jpeg = Core.prototype.jpg;
Core.prototype.gc = Core.prototype.compact;
