/*
The layout extension contract (round 17.5): direct objects, no
registry.

v4 has no `cytoscape.use` and no string registration — an extension
layout is an import the app passes straight in:

    import { Fcose } from 'fcose-gpu';
    cy.layout( { impl: Fcose, animate: true, ... } ).run();

`impl` is a class (constructed with no arguments) or a plain object
implementing `{ run( ctx ), stop?() }`.  `run` may return a promise —
the lifecycle waits for it (the shape a GPU-resident layout needs).
Layout instances stay non-emitters (the round-10 rule): the lifecycle
events — `layoutstart`, `layoutready`, `layoutstop`, with the wrapper
as `event.layout` — fire on the core exactly once per run, whether the
impl uses the discrete finisher or the direct bulk path.

The **LayoutContext** is columnar-first: slot-indexed reads (the live
position column, CSR degrees, edge endpoints, the scope's slots
pre-filtered to unlocked leaves — parents derive from their placed
children, the round-14 rule) and one bulk write, `setPositions`, on
the round-5 slot path (one dirty span, no per-element handles).
Handles stay reachable (`ctx.eles`, `ctx.nodes`) at handle cost — the
contract makes the columnar path the obvious one.  For discrete
layouts, `ctx.layoutPositions( fn )` is the full v3 finisher
(spacingFactor / transform / animate / fit and the lifecycle).
*/

import {
  GROUP_EDGES,
  GROUP_NODES,
  COL,
  FLAG_ALIVE,
  FLAG_LOCKED,
  FLAG_PARENT,
} from '../contract.mjs';
import { computeComponents, packComponentBodies } from './pack.mjs';
import type { Components } from './pack.mjs';
import { nodeDims } from './dims.mjs';
import type { DimsOptions, LayoutNodeDims } from './dims.mjs';
import { layoutUnitRefs } from './scope.mjs';
import type { Core } from '../core.mjs';
import { layoutCancelled, layoutRunOf, openLayoutRun } from './run-state.mjs';
import type { Collection } from '../collection.mjs';
import type {
  CustomLayoutOptions,
  LayoutBaseOptions,
  Position,
} from '../public-types.mjs';

export interface LayoutImpl {
  run(ctx: LayoutContext): void | Promise<void>;
  stop?(): void;
  /**
   * abandon the run: exit the loop *without* landing positions — the wrapper
   * restores the pre-run snapshot once `run` settles. An impl without one is
   * asked to `stop()` instead, and one with neither runs to completion before
   * the wrapper closes the cancelled run.
   */
  cancel?(): void;
  /** heat a running layout back up (118.3): a force layout's
   * `infinite` run ticks only while its field moves, and this asks it
   * to move again — after a programmatic change the run cannot see */
  reheat?(alpha?: number): void;
}

export class LayoutContext {
  // -- scope --

  /**
   * the core being laid out
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.cy === cy); // true
   * } } }).run();
   */
  readonly cy: Core;
  /**
   * the resolved layout options (custom knobs included)
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(!!ctx.options.impl); // true
   * } } }).run();
   */
  readonly options: CustomLayoutOptions;
  private _eles: Collection | null = null;
  private _nodes: Collection | null = null;

  /**
   * The elements included in this layout. For `eles.layout()`, this is the
   * supplied collection; for `cy.layout()`, it is the whole graph.
   * The collection is created on first access and cached for this run.
   *
   * @returns the collection of elements being laid out
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.eles.map(ele => ele.id())); // ["a","b","c","ab","bc"]
   * } } }).run();
   */
  get eles(): Collection {
    return (this._eles ??=
      (this.options.eles as Collection | undefined) ?? this.cy.elements());
  }

  /**
   * The scope's node handles (lazy — see `eles`).
   *
   * @returns the node subset of `eles`, *unfiltered* — unlike
   *   `nodeSlots()`, this keeps locked nodes and compound parents, so a
   *   layout iterating it must apply its own rules
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.nodes.map(ele => ele.id())); // ["a","b","c"]
   * } } }).run();
   */
  get nodes(): Collection {
    return (this._nodes ??= this.eles.nodes());
  }

