import {
  GROUP_EDGES,
  GROUP_NODES,
  DATA_TARGET,
  DATA_SOURCE,
  DATA_PARENT,
  DATA_ID,
  FLAG_ACTIVE,
  FLAG_EMPHASIZED,
  FLAG_GRABBABLE,
  FLAG_GRABBED,
  FLAG_LOCKED,
  FLAG_NO_EVENTS,
  FLAG_PANNABLE,
  FLAG_PARENT,
  FLAG_CHILD,
  FLAG_SELECTABLE,
  FLAG_SELECTED,
  FLAG_VISIBLE,
  FLAG_COLLAPSED,
} from './contract.mjs';
import type { GroupName, Ref } from './contract.mjs';
import type { GraphStore } from './store/graph-store.mjs';
import { compileQuery, planMatchesRef } from './matcher.mjs';
import { refQualifier } from './events.mjs';
import type { AnimateOptions, AnimationHandle } from './animation.mjs';
import type { Position } from './types.mjs';
import type {
  DefaultEdgeData,
  FirstClassKey,
  IfTyped,
  Untyped,
} from './data-typing.mjs';
import type { LayoutBaseOptions, LayoutOptions } from './public-types.mjs';
import {
  search as searchImpl,
  dijkstra as dijkstraImpl,
  aStar as aStarImpl,
  bellmanFord as bellmanFordImpl,
  floydWarshallAsync as floydWarshallImpl,
  kruskal as kruskalImpl,
  tarjanStronglyConnected as tarjanImpl,
  hopcroftTarjanBiconnected as hopcroftTarjanImpl,
  hierholzer as hierholzerImpl,
  kargerStein as kargerSteinImpl,
  pageRankAsync as pageRankImpl,
  degreeCentrality as degreeCentralityImpl,
  degreeCentralityNormalized as degreeCentralityNormalizedImpl,
  closenessCentrality as closenessCentralityImpl,
  closenessCentralityNormalizedAsync as closenessCentralityNormalizedImpl,
  betweennessCentralityAsync as betweennessCentralityImpl,
  kMeansAsync as kMeansImpl,
  kMedoidsAsync as kMedoidsImpl,
  fuzzyCMeansAsync as fuzzyCMeansImpl,
  hierarchicalClusteringAsync as hierarchicalClusteringImpl,
  markovClusteringAsync as markovClusteringImpl,
  affinityPropagationAsync as affinityPropagationImpl,
  triangleCountAsync as triangleCountImpl,
  neighborhoodSimilarityAsync as neighborhoodSimilarityImpl,
  katzCentralityAsync as katzCentralityImpl,
  simRankAsync as simRankImpl,
  randomWalkWithRestartAsync as randomWalkWithRestartImpl,
  randomWalkWithRestartProximityAsync as rwrProximityImpl,
  heatDiffusionAsync as heatDiffusionImpl,
  heatKernelAsync as heatKernelImpl,
  effectiveResistanceAsync as effectiveResistanceImpl,
  motifCensusAsync as motifCensusImpl,
} from './algorithms/index.mjs';
import type { AlgoRun } from './algorithms/cancel.mjs';
import type {
  SearchArgs,
  SearchResult,
  DijkstraArgs,
  DijkstraOptions,
  DijkstraResult,
  AStarOptions,
  AStarResult,
  BellmanFordOptions,
  BellmanFordResult,
  FloydWarshallOptions,
  FloydWarshallResult,
  WeightFn,
  TarjanStronglyConnectedResult,
  HopcroftTarjanBiconnectedResult,
  HierholzerArgs,
  HierholzerResult,
  KargerSteinResult,
  PageRankOptions,
  PageRankResult,
  DegreeCentralityOptions,
  DegreeCentralityResult,
  DegreeCentralityNormalizedResult,
  ClosenessCentralityOptions,
  ClosenessCentralityNormalizedResult,
  BetweennessCentralityOptions,
  BetweennessCentralityResult,
  KClusteringOptions,
  FuzzyCMeansResult,
  HierarchicalClusteringOptions,
  MarkovClusteringOptions,
  AffinityPropagationOptions,
  TriangleCountOptions,
  TriangleCountResult,
  NeighborhoodSimilarityOptions,
  NeighborhoodSimilarityResult,
  KatzCentralityOptions,
  KatzCentralityResult,
  SimRankOptions,
  SimRankResult,
  RandomWalkWithRestartOptions,
  RandomWalkWithRestartResult,
  RandomWalkWithRestartProximityResult,
  HeatDiffusionOptions,
  HeatDiffusionResult,
  HeatKernelResult,
  EffectiveResistanceOptions,
  EffectiveResistanceResult,
  MotifCensusOptions,
  MotifCensusResult,
} from './algorithms/index.mjs';
import type { Core } from './core.mjs';
import type { EventHandler } from './emitter.mjs';
import type { Event } from './event.mjs';
import { packRef, assertCollection, refIndex } from './collection/shared.mjs';
import type {
  EleFilterFn,
  ElePositionFn,
  FilterLike,
} from './collection/shared.mjs';
import * as iterationImpl from './collection/iteration.mjs';
import * as filteringImpl from './collection/filtering.mjs';
import * as identityImpl from './collection/identity.mjs';
import * as positionImpl from './collection/position.mjs';
import * as animationImpl from './collection/animation.mjs';
import * as dataImpl from './collection/data.mjs';
import * as styleImpl from './collection/style.mjs';
import * as boundsImpl from './collection/bounds.mjs';
import * as edgeGeometryImpl from './collection/edge-geometry.mjs';
import * as stateImpl from './collection/state.mjs';
import * as manipulationImpl from './collection/manipulation.mjs';
import * as traversalImpl from './collection/traversal.mjs';
import * as hierarchyImpl from './collection/hierarchy.mjs';
import * as layoutImpl from './collection/layout.mjs';
import * as degreeImpl from './collection/degree.mjs';
export type {
  EleFilterFn,
  ElePositionFn,
  FilterLike,
} from './collection/shared.mjs';
/**
 * A collection over the columnar store: an element is a length-1
 * collection, interned per live slot so `eles[0]`, `forEach` args and
 * `same()` behave as expected.  Handles hold `{ group, slot, gen }` refs
 * validated on access; stale refs (removed elements) read as no-ops or
 * `undefined`, though cached `id()`/`group()` stay readable.
 */
export class Collection<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
  Data = NodeData | EdgeData,
> implements Iterable<Collection<NodeData, EdgeData, Data>> {
  [index: number]: Collection<NodeData, EdgeData, Data>;

  // -- basics --

  /**
   * How many elements this collection holds.
   *
   * @example
   * console.log(eles.length); // 5
   */
  length: number;

  _cy: Core;
  /** the owning store, held directly (round 62.5): every accessor read
   * it through a getter chain, which showed on the nanosecond rows */
  _store: GraphStore;
  /** @internal */
  __refs!: Ref[];
  /** the store's compactEpoch this collection last synced against (19.3) */
  private _syncEpoch = -1;
  _id: string | undefined;
  _group: GroupName | undefined;
  /** per-element scratchpad, lazily created on the interned singleton handle */
  _scratch?: Record<string, unknown>;
  /** lazily-built packed-key → first-index map; safe to cache since _refs is immutable */
  _keys?: Map<number, number>;
  /** lazily-built id → index map for indexOfId (round 62.4), cacheable
   * on the same immutability grounds as _keys */
  _idIdx?: Map<string, number>;
  /** the whole-object data() cache (round 62.4), valid while the
   * DataStore epoch, the synthesized-field inputs (parent slot or
   * endpoints) and the ref's generation all hold */
  _dataObj?: {
    epoch: number;
    aux: number;
    gen: number;
    obj: Record<string, unknown>;
  };
  /** the dense handle array behind the iteration family (round 62.5):
   * array-element access holds its speed in every JIT mode where
   * indexed own-property access is bimodal, and _refs immutability
   * makes the cache safe — the handles are the same interned objects
   * either way */
  _eles?: Collection[];
  /** the algorithms' SubgraphView memo (round 62.1), keyed by the
   * store's structureEpoch — sound because membership is _refs (immutable)
   * minus dead refs, and death moves the epoch.  Typed loosely to keep
   * the algorithms layer out of this module's imports. */
  _sgView?: { epoch: number; view: unknown };

  /**
   * The collection's refs, repaired lazily after a slot compaction
   * (19.3): on first access past a new compaction epoch, every stale-
   * but-forwarded ref rewrites in place (fixing all holders of that ref
   * object) and the packed membership cache drops.  The array identity
   * and length never change — dead refs stay dead in place, matching
   * removed-element semantics.
   */
  get _refs(): Ref[] {
    const store = this._store;

    if (this._syncEpoch !== store.compactEpoch) {
      this._syncEpoch = store.compactEpoch;

      const refs = this.__refs;

      for (let i = 0; i < refs.length; i++) {
        store.isCurrent(refs[i]);
      }

      this._keys = undefined;
    }

    return this.__refs;
  }

  set _refs(refs: Ref[]) {
    this.__refs = refs;
    this._syncEpoch = this._cy._store.compactEpoch;
  }

  /**
   * Build a collection over a ref list.  Not part of the public API —
   * collections come from the core (`cy.nodes()`, `cy.$id()`,
   * `cy.collection()`) and from other collections; going through those
   * keeps handle interning and dedupe correct.
   *
   * @param cy — the owning core
   * @param refs — the element refs to hold
   * @param opts — `singleton` for the interned per-slot handle, `unique`
   *   when the refs are already deduped, `live` when they are also known
   *   current (both skip work on the hot path)
   */
  constructor(
    cy: Core,
    refs: Ref[],
    opts: {
      singleton?: boolean;
      unique?: boolean;
      live?: boolean;
      /**
       * interned handles matching `refs` one-for-one: a slice of an existing
       * collection passes its own — they are exactly what re-interning would
       * return, minus the per-element validation the source collection
       * already carries
       */
      handles?: Collection[];
    } = {},
  ) {
    this._cy = cy;
    this._store = cy._store;

    if (opts.handles != null) {
      const handles = opts.handles;

      for (let i = 0; i < handles.length; i++) {
        this[i] = handles[i];
      }

      this._refs = refs;
      this.length = refs.length;

      if (refs.length === 1) {
        this._id = this[0]._id;
        this._group = refs[0].group;
      }

      return;
    }

    if (opts.singleton) {
      const ref = refs[0];

      this._refs = [ref];
      this._id = cy._store.idAt(ref.group, ref.slot);
      this._group = ref.group;
      this[0] = this;
      this.length = 1;

      return;
    }

    let deduped: Ref[];

    if (opts.unique) {
      // trusted internal path: the refs are known distinct (fresh adds,
      // ordered-slot iteration), so skip the refKey/Set dedupe pass
      deduped = refs;

      if (opts.live) {
        // trusted further: the refs are current (store-scan / id-index
        // output), so intern with the pool and gen lookups hoisted out of
        // the per-element path instead of going through _eleFromRef
        const nodePool = cy._pool.nodes;
        const edgePool = cy._pool.edges;

        for (let i = 0; i < refs.length; i++) {
          const ref = refs[i];
          const pool = ref.group === GROUP_NODES ? nodePool : edgePool;
          let ele = pool[ref.slot];

          if (ele == null || ele._refs[0].gen !== ref.gen) {
            ele = new Collection(cy, [ref], { singleton: true });
            pool[ref.slot] = ele;
          }

          this[i] = ele;
        }
      } else {
        for (let i = 0; i < refs.length; i++) {
          this[i] = cy._eleFromRef(refs[i]);
        }
      }
    } else {
      // dedupe while preserving order; intern per-element handles
      const seen = new Set<number>();

      deduped = [];

      let i = 0;

      for (const ref of refs) {
        // intern first: _eleFromRef repairs a compaction-forwarded stale
        // ref in place, so the packed key below is its current identity
        const ele = cy._eleFromRef(ref);
        const key = packRef(ref);

        if (seen.has(key)) {
          continue;
        }

        seen.add(key);
        deduped.push(ref);
        this[i] = ele;
        i++;
      }
    }

    this._refs = deduped;
    this.length = deduped.length;

    if (deduped.length === 1) {
      this._id = this[0]._id;
      this._group = deduped[0].group;
    }
  }

  // -- internals --

  _first(): Ref | undefined {
    return this._refs[0];
  }

  /** the event system's view of this collection (see events.mts) */
  _eventRef(): Ref | null {
    return this.length === 1 ? this._refs[0] : null;
  }

  _liveRefs(): Ref[] {
    return this._refs.filter((ref) => this._store.isCurrent(ref));
  }

  _spawn(refs: Ref[]): Collection {
    return new Collection(this._cy, refs);
  }

  /**
   * Like `_spawn`, but for refs already known to be distinct (a subset of this
   * collection's deduped refs). Skips the dedupe Set build.
   */
  _spawnUnique(refs: Ref[]): Collection {
    return new Collection(this._cy, refs, { unique: true });
  }

  /**
   * Like `_spawnUnique`, but for refs also known to be current (freshly
   * read off the store, e.g. traversal output): interning skips the
   * per-element gen re-validation of `_eleFromRef`.
   */
  _spawnLive(refs: Ref[]): Collection {
    return new Collection(this._cy, refs, { unique: true, live: true });
  }

  /**
   * A cached Map of this collection's packed element keys to their first
   * index, for set membership (`.has()`) and `indexOf` alike.
   * Sound to cache: `_refs` is fixed at construction, and a packed key encodes
   * the ref's own {group, slot, gen}, so it stays valid even as the store
   * mutates. Built lazily — collections that never do a set op or an
   * `indexOf` pay nothing.
   */
  _keySet(): Map<number, number> {
    return (this._keys ??= refIndex(this._refs));
  }

  // -- core reference & identity --

  /**
   * The type tag `'collection'` — the counterpart of the core's
   * `'core'`, for code that accepts either.  Demoted in round 90: v3
   * never documented it, and v4 has no caller.
   *
   * @returns `'collection'`
   * @internal
   */
  instanceString(): string {
    return 'collection';
  }

  /**
   * The core this collection belongs to.
   *
   * @returns the instance that owns these elements — a collection cannot
   *   span two cores, so this is also the identity a set operation
   *   against a foreign collection would violate
   *
   * @example
   * console.log(eles.cy() === cy); // true
   */
  cy(): Core<NodeData, EdgeData> {
    return this._cy;
  }

  /**
   * The renderer, or null when headless.
   *
   * @returns the renderer, or null on a headless instance — the model is
   *   CPU-canonical, so a null renderer costs drawing, picking and image
   *   export and nothing else
   * @internal
   */
  renderer(): Core['_renderer'] {
    return this._cy._renderer;
  }

  /**
   * The first element as a length-1 collection (empty collection when empty).
   *
   * @returns a length-1 collection, or an empty one — v4 has no separate
   *   element type, so this narrows rather than unwraps
   * @internal
   */
  element(): Collection<NodeData, EdgeData, Data> {
    return this.eq(0);
  }

  /**
   * Create an empty collection bound to the same core. Takes no arguments.
   * Use `union()` to build a set from existing elements, or `filter()` to
   * select members of this collection.
   *
   * @returns a fresh empty collection bound to this core — the seed for
   * building a set up by union
   * @throws if called with any argument — use `cy.add()` to insert definitions
   * or set operations to build collections
   *
   * @example
   * console.log(eles.collection().map(ele => ele.id())); // []
   */
  collection(): Collection<NodeData, EdgeData, Data> {
    if (arguments.length > 0) {
      throw new Error(
        'collection() takes no arguments in v4 — it is the empty ' +
          'accumulator.  Build from elements with union() ' +
          '(eles.union( other )), or query with cy.$( query ) / ' +
          'cy.filter( query )',
      );
    }

    return this._cy.collection();
  }

  /**
   * Whether this collection contains an element with the given id.
   *
   *
   * @param id — the element id
   * @returns true when a member has that id
   *
   * @example
   * console.log(eles.hasElementWithId('a')); // true
   */
  hasElementWithId(id: string): boolean {
    return this.getElementById(id).nonempty();
  }

  /**
   * Index of an element within this collection.
   *
   *
   * @param ele — the element to find; only its first element is used
   * @returns the index, or -1 when it is not in this collection
   *
   * @example
   * console.log(eles.indexOf(cy.getElementById('a'))); // 0
   */
  indexOf(ele: Collection): number {
    return identityImpl.indexOf(this, ele);
  }

  /**
   * Position of the element with this id within the collection.
   *
   *
   * @param id — the element id
   * @returns the index, or -1 when absent
   *
   * @example
   * console.log(eles.indexOfId('a')); // 0
   */
  indexOfId(id: string): number {
    return identityImpl.indexOfId(this, id);
  }

  // -- iteration --

  /**
   * The number of elements — the method form of `length`.
   *
   * @returns the element count
   *
   * @example
   * console.log(eles.size()); // 5
   */
  size(): number {
    return this.length;
  }

  /**
   * Whether the collection holds no elements.
   *
   * @returns true when empty
   *
   * @example
   * console.log(eles.empty()); // false
   */
  empty(): boolean {
    return this.length === 0;
  }

  /**
   * Whether the collection holds at least one element.
   *
   * @returns true when non-empty
   *
   * @example
   * console.log(eles.nonempty()); // true
   */
  nonempty(): boolean {
    return this.length > 0;
  }

  /** The interned handles as a cached dense array — the iteration
   * family's backing (round 62.5).  Internal: never handed out (the
   * public form is toArray(), which copies). */
  _arr(): Collection[] {
    return iterationImpl._arr(this);
  }

  /**
   * Call `fn` for each element. Returning `false` from the callback stops the
   * iteration early.
   *
   * With no `thisArg` the callback is plain-called, so `this` is undefined
   * inside it — the callback receives each element as its first argument.
   *
   * @param fn — `( ele, i, eles)`; return `false` to stop
   * @param thisArg — optional receiver for the callback
   * @returns this collection, for chaining
   *
   * @example
   * const ids = [];
   * eles.forEach(ele => ids.push(ele.id()));
   * console.log(ids.length); // 5
   */
  forEach(
    fn: (
      ele: Collection<NodeData, EdgeData, Data>,
      i: number,
      eles: Collection<NodeData, EdgeData, Data>,
    ) => void | false,
    thisArg?: unknown,
  ): this {
    return iterationImpl.forEach(this, fn, thisArg) as this;
  }

  declare each: this['forEach'];

  /**
   * Iterate the members: one interned length-1 handle per element, in
   * collection order — so `for (const ele of eles)`, spread and `Array.from(
   * eles)` work, and `[...eles ][ 0 ] === eles[ 0 ]` (the handles are the
   * same objects indexing returns). Like every collection, the iteration sees
   * the members the collection was made with: a member removed since yields
   * as its stale handle, exactly as `forEach` passes it. v3's collections
   * were not iterable; this is a v4 addition.
   *
   * @returns an iterator over the members' handles
   */
  [Symbol.iterator](): IterableIterator<Collection<NodeData, EdgeData, Data>> {
    return iterationImpl._arr(this)[Symbol.iterator]();
  }

  /**
   * The elements as a plain array of length-1 collections.
   *
   * @returns a new array of the members
   *
   * @example
   * console.log(eles.toArray().map(ele => ele.id())); // ['a', 'b', 'c', 'ab', 'bc']
   */
  toArray(): Collection<NodeData, EdgeData, Data>[] {
    // a fresh copy each call — callers sort and splice what they get —
    // over the cached dense array (round 62.5)
    return this._arr().slice();
  }

  /**
   * A sub-range of the collection, with `Array#slice` semantics
   * (negative indices count from the end).
   *
   * @param start — first index, inclusive
   * @param end — last index, exclusive
   * @returns the sub-range as a new collection
   *
   * @example
   * console.log(eles.slice().map(ele => ele.id())); // ["a","b","c","ab","bc"]
   */
  slice(
    start: number = 0,
    end: number = this.length,
  ): Collection<NodeData, EdgeData, Data> {
    return iterationImpl.slice(this, start, end);
  }

  /**
   * A copy sorted by a comparator. Note that sort order is a property of the
   * *collection*, not of drawing: draw order is structural and there is no
   * `z-index`.
   *
   * @param sortFn — `( a, b)` comparator over length-1 collections; a
   * non-function is ignored and returns this collection unchanged
   * @returns a new, sorted collection
   *
   * @example
   * const sorted = eles.sort((a, b) => a.id().localeCompare(b.id()));
   * console.log(sorted.first().id()); // 'a'
   */
  sort(
    sortFn: (
      a: Collection<NodeData, EdgeData, Data>,
      b: Collection<NodeData, EdgeData, Data>,
    ) => number,
  ): Collection<NodeData, EdgeData, Data> {
    return iterationImpl.sort(this, sortFn);
  }

  /**
   * The element at an index, as a length-1 collection.
   *
   * @param i — the index
   * @returns that element, or an empty collection when out of range
   *
   * @example
   * console.log(eles.eq(0).id()); // 'a'
   */
  eq(i: number): Collection<NodeData, EdgeData, Data> {
    return this[i] ?? this._spawn([]);
  }

  /**
   * The first element, as a length-1 collection.
   *
   * @returns the first element, or an empty collection
   *
   * @example
   * console.log(eles.first().map(ele => ele.id())); // ["a"]
   */
  first(): Collection<NodeData, EdgeData, Data> {
    return this.eq(0);
  }

  /**
   * The last element, as a length-1 collection.
   *
   * @returns the last element, or an empty collection
   *
   * @example
   * console.log(eles.last().map(ele => ele.id())); // ["bc"]
   */
  last(): Collection<NodeData, EdgeData, Data> {
    return this.eq(this.length - 1);
  }

  /**
   * Map each element through `fn` into a plain array.
   *
   * @param fn — `( ele, i, eles)`
   * @param thisArg — optional receiver for the callback
   * @returns an array of the results
   *
   * @example
   * console.log(cy.nodes().map(node => node.id())); // ['a', 'b', 'c']
   */
  map<T>(
    fn: (
      ele: Collection<NodeData, EdgeData, Data>,
      i: number,
      eles: Collection<NodeData, EdgeData, Data>,
    ) => T,
    thisArg?: unknown,
  ): T[] {
    return iterationImpl.map(this, fn, thisArg);
  }

  /**
   * Whether any element satisfies the predicate. Short-circuits.
   *
   * @param fn — `( ele, i, eles) => boolean`
   * @param thisArg — optional receiver for the callback
   * @returns true when at least one element matches
   *
   * @example
   * console.log(eles.some(ele => ele.isEdge())); // true
   */
  some(fn: EleFilterFn<NodeData, EdgeData, Data>, thisArg?: unknown): boolean {
    return iterationImpl.some(this, fn, thisArg);
  }

  /**
   * Whether every element satisfies the predicate. Short-circuits, and is
   * vacuously true for an empty collection.
   *
   * @param fn — `( ele, i, eles) => boolean`
   * @param thisArg — optional receiver for the callback
   * @returns true when all elements match
   *
   * @example
   * console.log(cy.nodes().every(ele => ele.isNode())); // true
   */
  every(fn: EleFilterFn<NodeData, EdgeData, Data>, thisArg?: unknown): boolean {
    return iterationImpl.every(this, fn, thisArg);
  }

  // -- identity --

  /**
   * The first element's id.  Cached on the handle, so it stays readable
   * after the element is removed.
   *
   * @returns the id, or undefined when the collection is empty
   *
   * @example
   * console.log(eles.id()); // "a"
   */
  id(): string | undefined {
    return this[0]?._id;
  }

  /**
   * The first element's group.  Cached on the handle, so it stays
   * readable after removal.
   *
   * @returns `'nodes'` or `'edges'`, or undefined when empty
   *
   * @example
   * console.log(eles.group()); // "nodes"
   */
  group(): GroupName | undefined {
    return this[0]?._group;
  }

  /**
   * Plain-object form of the first element (undefined when empty).
   *
   * @returns the definition-form object for the **first** element, or
   *   undefined when the collection is empty; it round-trips through
   *   `cy.add()`, which is the supported restore path because `cy.json()` is
   * export-only
   *
   * @example
   * console.log(cy.getElementById('a').json().data.id); // 'a'
   */
  json(): Record<string, unknown> | undefined {
    return identityImpl.json(this);
  }

  /**
   * Plain-object form of every element.
   *
   * @returns one object per element, in collection order — the plural of
   *   `json()`, not a graph-level export
   *
   * @example
   * console.log(eles.jsons().map(def => def.data.id)); // ['a', 'b', 'c', 'ab', 'bc']
   */
  jsons(): (Record<string, unknown> | undefined)[] {
    const out: (Record<string, unknown> | undefined)[] = [];

    for (let i = 0; i < this.length; i++) {
      out.push(this[i].json());
    }

    return out;
  }

  /**
   * Whether the first element is a node.
   *
   * @returns true for a node
   *
   * @example
   * console.log(eles.isNode()); // true
   */
  isNode(): boolean {
    return this.group() === GROUP_NODES;
  }

  /**
   * Whether the first element is an edge.
   *
   * @returns true for an edge
   *
   * @example
   * console.log(eles.isEdge()); // false
   */
  isEdge(): boolean {
    return this.group() === GROUP_EDGES;
  }

  /**
   * Whether the first element is a self-loop — an edge whose source and
   * target are the same node.
   *
   * @returns true for a loop edge; false for nodes and removed elements
   *
   * @example
   * console.log(eles.isLoop()); // false
   */
  isLoop(): boolean {
    return identityImpl._isLoop(this, true);
  }

  /**
   * Whether the first element is a non-loop edge.
   *
   * @returns true for an edge between two distinct nodes
   *
   * @example
   * console.log(eles.isSimple()); // false
   */
  isSimple(): boolean {
    return identityImpl._isLoop(this, false);
  }

  /**
   * Whether the first element has been removed from the graph.  A
   * removed element's handle stays usable — reads are no-ops or
   * undefined, and the cached `id()`/`group()` remain readable.
   *
   * @returns true when the element is no longer in the graph
   *
   * @example
   * console.log(eles.removed()); // false
   */
  removed(): boolean {
    // raw first ref + isCurrent (round 62.5b): isCurrent repairs a
    // forwarded ref itself, so the _refs getter's whole-array sync is
    // more than this one-ref liveness test needs
    const ref = this.__refs[0];

    return ref == null ? false : !this._store.isCurrent(ref);
  }

  /**
   * Whether the first element is still in the graph — the complement of
   * `removed()`.
   *
   * @returns true when the element is live
   *
   * @example
   * console.log(eles.inside()); // true
   */
  inside(): boolean {
    const ref = this.__refs[0];

    return ref == null ? false : this._store.isCurrent(ref);
  }

  // -- comparison --

  /**
   * Whether both collections hold exactly the same elements, ignoring
   * order.
   *
   * @param other — the collection to compare against
   * @returns true when the element sets are equal
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').same(other)); // false
   */
  same(other: Collection): boolean {
    return identityImpl.same(this, other);
  }

  /**
   * Whether the two collections share at least one element.
   *
   * @param other — the collection to compare against
   * @returns true when the sets intersect
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').anySame(other)); // false
   */
  anySame(other: Collection): boolean {
    return identityImpl.anySame(this, other);
  }

  /**
   * Whether every element of `other` is also in this collection.
   *
   * @param other — the candidate subset
   * @returns true when `other` is contained
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').contains(other)); // false
   */
  contains(other: Collection): boolean {
    return identityImpl.contains(this, other);
  }

  declare has: this['contains'];
  declare equal: this['same'];
  declare equals: this['same'];

  /**
   * Whether every element of `other` is in this collection's neighborhood.
   *
   * @param other — the elements to test
   * @returns true when all of them are neighbors
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').allAreNeighbors(other)); // true
   */
  allAreNeighbors(other: Collection): boolean {
    assertCollection(other, 'allAreNeighbors', this._cy);

    const nhood = this.neighborhood();

    return other.every((ele) => nhood.hasElementWithId(ele.id() as string));
  }

  declare allAreNeighbours: this['allAreNeighbors'];

  /**
   * Whether every element matches the criterion.
   *
   * @param criterion — a query object or an `( ele) => boolean` predicate
   * (selector strings are not accepted)
   * @returns true when all elements match
   *
   * @example
   * console.log(cy.nodes().allAre(ele => ele.isNode())); // true
   */
  allAre(
    criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>,
  ): boolean {
    if (typeof criterion === 'function') {
      return this.every(criterion);
    }

    const plan = compileQuery(criterion);

    return this._refs.every((ref) => planMatchesRef(this._store, ref, plan));
  }

  /**
   * Whether any element matches the criterion.
   *
   * @param criterion — a query object or an `( ele) => boolean` predicate
   * @returns true when at least one element matches
   *
   * @example
   * console.log(cy.getElementById('a').is(ele => ele.id() === 'a')); // true
   */
  is(
    criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>,
  ): boolean {
    if (typeof criterion === 'function') {
      return this.some(criterion);
    }

    const plan = compileQuery(criterion);

    return this._refs.some((ref) => planMatchesRef(this._store, ref, plan));
  }

  // -- building and filtering --

  /**
   * The union of the two collections, deduped.
   *
   * @param other — the collection to add
   * @returns a new collection holding both sets
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').union(other).map(ele => ele.id())); // ["a","b"]
   */
  union<OtherData = Data>(
    other: Collection<NodeData, EdgeData, OtherData>,
  ): Collection<NodeData, EdgeData, Data | OtherData> {
    assertCollection(other, 'union', this._cy);

    return this._spawn([...this._refs, ...other._refs]);
  }

  declare u: this['union'];
  declare or: this['union'];
  declare add: this['union'];
  declare merge: this['union'];

  /**
   * This collection's elements that are not in `other`.
   *
   * @param other — the collection to subtract
   * @returns a new collection
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').difference(other).map(ele => ele.id())); // ["a"]
   */
  difference(other: Collection): Collection<NodeData, EdgeData, Data> {
    assertCollection(other, 'difference', this._cy);

    const keys = other._keySet();

    return this._spawnUnique(
      this._refs.filter((ref) => !keys.has(packRef(ref))),
    );
  }

  declare not: this['difference'];
  declare subtract: this['difference'];
  declare unmerge: this['difference'];
  declare relativeComplement: this['difference'];

  /**
   * The elements present in both collections.
   *
   * @param other — the collection to intersect with
   * @returns a new collection
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').intersection(other).map(ele => ele.id())); // []
   */
  intersection(other: Collection): Collection<NodeData, EdgeData, Data> {
    assertCollection(other, 'intersection', this._cy);

    const keys = other._keySet();

    return this._spawnUnique(
      this._refs.filter((ref) => keys.has(packRef(ref))),
    );
  }

  declare intersect: this['intersection'];
  declare and: this['intersection'];

  /**
   * The elements in exactly one of the two collections.
   *
   * @param other — the other collection
   * @returns a new collection
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').symmetricDifference(other).map(ele => ele.id())); // ["a","b"]
   */
  symmetricDifference<OtherData = Data>(
    other: Collection<NodeData, EdgeData, OtherData>,
  ): Collection<NodeData, EdgeData, Data | OtherData> {
    return filteringImpl.symmetricDifference(this, other);
  }

  declare symdiff: this['symmetricDifference'];
  declare xor: this['symmetricDifference'];

  /**
   * The subset matching the criterion.
   *
   * A structured **query object** is answered directly off the flags column —
   * no per-element handles and no closures — while a **predicate function**
   * is called per element. Pass either of these two forms; selector strings are
   * not accepted.
   *
   * @param criterion — a query object (`{ selected: true }`, `{ data: { weight:
   * { gt: 0.5 } } }`, …) or an `( ele, i, eles) => boolean` predicate
   * @param thisArg — optional receiver, for the predicate form
   * @returns a new collection of the matching elements
   * @throws if a query object carries an unknown key — a typo must not silently
   * match everything
   * @example
   * cy.getElementById('a').select();
   * console.log(cy.nodes().filter({ selected: true }).map(node => node.id())); // ['a']
   */
  filter(
    criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>,
    thisArg?: unknown,
  ): Collection<NodeData, EdgeData, Data> {
    return filteringImpl.filter(this, criterion, thisArg);
  }

  /**
   * The nodes in this collection, optionally filtered.
   *
   * @param criterion — a query object or predicate; omit for all nodes
   * @returns a new collection of nodes
   *
   * @example
   * console.log(eles.nodes().map(ele => ele.id())); // ["a","b","c"]
   */
  nodes(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    const nodes = this._spawnUnique(
      this._refs.filter((ref) => ref.group === GROUP_NODES),
    );

    return criterion == null ? nodes : nodes.filter(criterion);
  }

  /**
   * The edges in this collection, optionally filtered.
   *
   * @param criterion — a query object or predicate; omit for all edges
   * @returns a new collection of edges
   *
   * @example
   * console.log(eles.edges().map(ele => ele.id())); // ["ab","bc"]
   */
  edges(
    criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, EdgeData> {
    const edges = this._spawnUnique(
      this._refs.filter((ref) => ref.group === GROUP_EDGES),
    );

    return criterion == null ? edges : edges.filter(criterion);
  }

  /**
   * Find a member by id. This is a linear scan of the collection; use
   * `cy.$id( id)` for the O(1) whole-graph index.
   *
   * @param id — the element id
   * @returns a collection of one element, or an empty collection
   *
   * @example
   * console.log(eles.getElementById('a').id()); // 'a'
   */
  getElementById(id: string): Collection<NodeData, EdgeData, Data> {
    for (let i = 0; i < this.length; i++) {
      if (this[i]._id === id) {
        return this[i];
      }
    }

    return this._spawn([]);
  }

  /** Split into { nodes, edges }.
   *
   * @internal */
  byGroup(): {
    nodes: Collection<NodeData, EdgeData, NodeData>;
    edges: Collection<NodeData, EdgeData, EdgeData>;
  } {
    return { nodes: this.nodes(), edges: this.edges() };
  }

  /**
   * All elements of the graph not in this collection.
   *
   * @returns the complement against the **whole graph**, not against any
   *   enclosing collection — which is what the `absolute` in the name is
   *   distinguishing
   *
   * @example
   * console.log(eles.absoluteComplement().map(ele => ele.id())); // []
   */
  absoluteComplement(): Collection<NodeData, EdgeData> {
    return this._cy.elements().difference(this);
  }

  declare complement: this['absoluteComplement'];
  declare abscomp: this['absoluteComplement'];

  /**
   * Three-way set difference against another collection.
   *
   * @param other — the collection to compare with
   * @returns `{ left: only in this, right: only in other, both: in both }`
   *
   * @example
   * const result = cy.getElementById('a').diff(cy.getElementById('b'));
   * console.log(result.both.length); // 0
   */
  diff<OtherData = Data>(
    other: Collection<NodeData, EdgeData, OtherData>,
  ): {
    left: Collection<NodeData, EdgeData, Data>;
    right: Collection<NodeData, EdgeData, OtherData>;
    both: Collection<NodeData, EdgeData, Data>;
  } {
    return filteringImpl.diff(this, other);
  }

  /**
   * Fold the collection into a single value.
   *
   * @param fn — `( accumulator, ele, i, eles)`
   * @param initial — the starting accumulator (required, unlike
   * `Array#reduce`)
   * @returns the final accumulator
   *
   * @example
   * const count = eles.reduce((sum, ele) => sum + (ele.isNode() ? 1 : 0), 0);
   * console.log(count); // 3
   */
  reduce<T>(
    fn: (
      acc: T,
      ele: Collection<NodeData, EdgeData, Data>,
      i: number,
      eles: Collection<NodeData, EdgeData, Data>,
    ) => T,
    initial: T,
  ): T {
    return filteringImpl.reduce(this, fn, initial);
  }

  /**
   * The element maximizing `valFn`, with its value.
   *
   * @param valFn — `( ele, i, eles) => number`
   * @param thisArg — optional receiver for the callback
   * @returns `{ value, ele }`, or `{ value: -Infinity, ele: undefined }` when
   * the collection is empty
   *
   * @example
   * const result = cy.nodes().max(node => node.data('score'));
   * console.log(result.value); // 3
   */
  max(
    valFn: (
      ele: Collection<NodeData, EdgeData, Data>,
      i: number,
      eles: Collection<NodeData, EdgeData, Data>,
    ) => number,
    thisArg?: unknown,
  ): { value: number; ele: Collection<NodeData, EdgeData, Data> | undefined } {
    return filteringImpl._extremum(this, valFn, thisArg, 1);
  }

  /**
   * The element minimizing `valFn`, with its value.
   *
   * @param valFn — `( ele, i, eles) => number`
   * @param thisArg — optional receiver for the callback
   * @returns `{ value, ele }`, or `{ value: Infinity, ele: undefined }` when
   * the collection is empty
   *
   * @example
   * const result = cy.nodes().min(node => node.data('score'));
   * console.log(result.value); // 1
   */
  min(
    valFn: (
      ele: Collection<NodeData, EdgeData, Data>,
      i: number,
      eles: Collection<NodeData, EdgeData, Data>,
    ) => number,
    thisArg?: unknown,
  ): { value: number; ele: Collection<NodeData, EdgeData, Data> | undefined } {
    return filteringImpl._extremum(this, valFn, thisArg, -1);
  }

  // -- position and dimensions --

  /**
   * Read the first element's position in model coordinates.
   * @returns the first element's position, or undefined when empty
   * @example
   * console.log(cy.getElementById('a').position()); // { x: 0, y: 0 }
   */
  position(): Position | undefined;
  /**
   * Read one coordinate of the first element.
   * @param dim — the coordinate, 'x' or 'y'
   * @returns the first element's coordinate, or undefined when empty
   * @example
   * console.log(cy.getElementById('a').position('x')); // 0
   */
  position(dim: string): number | undefined;
  /**
   * Set the position on every unlocked node.
   * @param position — the coordinates to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.position({ x: 20, y: 10 });
   * console.log(result === eles); // true
   */
  position(position: Position): this;
  /**
   * Set one coordinate on every unlocked node.
   * @param dim — the coordinate, 'x' or 'y'
   * @param value — the coordinate to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.position('x', 20);
   * console.log(result === eles); // true
   */
  position(dim: string, value: number): this;
  /**
   * Read the first element's model-space position, or write the position of
   * every live, unlocked node in the collection. Compound parent positions
   * are derived from their children.
   *
   * During an offloaded position animation, the read reflects the last drawn
   * frame. Bounding-box scans may still see the animation's starting
   * positions until it settles. During a live GPU force layout, positions may
   * remain stale until completion. Width and other geometry reads remain
   * synchronous.
   *
   * @param dim — `'x'` or `'y'` to read/write one axis, or a `{ x, y }`
   * object to write both; omit to read the pair
   * @param value — the new coordinate, with the `'x'`/`'y'` form
   * @returns the position or coordinate when reading (undefined for edges and
   * removed elements), this collection when writing
   *
   * @example
   * cy.getElementById('a').position({ x: 20, y: 10 });
   * console.log(cy.getElementById('a').position()); // { x: 20, y: 10 }
   */
  position(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this;
  position(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this {
    return this._positionImpl(dim, value, false);
  }

  /**
   * Like `position()`, but a write emits no `position` event.  For bulk
   * or intermediate moves — a layout's own iterations — where per-step
   * events would be noise.
   *
   * @param dim — `'x'`/`'y'`, or a `{ x, y }` object
   * @param value — the new coordinate, with the `'x'`/`'y'` form
   * @returns the position when reading, this collection when writing
   * @internal
   */
  silentPosition(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this {
    return this._positionImpl(dim, value, true);
  }

  declare modelPosition: this['position'];
  declare point: this['position'];

  /** @internal */
  _positionImpl(
    dim: string | Position | undefined,
    value: number | undefined,
    silent: boolean,
  ): Position | number | undefined | this {
    return positionImpl._positionImpl(this, dim, value, silent) as
      | Position
      | number
      | undefined
      | this;
  }

  /**
   * Set every node's position, from a constant or per-element function.
   *
   * @param pos — a `{ x, y }` for all of them, or `( ele, i) => ( { x, y })`
   * @returns this collection, for chaining
   * @example
   * cy.nodes().positions((node, i) => ({ x: i * 50, y: 0 }));
   * console.log(cy.getElementById('b').position('x')); // 50
   */
  positions(pos: Position | ElePositionFn<NodeData, EdgeData, Data>): this {
    return this._positions(pos, false);
  }

  /**
   * Like `positions()`, but emits no `position` events.
   *
   * @param pos — a `{ x, y }` for all of them, or `( ele, i ) => pos`
   * @returns this collection, for chaining
   * @internal
   */
  silentPositions(
    pos: Position | ElePositionFn<NodeData, EdgeData, Data>,
  ): this {
    return this._positions(pos, true);
  }

  declare modelPositions: this['positions'];
  declare points: this['positions'];

  // -- animation --

  /**
   * Animate these elements' style and/or position to explicit targets over
   * `duration` ms, easing the normalized time.
   *
   * There is no queue: the animation starts immediately, animations on
   * disjoint channels run concurrently, and starting one that overlaps a
   * running animation's channels stops the older one in place — its promise
   * resolves, its values freeze, and the new animation captures from there.
   * Sequence with `await animation( …).play()` rather than by queueing.
   *
   * Animatable: `position`; `opacity` (both groups); node
   * `background-color`/`border-color`/`border-width`, edge `line-color`; and
   * the geometry numerics node `width`/`height`, edge `width`, compound
   * `padding` and `font-size`. Colours interpolate in **OKLab**, matching the
   * colour mappers.
   *
   * Use named easings or `cubic-bezier( …)`,
   * CSS `linear( …)` and `spring( bounce)`. A custom easing *function* is
   * rejected — a closure cannot cross to the GPU, so accepting one would mean
   * a curve that silently depended on whether the animation got offloaded.
   *
   * @param opts — targets (`position`, `style`, or `collapsed` for compound
   * parents; viewport forms apply on `cy.animate`), `duration`, `easing`,
   * `delay`, `complete`
   * @returns this collection, for chaining; use `animation()` when you want
   * the handle
   * @see Collection#animation for the handle form with
   * `promise`/`pause`/`resume`/`reverse`
   * @example
   * eles.animate({ position: { x: 20, y: 10 }, duration: 100 });
   * eles.stop(true);
   * console.log(cy.getElementById('a').position('x')); // 20
   */
  animate(opts: AnimateOptions): this {
    return animationImpl.animate(this, opts) as this;
  }

  /**
   * Build an animation for these elements without starting it.
   *
   * @param opts — the tween targets (`position`, `style`, or compound
   *   `collapsed` state) plus
   *   `duration`, `delay`, `easing` and `complete`
   * @returns the handle; nothing runs until `play()`
   *
   * @example
   * const handle = eles.animation({ position: { x: 20, y: 10 }, duration: 1 });
   * await handle.play();
   * console.log(handle.progress()); // 1
   */
  animation(opts: AnimateOptions): AnimationHandle {
    return animationImpl.animation(this, opts);
  }

  /**
   * A no-op tween — a timed pause that touches no channels, so it composes
   * with any running animation (use `delayAnimation().play()` + await to
   * sequence).
   *
   * @param duration — the pause in ms
   * @param complete — called when it elapses
   * @returns this collection, for chaining
   * @example
   * eles.delay(1);
   * eles.stop(true);
   * console.log(eles.animated()); // false
   */
  delay(duration: number, complete?: () => void): this {
    return this.animate({ duration, complete });
  }

  /**
   * Like {@link delay}, but returns the handle instead of chaining.
   *
   * @param duration — the pause in ms
   * @param complete — called when it elapses
   * @returns the handle; nothing runs until `play()`
   *
   * @example
   * const handle = eles.delayAnimation(1);
   * await handle.play();
   * console.log(handle.progress()); // 1
   */
  delayAnimation(duration: number, complete?: () => void): AnimationHandle {
    return this.animation({ duration, complete });
  }

  /**
   * True when any of these elements has a running animation.
   *
   * @returns whether **any** element here is animating — not whether all
   *   are, and not whether the viewport is (that is `cy.animated()`)
   *
   * @example
   * console.log(eles.animated()); // false
   */
  animated(): boolean {
    return animationImpl.animated(this);
  }

  /**
   * Stop every running animation on these elements (animations have no queue).
   *
   * @param jumpToEnd — apply each animation's final values instead of
   * freezing each channel where its tween reached
   * @returns this collection, for chaining
   * @example
   * eles.animate({ position: { x: 20, y: 10 }, duration: 100 });
   * eles.stop(true);
   * console.log(eles.animated()); // false
   */
  stop(jumpToEnd: boolean = false): this {
    this._cy._animations.stop(this._liveRefs(), jumpToEnd);

    return this;
  }

  /** @internal */
  _positions(pos: Partial<Position> | ElePositionFn, silent: boolean): this {
    return positionImpl._positions(this, pos, silent) as this;
  }

  /**
   * Offset positions by a vector or along one axis.
   *
   * @param dim — a `{ x, y }` delta, or 'x' / 'y' with `value`
   * @param value — the offset, when `dim` names an axis
   * @returns this collection, for chaining
   *
   * @example
   * cy.nodes().shift({ x: 10, y: 0 });
   * console.log(cy.getElementById('a').position('x')); // 10
   */
  shift(dim: string | Position, value?: number): this {
    return positionImpl._shift(this, dim, value, false) as this;
  }

  /**
   * Like `shift()`, but emits no `position` events.
   *
   * @param dim — `'x'`/`'y'`, or a `{ x, y }` offset
   * @param value — the offset, with the `'x'`/`'y'` form
   * @returns this collection, for chaining
   * @internal
   */
  silentShift(dim: string | Position, value?: number): this {
    return positionImpl._shift(this, dim, value, true) as this;
  }

  /**
   * Read the first element's position relative to its immediate compound
   * parent. For orphans this equals the model position.
   * @returns the first element's position, or undefined when empty
   * @example
   * console.log(cy.getElementById('a').relativePosition()); // { x: 0, y: 0 }
   */
  relativePosition(): Position | undefined;
  /**
   * Read one coordinate of the first element.
   * @param dim — the coordinate, 'x' or 'y'
   * @returns the first element's coordinate, or undefined when empty
   * @example
   * console.log(cy.getElementById('a').relativePosition('x')); // 0
   */
  relativePosition(dim: string): number | undefined;
  /**
   * Set the position on every unlocked node.
   * @param position — the coordinates to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.relativePosition({ x: 20, y: 10 });
   * console.log(result === eles); // true
   */
  relativePosition(position: Position): this;
  /**
   * Set one coordinate on every unlocked node.
   * @param dim — the coordinate, 'x' or 'y'
   * @param value — the coordinate to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.relativePosition('x', 20);
   * console.log(result === eles); // true
   */
  relativePosition(dim: string, value: number): this;
  /**
   * Compound-relative position: the model position minus the immediate
   * parent's (derived) position — the model position for orphans and
   * compound-free graphs.
   *
   * @param dim — omit to read the pair, 'x' / 'y' to read one axis, or pass a
   * `{ x, y }` (with no `value`) to write both
   * @param value — the relative coordinate to write, when `dim` names an axis
   * @returns the position or coordinate when reading, this when writing
   *
   * @example
   * console.log(cy.getElementById('a').relativePosition()); // { x: 0, y: 0 }
   */
  relativePosition(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this;
  relativePosition(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this {
    return positionImpl.relativePosition(this, dim, value) as
      | Position
      | number
      | undefined
      | this;
  }

  declare relativePoint: this['relativePosition'];

  /**
   * Read the first element's position in rendered CSS pixels, after
   * applying the graph's zoom and pan.
   * @returns the first element's position, or undefined when empty
   * @example
   * cy.zoom(1); cy.pan({ x: 0, y: 0 });
   * console.log(cy.getElementById('a').renderedPosition()); // { x: 0, y: 0 }
   */
  renderedPosition(): Position | undefined;
  /**
   * Read one coordinate of the first element.
   * @param dim — the coordinate, 'x' or 'y'
   * @returns the first element's coordinate, or undefined when empty
   * @example
   * cy.zoom(1); cy.pan({ x: 0, y: 0 });
   * console.log(cy.getElementById('a').renderedPosition('x')); // 0
   */
  renderedPosition(dim: string): number | undefined;
  /**
   * Set the position on every unlocked node.
   * @param position — the coordinates to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.renderedPosition({ x: 20, y: 10 });
   * console.log(result === eles); // true
   */
  renderedPosition(position: Position): this;
  /**
   * Set one coordinate on every unlocked node.
   * @param dim — the coordinate, 'x' or 'y'
   * @param value — the coordinate to write
   * @returns this collection, for chaining
   * @example
   * const result = eles.renderedPosition('x', 20);
   * console.log(result === eles); // true
   */
  renderedPosition(dim: string, value: number): this;
  /**
   * Read the first element's position in rendered (CSS px) space, or write
   * the position of every live, unlocked node in the collection — `position()`
   * put through the current pan and zoom. Writing unprojects back to model
   * space, so each node lands under the given screen point at the current
   * viewport.
   *
   * @param dim — `'x'`/`'y'`, or a `{ x, y }` object to write both;
   *   omit to read the pair
   * @param value — the new coordinate, with the `'x'`/`'y'` form
   * @returns the rendered position when reading, this collection when
   *   writing
   *
   * @example
   * cy.zoom(1); cy.pan({ x: 10, y: 20 });
   * console.log(cy.getElementById('a').renderedPosition()); // { x: 10, y: 20 }
   */
  renderedPosition(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this;
  renderedPosition(
    dim?: string | Position,
    value?: number,
  ): Position | number | undefined | this {
    return positionImpl.renderedPosition(this, dim, value) as
      | Position
      | number
      | undefined
      | this;
  }

  declare renderedPoint: this['renderedPosition'];

  /**
   * Read the first element's width in model pixels: a node's content width,
   * excluding padding and border, or an edge's stroke width. A compound
   * parent's width is derived from its children. The read reflects the
   * current value during size animations.
   *
   * @returns the width, or undefined when empty or removed
   * @see Collection#outerWidth to include the border
   *
   * @example
   * console.log(eles.width()); // 30
   */
  width(): number | undefined {
    return positionImpl.width(this);
  }

  /**
   * Read the first element's height in model pixels: a node's content height,
   * excluding padding and border, or an edge's stroke width. A compound
   * parent's height is derived from its children. The read reflects the
   * current value during size animations.
   *
   * @returns the height, or undefined when empty or removed
   *
   * @example
   * console.log(eles.height()); // 30
   */
  height(): number | undefined {
    return positionImpl.height(this);
  }

  /**
   * Read all application data from the first element. Returns undefined for an
   * empty collection. To read a single key, use `data(key)`; to update elements,
   * use `data(key, value)` or `data(object)`.
   *
   * The returned object is a cached snapshot. Changing it does not update the
   * graph. Use a data setter to emit events and update data-dependent styles.
   *
   * `id`, `source`, `target` and `parent` can be read through `data()`, but
   * identical supplied structural values are ignored for complete-row writes.
   * Changed identity or topology values throw. Use `move()` to
   * change an edge's endpoints or a node's parent.
   *
   * Typed instances check keys and values against the data shapes supplied to
   * `cytoscape<NodeData, EdgeData>()`. Narrow a mixed collection with `nodes()`
   * or `edges()` to access fields that are specific to one group.
   *
   * @returns the first element's data — the collection's shape when typed —
   * or undefined when the collection is empty
   *
   * @example
   * const node = cy.getElementById('a');
   * node.data('score', 9);
   * console.log(node.data().score); // 9
   */
  data(): IfTyped<NodeData, EdgeData, Data | undefined, unknown>;
  /**
   * Read a first-class field of the first element (see the whole-object
   * form): `'id'`, `'source'`/`'target'` on an edge, `'parent'` on a
   * child node.
   *
   * @param key — the first-class field to read
   * @returns the id it holds, or undefined when there is none or the
   *   collection is empty
   * @example
   * console.log(cy.getElementById('a').data('id')); // 'a'
   */
  data(
    key: FirstClassKey,
  ): IfTyped<NodeData, EdgeData, string | undefined, unknown>;
  /**
   * Read one data key of the first element (see the whole-object form).
   *
   * @param key — the key to read; typed, one of the collection's fields
   *   (a mixed collection's *common* fields — narrow it with `nodes()` or
   *   `edges()` to read the rest)
   * @returns the value, or undefined when the key is unset or the
   *   collection is empty
   * @example
   * console.log(cy.getElementById('a').data('score')); // 1
   */
  data<K extends keyof Data & string>(
    key: K,
  ): IfTyped<NodeData, EdgeData, Data[K] | undefined, unknown>;
  /**
   * Write one data key on every element. Writes emit a data event and
   * update data-dependent styles and labels.
   *
   * @param key — the key to write
   * @param value — the value; an explicit `undefined` clears the key
   * @returns this collection, for chaining
   * @throws when a supplied id, edge endpoint or node parent differs from
   *   its current value; identical structural values are ignored
   * @example
   * const result = eles.data('score', 9);
   * console.log(result === eles); // true
   */
  data<K extends keyof Data & string>(
    key: K,
    value: IfTyped<NodeData, EdgeData, Data[K], unknown>,
  ): this;
  /**
   * Set several application data fields on every element in this collection.
   * Each supplied key replaces its value; other keys are unchanged. Writes
   * emit `data` and update data-dependent styles and labels.
   *
   * @param patch — the keys to write
   * @returns this collection, for chaining
   * @throws when a supplied id, edge endpoint or node parent differs from
   *   its current value; the entire collection is checked before writing
   * @example
   * eles.data({ score: 9 });
   * console.log(eles.first().data('score')); // 9
   */
  data(
    patch: IfTyped<NodeData, EdgeData, Partial<Data>, Record<string, unknown>>,
  ): this;
  data(key?: string | Record<string, unknown>, value?: unknown): unknown {
    // arity via arguments.length, not a rest array — the rest form
    // allocated per call on the hottest read path (round 62.6)
    // eslint-disable-next-line prefer-rest-params
    const argc = arguments.length;

    // whole-object getter
    if (argc === 0) {
      const store = this._store;
      const ref = this.__refs[0];

      if (ref == null || !store.isCurrent(ref)) {
        return undefined;
      }

      // Cached against the DataStore epoch plus the synthesized fields'
      // own inputs (round 62.4): rebuilding from the columns per call
      // read ~5× slower than v3's return-the-stored-object, and no
      // rebuild can beat a pointer.  Two data() calls with no write
      // between them therefore return the *same object* — logged as a
      // public-surface change beside the round-34.2 elements() memo it
      // mirrors; a caller mutating the snapshot sees its own mutation
      // until the next data write, where v3 hands out its live internal
      // object outright.
      const aux =
        ref.group === GROUP_EDGES
          ? (() => {
              const endpoints = store.edgeEndpoints();

              return (
                endpoints[ref.slot * 2] * 0x4000000 +
                endpoints[ref.slot * 2 + 1]
              );
            })()
          : store.parentOf(ref.slot);
      const cached = this._dataObj;

      if (
        cached != null &&
        cached.epoch === store.data.epoch &&
        cached.aux === aux &&
        cached.gen === ref.gen
      ) {
        return cached.obj;
      }

      const out: Record<string, unknown> = {
        id: store.idAt(ref.group, ref.slot),
      };

      if (ref.group === GROUP_EDGES) {
        out.source = this.source().id();
        out.target = this.target().id();
      } else {
        // parent is first-class hierarchy state, synthesized on read
        // like edge source/target (round 14); absent for orphans
        if (aux >= 0) {
          out.parent = store.idAt(GROUP_NODES, aux);
        }
      }

      Object.assign(out, store.data.object(ref.group, ref.slot));
      this._dataObj = { epoch: store.data.epoch, aux, gen: ref.gen, obj: out };

      return out;
    }

    // single-key getter
    if (typeof key === 'string' && argc === 1) {
      const ref = this.__refs[0];

      if (ref == null || !this._store.isCurrent(ref)) {
        return undefined;
      }
      if (key === DATA_ID) {
        return this._store.idAt(ref.group, ref.slot);
      }

      if (
        ref.group === GROUP_EDGES &&
        (key === DATA_SOURCE || key === DATA_TARGET)
      ) {
        return (key === DATA_SOURCE ? this.source() : this.target()).id();
      }

      if (ref.group === GROUP_NODES && key === DATA_PARENT) {
        const parentSlot = this._store.parentOf(ref.slot);

        return parentSlot < 0
          ? undefined
          : this._store.idAt(GROUP_NODES, parentSlot);
      }

      return this._store.data.get(ref.group, ref.slot, key);
    }

    // setter forms: one key (undefined clears it) or an object of keys
    const patch: Record<string, unknown> =
      typeof key === 'string'
        ? { [key]: value }
        : (key as Record<string, unknown>);

    return this._setData(patch);
  }

  /** @internal */
  _setData(patch: Record<string, unknown>): this {
    return dataImpl._setData(this, patch) as this;
  }

  /**
   * Remove application data keys.
   *
   * @returns this collection, for chaining
   * @example
   * eles.data('temporary', 1);
   * eles.removeData();
   * console.log(eles.first().data('temporary')); // undefined
   */
  removeData(): this;
  /**
   * Remove application data keys.
   *
   * @param names — space-separated key names; omit to clear every key
   * @returns this collection, for chaining
   * @example
   * eles.data('temporary', 1);
   * eles.removeData('temporary');
   * console.log(eles.first().data('temporary')); // undefined
   */
  removeData(names: string): this;
  /**
   * Remove application data keys.
   *
   * @param names — space-separated key names; omit to clear every key
   * @returns this collection, for chaining
   * @example
   * eles.data('temporary', 1);
   * eles.removeData('temporary');
   * console.log(eles.first().data('temporary')); // undefined
   */
  removeData(names?: string): this;
  removeData(names?: string): this {
    return dataImpl.removeData(this, names) as this;
  }

  declare attr: this['data'];
  declare removeAttr: this['removeData'];

  /**
   * Read all scratch data from the first element. Scratch is never exported and writes emit no events.
   * @returns the scratch object or value; undefined when empty or unset
   * @example
   * eles.scratch('ui', 1);
   * console.log(eles.first().scratch().ui); // 1
   */
  scratch(): Record<string, unknown> | undefined;
  /**
   * Read one scratch namespace from the first element. Scratch is never exported and writes emit no events.
   * @param key — the namespace to read or write
   * @returns the scratch object or value; undefined when empty or unset
   * @example
   * eles.scratch('ui', 1);
   * console.log(eles.first().scratch('ui')); // 1
   */
  scratch(key: string): unknown;
  /**
   * Write one scratch namespace on every element. Scratch is never exported and writes emit no events.
   * @param key — the namespace to read or write
   * @param value — the transient value to store
   * @returns this collection, for chaining
   * @example
   * const result = eles.scratch('ui', 1);
   * console.log(result === eles); // true
   */
  scratch(key: string, value: unknown): this;
  /**
   * Merge scratch namespaces on every element. Scratch is never exported and writes emit no events.
   * @param patch — the namespaces to merge
   * @returns this collection, for chaining
   * @example
   * eles.scratch({ ui: 1 });
   * console.log(eles.first().scratch('ui')); // 1
   */
  scratch(patch: Record<string, unknown>): this;
  /**
   * Per-element scratchpad (plain JS, not a column): `scratch()` reads the
   * first element's whole object, `scratch(ns)` one namespace, `scratch(ns,
   * val)` / `scratch(obj)` write to every element.
   *
   * @param args — the form to take: nothing (read the whole object), a
   *   namespace (read it), a namespace and a value (write it to every
   *   element), or one object (merge its keys into every element)
   * @returns the reader forms answer the first element — the whole
   *   scratch object under no argument, one namespace's value under
   *   `scratch(ns)`, undefined when the collection is empty — while the
   *   writer forms return this collection for chaining
   *
   * @example
   * eles.scratch('ui', { highlighted: true });
   * console.log(eles.first().scratch('ui').highlighted); // true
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
    return dataImpl.scratch(this, ...args);
  }

  /**
   * Delete scratchpad keys from every element.
   *
   * @returns this collection, for chaining
   * @example
   * eles.scratch('temporary', 1);
   * eles.removeScratch();
   * console.log(eles.first().scratch('temporary')); // undefined
   */
  removeScratch(): this;
  /**
   * Delete scratchpad keys from every element.
   *
   * @param namespace — the key to remove; omit to clear each element's
   *   whole scratchpad
   * @returns this collection, for chaining
   * @example
   * eles.scratch('temporary', 1);
   * eles.removeScratch('temporary');
   * console.log(eles.first().scratch('temporary')); // undefined
   */
  removeScratch(namespace: string): this;
  /**
   * Delete scratchpad keys from every element.
   *
   * @param namespace — the key to remove; omit to clear each element's
   *   whole scratchpad
   * @returns this collection, for chaining
   * @example
   * eles.scratch('temporary', 1);
   * eles.removeScratch('temporary');
   * console.log(eles.first().scratch('temporary')); // undefined
   */
  removeScratch(namespace?: string): this;
  removeScratch(namespace?: string): this {
    return dataImpl.removeScratch(this, namespace) as this;
  }

  // -- style (read-only) --

  /**
   * Resolved style read off the stored channels — all of the first
   * element's group props.
   *
   * @returns the whole group's props (numbers for numeric props,
   *   `rgb()`/`rgba()` strings for colors, keywords otherwise), or
   *   undefined when the collection is empty
   *
   * @example
   * console.log(cy.nodes().first().style()['background-color']); // "rgb(153,153,153)"
   */
  style(): unknown;
  /**
   * Resolved style read off the stored channels — one value. A bypassed prop
   * reads its bypass value, since a bypass writes stored truth.
   *
   * @param name — the property to read, dash-case or camelCase
   * @returns the resolved value, or undefined when the collection is empty or
   * the prop belongs to the other group
   * @example
   * console.log(cy.nodes().first().style('background-color')); // "rgb(153,153,153)"
   */
  style(name: string): unknown;
  /**
   * Set a per-element style bypass on every element. Sugar over the
   * stylesheet's `bypasses` section: the value must
   * be a constant (mappers belong in the sheet's group blocks), the entry is
   * keyed by the element's id and survives remove/re-add, it beats every
   * sheet rule including the default sheet's selection color, and it exports
   * from `cy.json()`.
   *
   * @param name — the property to bypass, dash-case or camelCase
   * @param value — the constant value to pin
   * @returns this collection, for chaining
   * @throws on a mapper value, a global font prop, a transition config prop,
   * a wrong-group prop, or an invalid value
   * @example
   * const result = eles.style('width', 40);
   * console.log(result === eles); // true
   */
  style(name: string, value: unknown): this;
  /**
   * Set several per-element style bypasses on every element. The object form
   * of the setter: each key–value pair joins the element's bypass
   * declaration.
   *
   * @param props — prop → constant value, dash-case or camelCase keys
   * @returns this collection, for chaining
   * @throws as the name/value form does, per prop
   * @example
   * eles.style({ width: 40 });
   * console.log(eles.first().numericStyle('width')); // 40
   */
  style(props: Record<string, unknown>): this;
  style(name?: string | Record<string, unknown>, value?: unknown): unknown {
    return styleImpl.style(this, name, value);
  }

  declare css: this['style'];

  /**
   * Remove per-element style bypasses from every element. Values return to
   * those supplied by the stylesheet, including any configured transitions.
   *
   * @returns this collection, for chaining
   * @example
   * cy.style({ bypasses: { a: { width: 60 } } });
   * cy.getElementById('a').removeStyle();
   * console.log(cy.getElementById('a').width()); // 30
   */
  removeStyle(): this;
  /**
   * Remove per-element style bypasses from every element. Values return to
   * those supplied by the stylesheet, including any configured transitions.
   *
   * @param name — the property to un-bypass, dash-case or camelCase; omit to
   * clear each element's whole bypass declaration
   * @returns this collection, for chaining
   * @example
   * cy.style({ bypasses: { a: { width: 60 } } });
   * cy.getElementById('a').removeStyle('width');
   * console.log(cy.getElementById('a').width()); // 30
   */
  removeStyle(name: string): this;
  /**
   * Remove per-element style bypasses from every element. Values return to
   * those supplied by the stylesheet, including any configured transitions.
   *
   * @param name — the property to un-bypass, dash-case or camelCase; omit to
   * clear each element's whole bypass declaration
   * @returns this collection, for chaining
   * @example
   * cy.style({ bypasses: { a: { width: 60 } } });
   * cy.getElementById('a').removeStyle('width');
   * console.log(cy.getElementById('a').width()); // 30
   */
  removeStyle(name?: string): this;
  removeStyle(name?: string): this {
    return styleImpl.removeStyle(this, name) as this;
  }

  declare removeCss: this['removeStyle'];

  /**
   * Like `style()`, but with length props (width, height, border-width,
   * font-size) scaled into rendered (on-screen) px by the zoom.
   *
   * @param name — a property name; omit for the whole group
   * @returns the rendered-space value, or the whole group's props
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedStyle('width')); // 60
   */
  renderedStyle(name?: string): unknown {
    return styleImpl.renderedStyle(this, name);
  }

  declare renderedCss: this['renderedStyle'];

  /**
   * The numeric value of a numeric style prop.
   *
   * @param name — a numeric style property
   * @returns the number, or undefined when the collection is empty or the
   *   prop belongs to the other group
   * @throws if the prop resolves to a colour or a keyword rather than a number
   *
   * @example
   * console.log(cy.nodes().first().numericStyle('width')); // 30
   */
  numericStyle(name: string): number | undefined {
    return styleImpl.numericStyle(this, name);
  }

  /**
   * The rendered opacity: a node's own opacity times its ancestors' (the store
   * keeps the folded value in the column); an edge's
   * own opacity (edges have no parent).
   *
   * @returns the opacity actually rendered, which is what `transparent()`
   * tests against 0 — not the declared `opacity` style value, which
   * `style('opacity')` reads; undefined when empty or removed
   *
   * @example
   * console.log(eles.effectiveOpacity()); // 1
   */
  effectiveOpacity(): number | undefined {
    return styleImpl.effectiveOpacity(this);
  }

  /**
   * Whether the first element is fully transparent — its effective
   * opacity, with compound ancestors folded in, is exactly 0.
   *
   * @returns true when invisible through opacity
   *
   * @example
   * console.log(eles.transparent()); // false
   */
  transparent(): boolean {
    return this.effectiveOpacity() === 0;
  }

  /**
   * The space tier: shown elements occupy space — they join bb/fit and size
   * their compound parents — even when `visibility: 'hidden'` keeps them from
   * rendering. display-tier hide() clears it.
   *
   *
   * @returns whether the element occupies space — this can differ from
   * `visible()`, which is the paint tier
   *
   * @example
   * console.log(eles.takesUpSpace()); // true
   */
  takesUpSpace(): boolean {
    return this._hasBit(FLAG_VISIBLE);
  }

  /**
   * Whether the element can be interacted with: visible and not
   * pointer-transparent (`events: 'no'`).
   *
   *
   * @returns whether any pointer path will resolve to this element; it rides
   * `visible()`, so an element hidden either way is inert
   *
   * @example
   * console.log(eles.interactive()); // true
   */
  interactive(): boolean {
    return this.visible() && !this._hasBit(FLAG_NO_EVENTS);
  }

  /**
   * The node's resolved label text ('' when none). To set the label, update
   * the stylesheet or the data field it reads.
   *
   * @returns the resolved text of the first element's label — `''` when it
   *   has none (a labelled-but-empty label reads the same), and undefined
   *   when the collection is empty or the element was removed
   *
   * @example
   * console.log(eles.label()); // ""
   */
  label(): string | undefined {
    const ref = this._first();

    if (ref == null || !this._store.isCurrent(ref)) {
      return undefined;
    }

    return this._store.labelAt(ref.slot, ref.group)?.text ?? '';
  }

  /**
   * Node padding. Leaves have no padding (no
   * compound-free `padding` prop); parents answer the resolved auto-bounds
   * padding.
   *
   *
   * @returns the resolved padding in model px — 0 for leaves and for any
   * graph with no compounds at all, the derived value for a parent; undefined
   * when the collection is empty
   *
   * @example
   * console.log(eles.padding()); // 0
   */
  padding(): number | undefined {
    return styleImpl.padding(this);
  }

  /**
   * The drawn box: core dims + 2 x padding.
   *
   *
   * @returns the padded width — identical to `width()` for leaves, which have
   * no padding; undefined when empty or removed
   *
   * @example
   * console.log(eles.paddedWidth()); // 30
   */
  paddedWidth(): number | undefined {
    return styleImpl._paddedDim(this, 0);
  }

  /**
   * The drawn box height: content height plus twice the padding. Identical to
   * `height()` for leaves, which have no
   * padding.
   *
   *
   * @returns the padded height, or undefined when empty or removed
   *
   * @example
   * console.log(eles.paddedHeight()); // 30
   */
  paddedHeight(): number | undefined {
    return styleImpl._paddedDim(this, 1);
  }

  /**
   * The full drawn width including the border — padded width plus the
   * border width.  This is the box bounds and endpoint clipping use.
   *
   * @returns the outer width, or undefined when empty or removed
   *
   * @example
   * console.log(eles.outerWidth()); // 30
   */
  outerWidth(): number | undefined {
    const w = this.paddedWidth();

    return w == null ? undefined : w + styleImpl._borderWidth(this);
  }

  /**
   * The full drawn height including the border.
   *
   * @returns the outer height, or undefined when empty or removed
   *
   * @example
   * console.log(eles.outerHeight()); // 30
   */
  outerHeight(): number | undefined {
    const h = this.paddedHeight();

    return h == null ? undefined : h + styleImpl._borderWidth(this);
  }

  /**
   * The model-space box enclosing every element of the collection.
   *
   * **Labels are included by default**. Node
   * label terms are exact (the laid text block at its anchor plus text-box
   * padding); edge label terms are conservative (a rotation-safe radius about
   * both endpoints), so a box may be slightly larger than the ink but never
   * smaller. The box also covers ghost offsets, overlay/underlay padding and
   * outlines.
   *
   * @param options — `{ includeLabels }` (default true)
   * @returns `{ x1, y1, x2, y2, w, h }` in model coordinates
   * @throws on an unknown option key — a typo must not silently change fit
   * semantics
   * @see Collection#labelBoundingBox for the label box alone
   *
   * @example
   * console.log(cy.nodes().boundingBox().w); // 130
   */
  boundingBox(options?: { includeLabels?: boolean }): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  } {
    return boundsImpl.boundingBox(this, options);
  }

  /**
   * The exact laid label boxes of this collection's elements, unioned: node
   * labels at their anchors, edge
   * mid-labels at the drawn midpoint, end labels conservatively about their
   * endpoint. Empty (zero) when nothing is labelled. Headless dims are
   * estimates (recorded).
   *
   * @example
   * console.log(cy.nodes().labelBoundingBox().w); // 0
   */
  labelBoundingBox(): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  } {
    return boundsImpl.labelBoundingBox(this);
  }

  /**
   * `boundingBox()` transformed into rendered (on-screen) coordinates.
   *
   * @param options — as `boundingBox()`: `{ includeLabels }`, default
   *   true; an unknown key throws
   * @returns the rendered-space box
   *
   * @example
   * cy.zoom(1); cy.pan({ x: 0, y: 0 });
   * console.log(cy.nodes().renderedBoundingBox().w); // 130
   */
  renderedBoundingBox(options?: { includeLabels?: boolean }): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  } {
    return boundsImpl.renderedBoundingBox(this, options);
  }

  declare renderedBoundingbox: this['renderedBoundingBox'];

  /**
   * `width()` scaled by the current zoom — the on-screen width in CSS px.
   *
   * @returns the rendered width, or undefined when empty or removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedWidth()); // 60
   */
  renderedWidth(): number | undefined {
    return this._rendered(this.width());
  }

  /**
   * `height()` scaled by the current zoom.
   *
   * @returns the rendered height, or undefined when empty or removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedHeight()); // 60
   */
  renderedHeight(): number | undefined {
    return this._rendered(this.height());
  }

  /**
   * `outerWidth()` scaled by the current zoom.
   *
   * @returns the rendered outer width, or undefined when empty or
   *   removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedOuterWidth()); // 60
   */
  renderedOuterWidth(): number | undefined {
    return this._rendered(this.outerWidth());
  }

  /**
   * `outerHeight()` scaled by the current zoom.
   *
   * @returns the rendered outer height, or undefined when empty or
   *   removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedOuterHeight()); // 60
   */
  renderedOuterHeight(): number | undefined {
    return this._rendered(this.outerHeight());
  }

  private _rendered(modelLength: number | undefined): number | undefined {
    return modelLength == null
      ? undefined
      : modelLength * (this._cy.zoom() as number);
  }

  /**
   * Midpoint of the edge: the curve/route midpoint for curved edges
   *, the endpoint-center average for
   * straight ones.
   *
   * @returns the point a mid-label and a mid-arrow anchor at, in model
   *   space; undefined for non-edges.  Mid-tween it inherits the position
   *   lease's staleness, like the endpoints it derives from
   *
   * @example
   * const point = cy.getElementById('ab').midpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  midpoint(): Position | undefined {
    return edgeGeometryImpl.midpoint(this);
  }

  /**
   * `midpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered midpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedMidpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedMidpoint(): Position | undefined {
    return edgeGeometryImpl._toRenderedPoint(this, this.midpoint());
  }

  /**
   * Get the first edge's source arrow position in model coordinates. Straight
   * edges meet the source node's boundary with the arrowhead's spacing
   * applied. The line can end farther back to leave room for a hollow
   * arrowhead.
   *
   * Curved routes return the corresponding point along their computed
   * geometry. Returns undefined when the first element is not an edge.
   *
   * @returns the endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').sourceEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  sourceEndpoint(): Position | undefined {
    return edgeGeometryImpl._endpointPoint(this, 0);
  }

  /**
   * Get the first edge's target arrow position in model coordinates. Straight
   * edges meet the target node's boundary with the arrowhead's spacing
   * applied. The line can end farther back to leave room for a hollow
   * arrowhead.
   *
   * Curved routes return the corresponding point along their computed
   * geometry. Returns undefined when the first element is not an edge.
   *
   * @returns the endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').targetEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  targetEndpoint(): Position | undefined {
    return edgeGeometryImpl._endpointPoint(this, 1);
  }

  /**
   * `sourceEndpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedSourceEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedSourceEndpoint(): Position | undefined {
    return edgeGeometryImpl._toRenderedPoint(this, this.sourceEndpoint());
  }

  /**
   * `targetEndpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedTargetEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedTargetEndpoint(): Position | undefined {
    return edgeGeometryImpl._toRenderedPoint(this, this.targetEndpoint());
  }

  /** Whether the edge participates in bezier bundling — v3 semantics:
   * a style check (`curve-style: bezier`), true even for the lone or
   * odd-middle member that renders straight.
   *
   * @returns whether the *styled record* says bezier — a question about
   *   style, not about the rendered shape, which is why a lone edge under
   *   `curve-style: bezier` answers true while drawing as a line.  False
   *   for nodes and for removed elements
   * @internal
   */
  isBundledBezier(): boolean {
    return edgeGeometryImpl.isBundledBezier(this);
  }

  /**
   * The edge's curve control points (model coords): one for a bundled
   * bezier, two for a self-loop, the control list for an unbundled
   * bezier, undefined otherwise
   * (segments/taxi answer segmentPoints() instead).
   *
   * @returns the control points in model space, or undefined when the
   *   edge has none — which covers straight edges, segments/taxi routes,
   *   and a straight edge carrying manual endpoints (the 12c `n = 0`
   *   chord)
   *
   * @example
   * // Straight edges have no intermediate control points.
   * console.log(cy.getElementById('ab').controlPoints()); // undefined
   */
  controlPoints(): Position[] | undefined {
    return edgeGeometryImpl.controlPoints(this);
  }

  /**
   * `controlPoints()` in rendered (CSS px) space.
   *
   * @returns the rendered control points, or undefined when the edge has
   *   none
   *
   * @example
   * // Straight edges have no intermediate control points.
   * console.log(cy.getElementById('ab').renderedControlPoints()); // undefined
   */
  renderedControlPoints(): Position[] | undefined {
    const pts = this.controlPoints();

    if (pts == null) {
      return undefined;
    }

    return pts.map(
      (p) => edgeGeometryImpl._toRenderedPoint(this, p) as Position,
    );
  }

  /**
   * The edge's segment points (model coords):
   * defined for segments *and* taxi edges (taxi derives its points),
   * undefined otherwise.
   *
   * @returns the interior route points in model space — *derived* ones
   *   for taxi, which computes rather than declares them — or undefined
   *   for every other family
   *
   * @example
   * // Straight edges have no intermediate segment points.
   * console.log(cy.getElementById('ab').segmentPoints()); // undefined
   */
  segmentPoints(): Position[] | undefined {
    return edgeGeometryImpl.segmentPoints(this);
  }

  /**
   * `segmentPoints()` in rendered (CSS px) space.
   *
   * @returns the rendered segment points, or undefined when the edge has
   *   none
   *
   * @example
   * // Straight edges have no intermediate segment points.
   * console.log(cy.getElementById('ab').renderedSegmentPoints()); // undefined
   */
  renderedSegmentPoints(): Position[] | undefined {
    const pts = this.segmentPoints();

    if (pts == null) {
      return undefined;
    }

    return pts.map(
      (p) => edgeGeometryImpl._toRenderedPoint(this, p) as Position,
    );
  }

  // -- selection --

  /**
   * Whether the first element is selected.
   *
   * @returns true when selected
   *
   * @example
   * console.log(eles.selected()); // false
   */
  selected(): boolean {
    const ref = this._first();

    return (
      ref != null &&
      this._store.isCurrent(ref) &&
      this._store.hasFlag(ref.group, ref.slot, FLAG_SELECTED)
    );
  }

  /**
   * Whether the first element may be selected by the user.  The
   * graph-wide `cy.autounselectify()` overrides this for user gestures.
   *
   * @returns true when selectable
   *
   * @example
   * console.log(eles.selectable()); // true
   */
  selectable(): boolean {
    const ref = this._first();

    return (
      ref != null &&
      this._store.isCurrent(ref) &&
      this._store.hasFlag(ref.group, ref.slot, FLAG_SELECTABLE)
    );
  }

  /**
   * Select every selectable element, emitting `select` for each one that
   * changed.  Unselectable elements are skipped.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.select();
   * console.log(node.selected()); // true
   */
  select(): this {
    return stateImpl._setSelected(this, true) as this;
  }

  /**
   * Deselect every element, emitting `unselect` for each one that
   * changed.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.unselect();
   * console.log(node.selected()); // false
   */
  unselect(): this {
    return stateImpl._setSelected(this, false) as this;
  }

  declare deselect: this['unselect'];

  /**
   * Make these elements selectable.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.selectify();
   * console.log(node.selectable()); // true
   */
  selectify(): this {
    return stateImpl._setBit(this, FLAG_SELECTABLE, true) as this;
  }

  /**
   * Make these elements unselectable.  Does not deselect them; call
   * `unselect()` for that.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.unselectify();
   * console.log(node.selectable()); // false
   */
  unselectify(): this {
    return stateImpl._setBit(this, FLAG_SELECTABLE, false) as this;
  }

  // -- grab / lock --

  /**
   * Pannable elements are not draggable, so pannable overrides grabbable
   *.
   *
   * @returns whether a drag gesture would move this element — the
   *   *effective* answer, so a grabbable-but-pannable element reads false
   *   here while `json()` reports the raw field
   *
   * @example
   * console.log(eles.grabbable()); // true
   */
  grabbable(): boolean {
    return this._hasBit(FLAG_GRABBABLE) && !this._hasBit(FLAG_PANNABLE);
  }

  /**
   * Whether the first element is currently held by a drag gesture.
   *
   * @returns true while grabbed
   *
   * @example
   * console.log(eles.grabbed()); // false
   */
  grabbed(): boolean {
    return this._hasBit(FLAG_GRABBED);
  }

  /**
   * Make these elements grabbable.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.grabify();
   * console.log(node.grabbable()); // true
   */
  grabify(): this {
    return stateImpl._setBit(this, FLAG_GRABBABLE, true) as this;
  }

  /**
   * Make these elements ungrabbable — the user can no longer drag them,
   * while programmatic position writes still apply.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.ungrabify();
   * console.log(node.grabbable()); // false
   */
  ungrabify(): this {
    return stateImpl._setBit(this, FLAG_GRABBABLE, false) as this;
  }

  // -- visibility --

  /**
   * Whether the first element renders (the derived FLAG_DRAWN — shown AND not
   * `visibility: 'hidden'` on self or, for nodes, any ancestor; edges
   * additionally fold their endpoints). The renderer's cull pass
   * and CPU picking mask on the same bit, so an element that is not visible()
   * neither draws nor picks. For space-tier state (in the bb, sizing its
   * compound parent) see `takesUpSpace()` — an invisible element keeps its
   * space.
   *
   * @returns whether the element draws and picks; false for a removed
   * element, for an edge either of whose endpoints is hidden, and for a node
   * under a hidden or invisible ancestor
   *
   * @example
   * console.log(eles.visible()); // true
   */
  visible(): boolean {
    const ref = this._first();

    return (
      ref != null && this._store.isCurrent(ref) && this._store.isDrawn(ref)
    );
  }

  /**
   * The complement of `visible()`.
   *
   * @returns true when the first element does not draw
   *
   * @example
   * console.log(eles.hidden()); // false
   */
  hidden(): boolean {
    return !this.visible();
  }

  /**
   * Show these elements — the **display tier**. Shown elements take up space
   * again, rejoin bounds and fit, and
   * re-fan their bezier bundles.
   *
   * For paint-only invisibility that keeps space and bundle ranks, use the
   * `visibility` style property instead, and for a fade use an `opacity`
   * transition.
   *
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.show();
   * console.log(node.visible()); // true
   */
  show(): this {
    return stateImpl._setVisibility(this, true) as this;
  }

  /**
   * Hide these elements structurally. They stop
   * drawing and picking, leave the bounding box and their ancestors'
   * auto-bounds, and their bezier bundles re-fan without them. Descendants of
   * a hidden node are gated too.
   *
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.hide();
   * console.log(node.hidden()); // true
   */
  hide(): this {
    return stateImpl._setVisibility(this, false) as this;
  }

  /**
   * Whether the first element is locked — immovable, by layouts, position
   * writes and position tweens alike (one rule every layout holds a locked
   * node where it is and keeps it in the layout's structure; force treats it
   * as an obstacle its settle separates the others from). A locked child
   * stays where it is when its compound parent is positioned, shifted or
   * dragged — its own subtree with it — and the parent re-derives about the
   * stayers and the movers. True for every node while `cy.autolock( true)` is
   * set; the flag column alone is what `{ locked: true }` filters
   * read.
   *
   * @returns true when locked
   *
   * @example
   * console.log(eles.locked()); // false
   */
  locked(): boolean {
    return this._cy.autolock() === true || this._hasBit(FLAG_LOCKED);
  }

  /**
   * Lock these elements against movement. A node locked mid-tween holds where
   * its position tween got to;
   * the rest of the animation — other nodes, and this node's paint channels —
   * runs on, and unlocking does not resume it.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.lock();
   * console.log(node.locked()); // true
   */
  lock(): this {
    stateImpl._setBit(this, FLAG_LOCKED, true);
    this._cy._animations.lockRefs(this._liveRefs());

    return this;
  }

  /**
   * Unlock these elements.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.unlock();
   * console.log(node.locked()); // false
   */
  unlock(): this {
    return stateImpl._setBit(this, FLAG_LOCKED, false) as this;
  }

  // -- active / pannable --

  /**
   * Whether the first element is in the transient pressed ("active") state.
   *
   * @returns the pressed flag the pointer layer sets while a press is
   *   held — transient interaction state, not a persisted property
   *
   * @example
   * console.log(eles.active()); // false
   */
  active(): boolean {
    return this._hasBit(FLAG_ACTIVE);
  }

  /**
   * True when the first element is live and not active (v3 `inactive()`).
   *
   * @returns not simply the negation of `active()`: a removed element is
   *   neither active nor inactive, so both read false for it
   * @internal
   */
  inactive(): boolean {
    const ref = this._first();

    return (
      ref != null &&
      this._store.isCurrent(ref) &&
      !this._store.hasFlag(ref.group, ref.slot, FLAG_ACTIVE)
    );
  }

  /**
   * Put these elements into the transient pressed ("active") state, the
   * one the pointer layer sets while a press is held.
   *
   * @returns this collection, for chaining
   * @internal
   */
  activate(): this {
    return stateImpl._setBit(this, FLAG_ACTIVE, true) as this;
  }

  /**
   * Clear the pressed ("active") state.
   *
   * @returns this collection, for chaining
   * @internal
   */
  unactivate(): this {
    return stateImpl._setBit(this, FLAG_ACTIVE, false) as this;
  }

  /**
   * Whether dragging the first element pans the graph instead of grabbing it.
   *
   * @returns the raw pannable flag; because pannable overrides grabbable,
   *   a true here forces `grabbable()` false
   *
   * @example
   * console.log(eles.pannable()); // false
   */
  pannable(): boolean {
    return this._hasBit(FLAG_PANNABLE);
  }

  /**
   * Make dragging these elements pan the viewport instead of moving
   * them.  Pannable overrides grabbable.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.panify();
   * console.log(node.pannable()); // true
   */
  panify(): this {
    return stateImpl._setBit(this, FLAG_PANNABLE, true) as this;
  }

  /**
   * Stop these elements from panning the viewport when dragged, so a
   * grabbable one becomes draggable again.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.unpanify();
   * console.log(node.pannable()); // false
   */
  unpanify(): this {
    return stateImpl._setBit(this, FLAG_PANNABLE, false) as this;
  }

  /** @internal */
  _hasBit(bit: number): boolean {
    return stateImpl._hasBit(this, bit);
  }

  // -- emphasis (round 102) --

  /**
   * Whether the first element is in the current emphasis — the set the last
   * `cy.emphasize( eles)` named.
   *
   * @returns the element's emphasized flag; false for a removed element and
   * while no emphasis is set. An element outside a set emphasis is the one
   * the renderer dims — derived, so there is no `dimmed()`
   *
   * @example
   * console.log(eles.emphasized()); // false
   */
  emphasized(): boolean {
    return this._hasBit(FLAG_EMPHASIZED);
  }

  // -- graph manipulation --

  /**
   * Remove these elements from the graph; incident edges of removed nodes
   * cascade.  Already-removed elements are skipped (no second `remove`
   * event).
   *
   * @returns the elements actually removed — the closure, so it can be
   *   *larger* than the receiver: removing a parent brings its
   *   descendants, and removing a node brings its incident edges.  The
   *   returned refs are dead by construction (removals are terminal),
   *   so only their cached `id()`/`group()` still read
   * @example
   * const removed = cy.getElementById('c').remove();
   * console.log(removed.removed()); // true
   * console.log(cy.hasElementWithId('c')); // false
   */
  remove(): Collection<NodeData, EdgeData, Data> {
    return manipulationImpl.remove(this);
  }

  /**
   * Set a node's parent or an edge's endpoints without changing its id or data.
   *
   * Use `{ parent: id }` to reparent nodes, or `{ parent: null }` to make them
   * orphans. Use `{ source: id, target: id }` to rewire edges. If `parent` is
   * present it takes precedence over endpoint keys. A changed parent emits
   * `moveout` before the change and `move` afterwards.
   *
   * An unknown parent is ignored. Cyclic parent assignments warn and are ignored.
   *
   * @param opts — `{ parent }` to re-parent nodes (null orphans them), or `{
   * source, target }` to re-point edges; `parent` wins if both are given
   * @returns this collection, for chaining
   *
   * @example
   * cy.getElementById('ab').move({ target: 'c' });
   * console.log(cy.getElementById('ab').target().id()); // 'c'
   */
  move(opts: {
    source?: string;
    target?: string;
    parent?: string | null;
  }): this {
    return manipulationImpl.move(this, opts) as this;
  }

  // -- traversal --

  /**
   * The source node of the first edge.
   *
   * @returns the source node, or an empty collection for a non-edge
   *
   * @example
   * console.log(cy.getElementById('ab').source().id()); // 'a'
   */
  source(): Collection<NodeData, EdgeData, NodeData> {
    return traversalImpl._endpoint(this, 0);
  }

  /**
   * The target node of the first edge.
   *
   * @returns the target node, or an empty collection for a non-edge
   *
   * @example
   * console.log(cy.getElementById('ab').target().id()); // 'b'
   */
  target(): Collection<NodeData, EdgeData, NodeData> {
    return traversalImpl._endpoint(this, 1);
  }

  /**
   * The source nodes of every edge in the collection, deduped.
   *
   * @returns the source nodes
   *
   * @example
   * console.log(eles.sources().map(ele => ele.id())); // ["a","b"]
   */
  sources(): Collection<NodeData, EdgeData, NodeData> {
    return traversalImpl._endpoints(this, 0);
  }

  /**
   * The target nodes of every edge in the collection, deduped.
   *
   * @returns the target nodes
   *
   * @example
   * console.log(eles.targets().map(ele => ele.id())); // ["b","c"]
   */
  targets(): Collection<NodeData, EdgeData, NodeData> {
    return traversalImpl._endpoints(this, 1);
  }

  /**
   * Every edge incident on the nodes in this collection, deduped —
   * answered off the CSR adjacency index, so it is O(incident edges)
   * rather than a scan.  Loops appear once.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the incident edges
   *
   * @example
   * console.log(eles.connectedEdges().map(ele => ele.id())); // ["ab","bc"]
   */
  connectedEdges(
    criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, EdgeData> {
    return traversalImpl.connectedEdges(this, criterion);
  }

  /**
   * The endpoint nodes of every edge in this collection, deduped.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the endpoint nodes
   *
   * @example
   * console.log(eles.connectedNodes().map(ele => ele.id())); // ["a","b","c"]
   */
  connectedNodes(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return traversalImpl.connectedNodes(this, criterion);
  }

  /**
   * The immediate outgoing neighbourhood: the edges leaving these nodes
   * plus the nodes they point at.  One hop only — use `successors()` for
   * the transitive closure.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the outgoing edges and their target nodes
   *
   * @example
   * console.log(eles.outgoers().map(ele => ele.id())); // ["ab","b","bc","c"]
   */
  outgoers(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return traversalImpl._goers(this, 'out', criterion);
  }

  /**
   * The immediate incoming neighbourhood: the edges arriving at these
   * nodes plus the nodes they come from.  One hop only — use
   * `predecessors()` for the transitive closure.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the incoming edges and their source nodes
   *
   * @example
   * console.log(eles.incomers().map(ele => ele.id())); // ["ab","a","bc","b"]
   */
  incomers(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return traversalImpl._goers(this, 'in', criterion);
  }

  /**
   * The *open* neighbourhood: the incident edges and the nodes on their
   * far ends, ignoring edge direction, excluding the collection's own
   * elements.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the neighbouring edges and nodes
   * @see Collection#closedNeighborhood to include these nodes
   *
   * @example
   * console.log(eles.neighborhood().map(ele => ele.id())); // []
   */
  neighborhood(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return traversalImpl.neighborhood(this, criterion);
  }

  declare openNeighborhood: this['neighborhood'];

  /**
   * The open neighbourhood plus this collection's own nodes.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the closed neighbourhood
   *
   * @example
   * console.log(eles.closedNeighborhood().map(ele => ele.id())); // ["a","b","c"]
   */
  closedNeighborhood(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    const eles = this.neighborhood().union(this.nodes());

    return criterion == null ? eles : eles.filter(criterion);
  }

  // -- compound hierarchy (round 14.2) --

  /**
   * Immediate parents of every node in the collection (unique).  Always returns
   * a collection and applies the optional filter.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the immediate parents
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('a').parent().map(node => node.id()).sort()); // ["parent"]
   */
  parent(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl.parent(this, criterion);
  }

  /**
   * All ancestors, level by level: every nearest parent first, then the
   * grandparents, and so on.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the ancestors, nearest first
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('a').parents().map(node => node.id()).sort()); // ["parent"]
   */
  parents(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl.parents(this, criterion);
  }

  declare ancestors: this['parents'];

  /**
   * Direct children of every node, in link order per parent.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the children
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('parent').children().map(node => node.id()).sort()); // ["a","b"]
   */
  children(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl.children(this, criterion);
  }

  /**
   * The subtree below every node in pre-order, excluding the nodes
   * themselves.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the descendants
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('parent').descendants().map(node => node.id()).sort()); // ["a","b"]
   */
  descendants(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl.descendants(this, criterion);
  }

  /**
   * Scale each compound parent’s descendants into a miniature around
   * the parent’s current centre. Pass `{ duration, easing }` to animate
   * the scale; without options, the operation is immediate. The original
   * nodes, edges and explicit visibility state remain unchanged.
   *
   * @param timing — optional animation duration and easing
   * @returns this collection, for chaining
   * @example
   * const parent = cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * parent.collapse();
   * console.log(parent.collapsed()); // true
   */
  collapse(timing?: Pick<AnimateOptions, 'duration' | 'easing'>): this {
    return hierarchyImpl.setCollapsed(this, true, timing) as this;
  }

  /**
   * Restore each collapsed compound parent’s descendants by reversing
   * its currently applied scale around the parent’s current centre. Pass
   * `{ duration, easing }` to animate the restoration; without options,
   * the operation is immediate.
   *
   * @param timing — optional animation duration and easing
   * @returns this collection, for chaining
   * @example
   * const parent = cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * parent.collapse();
   * parent.expand();
   * console.log(parent.collapsed()); // false
   */
  expand(timing?: Pick<AnimateOptions, 'duration' | 'easing'>): this {
    return hierarchyImpl.setCollapsed(this, false, timing) as this;
  }

  /**
   * Nodes sharing a parent with the collection's nodes, excluding them;
   * orphans are nobody's siblings.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the siblings
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('a').siblings().map(node => node.id()).sort()); // ["b"]
   */
  siblings(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    const eles = this.parent().children().difference(this);

    return criterion == null ? eles : eles.filter(criterion);
  }

  /**
   * The collection's nodes without a parent.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the parentless nodes
   *
   * @example
   * console.log(eles.orphans().map(ele => ele.id())); // ["a","b","c"]
   */
  orphans(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl._byParentedness(this, false, criterion);
  }

  /**
   * The collection's nodes that have a parent.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the parented nodes
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('a').nonorphans().map(node => node.id()).sort()); // ["a"]
   */
  nonorphans(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl._byParentedness(this, true, criterion);
  }

  /**
   * Ancestors common to every element, closest first (an edge in the
   * collection has no ancestors, so it empties the result).
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the shared ancestors, closest first
   *
   * @example
   * cy.add({ data: { id: 'parent' } });
   * cy.getElementById('a').move({ parent: 'parent' });
   * cy.getElementById('b').move({ parent: 'parent' });
   * console.log(cy.getElementById('a').commonAncestors().map(node => node.id()).sort()); // ["parent"]
   */
  commonAncestors(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl.commonAncestors(this, criterion);
  }

  /**
   * Whether the first element is a node with at least one child.
   *
   * @returns true for a parent node; false for edges and for
   *   removed elements, which are nodes of no hierarchy
   *
   * @example
   * console.log(eles.isParent()); // false
   */
  isParent(): boolean {
    // FLAG_PARENT is store-managed (set while a node has >= 1 child), so
    // the flags word answers without the child-list map hop (round 62.5b)
    const ref = hierarchyImpl._liveNodeRef(this);

    return (
      ref != null && (this._store.hotNodeFlags()[ref.slot] & FLAG_PARENT) !== 0
    );
  }

  /**
   * Whether the first element is a node with no children.
   *
   * @returns true for a node with no children; false for edges, so it is not
   * the plain
   *   negation of `isParent()`
   *
   * @example
   * console.log(eles.isChildless()); // true
   */
  isChildless(): boolean {
    const ref = hierarchyImpl._liveNodeRef(this);

    return (
      ref != null && (this._store.hotNodeFlags()[ref.slot] & FLAG_PARENT) === 0
    );
  }

  /**
   * Whether the first element is a node with a parent.
   *
   * @returns true for a node with a parent; false for edges and removed
   * elements
   *
   * @example
   * console.log(eles.isChild()); // false
   */
  isChild(): boolean {
    const ref = hierarchyImpl._liveNodeRef(this);

    return (
      ref != null && (this._store.hotNodeFlags()[ref.slot] & FLAG_CHILD) !== 0
    );
  }

  /** Whether the first live node is a collapsed compound parent.
   *
   * @returns true from collapse start until expansion completes; false
   *   for leaves, edges and removed elements
   *
   * @example
   * console.log(eles.collapsed()); // false
   */
  collapsed(): boolean {
    const ref = hierarchyImpl._liveNodeRef(this);

    return (
      ref != null &&
      (this._store.hotNodeFlags()[ref.slot] & FLAG_COLLAPSED) !== 0
    );
  }

  /** Whether the first live node has a collapsed strict ancestor.
   * The collapsed parent itself answers false.
   *
   * @returns true when the node is a descendant of a collapsed parent
   *
   * @example
   * console.log(eles.insideCollapsed()); // false
   */
  insideCollapsed(): boolean {
    const ref = hierarchyImpl._liveNodeRef(this);

    return ref != null && this._store.insideCollapsed(ref.slot);
  }

  /**
   * Whether the first element is a node without a parent.
   *
   * @returns true for a node with no parent; false for edges, so it is not the
   * plain
   *   negation of `isChild()`
   *
   * @example
   * console.log(eles.isOrphan()); // true
   */
  isOrphan(): boolean {
    const ref = hierarchyImpl._liveNodeRef(this);

    return (
      ref != null && (this._store.hotNodeFlags()[ref.slot] & FLAG_CHILD) === 0
    );
  }

  // -- DAG traversal --

  /**
   * Collection nodes with no non-loop incoming edge (whole-graph
   * incidence).
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the source nodes
   *
   * @example
   * console.log(eles.roots().map(ele => ele.id())); // ["a"]
   */
  roots(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl._dagExtremity(this, 'in', criterion);
  }

  /**
   * Collection nodes with no non-loop outgoing edge.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the sink nodes
   *
   * @example
   * console.log(eles.leaves().map(ele => ele.id())); // ["c"]
   */
  leaves(
    criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, NodeData> {
    return hierarchyImpl._dagExtremity(this, 'out', criterion);
  }

  /**
   * Everything reachable by following outgoing edges, transitively — the
   * edges and nodes of the forward closure, excluding these nodes
   * themselves (unless a cycle reaches them).
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the reachable edges and nodes
   *
   * @example
   * console.log(eles.successors().map(ele => ele.id())); // ["ab","b","bc","c"]
   */
  successors(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return hierarchyImpl._dagAllHops(this, 'out', criterion);
  }

  /**
   * Everything that reaches these nodes by following incoming edges,
   * transitively.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the edges and nodes of the backward closure
   *
   * @example
   * console.log(eles.predecessors().map(ele => ele.id())); // ["ab","a","bc","b"]
   */
  predecessors(
    criterion?: FilterLike<NodeData, EdgeData>,
  ): Collection<NodeData, EdgeData> {
    return hierarchyImpl._dagAllHops(this, 'in', criterion);
  }

  // -- edge relations --

  /**
   * The edges connecting this collection's nodes with `others`, in
   * either direction.
   *
   * @param others — the nodes on the far side (a collection, never a
   *   selector string)
   * @returns the connecting edges
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').edgesWith(other).map(ele => ele.id())); // ["ab"]
   */
  edgesWith(others: Collection): Collection<NodeData, EdgeData, EdgeData> {
    assertCollection(others, 'edgesWith', this._cy);

    return traversalImpl._edgesWith(this, others, false);
  }

  /**
   * The edges running *from* this collection's nodes *to* `others` —
   * `edgesWith()` restricted by direction.
   *
   * @param others — the target-side nodes
   * @returns the directed connecting edges
   *
   * @example
   * const other = cy.getElementById('b');
   * console.log(cy.getElementById('a').edgesTo(other).map(ele => ele.id())); // ["ab"]
   */
  edgesTo(others: Collection): Collection<NodeData, EdgeData, EdgeData> {
    assertCollection(others, 'edgesTo', this._cy);

    return traversalImpl._edgesWith(this, others, true);
  }

  /**
   * The edges sharing endpoints with these edges, in either direction —
   * including each edge itself.  These are the edges a bezier bundle
   * fans apart.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the parallel edges
   *
   * @example
   * console.log(eles.parallelEdges().map(ele => ele.id())); // ["ab","bc"]
   */
  parallelEdges(
    criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, EdgeData> {
    return traversalImpl._parallelEdges(this, false, criterion);
  }

  /**
   * The parallel edges pointing the same way — same source and same
   * target — including each edge itself.
   *
   * @param criterion — an optional query object or predicate to filter
   *   the result
   * @returns the codirected edges
   *
   * @example
   * console.log(eles.codirectedEdges().map(ele => ele.id())); // ["ab","bc"]
   */
  codirectedEdges(
    criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>,
  ): Collection<NodeData, EdgeData, EdgeData> {
    return traversalImpl._parallelEdges(this, true, criterion);
  }

  // -- connected components --

  /**
   * Connected components within this collection (undirected), each as a
   * collection of the reached nodes plus the collection's edges internal
   * to that component.
   *
   * @param root — restricts the seed nodes; omit to seed from every node
   * @returns one collection per component
   *
   * @example
   * console.log(eles.components().length); // 1
   */
  components(root?: Collection | null): Collection<NodeData, EdgeData>[] {
    return traversalImpl.components(this, root);
  }

  declare componentsOf: this['components'];

  /**
   * The whole-graph connected component containing the first element.
   *
   * @returns the component as nodes *and* their connecting edges, computed
   *   over the whole graph rather than within this collection; an empty
   *   collection when this one is empty
   *
   * @example
   * console.log(eles.component().map(ele => ele.id())); // ["a","b","c","ab","bc"]
   */
  component(): Collection<NodeData, EdgeData> {
    if (this._first() == null) {
      return this._spawn([]);
    }

    return this._cy.elements().components(this)[0] ?? this._spawn([]);
  }

  /**
   * The bounding box this collection would have if its nodes sat at the
   * given hypothetical positions (a position fn or one shared position) —
   * v3's boundingBoxAt, computed directly with no store writes.  Edges
   * span their endpoints' hypothetical (or, outside the collection,
   * current) positions.
   *
   * @param fn — one position shared by every node, or `( node, i ) =>
   *   position` evaluated per node in this collection's order
   * @returns the hypothetical box, in model coordinates
   * @internal
   */
  boundingBoxAt(
    fn:
      | Position
      | ((node: Collection<NodeData, EdgeData, Data>, i: number) => Position),
  ): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  } {
    return boundsImpl.boundingBoxAt(this, fn);
  }

  // -- layouts --

  /**
   * Node dimensions for layout spacing — the
   * body, plus the label box under `nodeDimensionsIncludeLabels: true`
   * (body-only by default).
   *
   * @param options — `{ nodeDimensionsIncludeLabels: true }` to include
   *   the label box
   * @returns the first element's `{ w, h }`
   *
   * @example
   * console.log(cy.nodes().first().layoutDimensions()); // { w: 30, h: 30 }
   */
  layoutDimensions(options: { nodeDimensionsIncludeLabels?: boolean } = {}): {
    w: number;
    h: number;
  } {
    return layoutImpl.layoutDimensions(this, options);
  }

  /**
   * Apply a layout's position function to this collection's nodes with the
   * standard layout options (spacingFactor, transform, fit/zoom/pan, animate)
   * and the layoutstart/layoutready/layoutstop event flow. With
   * `animate: true` the viewport animates concurrently (a fit targets the
   * bounding box at the *final* positions).
   *
   * @param layout — the layout instance the lifecycle events carry as
   * `event.layout`; it is not called back, only reported
   * @param options — the standard layout options (`spacingFactor`,
   * `transform`, `fit`/`padding`, `zoom`/`pan`, `animate`,
   * `animationDuration`, `animateFilter`)
   * @param fn — `( node, i) => position`, evaluated once per positioned node;
   * parents are excluded (auto-bounds derive them)
   * @returns this collection, for chaining
   *
   * @example
   * cy.layout({ impl: { run(ctx) {
   *   ctx.eles.layoutPositions({}, { fit: false }, (node, i) => ({ x: i * 40, y: 0 }));
   * } } }).run();
   * console.log(cy.getElementById('b').position('x')); // 40
   */
  layoutPositions(
    layout: object,
    options: LayoutBaseOptions,
    fn: (node: Collection<NodeData, EdgeData, Data>, i: number) => Position,
  ): this {
    return layoutImpl.layoutPositions(this, layout, options, fn) as this;
  }

  /**
   * A layout scoped to this collection.
   *
   * @param options — the layout options, as `cy.layout()`; `eles` is set
   *   to this collection
   * @returns the layout instance; nothing runs until `run()`
   *
   * @example
   * const handle = cy.nodes().layout({ name: 'grid', fit: false });
   * handle.run();
   * console.log(cy.nodes().length); // 3
   */
  layout(options: LayoutOptions): ReturnType<Core['layout']> {
    return this._cy.layout({ ...options, eles: this });
  }

  declare makeLayout: this['layout'];
  declare createLayout: this['layout'];

  // the implementations are slot-native, in ./algorithms/
  // -- graph algorithms --

  /**
   * Breadth-first search over this collection's subgraph. Roots are visited
   * in breadth-first order. Multiple callback roots are visited in reverse
   * input order because the initial queue prepends each root; with no roots,
   * the result is empty.
   *
   * @param args — `{ roots, visit, directed }` (or singular `root`) or the
   *   positional form. Roots must be node collections; selector strings are
   *   not supported. `visit` receives `(node, edge, previous, index, depth)`;
   *   `index` counts callback calls and `depth` is the number of discovery
   *   edges from a root. The edge and previous node are undefined at a root.
   *   Return `true` to stop and set `found` to the current node, `false` to
   *   stop without a match, or nothing to continue. `directed: true` follows
   *   outgoing edges.
   * @returns `{ path, found }`: `path` records roots in input order and
   *   discoveries in breadth-first insertion order, with each discovery edge
   *   before its node. It can include nodes queued but not visited when the
   *   callback stops early. `found` is the matched node or an empty
   *   collection when no callback returned true.
   * @throws if a root is given as a selector string
   *
   * @example
   * const result = eles.breadthFirstSearch({ root: cy.getElementById('a'), directed: true });
   * console.log(result.path.nodes().map(node => node.id())); // ['a', 'b', 'c']
   */
  breadthFirstSearch(...args: SearchArgs): SearchResult {
    return searchImpl(this, true, args);
  }

  /**
   * Depth-first search over this collection's subgraph. It shares the root,
   * callback, direction and result contract of `breadthFirstSearch`, but
   * explores the most recently discovered branch first.
   *
   * @param args — `{ roots, visit, directed }` (or singular `root`) or the
   *   positional form. The callback receives `(node, edge, previous, index,
   *   depth)`, where `index` counts callbacks and `depth` counts discovery
   *   edges from a root. It may return true to stop with a match, false to
   *   stop without a match, or nothing to continue. Roots must be node
   *   collections.
   * @returns `{ path, found }`; `path` contains visited nodes and their
   *   discovery edges in depth-first callback order
   * @throws if a root is given as a selector string
   *
   * @example
   * const result = eles.depthFirstSearch({ root: cy.getElementById('a'), directed: true });
   * console.log(result.path.nodes().length); // 3
   */
  depthFirstSearch(...args: SearchArgs): SearchResult {
    return searchImpl(this, false, args);
  }

  declare bfs: this['breadthFirstSearch'];
  declare dfs: this['depthFirstSearch'];

  /**
   * Compute single-source shortest paths from a root over this collection's
   * subgraph using Dijkstra's algorithm. The caller is responsible for using
   * non-negative edge weights; the library does not validate the weight
   * function's
   * mathematical properties.
   *
   * @param options — `{ root, weight, directed }`. The
   *   root must be a node in this collection. `weight(edge)` returns a number
   *   and defaults to 1; `directed: true` follows outgoing edges only.
   * @returns `{ distanceTo, pathTo }`; an unreachable node has infinite
   *   distance and its `pathTo()` collection contains that node alone. A
   *   node outside this subgraph has undefined distance and an empty path.
   * @throws if root is missing or is not a node in this collection
   *
   * @example
   * const result = eles.dijkstra({ root: cy.getElementById('a'), directed: true, weight: edge => edge.data('weight') });
   * console.log(result.distanceTo(cy.getElementById('c'))); // 5
   */
  dijkstra(options: DijkstraOptions): DijkstraResult;
  /**
   * Compute shortest paths with positional arguments. Use non-negative weights.
   * @param root — a node in this collection
   * @param weight — the edge cost function; defaults to a cost of 1
   * @param directed — true to follow outgoing edges only; defaults to false
   * @returns shortest-path distanceTo() and pathTo() functions; unreachable
   * nodes have infinite distance, nodes outside this subgraph have undefined distance
   * @throws if root is missing or is not a node in this collection
   * @example
   * const result = eles.dijkstra(cy.getElementById('a'), edge => edge.data('weight'), true);
   * console.log(result.distanceTo(cy.getElementById('c'))); // 5
   */
  dijkstra(
    root: Collection,
    weight?: WeightFn,
    directed?: boolean,
  ): DijkstraResult;
  /**
   * Compute single-source shortest paths from a root over this collection's
   * subgraph using Dijkstra's algorithm. The caller is responsible for using
   * non-negative edge weights; the library does not validate the weight
   * function's
   * mathematical properties.
   *
   * @param args — `{ root, weight, directed }` or the positional form. The
   *   root must be a node in this collection. `weight(edge)` returns a number
   *   and defaults to 1; `directed: true` follows outgoing edges only.
   * @returns `{ distanceTo, pathTo }`; an unreachable node has infinite
   *   distance and its `pathTo()` collection contains that node alone. A
   *   node outside this subgraph has undefined distance and an empty path.
   * @throws if root is missing or is not a node in this collection
   *
   * @example
   * const result = eles.dijkstra({ root: cy.getElementById('a'), directed: true, weight: edge => edge.data('weight') });
   * console.log(result.distanceTo(cy.getElementById('c'))); // 5
   */
  dijkstra(...args: DijkstraArgs): DijkstraResult;
  dijkstra(...args: DijkstraArgs): DijkstraResult {
    return dijkstraImpl(this, args);
  }

  /**
   * Find an A* path between two nodes in this collection's subgraph. The
   * heuristic defaults to zero, reducing the search to Dijkstra's ordering.
   * The search closes nodes without reopening them; shortest-path guarantees
   * require non-negative costs and a consistent heuristic. The library does not
   * validate those mathematical properties.
   *
   * @param options — `{ root, goal, weight, heuristic, directed }`. Root and
   *   goal must belong to this collection; `weight(edge)` defaults to 1,
   *   `heuristic(node)` defaults to 0, and `directed: true` follows outgoing
   *   edges only.
   * @returns `{ found, distance, path, steps }`; when no path exists,
   *   `found` is false and `distance` and `path` are undefined
   * @throws if root or goal is missing or outside this collection
   *
   * @example
   * const result = eles.aStar({ root: cy.getElementById('a'), goal: cy.getElementById('c'), weight: edge => edge.data('weight') });
   * console.log(result.distance); // 5
   */
  aStar(options?: AStarOptions): AStarResult {
    return aStarImpl(this, options);
  }

  /**
   * Compute single-source shortest paths with Bellman–Ford. Unlike
   * `dijkstra()`, this algorithm supports negative edge weights and reports
   * reachable negative-weight cycles.  Undirected, every edge is both arcs,
   * so a negative edge reachable from the root is itself a negative cycle
   *.
   *
   * @param options — `{ root, weight, directed, findNegativeWeightCycles }`.
   *   The root must belong to this collection; `weight(edge)` defaults to 1
   *   and `directed: true` follows outgoing edges only. Set
   *   `findNegativeWeightCycles: false` to stop after detecting a cycle
   *   without constructing cycle collections.
   * @returns distance and path accessors, `hasNegativeWeightCycle`, and
   *   `negativeWeightCycles` (collections describing detected cycles);
   *   unreachable nodes have infinite distance and an empty path
   * @throws if root is missing or does not contain a node
   *
   * @example
   * const result = eles.bellmanFord({ root: cy.getElementById('a'), weight: edge => edge.data('weight') });
   * console.log(result.distanceTo(cy.getElementById('c'))); // 5
   */
  bellmanFord(options?: BellmanFordOptions): BellmanFordResult {
    return bellmanFordImpl(this, options);
  }

  /**
   * Floyd–Warshall all-pairs shortest paths. O(n³) — for a single source
   * prefer `dijkstra`/`bellmanFord`. Async: the expensive whole-graph tier
   * returns promises, and `executor` ('cpu' | 'gpu' | 'auto', default 'auto';
   * 'workers' runs the reference on one pool worker) picks where the maths
   * runs; 'cpu' is the reproducible reference.
   *
   * @param options — `{ weight, directed, executor }`
   * @returns a promise of the `{ distance, path }` accessors — with
   * `cancel()` on it: a pending run rejects with `CancelledError`, a `'cpu'`
   * run has already completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment
   * @example
   * const run = eles.floydWarshall({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.distance(cy.getElementById('a'), cy.getElementById('c'))); // 2
   */
  floydWarshall(options?: FloydWarshallOptions): AlgoRun<FloydWarshallResult> {
    return this._cy._trackRun(floydWarshallImpl(this, options));
  }

  /**
   * Build a minimum spanning forest of this collection, treating its edges as
   * undirected. Equal-weight edges retain collection order. Disconnected
   * input produces one tree per connected component.
   *
   * @param weight — `(edge) => number`; defaults to unit weights
   * @returns a collection containing all input nodes and the accepted forest
   *   edges, in acceptance order
   *
   * @example
   * const forest = eles.kruskal(edge => edge.data('weight'));
   * console.log(forest.edges().length); // 2
   */
  kruskal(weight?: WeightFn): Collection<NodeData, EdgeData> {
    return kruskalImpl(this, weight);
  }

  /**
   * Partition this collection's directed subgraph into strongly connected
   * components. Traversal follows edge direction; self-loops do not join
   * otherwise separate nodes. The implementation is iterative, so deep
   * graphs do not consume the JavaScript call stack.
   *
   * @returns `{ components, cut }`: each component collection contains its
   *   nodes and internal edges; `cut` contains edges between components
   *
   * @example
   * console.log(eles.tarjanStronglyConnected().components.length); // 3
   */
  tarjanStronglyConnected(): TarjanStronglyConnectedResult {
    return tarjanImpl(this);
  }

  declare tsc: this['tarjanStronglyConnected'];
  declare tscc: this['tarjanStronglyConnected'];
  declare tarjanStronglyConnectedComponents: this['tarjanStronglyConnected'];

  /**
   * Find undirected biconnected components and articulation points in this
   * collection's subgraph. The component partition follows the parent-edge
   * rule: all edges back to the DFS parent are skipped, including
   * parallel edges.
   *
   * @returns `{ components, cut }`: each component is a collection of its
   *   nodes and edges, and `cut` contains articulation-point nodes. Each
   *   component also absorbs subgraph edges incident to its non-cut nodes,
   *   as this implementation defines its component sets.
   *
   * @example
   * console.log(eles.hopcroftTarjanBiconnected().cut.map(node => node.id())); // ['b']
   */
  hopcroftTarjanBiconnected(): HopcroftTarjanBiconnectedResult {
    return hopcroftTarjanImpl(this);
  }

  declare htbc: this['hopcroftTarjanBiconnected'];
  declare htb: this['hopcroftTarjanBiconnected'];
  declare hopcroftTarjanBiconnectedComponents: this['hopcroftTarjanBiconnected'];

  /**
   * Find an Eulerian trail or circuit over this collection's edges. The
   * directed mode checks directed degree balance; the default treats edges as
   * undirected. A requested root must be a valid starting node for the trail.
   *
   * @param args — `{ root, directed }` or the positional form
   * @returns `{ found, trail }`; `trail` is undefined when no trail exists.
   *   Collections are sets, so a node visited more than once appears only
   *   once in the trail collection.
   * @throws if a supplied root is a selector string
   *
   * @example
   * const result = eles.hierholzer({ root: cy.getElementById('a'), directed: false });
   * console.log(result.found); // true
   */
  hierholzer(...args: HierholzerArgs): HierholzerResult {
    return hierholzerImpl(this, args);
  }

  /**
   * Estimate an undirected global minimum cut with the randomized
   * Karger–Stein contraction algorithm. Connected input is required for its
   * guarantee. Random choices mean repeated runs may produce different
   * partitions; the minimum-cut result is probabilistic.
   *
   * @returns `{ cut, components, partition1, partition2 }`; `cut` contains
   *   crossing edges and the two partitions contain the corresponding nodes
   * @throws if fewer than two nodes are present or a contraction reaches a
   *   graph with no edges
   *
   * @example
   * // The exact cut can vary; this path graph's minimum cut has one edge.
   * console.log(eles.kargerStein().cut.edges().length); // 1
   */
  kargerStein(): KargerSteinResult {
    return kargerSteinImpl(this);
  }

  /**
   * PageRank over the subgraph. Undirected by default — each edge is walked
   * both ways, as NetworkX and igraph do — and `directed: true` follows
   * source → target only. Async: returns a promise, and
   * `executor` ('cpu' | 'gpu' | 'auto', default 'auto'; 'workers' runs the
   * reference on one pool worker) picks where the power method runs; 'cpu' is
   * the reproducible reference.
   *
   * @param options — `{ dampingFactor, precision, iterations, weight,
   * directed, executor }`; `dampingFactor` is the textbook α in (0, 1],
   * default 0.85
   * @returns a promise of `{ rank }`, a per-node accessor — with `cancel()`
   * on it: a pending run rejects with `CancelledError`, a `'cpu'` run has
   * already completed
   * @throws if `executor` or `dampingFactor` is invalid; rejects if
   * `executor: 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.pageRank({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.rank(cy.getElementById('c')) > 0); // true
   */
  pageRank(options?: PageRankOptions): AlgoRun<PageRankResult> {
    return this._cy._trackRun(pageRankImpl(this, options));
  }

  /**
   * Compute Opsahl's generalized degree for one node in this collection.
   * `alpha` interpolates between counting edges (0) and summing their
   * weights (1); intermediate values combine both. Directed results separate
   * incoming and outgoing degree.
   *
   * @param options — `{ root, weight, alpha, directed }`; `root` is required,
   *   `weight(edge)` defaults to 1, `alpha` defaults to 0, and `directed`
   *   defaults to false
   * @returns `{ degree }`, or `{ indegree, outdegree }` when directed
   * @throws if root is missing or does not contain a node
   *
   * @example
   * const result = eles.degreeCentrality({ root: cy.getElementById('b') });
   * console.log(result.degree); // 2
   */
  degreeCentrality(options?: DegreeCentralityOptions): DegreeCentralityResult {
    return degreeCentralityImpl(this, options);
  }

  declare dc: this['degreeCentrality'];

  /**
   * Compute each node's Opsahl generalized degree and normalize against the
   * maximum in this collection (default) or, under `normalization: 'size'`,
   * against n − 1 — NetworkX's `degree_centrality` and igraph's `normalized =
   * TRUE` (a lone node scores 1, as in NetworkX). Directed in- and out-degree
   * are normalized independently. Nodes outside the collection's captured
   * subgraph read as zero.
   *
   * @param options — `{ weight, alpha, directed, normalization }`; the shared
   * option type also allows `root`, which this all-node method ignores.
   * `weight(edge)` defaults to 1, `alpha` defaults to 0, `directed` defaults
   * to false and `normalization` to 'max'
   * @returns a `degree(node)` accessor, or `indegree(node)` and
   * `outdegree(node)` accessors when directed. Each divides by its
   * corresponding maximum or by n − 1; under 'max' results are in [0, 1] when
   * weights and alpha produce nonnegative finite degrees. These numeric
   * constraints are not validated.
   * @throws if `normalization` is neither 'max' nor 'size'
   *
   * @example
   * const result = eles.degreeCentralityNormalized();
   * console.log(result.degree(cy.getElementById('b'))); // 1
   */
  degreeCentralityNormalized(
    options?: DegreeCentralityOptions,
  ): DegreeCentralityNormalizedResult {
    return degreeCentralityNormalizedImpl(this, options);
  }

  declare dcn: this['degreeCentralityNormalized'];
  declare degreeCentralityNormalised: this['degreeCentralityNormalized'];

  /**
   * Closeness centrality of one node — how near it is, by shortest path, to
   * the rest of the collection. Harmonic (default): Σ 1/d, an unreachable
   * node contributing 0. `harmonic: false`: the classic (n − 1)/Σd, and over
   * r reachable nodes the Wasserman–Faust (r/Σd)·(r/(n − 1)) — NetworkX's
   * definition. Directed runs sum distances from the node (`direction:
   * 'out'`, default, as R igraph and graph-tool) or to it (`'in'`, as
   * NetworkX and Neo4j GDS).
   *
   * @param options — `{ root, weight, directed, direction, harmonic }`
   * @returns the closeness score
   * @throws if `root` is not a node of the collection, or `direction` is
   * neither 'out' nor 'in'
   *
   * @example
   * console.log(eles.closenessCentrality({ root: cy.getElementById('b') })); // 2
   */
  closenessCentrality(options?: ClosenessCentralityOptions): number {
    return closenessCentralityImpl(this, options);
  }

  declare cc: this['closenessCentrality'];

  /**
   * Closeness centrality for every node, normalized to [0, 1]. Async: the
   * whole-collection form is the all-pairs tier, so like `floydWarshall` it
   * returns a promise and `executor` ('cpu' | 'gpu' | 'workers' | 'auto',
   * default 'auto') picks where it runs; 'cpu' is the reproducible reference.
   * Unweighted runs walk a BFS per source, O(n·(n+E)) — on the worker pool
   * too (one source range per worker, bit-identical to 'cpu'; under 'auto' a
   * sparse graph takes the pool first from 512 nodes, using workers for
   * sparse graphs, and a dense one the GPU first); weighted runs relax
   * Floyd–Warshall, O(n³), and take the offload lane (one pool worker). The
   * single-root `closenessCentrality` stays synchronous.
   *
   * Each score is `closenessCentrality`'s for that node (the same `harmonic`
   * and `direction`), divided by the largest.
   *
   * `normalization: 'size'` divides a harmonic score by n − 1 instead,
   * igraph's and graph-tool's normalized harmonic centrality, and leaves a
   * classic score, which already carries n − 1, as is.
   *
   * @param options — `{ weight, directed, direction, harmonic, normalization,
   * executor }`
   * @returns a promise of a `closeness` accessor — with `cancel()` on it: a
   * pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor`, `direction` or `normalization` is invalid; rejects
   * if `executor: 'gpu'` or `'workers'` is unavailable in this environment,
   * or `'workers'` is asked of a weighted run
   * @example
   * const run = eles.closenessCentralityNormalized({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.closeness(cy.getElementById('b')) > 0); // true
   */
  closenessCentralityNormalized(
    options?: ClosenessCentralityOptions,
  ): AlgoRun<ClosenessCentralityNormalizedResult> {
    return this._cy._trackRun(closenessCentralityNormalizedImpl(this, options));
  }

  declare ccn: this['closenessCentralityNormalized'];
  declare closenessCentralityNormalised: this['closenessCentralityNormalized'];

  /**
   * Betweenness centrality — how often each node lies on shortest paths
   * between other pairs: the sum over pairs s ≠ v ≠ t of the share of
   * shortest s–t paths through v, each unordered pair counted once when
   * undirected (Freeman's definition, NetworkX's and igraph's unnormalized
   * score). `betweennessNormalized` divides by
   * the largest score. Async: returns a promise, and `executor` ('cpu' |
   * 'gpu' | 'workers' | 'auto', default 'auto') picks where the Brandes sweep
   * runs. Weighted runs have no GPU path: 'auto' takes the worker pool (one
   * source range per worker, f64-tight to 'cpu' and bit-stable across pool
   * sizes) from 128 nodes and an explicit 'gpu' rejects; unweighted runs keep
   * the GPU first under 'auto', then the pool from 256 nodes where no adapter
   * fits.
   *
   * `betweennessNormalized` divides by the largest score, or under
   * `normalization: 'size'` by the pairs a node can sit between — (n − 1)(n −
   * 2)/2 undirected, (n − 1)(n − 2) directed — as NetworkX's
   * `normalized=True` and igraph's `normalized = TRUE`.
   *
   * @param options — `{ weight, directed, normalization, executor }`
   * @returns a promise of the `{ betweenness, betweennessNormalized }`
   * accessors — with `cancel()` on it: a pending run rejects with
   * `CancelledError`, a `'cpu'` run has already completed
   * @throws if `executor` or `normalization` is invalid; rejects if
   * `executor: 'gpu'` is unavailable or the run is weighted
   * @example
   * const run = eles.betweennessCentrality({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.betweenness(cy.getElementById('b')) > 0); // true
   */
  betweennessCentrality(
    options?: BetweennessCentralityOptions,
  ): AlgoRun<BetweennessCentralityResult> {
    return this._cy._trackRun(betweennessCentralityImpl(this, options));
  }

  declare bc: this['betweennessCentrality'];

  /**
   * Katz centrality — attenuated walk counting, where a node is central when
   * many short walks end at it and a walk of length k is worth alphaᵏ. Async:
   * returns a promise, and `executor` ('cpu' | 'gpu' | 'auto', default
   * 'auto'; 'workers' runs the reference on one pool worker) picks where the
   * iteration runs; like `pageRank`, 'auto' always uses the sparse CPU
   * iteration and the GPU path serves an explicit 'gpu'.  `katzNormalized`
   * divides by the largest score, or by the
   * scores' Euclidean norm under `normalization: 'l2'` — NetworkX's
   * `normalized=True`.
   *
   * @param options — `{ alpha, beta, maxIterations, tolerance, directed,
   * weight, normalization, executor }`
   * @returns a promise of the `{ katz, katzNormalized }` accessors — with
   * `cancel()` on it: a pending run rejects with `CancelledError`, a `'cpu'`
   * run has already completed
   * @throws if `executor`, `alpha`, `beta` or `normalization` is invalid;
   * rejects if `executor: 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.katzCentrality({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.katz(cy.getElementById('a')) > 0); // true
   */
  katzCentrality(
    options?: KatzCentralityOptions,
  ): AlgoRun<KatzCentralityResult> {
    return this._cy._trackRun(katzCentralityImpl(this, options));
  }

  /**
   * Triangle counting: per-node triangle counts, local clustering
   * coefficients, and the collection's transitivity, read over the simple
   * undirected graph (direction ignored, parallel edges collapsed, loops
   * excluded). Async: returns a promise, and `executor` ('cpu' | 'gpu' |
   * 'auto', default 'auto'; 'workers' runs the reference on one pool worker)
   * picks where the counting runs — under 'auto' the GPU's A²∘A matmul is
   * used only on graphs dense enough to beat the CPU's sparse walk (a mean
   * degree of 64).
   *
   * @param options — `{ executor }`
   * @returns a promise of `{ triangles, clusteringCoefficient,
   * totalTriangles, transitivity }` — with `cancel()` on it: a pending run
   * rejects with `CancelledError`, a `'cpu'` run has already completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment
   * @example
   * const run = eles.triangleCount({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.totalTriangles); // 0
   */
  triangleCount(options?: TriangleCountOptions): AlgoRun<TriangleCountResult> {
    return this._cy._trackRun(triangleCountImpl(this, options));
  }

  /**
   * Neighborhood similarity — pairwise Jaccard, cosine or overlap
   * coefficients over neighbor sets (deduped; loops excluded; `directed:
   * true` compares out-neighborhoods). The result is all-pairs, so it holds
   * O(n²) counts like `floydWarshall`. Async: returns a promise, and
   * `executor` ('cpu' | 'gpu' | 'auto', default 'auto') picks where the
   * shared-neighbor counts are computed — under 'auto' the GPU's A·Aᵀ matmul
   * is used only on graphs dense enough to beat the CPU's wedge walk (a mean
   * degree of 64).
   *
   * @param options — `{ metric, directed, executor }`
   * @returns a promise of the `{ similarity }` accessor — with `cancel()` on
   * it: a pending run rejects with `CancelledError`, a `'cpu'` run has
   * already completed
   * @throws if `executor` or `metric` is invalid; rejects if `executor:
   * 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.neighborhoodSimilarity({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.similarity(cy.getElementById('a'), cy.getElementById('a'))); // 1
   */
  neighborhoodSimilarity(
    options?: NeighborhoodSimilarityOptions,
  ): AlgoRun<NeighborhoodSimilarityResult> {
    return this._cy._trackRun(neighborhoodSimilarityImpl(this, options));
  }

  /**
   * SimRank — "two nodes are similar when their neighbors are similar", the
   * Jeh–Widom recursive fixed point, iterated as dense products S′ =
   * C·Q·S·Qᵀ. Async: returns a promise, and `executor` ('cpu' | 'gpu' |
   * 'auto', default 'auto'; 'workers' runs the reference on one pool worker)
   * picks where the iteration runs — under 'auto' the GPU from 256 nodes at
   * any density. The undirected default compares all neighbors; `directed:
   * true` compares the classic in-neighborhoods. All-pairs (O(n²) memory).
   *
   *
   * @param options — `{ dampingFactor, maxIterations, tolerance, directed,
   * executor }`
   * @returns a promise of the `{ similarity }` accessor — with `cancel()` on
   * it: a pending run rejects with `CancelledError`, a `'cpu'` run has
   * already completed
   * @throws if `executor` or `dampingFactor` is invalid; rejects if
   * `executor: 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.simRank({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.similarity(cy.getElementById('a'), cy.getElementById('a'))); // 1
   */
  simRank(options?: SimRankOptions): AlgoRun<SimRankResult> {
    return this._cy._trackRun(simRankImpl(this, options));
  }

  /**
   * Random walk with restart — network propagation from a `seeds` collection:
   * a walker follows edges with probability 1−c and restarts at the seeds
   * with probability c, and the stationary distribution scores every node by
   * proximity to the seeds. Async; the vector iteration is O(E) per step on
   * the CPU, so there is no GPU path — an explicit `executor: 'gpu'` rejects
   * and points at `randomWalkWithRestartProximity`. A node with no out-edges
   * sends the walker back to the seeds (`dangling: 'restart'`, default —
   * NetworkX's personalised PageRank), so scores sum to 1; `dangling:
   * 'absorb'` ends the walk there instead, and scores can sum below 1.
   *
   *
   * @param options — `{ seeds, restartProbability, maxIterations, tolerance,
   * directed, weight, dangling, executor }`
   * @returns a promise of the `{ score }` accessor — with `cancel()` on it: a
   * pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor`, `restartProbability` or `dangling` is invalid, or
   * if `seeds` holds no node of the collection
   * @example
   * const run = eles.randomWalkWithRestart({ seeds: cy.getElementById('a'), executor: 'cpu' });
   * const result = await run;
   * console.log(result.score(cy.getElementById('a')) > 0); // true
   */
  randomWalkWithRestart(
    options?: RandomWalkWithRestartOptions,
  ): AlgoRun<RandomWalkWithRestartResult> {
    return this._cy._trackRun(randomWalkWithRestartImpl(this, options));
  }

  /**
   * All-pairs random-walk-with-restart proximity — the full matrix S = c·(I −
   * (1−c)·W)⁻¹, whose column s is the walk restarting at s. Async: `executor`
   * ('cpu' | 'gpu' | 'workers' | 'auto', default 'auto') picks between one
   * sparse solve per column on the CPU, the same solves spread over the
   * worker pool (matching 'cpu') and the dense Neumann
   * iteration on the GPU — under 'auto' the GPU from 256 nodes at any
   * density, else the pool from 128. All-pairs (O(n²) memory). `dangling` is
   * the seed form's: dead ends restart at the column's node by default, or
   * absorb.
   *
   * @param options — `{ restartProbability, maxIterations, tolerance,
   * directed, weight, dangling, executor }`
   * @returns a promise of the `{ proximity }` accessor — with `cancel()` on
   * it: a pending run rejects with `CancelledError`, a `'cpu'` run has
   * already completed
   * @throws if `executor`, `restartProbability` or `dangling` is invalid;
   * rejects if `executor: 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.randomWalkWithRestartProximity({ seeds: cy.getElementById('a'), executor: 'cpu' });
   * const result = await run;
   * console.log(result.proximity(cy.getElementById('a'), cy.getElementById('a')) > 0); // true
   */
  randomWalkWithRestartProximity(
    options?: RandomWalkWithRestartOptions,
  ): AlgoRun<RandomWalkWithRestartProximityResult> {
    return this._cy._trackRun(rwrProximityImpl(this, options));
  }

  /**
   * Heat diffusion from a `seeds` collection: unit heat spread over the seeds
   * flows along edges for `time`, through the kernel exp(−t·L) of the
   * weighted Laplacian. Total heat is conserved under the default `laplacian:
   * 'combinatorial'`; `'normalized'` diffuses over I − D^{-½}AD^{-½} instead,
   * whose spectrum is bounded whatever the degrees — hubs neither hoard nor
   * flood — at the price of conservation. Async; the vector form is O(E) per
   * series term on the CPU, so there is no GPU path — an explicit `executor:
   * 'gpu'` rejects and points at `heatKernel`. Edges are read undirected with
   * positive weights.
   *
   * @param options — `{ seeds, time, weight, laplacian, executor }`
   * @returns a promise of the `{ score }` accessor — with `cancel()` on it: a
   * pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor`, `time` or `laplacian` is invalid, if `seeds` holds
   * no node of the collection, or if an edge weight is not positive
   * @example
   * const run = eles.heatDiffusion({ seeds: cy.getElementById('a'), executor: 'cpu' });
   * const result = await run;
   * console.log(result.score(cy.getElementById('a')) > 0); // true
   */
  heatDiffusion(options?: HeatDiffusionOptions): AlgoRun<HeatDiffusionResult> {
    return this._cy._trackRun(heatDiffusionImpl(this, options));
  }

  /**
   * The all-pairs heat kernel exp(−t·L) — `heat(from, to)` is the heat at
   * `to` after unit heat starts at `from` (symmetric). Async: `executor`
   * ('cpu' | 'gpu' | 'workers' | 'auto', default 'auto') picks between
   * per-column sparse series on the CPU, the same columns spread over the
   * worker pool (bit-identical to 'cpu') and the dense scaling-and-squaring
   * chain on the GPU — under 'auto' the GPU from 256 nodes at any density,
   * else the pool from 256. `laplacian` ('combinatorial' | 'normalized',
   * default 'combinatorial') picks L = D − A or I − D^{-½}AD^{-½}. All-pairs
   * (O(n²) memory).
   *
   * @param options — `{ time, weight, laplacian, executor }`
   * @returns a promise of the `{ heat }` accessor — with `cancel()` on it: a
   * pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor`, `time` or `laplacian` is invalid, or if an edge
   * weight is not positive
   * @example
   * const run = eles.heatKernel({ seeds: cy.getElementById('a'), executor: 'cpu' });
   * const result = await run;
   * console.log(result.heat(cy.getElementById('a'), cy.getElementById('a')) > 0); // true
   */
  heatKernel(options?: HeatDiffusionOptions): AlgoRun<HeatKernelResult> {
    return this._cy._trackRun(heatKernelImpl(this, options));
  }

  /**
   * Effective resistance and commute time — the graph as a resistor network.
   * Weights are conductances by default, the convention of the papers that
   * define the weighted measure; `weightAs: 'resistance'` reads them as
   * resistances, NetworkX's default. `resistance(a, b)` comes from the
   * Laplacian pseudo-inverse, `commuteTime(a, b)` the expected round-trip
   * steps of the random walk (component volume × resistance). Pairs in
   * different components answer Infinity. Async: `executor` ('cpu' | 'gpu' |
   * 'auto', default 'auto') picks between dense f64 elimination on the CPU
   * and Newton–Schulz matmul iteration on the GPU; both are O(n³), so 'auto'
   * takes the GPU on size alone.
   *
   * @param options — `{ weight, weightAs, executor }`
   * @returns a promise of the `{ resistance, commuteTime }` accessors — with
   * `cancel()` on it: a pending run rejects with `CancelledError`, a `'cpu'`
   * run has already completed
   * @throws if `executor` or `weightAs` is invalid; rejects if an edge weight
   * is not positive or `executor: 'gpu'` is unavailable
   * @example
   * const run = eles.effectiveResistance({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.resistance(cy.getElementById('a'), cy.getElementById('c')) > 0); // true
   */
  effectiveResistance(
    options?: EffectiveResistanceOptions,
  ): AlgoRun<EffectiveResistanceResult> {
    return this._cy._trackRun(effectiveResistanceImpl(this, options));
  }

  /**
   * The triad census — every three-node subgraph classified into the sixteen
   * Holland–Leinhardt classes ('003' … '300'; '030T' is the feed-forward
   * loop). The counts sum to C(n, 3). Async: `executor` ('cpu' | 'gpu' |
   * 'auto', default 'auto'; 'workers' runs the reference on one pool worker)
   * picks between sparse wedge walks on the CPU and matmul trace products on
   * the GPU — under 'auto' the GPU only on dense graphs (a mean degree of
   * 64). `directed: false` reads every edge as mutual, so only 003 / 102 /
   * 201 / 300 (empty / one-edge / path / triangle) can be non-zero.
   *
   * @param options — `{ directed, executor }`
   * @returns a promise of `{ counts }` — with `cancel()` on it: a pending run
   * rejects with `CancelledError`, a `'cpu'` run has already completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment
   * @example
   * const run = eles.motifCensus({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.counts['021C']); // 1
   */
  motifCensus(options?: MotifCensusOptions): AlgoRun<MotifCensusResult> {
    return this._cy._trackRun(motifCensusImpl(this, options));
  }

  /**
   * k-means clustering in attribute space. Works on handles and `attributes`
   * accessors rather than on graph
   * structure.
   *
   * Async: returns a promise, and `executor` ('cpu' | 'gpu' | 'auto', default
   * 'auto'; 'workers' runs the reference on one pool worker for a named
   * `distance`) picks where the iteration runs; 'cpu' is the reproducible
   * reference. A custom `distance` function is called inside the iteration,
   * so it runs on the calling thread under 'cpu' and 'auto', and 'workers'
   * rejects it.
   *
   * @param options — `{ k, attributes, distance, maxIterations,
   * sensitivityThreshold, executor }`, with `attributes` as plain functions
   * @returns a promise of one collection per cluster — with `cancel()` on it:
   * a pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment, or `executor: 'workers'` is given a
   * custom `distance` function
   * @example
   * const run = eles.kMeans({ k: 2, attributes: [node => node.data('score')], executor: 'cpu' });
   * const result = await run;
   * console.log(result.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  kMeans(
    options?: KClusteringOptions,
  ): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]> {
    return this._cy._trackRun(kMeansImpl(this, options));
  }

  /**
   * k-medoids clustering — like k-means, but cluster centres are actual
   * elements, which makes it robust to outliers. Async, with the same
   * `executor` contract as `kMeans`.
   *
   * @param options — as `kMeans`
   * @returns a promise of one collection per cluster — with `cancel()` on it:
   * a pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable, if `executor: 'workers'` is given a custom `distance`
   * function, or if `k` exceeds the node count
   * @example
   * const run = eles.kMedoids({ k: 2, attributes: [node => node.data('score')], executor: 'cpu' });
   * const result = await run;
   * console.log(result.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  kMedoids(
    options?: KClusteringOptions,
  ): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]> {
    return this._cy._trackRun(kMedoidsImpl(this, options));
  }

  /**
   * Fuzzy c-means clustering: each element gets a degree of membership in
   * every cluster rather than one hard assignment. Async, with the same
   * `executor` contract as `kMeans`.
   *
   * @param options — as `kMeans`, plus the fuzziness exponent
   * @returns a promise of `{ clusters, degreeOfMembership }` — with
   * `cancel()` on it: a pending run rejects with `CancelledError`, a `'cpu'`
   * run has already completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment, or `executor: 'workers'` is given a
   * custom `distance` function
   * @example
   * const run = eles.fuzzyCMeans({ k: 2, attributes: [node => node.data('score')], executor: 'cpu' });
   * const result = await run;
   * console.log(result.clusters.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  fuzzyCMeans(options?: KClusteringOptions): AlgoRun<FuzzyCMeansResult> {
    return this._cy._trackRun(fuzzyCMeansImpl(this, options));
  }

  declare fcm: this['fuzzyCMeans'];

  /**
   * Agglomerative hierarchical clustering. Async: returns a promise, and
   * `executor` ('cpu' | 'gpu' | 'auto', default 'auto'; 'workers' runs the
   * reference on one pool worker) picks where the distance matrix is built;
   * the merge chain itself is sequential and runs with the reference —
   * in-thread, or on the pool worker for a named `distance` and a 'min' /
   * 'max' / 'mean' `linkage`. A custom `distance` function or a per-pair
   * linkage consults the metric inside the run, on the calling thread, and
   * 'workers' rejects them. Threshold mode merges every closest pair at most
   * `threshold` apart, a merge at exactly `threshold` included, as SciPy's
   * `fcluster` and R's `cutree`.
   *
   * @param options — `{ attributes, distance, linkage, mode, threshold,
   * dendrogramDepth, executor }`
   * @returns a promise of one collection per cluster — with `cancel()` on it:
   * a pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable in this environment, or `executor: 'workers'` is given a
   * custom `distance` function or a per-pair linkage
   * @example
   * const run = eles.hierarchicalClustering({ attributes: [node => node.data('score')], executor: 'cpu' });
   * const result = await run;
   * console.log(result.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  hierarchicalClustering(
    options?: HierarchicalClusteringOptions,
  ): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]> {
    return this._cy._trackRun(hierarchicalClusteringImpl(this, options));
  }

  declare hca: this['hierarchicalClustering'];

  /**
   * Markov clustering (MCL) — flow simulation over the graph, so unlike the
   * attribute-space algorithms this one clusters by structure.
   *
   * Async: returns a promise, and `executor` ('cpu' | 'gpu' | 'auto', default
   * 'auto'; 'workers' runs the reference on one pool worker) picks where the
   * expand/inflate iteration runs; 'cpu' is the reproducible reference.
   * `maxIterations` defaults to 100 (as Python `markov_clustering` and R
   * `MCL`), and `pruneThreshold`
   * (default 0) drops each inflated matrix's entries under it, keeping each
   * column's largest, as `markov_clustering`'s `pruning_threshold` does.
   *
   * @param options — `{ attributes, expandFactor, inflateFactor, multFactor,
   * maxIterations, pruneThreshold, executor }`
   * @returns a promise of one collection per cluster — with `cancel()` on it:
   * a pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor` or `pruneThreshold` is invalid; rejects if
   * `executor: 'gpu'` is unavailable in this environment
   * @example
   * const run = eles.markovClustering({ executor: 'cpu' });
   * const result = await run;
   * console.log(result.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  markovClustering(
    options?: MarkovClusteringOptions,
  ): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]> {
    return this._cy._trackRun(markovClusteringImpl(this, options));
  }

  declare mcl: this['markovClustering'];

  /**
   * Affinity propagation, which picks exemplars by message passing and so
   * needs no target cluster count.
   *
   * Async: returns a promise, and `executor` ('cpu' | 'gpu' | 'auto', default
   * 'auto'; 'workers' runs the reference on one pool worker) picks where the
   * message passing runs; 'cpu' is the reproducible reference.
   *
   * @param options — `{ attributes, distance, preference, damping,
   * minIterations, maxIterations, executor }`
   * @returns a promise of one collection per cluster — with `cancel()` on it:
   * a pending run rejects with `CancelledError`, a `'cpu'` run has already
   * completed
   * @throws if `executor` is invalid; rejects if `executor: 'gpu'` is
   * unavailable, or if `damping`/`preference` are invalid
   * @example
   * const run = cy.nodes().affinityPropagation({ damping: 0.5, preference: 0, attributes: [node => node.data('score')], executor: 'cpu' });
   * const result = await run;
   * console.log(result.reduce((sum, cluster) => sum + cluster.length, 0)); // 3
   */
  affinityPropagation(
    options?: AffinityPropagationOptions,
  ): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]> {
    return this._cy._trackRun(affinityPropagationImpl(this, options));
  }

  declare ap: this['affinityPropagation'];

  // -- degree --

  // degree()/indegree()/outdegree() are singular accessors: they report the
  // FIRST element's degree (undefined if it isn't a live node), as in v3. The
  // whole-collection sum is totalDegree().
  /**
   * The **first** element's total degree, in + out, answered in O(1) off
   * the adjacency index.
   *
   * This is a singular accessor — it reports one node's
   * degree, not a collection-wide figure.  For the sum over the whole
   * collection use `totalDegree()`.
   *
   * @param includeLoops — whether self-loops count (each contributes 2)
   * @returns the degree, or undefined when the first element is not a
   *   live node
   *
   * @example
   * console.log(eles.degree()); // 1
   */
  degree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degree(
      this,
      includeLoops,
      (store, slot) => store.adj.outDegree(slot) + store.adj.inDegree(slot),
    );
  }

  /**
   * The first element's out-degree, in O(1).  Singular, like `degree()`.
   *
   * @param includeLoops — whether self-loops count
   * @returns the out-degree, or undefined when not a live node
   *
   * @example
   * console.log(eles.outdegree()); // 1
   */
  outdegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degree(
      this,
      includeLoops,
      (store, slot) => store.adj.outDegree(slot),
      'out',
    );
  }

  /**
   * The first element's in-degree, in O(1).  Singular, like `degree()`.
   *
   * @param includeLoops — whether self-loops count
   * @returns the in-degree, or undefined when not a live node
   *
   * @example
   * console.log(eles.indegree()); // 0
   */
  indegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degree(
      this,
      includeLoops,
      (store, slot) => store.adj.inDegree(slot),
      'in',
    );
  }

  /**
   * The smallest total degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the minimum degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.minDegree()); // 1
   */
  minDegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'degree', includeLoops, -1);
  }

  /**
   * The largest total degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the maximum degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.maxDegree()); // 2
   */
  maxDegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'degree', includeLoops, 1);
  }

  /**
   * The smallest in-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the minimum in-degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.minIndegree()); // 0
   */
  minIndegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'indegree', includeLoops, -1);
  }

  /**
   * The largest in-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the maximum in-degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.maxIndegree()); // 1
   */
  maxIndegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'indegree', includeLoops, 1);
  }

  /**
   * The smallest out-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the minimum out-degree, or undefined when there are no
   *   nodes
   *
   * @example
   * console.log(eles.minOutdegree()); // 0
   */
  minOutdegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'outdegree', includeLoops, -1);
  }

  /**
   * The largest out-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the maximum out-degree, or undefined when there are no
   *   nodes
   *
   * @example
   * console.log(eles.maxOutdegree()); // 1
   */
  maxOutdegree(includeLoops: boolean = true): number | undefined {
    return degreeImpl._degreeBound(this, 'outdegree', includeLoops, 1);
  }

  /**
   * The summed degree of every node in the collection — the
   * whole-collection figure that `degree()` deliberately is not.
   *
   * @param includeLoops — whether self-loops count
   * @returns the total degree (0 when there are no nodes)
   *
   * @example
   * console.log(eles.totalDegree()); // 4
   */
  totalDegree(includeLoops: boolean = true): number {
    return degreeImpl.totalDegree(this, includeLoops);
  }

  // -- events --

  /**
   * Listen for events on each element of this collection. The handler is
   * bound per element, and keeps firing across slot compaction — listeners
   * repair with their elements rather than going stale.
   *
   * Events bubble from an element through its compound ancestors to the core,
   * with `stopPropagation()` honoured.
   *
   * **Any name registers**, as on the core and for the same reason — custom
   * events are supported API (`ele.emit( 'foo')`), so names cannot be gated.
   * A name the library never emits fires only when your application emits it.
   * Names match literally: `'data.ns'` is distinct from `'data'`. Raw
   * mouse/touch names and `vmouse*` aliases are not emitted by the library. See
   * `Core#on`.
   *
   * @param events — one or more space-separated event names
   * @param callback — the handler
   * @returns this collection, for chaining
   *
   * @example
   * const seen = [];
   * const handler = event => seen.push(event.type);
   * cy.getElementById('a').on('example', handler);
   * cy.getElementById('a').emit('example');
   * cy.getElementById('a').off('example', handler);
   * console.log(seen); // ['example']
   */
  on(events: string, callback?: EventHandler<NodeData, EdgeData>): this {
    for (const ref of this._refs) {
      this._cy._emitter.on(events, refQualifier(ref), callback);
    }

    return this;
  }

  declare addListener: this['on'];

  /**
   * Like `on()`, but each element's handler runs at most once.
   *
   * @param events — one or more space-separated event names
   * @param callback — the handler
   * @returns this collection, for chaining
   *
   * @example
   * let count = 0;
   * cy.getElementById('a').one('example', () => count++);
   * cy.getElementById('a').emit('example');
   * cy.getElementById('a').emit('example');
   * console.log(count); // 1
   */
  one(events: string, callback?: EventHandler<NodeData, EdgeData>): this {
    for (const ref of this._refs) {
      this._cy._emitter.one(events, refQualifier(ref), callback);
    }

    return this;
  }

  declare once: this['one'];

  /**
   * Stop listening on each element of this collection.
   *
   * @param events — one or more space-separated event names
   * @param callback — the handler to remove; omit to remove every
   *   handler these elements have for `events`
   * @returns this collection, for chaining
   *
   * @example
   * let count = 0;
   * const handler = () => count++;
   * cy.getElementById('a').on('example', handler);
   * cy.getElementById('a').off('example', handler);
   * cy.getElementById('a').emit('example');
   * console.log(count); // 0
   */
  off(events: string, callback?: EventHandler<NodeData, EdgeData>): this {
    for (const ref of this._refs) {
      this._cy._emitter.off(events, refQualifier(ref), callback);
    }

    return this;
  }

  declare removeListener: this['off'];

  /**
   * Emit an event on each element, bubbling through compound ancestors
   * to the core.
   *
   * @param events — one or more space-separated event names
   * @param extraParams — extra arguments passed to each handler after
   *   the event object
   * @returns this collection, for chaining
   *
   * @example
   * cy.getElementById('a').one('example', event => console.log(event.type)); // "example"
   * cy.getElementById('a').emit('example'); // logs 'example'
   */
  emit(events: string, extraParams?: unknown[]): this {
    // v4 does not support event namespaces; types are emitted verbatim
    for (let i = 0; i < this.length; i++) {
      for (const type of events.split(/\s+/)) {
        if (type !== '') {
          this._cy._emitOnEle(type, this[i], extraParams);
        }
      }
    }

    return this;
  }

  declare trigger: this['emit'];

  /**
   * Resolve once the next matching event fires on any element of this
   * collection — the promise form of `one()`.
   *
   * @param events — one or more space-separated event names
   * @returns a promise for the event object
   *
   * @example
   * const next = cy.getElementById('a').promiseOn('example');
   * cy.getElementById('a').emit('example');
   * console.log((await next).type); // 'example'
   */
  promiseOn(events: string): Promise<Event<NodeData, EdgeData>> {
    return new Promise((resolve) => {
      this.one(events, (event) => resolve(event));
    });
  }

  declare pon: this['promiseOn'];
}