  /**
   * Drop the cached scope so the next `eles` / `nodes` read the graph
   * as it now is (118.3): a whole-graph scope is materialized once per
   * run, and a force layout's `infinite` run rebuilds its sim on an
   * add or remove.  A subset scope (`eles.layout()`) is the caller's
   * collection and stays what it was.
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   cy.add({ data: { id: 'd' } });
   *   ctx.refreshScope();
   *   console.log(ctx.nodes.length); // 4
   * } } }).run();
   */
  refreshScope(): void {
    if (this.options.eles == null) {
      this._eles = null;
      this._nodes = null;
    }
  }

  /** the discrete finisher ran: its lifecycle covers the run */
  _finisherUsed = false;

  private layout: object;
  private slots: number[] | null = null;

  /**
   * Built by the wrapper, once per run — a layout impl receives one of
   * these and never constructs it.
   *
   * @param cy — the core being laid out
   * @param layout — the wrapper, passed through as `event.layout` on the
   *   lifecycle events
   * @param options — the resolved layout options; `eles` narrows the
   *   scope (from `eles.layout()`), defaulting to the whole graph
   */
  constructor(cy: Core, layout: object, options: CustomLayoutOptions) {
    this.cy = cy;
    this.layout = layout;
    this.options = options;
    // `eles`/`nodes` are lazy getters (34.4): a columnar layout never
    // pays for handles it does not ask for
  }

  // -- columnar reads --

  /**
   * The slots to lay out: the scope's unlocked leaves, plus a collapsed
   * parent when no scoped node lies below it. Locked nodes hold their
   * place; parents with scoped descendants derive from those descendants.
   * Scope order.
   *
   * @returns the slots to place, in exactly `cy.nodes()` order — which is
   *   load-bearing rather than incidental, since grid and circle assign
   *   positions by index, so a different enumeration order is a different
   *   layout
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.nodeSlots()); // [0, 1, 2]
   * } } }).run();
   */
  nodeSlots(): number[] {
    if (this.slots != null) {
      return this.slots;
    }

    const store = this.cy._store;
    const scope = this.options.eles as Collection | undefined;
    const out: number[] = [];

    if (this.cy.autolock() === true) {
      // every node is locked: nothing to place (114.3)
      this.slots = out;

      return out;
    }

    if (scope == null) {
      // Whole graph: walk the store's insertion-order list directly
      // (34.4).  This is the same walk `scanRefsInto` takes — and so the
      // same order `cy.nodes()` produces, which layouts depend on since
      // grid and circle place by index — but in slot space, with no ref
      // allocated and no handle interned.  The mask is the old
      // per-element filter in one test: alive, not a parent (parents
      // derive from their placed children), not locked.
      store.scanSlotsInto(
        out,
        0,
        GROUP_NODES,
        FLAG_ALIVE | FLAG_PARENT | FLAG_LOCKED,
        FLAG_ALIVE,
      );
    } else {
      // Subset scope: the caller already holds the collection, so its
      // refs are the cheap path — still no handles.
      for (const ref of layoutUnitRefs(store, scope._liveRefs())) {
        if (store.hasFlag(GROUP_NODES, ref.slot, FLAG_LOCKED)) {
          continue;
        }

        out.push(ref.slot);
      }
    }

    this.slots = out;

    return out;
  }

  /**
   * The scope's edge slots.
   *
   * @returns every live edge of the scope in `cy.edges()` order, with no
   *   filtering — the counterpart of `nodeSlots()`, which does filter
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.edgeSlots()); // [0, 1]
   * } } }).run();
   */
  edgeSlots(): number[] {
    const scope = this.options.eles as Collection | undefined;
    const out: number[] = [];

    if (scope == null) {
      // whole graph: the order-list walk, as in nodeSlots (34.4)
      this.cy._store.scanSlotsInto(out, 0, GROUP_EDGES, FLAG_ALIVE, FLAG_ALIVE);
    } else {
      for (const ref of scope._liveRefs()) {
        if (ref.group === GROUP_EDGES) {
          out.push(ref.slot);
        }
      }
    }

    return out;
  }

  /**
   * The live position column (x,y interleaved by slot) — read it, write
   * through `setPositions`.
   *
   * @returns the store's own column, not a copy: it changes underneath a
   *   held reference as positions are written, and writing into it
   *   directly bypasses the dirty tracking the renderer depends on
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   const b = ctx.nodeSlots()[1];
   *   console.log(ctx.positions()[b * 2]); // 50
   * } } }).run();
   */
  positions(): Float32Array {
    return this.cy._store.column(COL.NODE_POSITION) as Float32Array;
  }

  /**
   * The live edge endpoint column (source,target node slots).
   *
   * @returns the store's own column, indexed by edge slot — node *slots*,
   *   not ids, so it pairs directly with `positions()` without a lookup
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.endpoints()[0]); // 0
   * } } }).run();
   */
  endpoints(): Uint32Array {
    return this.cy._store.column(COL.EDGE_ENDPOINTS) as Uint32Array;
  }

  /**
   * O(1) degree off the CSR adjacency.
   *
   * @param slot — a node slot, as handed out by `nodeSlots()`
   * @returns its whole-graph degree, loops counted as v3 counts them
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   const slots = ctx.nodeSlots();
   *   console.log(ctx.degreeOf(slots[0])); // 1
   * } } }).run();
   */
  degreeOf(slot: number): number {
    const adj = this.cy._store.adj;

    return adj.outDegree(slot) + adj.inDegree(slot);
  }

  /**
   * The layout boxes of the scope's nodes: slot-parallel node-local extents
   * read off the size, border and label columns — the one reading every
   * built-in spaces by. Labels are included when the run's
   * `nodeDimensionsIncludeLabels` is `true` (115: v3's default again), making
   * the box asymmetric when a label hangs below the body; take `max( -y1,
   * y2)` for a symmetric half. Headless label dimensions are estimates
   * (16.4), exact once a renderer has laid the glyphs.
   *
   * @param slots — the node slots to measure (default `nodeSlots()`)
   * @param options — `includeLabels` (default: the run's option, itself
   * defaulting to false) and `padding` (split half per side)
   * @returns the boxes, parallel to `slots`
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.nodeDimensions().n); // 3
   * } } }).run();
   */
  nodeDimensions(
    slots: ArrayLike<number> = this.nodeSlots(),
    options: DimsOptions = {},
  ): LayoutNodeDims {
    return nodeDims(this.cy._store, slots, {
      includeLabels:
        options.includeLabels ??
        this.options.nodeDimensionsIncludeLabels === true,
      padding: options.padding,
    });
  }

  // -- bounds --

  /**
   * The scope's current bounding box, labels included.
   *
   * @returns `{ x1, y1, x2, y2, w, h }` in model coordinates
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.boundingBox().w); // 130
   * } } }).run();
   */
  boundingBox(): ReturnType<Collection['boundingBox']> {
    return this.eles.boundingBox();
  }

  /**
   * The viewport width in CSS px — what a layout sizing itself to the
   * screen should use.  Headless instances report the configured
   * headless width, so a layout still works without a DOM.
   *
   * @returns the viewport width
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.width()); // 800
   * } } }).run();
   */
  width(): number {
    return this.cy.width() as number;
  }

  /**
   * The viewport height in CSS px.
   *
   * @returns the viewport height
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.height()); // 600
   * } } }).run();
   */
  height(): number {
    return this.cy.height() as number;
  }

  // -- writing positions --

  /**
   * Write model-space coordinates for the supplied node slots. For each index
   * `i`, `xy[i * 2]` and `xy[i * 2 + 1]` are the x and y values for
   * `slots[i]`. Use this helper to keep rendering and compound bounds up to
   * date.
   *
   * @param slots — the node slots to move
   * @param xy — the packed positions: `xy[i*2]`, `xy[i*2+1]` land on
   * `slots[i]`
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   const slots = Array.from(ctx.nodeSlots());
   *   ctx.setPositions(slots, slots.flatMap((slot, i) => [i * 40, 0]));
   * } } }).run();
   * console.log(cy.getElementById('b').position('x')); // 40
   */
  setPositions(slots: number[], xy: number[] | Float32Array): void {
    this.cy._store.setPositions(slots, xy);
  }

  /**
   * The scope's connected components over `nodeSlots()` (* factored out of
   * `packComponents` for layouts that pack their own arrays): union-find over
   * the scope's own edges — an edge with an endpoint outside the scope
   * connects nothing here — indexed by position in `nodeSlots()`.
   *
   * @returns the component assignment, ids in first-seen node order
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   console.log(ctx.components().count); // 1
   * } } }).run();
   */
  components(): Components {
    const slots = this.nodeSlots();
    const n = slots.length;
    const simIndex = new Map<number, number>();

    for (let i = 0; i < n; i++) {
      simIndex.set(slots[i], i);
    }

    const endpoints = this.endpoints();
    const simEdges: number[] = [];

    for (const edgeSlot of this.edgeSlots()) {
      const s = simIndex.get(endpoints[edgeSlot * 2]);
      const t = simIndex.get(endpoints[edgeSlot * 2 + 1]);

      if (s == null || t == null || s === t) {
        continue;
      }

      simEdges.push(s, t);
    }

    return computeComponents(n, Uint32Array.from(simEdges));
  }