Collection.prototype.each = Collection.prototype.forEach;
Collection.prototype.has = Collection.prototype.contains;
Collection.prototype.u = Collection.prototype.union;
Collection.prototype.or = Collection.prototype.union;
Collection.prototype.add = Collection.prototype.union;
Collection.prototype.merge = Collection.prototype.union;
Collection.prototype.not = Collection.prototype.difference;
Collection.prototype.subtract = Collection.prototype.difference;
Collection.prototype.unmerge = Collection.prototype.difference;
Collection.prototype.relativeComplement = Collection.prototype.difference;
Collection.prototype.complement = Collection.prototype.absoluteComplement;
Collection.prototype.abscomp = Collection.prototype.absoluteComplement;
Collection.prototype.equal = Collection.prototype.same;
Collection.prototype.equals = Collection.prototype.same;
Collection.prototype.allAreNeighbours = Collection.prototype.allAreNeighbors;
Collection.prototype.modelPosition = Collection.prototype.position;
Collection.prototype.point = Collection.prototype.position;
Collection.prototype.modelPositions = Collection.prototype.positions;
Collection.prototype.points = Collection.prototype.positions;
Collection.prototype.relativePoint = Collection.prototype.relativePosition;
Collection.prototype.renderedPoint = Collection.prototype.renderedPosition;
Collection.prototype.renderedBoundingbox =
  Collection.prototype.renderedBoundingBox;