  /**
   * Separate the scope's disconnected components: v3's `separateComponents`
   * as a one-call, translation-only post-pass. Per-component bounding boxes
   * at the current positions are shelf-packed largest-first with `spacing`
   * between them, every member translated with its component, and the largest
   * component's centre held fixed — the dominant structure keeps its place
   * and the strays come to it.
   *
   * The boxes are **body** boxes (`nodeDimensions()`, labels included by the
   * run's option), so two singleton components end up `spacing` apart edge to
   * edge rather than centre to centre; `bodies: false` restores the 87.1
   * point boxes.
   *
   * Components are computed over the scope's own edges (an edge with an
   * endpoint outside the scope connects nothing here), and only the
   * `nodeSlots()` nodes move — a locked node neither moves nor holds its
   * component in place, so a scope mixing locked and unlocked members of one
   * component can separate them. The write lands through `setPositions` (one
   * dirty span).
   *
   * @param spacing — the gap between packed component boxes (default 40, the
   * force layout's `componentSpacing` default)
   * @param options — `bodies` (default true) packs the nodes' boxes rather
   * than their positions; `includeLabels` overrides the run's
   * `nodeDimensionsIncludeLabels` for those boxes; `positions` packs that
   * array (2n, parallel to `nodeSlots()`) in place instead of the store — for
   * a layout that lands through `finish()` and must not write positions
   * before the tween starts
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   ctx.packComponents(20);
   *   console.log(ctx.components().count); // 1
   * } } }).run();
   */
  packComponents(
    spacing: number = 40,
    options: {
      bodies?: boolean;
      includeLabels?: boolean;
      positions?: Float32Array | Float64Array;
    } = {},
  ): void {
    const slots = this.nodeSlots();
    const n = slots.length;

    if (n === 0) {
      return;
    }

    const comps = this.components();

    if (comps.count <= 1) {
      return;
    }

    let xy = options.positions;

    if (xy == null) {
      const column = this.positions();

      xy = new Float32Array(n * 2);

      for (let i = 0; i < n; i++) {
        xy[i * 2] = column[slots[i] * 2];
        xy[i * 2 + 1] = column[slots[i] * 2 + 1];
      }
    }

    const extents =
      options.bodies === false
        ? null
        : this.nodeDimensions(slots, { includeLabels: options.includeLabels });

    packComponentBodies(
      n,
      comps.compOf,
      comps.count,
      xy,
      extents,
      spacing,
      true,
    );

    if (options.positions == null) {
      this.setPositions(slots, xy as Float32Array);
    }
  }

  /**
   * The discrete finisher: v3's layoutPositions plumbing over the scope —
   * spacingFactor, transform, animate (with the fit-at-final-positions
   * viewport animation), fit/zoom/pan, and the layoutready/layoutstop events.
   * The wrapper's layoutstart covers the start (no double emit).
   *
   * @param fn — called per scoped node with the node and its index, returning
   * the model position to place it at
   * @param overrides — an impl's own defaults, merged over the run's options
   * Shared options apply consistently to built-in and custom layouts.
   * `ready` and `stop` are never overridden — the wrapper's `stop` is what
   * resolves `promise()`
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   ctx.layoutPositions((node, i) => ({ x: i * 40, y: 0 }), { fit: false });
   * } } }).run();
   * console.log(cy.getElementById('b').position('x')); // 40
   */
  layoutPositions(
    fn: (node: Collection, i: number) => Position,
    overrides: LayoutBaseOptions = {},
  ): void {
    this._finisherUsed = true;
    this.eles.layoutPositions(
      this.layout,
      {
        ...this.options,
        ...overrides,
        ready: this.options.ready,
        stop: this.options.stop,
        eles: this.eles,
        _startEmitted: true,
      } as CustomLayoutOptions,
      fn,
    );
  }