Collection.prototype.intersect = Collection.prototype.intersection;
Collection.prototype.and = Collection.prototype.intersection;
Collection.prototype.symdiff = Collection.prototype.symmetricDifference;
Collection.prototype.xor = Collection.prototype.symmetricDifference;
Collection.prototype.deselect = Collection.prototype.unselect;
Collection.prototype.openNeighborhood = Collection.prototype.neighborhood;
Collection.prototype.ancestors = Collection.prototype.parents;
Collection.prototype.componentsOf = Collection.prototype.components;
Collection.prototype.makeLayout = Collection.prototype.layout;
Collection.prototype.createLayout = Collection.prototype.layout;
Collection.prototype.bfs = Collection.prototype.breadthFirstSearch;
Collection.prototype.dfs = Collection.prototype.depthFirstSearch;
Collection.prototype.tsc = Collection.prototype.tarjanStronglyConnected;
Collection.prototype.tscc = Collection.prototype.tarjanStronglyConnected;
Collection.prototype.tarjanStronglyConnectedComponents =
  Collection.prototype.tarjanStronglyConnected;
Collection.prototype.htbc = Collection.prototype.hopcroftTarjanBiconnected;
Collection.prototype.htb = Collection.prototype.hopcroftTarjanBiconnected;
Collection.prototype.hopcroftTarjanBiconnectedComponents =
  Collection.prototype.hopcroftTarjanBiconnected;