  /**
   * Land computed positions the way a built-in does: the finisher when the
   * run asks for anything it owns — `animate`, `animateFilter`, `transform`,
   * `spacingFactor` — and otherwise the bulk slot write followed by fit /
   * zoom / pan. One rule for flow, force and any extension that computes into
   * an array.
   *
   * @param slots — the node slots the positions land on
   * @param xy — the packed positions: `xy[i*2]`, `xy[i*2+1]` for `slots[i]`
   * @param overrides — the impl's defaults, merged as `layoutPositions`
   * merges them
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   const slots = Array.from(ctx.nodeSlots());
   *   ctx.finish(slots, slots.flatMap((slot, i) => [i * 40, 0]), { fit: false });
   * } } }).run();
   * console.log(cy.getElementById('b').position('x')); // 40
   */
  finish(
    slots: number[],
    xy: ArrayLike<number>,
    overrides: LayoutBaseOptions = {},
  ): void {
    const o = { ...this.options, ...overrides };

    if (
      o.animate === true ||
      o.animateFilter != null ||
      o.transform != null ||
      (o.spacingFactor != null && o.spacingFactor !== 1)
    ) {
      const posOf = new Map<number, Position>();

      for (let i = 0; i < slots.length; i++) {
        posOf.set(slots[i], { x: xy[i * 2], y: xy[i * 2 + 1] });
      }

      this.layoutPositions((node: Collection): Position => {
        const ref = node._eventRef();

        return (
          (ref != null ? posOf.get(ref.slot) : undefined) ??
          (node.position() as Position)
        );
      }, overrides);

      return;
    }

    this.setPositions(slots, xy as number[] | Float32Array);

    if (o.fit !== false) {
      this.cy.fit(this.eles, o.padding ?? 30);
    } else {
      if (o.zoom != null) {
        this.cy.zoom(o.zoom);
      }

      if (o.pan != null) {
        this.cy.pan(o.pan as Position);
      }
    }
  }
}

/** The wrapper cy.layout({ impl }) returns: the builtins' shape plus
 * promise() (resolves at this run's layoutstop). */
export class CustomLayout {
  // -- running a layout --

  /**
   * the resolved options this run was created with
   *
   * @example
   * console.log(!!layout.options.impl); // true
   */
  options: CustomLayoutOptions;

  private cy: Core;
  private impl: LayoutImpl;
  private donePromise: Promise<void> = Promise.resolve();

  /**
   * Wrap a layout impl. Reached through `cy.layout( { impl })` /
   * `eles.layout( { impl })` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — must carry `impl`, a class constructed with no arguments
   * or a plain object, implementing `{ run( ctx), stop?() }`
   * @throws if `impl` is missing, or does not implement `run( ctx)`
   */
  constructor(cy: Core, options: CustomLayoutOptions) {
    const provided = options.impl;
    let impl: LayoutImpl;

    if (typeof provided === 'function') {
      impl = new (provided as new () => LayoutImpl)();
    } else if (provided != null && typeof provided === 'object') {
      impl = provided as LayoutImpl;
    } else {
      throw new Error(`A custom layout needs an impl class or object`);
    }

    if (typeof impl.run !== 'function') {
      throw new Error(`A layout impl must implement run( ctx )`);
    }

    this.cy = cy;
    this.impl = impl;
    this.options = options;
  }