Collection.prototype.dc = Collection.prototype.degreeCentrality;
Collection.prototype.dcn = Collection.prototype.degreeCentralityNormalized;
Collection.prototype.degreeCentralityNormalised =
  Collection.prototype.degreeCentralityNormalized;
Collection.prototype.cc = Collection.prototype.closenessCentrality;
Collection.prototype.ccn = Collection.prototype.closenessCentralityNormalized;
Collection.prototype.closenessCentralityNormalised =
  Collection.prototype.closenessCentralityNormalized;
Collection.prototype.bc = Collection.prototype.betweennessCentrality;
Collection.prototype.fcm = Collection.prototype.fuzzyCMeans;
Collection.prototype.hca = Collection.prototype.hierarchicalClustering;
Collection.prototype.mcl = Collection.prototype.markovClustering;
Collection.prototype.ap = Collection.prototype.affinityPropagation;
Collection.prototype.addListener = Collection.prototype.on;
Collection.prototype.removeListener = Collection.prototype.off;
Collection.prototype.trigger = Collection.prototype.emit;
Collection.prototype.once = Collection.prototype.one;
Collection.prototype.pon = Collection.prototype.promiseOn;
Collection.prototype.attr = Collection.prototype.data;
Collection.prototype.removeAttr = Collection.prototype.removeData;
Collection.prototype.css = Collection.prototype.style;
Collection.prototype.removeCss = Collection.prototype.removeStyle;
Collection.prototype.renderedCss = Collection.prototype.renderedStyle;