  /**
   * Start the layout. Emits `layoutstart` on the core, calls `impl.run( ctx)`
   * and awaits it if it returns a promise (the shape a GPU-resident layout
   * needs).
   *
   * The lifecycle fires exactly once per run either way: an impl that
   * finishes through `ctx.layoutPositions()` lets the finisher emit
   * `layoutready`/`layoutstop`, and one that writes positions directly has
   * them emitted here instead.
   *
   * @returns this layout, for chaining; await `promise()` for completion
   *
   * @example
   * layout.run();
   * await layout.promise();
   * console.log(cy.nodes().length); // 3
   */
  run(): this {
    const cy = this.cy;
    let resolve!: () => void;
    let reject!: (err: unknown) => void;

    this.donePromise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // marked handled at creation (round 128): a caller who never awaits
    // `promise()` must not see an unhandled rejection when the run is
    // cancelled; one who does still gets the rejection
    this.donePromise.catch(() => undefined);

    const run = openLayoutRun(
      cy,
      this,
      this.options.eles as Collection | undefined,
      this.options.stop,
      () => {
        this.cancel();
      },
    );

    run.onClose = (cancelled) => {
      if (cancelled) {
        reject(layoutCancelled());
      } else {
        resolve();
      }
    };

    const ctx = new LayoutContext(cy, this, this.options);

    cy.emit({ type: 'layoutstart', layout: this });

    Promise.resolve(this.impl.run(ctx)).then(() => {
      run.implSettled = true;

      // closed already: the finisher's lifecycle covered the run, or
      // a destroy closed it
      if (run.closed) {
        return;
      }

      // cancelled while running: the impl has settled, so the snapshot
      // can go back without a late write landing over it
      if (run.cancelled) {
        run.close(true);

        return;
      }

      if (ctx._finisherUsed) {
        return;
      } // its lifecycle covers the run (a tween still closes it)

      this.options.ready?.();
      cy.emit({ type: 'layoutready', layout: this });
      this.options.stop?.();
      cy.emit({ type: 'layoutstop', layout: this });
      run.close(false);
    });

    return this;
  }

  /**
   * Resolves at this run's `layoutstop` (immediately when never run); rejects
   * with `CancelledError` when the run was cancelled — by `cancel()` or by
   * `cy.destroy()`.
   *
   * @returns the run's promise
   *
   * @example
   * layout.run();
   * await layout.promise();
   * console.log(cy.getElementById('b').position('x')); // 40
   */
  promise(): Promise<void> {
    return this.donePromise;
  }

  /**
   * Ask the layout to stop early, by calling the impl's optional `stop()`. An
   * impl without one simply runs to completion. Once the impl has settled and
   * only its finisher tween is in flight, the tween stops where it got to and
   * `layoutstop` fires now, as a built-in's `stop()` does.
   *
   * @returns this layout, for chaining
   * @example
   * layout.run();
   * layout.stop();
   * await layout.promise();
   * console.log(cy.nodes().length); // 3
   */
  stop(): this {
    this.impl.stop?.();

    const run = layoutRunOf(this.cy, this);

    if (run != null && run.implSettled && run.anis.length > 0) {
      run.halt();
    }

    return this;
  }

  /**
   * Abandon the run in flight — the alternative to `stop()`, which keeps what
   * stands. The impl is asked to `cancel()` (or `stop()` when it has no
   * `cancel`), and once its `run` settles the scope's nodes go back to where
   * `run()` found them, a tween under way is dropped where it is, the
   * viewport is left alone, `layoutstop` fires with `cancelled: true`, and
   * `promise()` rejects with `CancelledError`. A layout that is not running
   * is unchanged.
   *
   * @returns this layout, for chaining
   *
   * @example
   * const handle = cy.layout({ impl: { async run() { await Promise.resolve(); } } });
   * handle.run();
   * handle.cancel();
   * let cancelled = false;
   * try { await handle.promise(); }
   * catch (error) { cancelled = error instanceof cytoscape.CancelledError; }
   * console.log(cancelled); // true
   */
  cancel(): this {
    const run = layoutRunOf(this.cy, this);

    if (run == null || run.closed || run.cancelled) {
      return this;
    }

    run.cancelled = true;

    if (this.impl.cancel != null) {
      this.impl.cancel();
    } else {
      this.impl.stop?.();
    }

    // the impl has settled already — only a finisher tween is still
    // running — so nothing later will close the run: close it now
    if (run.implSettled) {
      run.close(true);
    }

    return this;
  }

  /**
   * Heat a running layout back up (118.3), by calling the impl's
   * optional `reheat()`.  A force layout's `infinite` run ticks only
   * while its field is moving and reheats itself on a drag, a moved
   * node and an added or removed element; this is for a change it
   * cannot see — an edge length that changed under a data mapping, a
   * style that resized the boxes.  An impl without one ignores it.
   *
   * @param alpha — the temperature to restore; the force layout's
   *   default is 0.3, d3's drag convention
   * @returns this layout, for chaining
   * @example
   * const force = cy.layout({ name: 'force', infinite: true, executor: 'cpu' });
   * force.run();
   * force.reheat(0.5);
   * force.stop();
   * await force.promise();
   * console.log(cy.nodes().length); // 3
   */
  reheat(alpha?: number): this {
    this.impl.reheat?.(alpha);

    return this;
  }
}
