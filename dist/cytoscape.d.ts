//#region src/types.d.mts
interface Position {
  x: number;
  y: number;
}
//#endregion
//#region src/annotation-types.d.mts
/** The two structural annotation paint tiers. */
type AnnotationLayer = 'background' | 'foreground';
/** Nine points on authored geometry, excluding caption overflow. */
type AnnotationPoint = 'top-left' | 'top-center' | 'top-right' | 'center-left' | 'center' | 'center-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
/** Edge anchors are the existing endpoint and midpoint geometry. */
type AnnotationTargetPoint = AnnotationPoint | 'source' | 'midpoint' | 'target';
/** A live attachment, shared by declarations, reads and saved definitions. */
interface AnnotationAttachment {
  targetId: string;
  targetPoint: AnnotationTargetPoint;
  ownPoint: AnnotationPoint;
  /** Model pixels, scaled together with the graph. Defaults to zero. */
  offset?: Position;
}
/** Constants or state conditionals, without application-data mappings. */
type AnnotationStyleValue = string | number | boolean | {
  case: {
    when: {
      selected?: boolean;
      locked?: boolean;
      active?: boolean;
    };
    then: string | number | boolean;
  }[];
  else: string | number | boolean;
};
/** Applicable element style names, in dash case or camel case. */
type AnnotationStyle = Record<string, AnnotationStyleValue>;
/** Common defaults followed by kind rules; each annotation's style wins last. */
interface AnnotationStylesheet {
  defaults?: AnnotationStyle;
  shape?: AnnotationStyle;
  text?: AnnotationStyle;
  line?: AnnotationStyle;
  arrow?: AnnotationStyle;
  image?: AnnotationStyle;
}
/** Persisted authored annotation properties; identity is exclusively data.id. */
interface AnnotationBase {
  data?: {
    id?: string;
    [key: string]: unknown;
  };
  layer?: AnnotationLayer;
  position?: Position;
  width?: number;
  height?: number;
  style?: AnnotationStyle;
  selectable?: boolean;
  grabbable?: boolean;
  locked?: boolean;
  visible?: boolean;
  /** Preserved Desktop properties unsupported by this renderer. */
  foreign?: Record<string, string>;
}
/** The serializable declaration union, separate from graph elements. */
type AnnotationDefinition = AnnotationBase & ({
  kind: 'shape';
  shape?: string;
  text?: string;
  attachment?: AnnotationAttachment;
} | {
  kind: 'text';
  text?: string;
  attachment?: AnnotationAttachment;
} | {
  kind: 'image';
  image?: string;
  attachment?: AnnotationAttachment;
} | {
  kind: 'line' | 'arrow';
  start?: Position;
  end?: Position;
  bends?: Position[];
  attachments?: {
    start?: AnnotationAttachment;
    end?: AnnotationAttachment;
  };
});
/** Authored-property updates never convert kind or identity. */
type AnnotationPatch = Partial<AnnotationBase> & {
  kind?: AnnotationDefinition['kind'];
  shape?: string;
  text?: string;
  image?: string;
  start?: Position;
  end?: Position;
  bends?: Position[];
  attachment?: AnnotationAttachment | null;
  attachments?: {
    start?: AnnotationAttachment | null;
    end?: AnnotationAttachment | null;
  };
};
/** Structured annotation filtering; graph selectors remain graph-only. */
interface AnnotationQuery {
  kind?: AnnotationDefinition['kind'];
  layer?: AnnotationLayer;
  selected?: boolean;
  selectable?: boolean;
  locked?: boolean;
  visible?: boolean;
  data?: Record<string, unknown>;
}
/** Resize geometry uses corners or a top-left corner and dimensions. */
type AnnotationResize = {
  x1: number;
  y1: number;
} & ({
  x2: number;
  y2: number;
} | {
  w: number;
  h: number;
});
//#endregion
//#region src/annotation-cx.d.mts
/** Parse Cytoscape Desktop CX __Annotations strings, sorting each canvas by descending z.
 * Unsupported custom geometry and group containers survive in foreign fields;
 * group members remain individual authored objects. Imported fonts retain their
 * Desktop spelling in foreign, while rendering uses the instance's global face.
 * @param records — the __Annotations network attribute's list of key=value strings
 * @returns authored declarations suitable for options.annotations
 * @throws for missing/unknown types, malformed fields, numeric geometry or extension metadata
 * @example
 * console.log(cytoscape.annotationsFromCx([]).length); // 0
 */
declare function annotationsFromCx(records: readonly string[]): AnnotationDefinition[];
/** Serialize authored declarations into Desktop's two canvases and synthesized z order.
 * Foreign keys and authored metadata/live links are preserved; cyjs-prefixed
 * extension values are percent-encoded JSON that Desktop treats as foreign.
 * @param annotations — saved declarations (use cy.annotations().jsons())
 * @returns the __Annotations network attribute's list of strings
 * @throws for metadata that cannot round-trip or raw fields containing CX's pipe separator
 * @example
 * console.log(cytoscape.annotationsToCx([]).length); // 0
 */
declare function annotationsToCx(annotations: readonly AnnotationDefinition[]): string[];
//#endregion
//#region src/image-registry.d.mts
/** What a decoder yields: an opaque raster handle plus its dimensions.
 * `data` is an ImageBitmap in the browser; tests pass anything. */
interface DecodedImage {
  data: unknown;
  width: number;
  height: number;
  /** vector sources (SVG) re-raster losslessly at any target size */
  vector: boolean;
}
interface ImageDecodeOpts {
  crossOrigin: string;
  /** raster size hint (px, longest side); 0 = the source's natural size */
  targetPx: number;
  /** rasterize for the single-channel sdf-icon path */
  sdf: boolean;
}
type ImageDecoder = (url: string, opts: ImageDecodeOpts) => Promise<DecodedImage>;
interface ImageEntry {
  id: number;
  url: string;
  kind: number;
  crossOrigin: string;
  refCount: number;
  status: number;
  /** opaque decoded raster (renderer uploads it; null until ready) */
  data: unknown;
  /** native source dims (vector: the intrinsic size of the last raster) */
  width: number;
  height: number;
  vector: boolean;
  /** rgba tier index into IMAGE_TIER_SIZES; -1 until ready and for sdf entries */
  tier: number;
  /** longest side of the current raster (vector promotion compares demand to this) */
  rasterPx: number;
}
/**
 * One entry lifecycle event, as the worker host carries it across the
 * boundary (round 141): an entry created at an id, or the entry at an id
 * freed.  Replayed in order by {@link ImageRegistry.adopt} /
 * {@link ImageRegistry.drop}.
 */
type ImageLifecycleOp = {
  op: 'create';
  id: number;
  url: string;
  kind: number;
  crossOrigin: string;
} | {
  op: 'free';
  id: number;
};
declare class ImageRegistry {
  /** the lifecycle journal while a worker host mirrors this registry
   * (round 141), else null — nothing is recorded */
  private journal;
  /** journaled creates not yet taken, by id: a free of one of these
   * cancels the create instead of journaling a free */
  private journalCreates;
  private entries;
  private freeIds;
  private byKey;
  private decoder;
  private readyQueue;
  private freedQueue;
  private warned;
  private tiers;
  /** decodes in flight (initial and promotion re-rasters alike) */
  private inFlight;
  private settleResolvers;
  /** fires when any entry changes state (ready, failed, freed) — the
   * store routes it to the dirty scheduler so a frame redraws */
  onChange: (() => void) | null;
  /**
   * @param tierSizes — the rgba tier ladder, ascending; the last entry is
   *   the cap tier.  The renderer passes a list trimmed or extended to its
   *   `imageMaxSize`, so tier indices are only meaningful against the
   *   registry that produced them
   */
  constructor(tierSizes?: readonly number[]);
  /** the smallest tier covering px, else the cap tier */
  tierFor(px: number): number;
  /**
   * Take a reference on the entry for (kind, crossOrigin, url), creating
   * and kicking a decode for it if it is new.  Every `acquire` must be
   * paired with exactly one `release`.  Returns immediately: a fresh entry
   * is `IMAGE_PENDING` and carries no raster until the decode lands (or
   * forever, if no decoder is attached).  A url that already failed once
   * is created straight into `IMAGE_FAILED` without re-kicking.
   *
   * @param url — the image source
   * @param kind — `IMAGE_KIND_AUTO` or `IMAGE_KIND_SDF`
   * @param crossOrigin — part of the dedup key, so the same url under two
   *   crossorigin modes is two entries
   * @returns the entry id — a recycled slot, valid only until its last
   *   `release`
   */
  acquire(url: string, kind: number, crossOrigin?: string): number;
  /**
   * Drop one reference.  On the last one the entry is destroyed, its id
   * pushed to the free list and to `takeFreed()` so the renderer can
   * reclaim the texture layer, and `onChange` fires.  Releasing an
   * already-freed id is a no-op; over-releasing a live id is not caught.
   *
   * @param id — an id from `acquire`
   */
  release(id: number): void;
  /**
   * Journal a free: an entry created and freed between two takes never
   * crosses at all (its create is cancelled in place), anything older
   * crosses as a free.
   */
  private journalFree;
  /**
   * Start or stop journaling entry lifecycle for a worker-host mirror
   * (round 141).  Starting clears any old journal; stopping drops it.
   * The journal's consumer is the registry's one lifecycle consumer on
   * this thread, so taking it also clears the ready and freed queues
   * (no renderer drains them here).
   *
   * @param on — journal from now on, or stop
   */
  setJournal(on: boolean): void;
  /**
   * The lifecycle ops since the last take (or since journaling started),
   * in order; clears the journal and the ready / freed queues.
   *
   * @returns the ops, empty when nothing changed or journaling is off
   */
  takeJournal(): ImageLifecycleOp[];
  /**
   * Every live entry as a create op, in id order — the full transfer a
   * mirror starts from.  Clears the journal (the snapshot subsumes it).
   *
   * @returns one create per live entry
   */
  snapshotOps(): ImageLifecycleOp[];
  /**
   * Mirror side (round 141): create the entry the canonical registry
   * created, at its id, and kick its decode (or fail it straight away
   * for a url that already failed here).  An entry already at that id
   * is dropped first.  The mirror never allocates ids itself.
   *
   * @param op — the canonical side's create
   */
  adopt(op: {
    id: number;
    url: string;
    kind: number;
    crossOrigin: string;
  }): void;
  /**
   * Mirror side (round 141): free the entry the canonical registry
   * freed, whatever its count — queued for `takeFreed()` so the renderer
   * reclaims its layer.  A decode in flight for it is dropped on landing,
   * as for any freed entry.  No-op for an empty id.
   *
   * @param id — the freed id
   */
  drop(id: number): void;
  /** Mirror side: drop every entry (a full transfer replaces the set). */
  dropAll(): void;
  /**
   * The live entry for an id, or null if it was freed.  The entry is the
   * registry's own mutable object, not a copy: its `status`, `data`, and
   * `tier` change under the caller as decodes and promotions land, so read
   * it per frame rather than holding it.
   *
   * @param id — an id from `acquire`
   */
  get(id: number): ImageEntry | null;
  /** Attach (or replace) the async rasterizer; kicks every pending entry. */
  setDecoder(decoder: ImageDecoder | null): void;
  /**
   * Re-raster a vector entry to cover an on-screen demand (px, longest
   * side).  Snaps to the smallest tier covering the demand, clamped at
   * the cap tier; raster sources and already-covered demands no-op.
   */
  promote(id: number, demandPx: number): void;
  /** entry ids decoded since the last call; returns-and-clears */
  takeReady(): number[];
  /** entry ids freed since the last call; returns-and-clears */
  takeFreed(): number[];
  /** How many distinct entries are held, in any status. */
  liveCount(): number;
  /** Distinct sources whose initial decode has not produced a usable raster. */
  unavailableUrls(): string[];
  /** true while any decode (initial or promotion) is in flight */
  busy(): boolean;
  /** Resolves once no decode is in flight (immediately when idle) —
   * the export path awaits this after promoting at export scale (15.6). */
  whenSettled(): Promise<void>;
  private settle;
  /** How many entries are still awaiting a first decode — an O(n) scan of
   * the entry table, so for tests and diagnostics, not per frame. */
  pendingCount(): number;
  private kick;
}
//#endregion
//#region src/contract.d.mts
/**
 * The two element groups (round 127.6): the discriminant every
 * per-group table, column, index and event path branches on, and the
 * `group` field of an element definition.  Spelled once here;
 * `test/modules/string-keys.test.mjs` rejects the literal elsewhere.
 */
declare const GROUP_NODES = "nodes";
declare const GROUP_EDGES = "edges";
type GroupName = typeof GROUP_NODES | typeof GROUP_EDGES;
/**
 * Every column id, spelled once (round 127).  The store, the renderer,
 * the mirror, the tween paths and the worker protocol all name a column
 * through this table; the string values are still what crosses the
 * wire and what `COLUMN_SPECS` is keyed by, and `ColumnId` is derived
 * from the table so the two cannot drift.  `test/modules/string-keys.test.mjs`
 * rejects a column-id literal anywhere else under `src/`.
 *
 * The comment on each member is the column's backing format and its
 * meaning — the co-signed part.
 */
declare const COL: {
  readonly NODE_POSITION: 'node.position';
  readonly NODE_SIZE: 'node.size';
  readonly NODE_FILL_COLOR: 'node.fillColor';
  readonly NODE_BORDER_COLOR: 'node.borderColor';
  readonly NODE_BORDER_WIDTH: 'node.borderWidth';
  readonly NODE_OPACITY: 'node.opacity';
  readonly NODE_SHAPE: 'node.shape';
  /**
   * Float32Array(2·cap) — *derived*: size/2 + borderWidth/2 per axis, the
   * outer half-extent (v3's outerWidth/outerHeight frame).  Maintained by
   * the store on every node.size / node.borderWidth write, never written
   * directly.  The curve/arrow/edge-label shaders bind this single column
   * instead of size + border, which keeps their vertex stages within
   * WebGPU's base 8-storage-buffer budget (and leaves room for the 12b
   * curve param blob).
   */
  readonly NODE_OUTER_HALF: 'node.outerHalf';
  /**
   * Float32Array(4·cap) — *derived* (round 58): [outerHalf.x,
   * outerHalf.y, shapeId, polygonRefBits] — `node.outerHalf` and
   * `node.shape` fused into one column, so a vertex stage that binds both can swap them
   * for this and spend the freed slot on `edge.width` (the arrow-trim
   * word).  Bound by exactly the two stages that were at the
   * 8-storage-buffer budget with no slot for the trim: the curved
   * layer-stroke VS and the edge-label VS.  Maintained by the store —
   * `updateOuterHalf` writes lanes 0/1 beside every outerHalf write,
   * the `node.shape` write refreshes lane 2, and polygon writers store
   * the packed polygon ref as raw u32 bits in lane 3.  The f32 lane is
   * read only through `bitcast<u32>` by edge boundary shaders.  The
   * store keeps it in lockstep with the source columns and blob record.
   */
  readonly NODE_OUTER_GEOM: 'node.outerGeom';
  /**
   * Float32Array(4·cap) — ghost props (round 13 A1): [offsetX, offsetY,
   * ghostOpacity, enabled].  The decided simplified form: a ghost
   * duplicates only the basic node body (shape, border, background) at
   * the offset — one extra instance draw off its own cull stream, drawn
   * after edges/arrows and under the nodes, never a full node redraw
   * (labels and decorations excluded).
   */
  readonly NODE_GHOST: 'node.ghost';
  /**
   * Uint32Array(4·cap) — border/corner/outline geometry (rounds 13
   * B2/B5): [cornerRadius × 256 (fixed-point model px; 0xffffffff =
   * 'auto', v3's min(w/4, h/4, 8)), borderPosition (bits 0..7: 0
   * center — v3's default, 1 inside, 2 outside) | border-style
   * bits 8..9 | outline-style bits 10..11 (round 38; see the stroke
   * style constants) | shape id << 16
   * (round 13 C2: a copy of node.shape so the node FS can drop the
   * shapes binding — the slot went to the gradient column; the style
   * engine writes both together), outline rgba (outline-opacity
   * folded into alpha; a=0 = no outline), outlineWidth × 256 |
   * outlineOffset × 256 << 16 (u16 fixed-point each)].  Read by the
   * node/ghost FS, the depth prepass, the node cull (outward borders
   * and outlines grow the quad), and the CPU pick (the
   * round-rectangle inside test).
   */
  readonly NODE_BORDER_GEOM: 'node.borderGeom';
  /**
   * Float32Array(4·cap) — the dashed border's pattern (round 38),
   * normalized to two on/off pairs exactly like `edge.dashPattern`
   * (v3's default [4, 2] stores as [4, 2, 4, 2]).  Read only when
   * borderGeom.y's border-style bits say `dashed`; `dotted` hardcodes
   * [1, 1] in the shader (v3's rule).  Binds vertex-only in the node
   * pipeline — the FS is at its 8-storage-buffer budget — and reaches
   * the fragment stage as flat varyings.
   */
  readonly NODE_BORDER_DASH: 'node.borderDash';
  /**
   * Float32Array(2·cap) — [border-dash-offset (model px), reserved],
   * the `edge.dashMeta` twin for borders (round 38).  Same vertex-only
   * binding rule as 'node.borderDash'.
   */
  readonly NODE_BORDER_DASH_META: 'node.borderDashMeta';
  /**
   * Uint32Array(8·cap) — background gradient (round 13 C2), sRGB
   * stops (v3's canvas gradients), constants-only, capped at 5 (a
   * recorded cap): [meta (kind 0 solid | 1 linear | 2 radial, bits
   * 0..1; direction id bits 2..4; stop count bits 5..7), c0..c4
   * (packed rgba), pos0..3 (×255 in one word), pos4].  Same layout
   * for edges as 'edge.gradient' (line-fill; no direction — linear
   * runs along the edge, radial from the midpoint).
   */
  readonly NODE_GRADIENT: 'node.gradient';
  /**
   * Uint32Array(4·cap) — overlay/underlay records (round 13 A2), one
   * column per layer: [rgba (layer opacity folded into alpha; a=0 =
   * disabled), padding × 256 (fixed-point model px), shape (0
   * round-rectangle, 1 ellipse), cornerRadius × 256 (0xffffffff =
   * 'auto' — v3's min(w/4, h/4, 8), resolved in the shader from live
   * extents)].  The underlay draws under the node body (after ghosts),
   * the overlay above the nodes (before labels).
   */
  readonly NODE_OVERLAY: 'node.overlay';
  readonly NODE_UNDERLAY: 'node.underlay';
  readonly NODE_FLAGS: 'node.flags';
  /**
   * Uint32Array(cap) — background-image list ref (round 15.2): record
   * offset into the image param blob | image count << 24 (0 = no
   * images; count ≤ 4 — the recorded multi-image cap).  Records are
   * IMG_STRIDE floats per image (see store/graph-store.mts
   * setNodeImages): registry entry id, packed mode flags, opacity,
   * position/offset/size values with unit bits, sdf tint and inherited
   * size factor (round 148; shader resolves base units then scales the
   * rectangle with its node).
   * Draw-only paint: nothing in bb, cull-extent or CPU-pick reads it.
   * An offset past `REF_OFFSET_FLOATS` saturates (round 145).
   */
  readonly NODE_IMAGE_REF: 'node.imageRef';
  /**
   * Uint32Array(cap) — chart blob word offset + 1 (zero = no chart).
   * The count lives in the record header, so addressing is independent
   * of the value count. Draw-only paint, like images: nothing in bb,
   * cull-extent or CPU-pick. The pool is bounded by the device's
   * bindable buffer size and the u32 word-address range (round 80.1).
   */
  readonly NODE_CHART_REF: 'node.chartRef';
  readonly EDGE_ENDPOINTS: 'edge.endpoints';
  readonly EDGE_LINE_COLOR: 'edge.lineColor';
  /**
   * Float32Array(2·cap) — `[ width, arrowBits ]` per edge.
   *
   * Lane 0 is the edge width in model px.  Lane 1 is `edge.arrowShapes`
   * **plus two derived flags** (`ARROW_SHIFT_*_SHOWS_LINE`),
   * reinterpreted as f32, so that the four edge vertex stages — all of
   * which already bind this column and none of which has a spare
   * storage-buffer slot — can derive v3's per-shape arrow `gap`/`spacing`
   * without a new binding (round 56).
   *
   * It is written by `GraphStore.updateArrowBits` alone — from the shape
   * word *and* the two stored arrow colours, so either input changing
   * refreshes it — through a `Uint32Array` view of this column's own
   * buffer rather than a bitcast via a JS number.  Today's packing leaves bit 23 clear, so no
   * reachable word is an f32 NaN and a number round trip would in fact
   * be exact — but that is a property of the *packing*, not of the
   * mirror, and the reserved span at bits 18..23 is explicitly there to
   * be spent.  The aliased view is exact for any word, so the mirror
   * does not quietly acquire a dependency on which bits are free.
   *
   * Nothing reads lane 1 on the CPU — `edge.arrowShapes` is the readable
   * truth, and a spec pins the two in step.
   *
   * Deriving the gap from the *same quantized* arrow-scale the head is
   * drawn at is deliberate: the line then meets the head exactly, where
   * a gap computed from the unquantized scale would not.
   */
  readonly EDGE_WIDTH: 'edge.width';
  readonly EDGE_OPACITY: 'edge.opacity';
  readonly EDGE_FLAGS: 'edge.flags';
  readonly EDGE_SOURCE_ARROW: 'edge.sourceArrow';
  readonly EDGE_TARGET_ARROW: 'edge.targetArrow';
  readonly EDGE_LINE_STYLE: 'edge.lineStyle';
  /**
   * Uint32Array(cap) — the four arrowhead ids, the two hollow-fill flags
   * and the quantized arrow-scale in one word.  **The layout is written
   * out once, above `packArrowShapes`** — read it there rather than here,
   * and change it only there.
   *
   * (This comment used to restate the layout and had been wrong since
   * round 27.1: it still described the mid ids as 3-bit fields at
   * 18..20 / 21..23, which is the packing 27.1 replaced with 4-bit
   * fields at 8..11 / 12..15 — contradicting the correct block twelve
   * lines above it.  Round 56 found it by writing a spec against the
   * prose, and deleted the restatement rather than fixing it twice.)
   */
  readonly EDGE_ARROW_SHAPES: 'edge.arrowShapes';
  /** Uint8Array(4·cap) ×2 — mid-arrow colors per end (round 13 C1),
   * folded like the end arrows (opacity × line-opacity; a=0 = none).
   * Mid arrows anchor at the curve/route midpoint with the midpoint
   * tangent (mid-source pointing backward), and are always filled at
   * the standard width (mid fill/width props are unsupported — a
   * recorded scope note). */
  readonly EDGE_MID_SOURCE_ARROW: 'edge.midSourceArrow';
  readonly EDGE_MID_TARGET_ARROW: 'edge.midTargetArrow';
  /** Float32Array(2·cap) — hollow-arrow stroke widths per end, model px
   * (round 13 B7; 'match-line' and % forms resolve at style-write). */
  readonly EDGE_ARROW_WIDTHS: 'edge.arrowWidths';
  /**
   * Uint32Array(2·cap) — edge overlay/underlay records (round 13 A2),
   * one column per layer: [rgba (layer opacity folded; a=0 = disabled),
   * strokeWidth × 256 (fixed-point model px — the edge width + 2 ×
   * layer padding, derived at style-write so the layer shaders need no
   * width binding)].  The underlay strokes under the edges, the overlay
   * over edges + arrows; both ride the existing edge cull streams with
   * a VS collapse for disabled instances.
   */
  readonly EDGE_OVERLAY: 'edge.overlay';
  readonly EDGE_UNDERLAY: 'edge.underlay';
  /**
   * Uint32Array(2·cap) — line-outline casing (round 13 B4), the layer
   * record layout: [rgba (folded by opacity × line-opacity; a=0 =
   * disabled), strokeWidth × 256 (edge width + line-outline-width —
   * v3's context.lineWidth)].  Strokes under the edge line, over the
   * edge underlay, via the shared layer entry points.
   */
  readonly EDGE_GRADIENT: 'edge.gradient';
  readonly EDGE_CASING: 'edge.casing';
  /**
   * Float32Array(4·cap) — line-dash-pattern (round 13 B3), normalized
   * to two on/off pairs in model px (a 2-entry pattern repeats; odd
   * patterns double, canvas semantics; longer patterns truncate — a
   * recorded cap).  Applies when line-style is dashed; dotted keeps
   * [1, 1].
   */
  readonly EDGE_DASH_PATTERN: 'edge.dashPattern';
  /** Float32Array(2·cap) — [line-dash-offset (model px), line-cap
   * (0 butt, 1 round, 2 square)] (round 13 B3). */
  readonly EDGE_DASH_META: 'edge.dashMeta';
  /**
   * Float32Array(4·cap) — per-edge curve parameters (rounds 12a/12b),
   * all position-independent so drags/layouts/position tweens follow
   * on-GPU with zero rebuild.  [3] is the curve kind (CURVE_*, exact
   * small ints in f32 — packed here so the curve shaders stay within
   * the vertex stage's 8-storage-buffer budget):
   * - CURVE_STRAIGHT: unused
   * - CURVE_BEZIER: [0] signed control offset d (model px, edge frame),
   *   [1] control-point-weight
   * - CURVE_LOOP: [0] out angle, [1] in angle (radians), [2] control
   *   radius (model px)
   * - CURVE_MULTI / CURVE_SEGMENTS / CURVE_TAXI (12b, blob-backed
   *   headers): [0] record offset into the curve param blob (exact
   *   integer in f32), [1] the conservative chord deviation max|d|
   *   (model px; 0 for taxi — box-bounded, see FLAG_CURVED_BOX),
   *   [2] interior point count n (0 for taxi — the routing derives its
   *   own points).  Record layouts are documented in
   *   store/curve-blob.mts.  The CURVE_HAS_ENDPT flag (12c) marks a
   *   10-float manual-endpoint block prefixed to the record; [1] then
   *   also covers the endpoint px offsets.
   * - CURVE_HAYSTACK (12c): [0] source angle, [1] target angle
   *   (radians), [2] haystack-radius — straight-stream kind (no
   *   FLAG_CURVED)
   * - CURVE_TRIANGLE (12c): straight-stream kind, no params
   */
  readonly EDGE_CURVE_PARAMS: 'edge.curveParams';
};
/** A column id: one of the `COL` values. */
type ColumnId = (typeof COL)[keyof typeof COL];
type ColumnArray = Float32Array | Uint32Array | Uint8Array;
type ColumnCtor = Float32ArrayConstructor | Uint32ArrayConstructor | Uint8ArrayConstructor;
interface ColumnSpec {
  id: ColumnId;
  group: GroupName;
  ctor: ColumnCtor;
  /** components (array elements) per slot */
  components: number;
  /** bytes per slot (components × bytes per element) */
  bytesPerSlot: number;
}
/** A coalesced dirty range of slots [start, end) for one column. */
interface DirtySpan {
  column: ColumnId;
  start: number;
  end: number;
}
interface StoreDelta {
  /** The authored annotation sidecar changed; rebuild the small population. */
  annotations?: true;
  resized: {
    nodes: boolean;
    edges: boolean;
  };
  spans: DirtySpan[];
  nodeHighWater: number;
  edgeHighWater: number;
  /**
   * Curve param blob dirt (round 12b), when any: a coalesced [start,
   * end) float span, or resized = realloc + full re-upload — the same
   * rules as columns.  Header rewrites (offsets after a blob
   * compaction) ride edge.curveParams spans as usual.
   */
  curveBlob?: {
    resized: boolean;
    start: number;
    end: number;
  };
  /** Node polygon-point blob dirt (round 13 C3) — same rules. */
  polyBlob?: {
    resized: boolean;
    start: number;
    end: number;
  };
  /** Node image-record blob dirt (round 15.2) — same rules. */
  imageBlob?: {
    resized: boolean;
    start: number;
    end: number;
  };
  /** Chart blob dirt (round 80.1): u32-word range [start, end) or a realloc. */
  chartBlob?: {
    resized: boolean;
    start: number;
    end: number;
  };
  /**
   * Set only on a registered consumer's delta (round 106): an element
   * `data()` write landed that no column span records — a key no mapper
   * watches, which the renderer has no reason to see.  A reader that
   * mirrors the model (a following clone) needs it; the primary
   * consumer's delta never carries it, and the store records it at all
   * only while a consumer is registered.
   */
  dataWritten?: boolean;
}
/**
 * A registered reader of the dirty stream (round 106): a second consumer
 * beside the renderer's frame, with its own cursor.  The store's
 * `takeDelta()` / `hasDirty()` / `onInvalidate()` are the *primary*
 * cursor, which is never disposed; `registerConsumer()` hands out the
 * others.  Draining is **drain-and-republish**: the mutation paths
 * (`mark` / `markResized` / `touch`) write one live state exactly as they
 * did with one consumer, and whichever consumer takes first drains it and
 * folds it into every other consumer's pending buffer — so fan-out costs
 * at the drain rate, not the mutation rate, and no consumer can starve
 * another.  A consumer registered late starts with a full sync (both
 * groups `resized`, every blob resized), since it saw none of the history.
 */
interface DeltaConsumer {
  /**
   * This consumer's delta since its last take, cleared — spans, resize
   * flags, blob ranges, and `dataWritten`.  Flushes the store's lazy
   * derivations first, as `takeDelta()` does.
   */
  take(): StoreDelta;
  /** Whether this consumer has anything to take. */
  hasDirty(): boolean;
  /**
   * `cb` fires on a microtask once per burst of mutations in which this
   * consumer has something to take — another consumer draining
   * synchronously does not cancel it.  Returns an unsubscribe function.
   */
  onInvalidate(cb: () => void): () => void;
  /**
   * Unregister: drop the pending state and the callbacks.  Idempotent;
   * the other consumers are unaffected.
   */
  dispose(): void;
}
/** Label sidecar streams: main node/edge labels plus the edge
 * source/target end-label streams (round 13 D4). */
type LabelStream = GroupName | 'edgeSource' | 'edgeTarget';
/**
 * Per-node label state (model-only sidecar, never uploaded as a column).
 * The renderer derives SDF glyph instances from it; glyph instances
 * reference the node *slot*, so positions are read from the node position
 * buffer on-GPU and labels follow drags/layouts without rebuilds.  Only
 * text/style changes dirty a label.
 */
interface LabelEntry {
  text: string;
  /** model px */
  fontSize: number;
  /** RGBA bytes packed little-endian (r | g<<8 | b<<16 | a<<24) */
  color: number;
  /** valign base Y offset from the anchor, model px (includes marginY);
   * the block top lands at anchorY + valignShift x blockHeight (D3) */
  anchorY: number;
  /** text-margin-x, model px (shifts the run horizontally) */
  marginX: number;
  /** text-margin-y, model px (kept for readback; already folded into anchorY) */
  marginY: number;
  /** text-outline width in model px (0 = none) */
  outlineWidth: number;
  /** packed outline RGBA (text-outline-opacity folded into alpha) */
  outlineColor: number;
  /** packed background RGBA (text-background-opacity folded; a=0 = none) */
  bgColor: number;
  /** text-background-padding, model px */
  bgPadding: number;
  /** text-background-shape (round 13 B6): 0 rectangle, 1 round-rectangle */
  bgShape: number;
  /** packed text-border RGBA (text-border-opacity folded; a=0 = none) — B6 */
  bgBorderColor: number;
  /** text-border-width, model px — B6; since round 76.3 the band
   * straddles the padded box's edge, as v3's stroke does */
  bgBorderWidth: number;
  /** text-border-style (round 76.3): a STROKE_* id — 0 solid, 1
   * dashed, 2 dotted, 3 double */
  bgBorderStyle: number;
  /** text-halign base X offset from the node center, model px (round
   * 13 D3: -w/2 left, 0 center, +w/2 right; always 0 for edges) */
  anchorX: number;
  /** halign shift as a fraction of the laid block width (the layout
   * centers the run at 0): -0.5 left, 0 center, +0.5 right */
  halignShift: number;
  /** valign shift as a fraction of the laid block height (anchorY is
   * the block-top base): -1 top, -0.5 middle, 0 bottom */
  valignShift: number;
  /** end-label arc offset (round 13 D4): source/target-text-offset in
   * model px along the drawn edge; only read on the edgeSource /
   * edgeTarget streams */
  endOffset: number;
  /** min-zoomed-font-size (round 13 D2), device px; 0 = no floor.  The
   * glyph cull hides the whole label when fontSize x zoomDpr drops
   * below it (v3's eleTextBiggerThanMin). */
  minZoomedFontSize: number;
  /**
   * text-rotation: autorotate (edge labels only; always false for nodes).
   * The renderer rotates the glyph run to the edge's angle in the VS,
   * flipped so text never reads upside-down (v3's undirected-slope rule:
   * the baseline angle stays within (-90°, 90°]).
   */
  rotate: boolean;
  /**
   * text-rotation as a number: the label's own rotation in radians
   * (round 27.7).  Zero for the overwhelmingly common unrotated case,
   * and mutually exclusive with `rotate` — v3's prop is one value, so a
   * label is either autorotated or turned by a fixed angle, never both.
   */
  rotation: number;
  /** text-wrap (round 16.2): 0 none, 1 wrap, 2 ellipsis */
  wrap: number;
  /** text-max-width, model px (the wrap/truncation width) */
  maxWidth: number;
  /** line-height: the line advance as a multiple of the em */
  lineHeight: number;
  /** text-overflow-wrap: 0 whitespace (v3 default), 1 anywhere */
  overflowWrap: number;
  /** text-justification, resolved (auto folds against text-halign at
   * style write — v3's rule): 0 left, 1 center, 2 right */
  justification: number;
  /** label-priority (round 104; node labels, 0 on the edge streams):
   * the renderer ranks node labels by it — the declutter pass's claim
   * order and the zoom fade's order.  Renderer input only: nothing in
   * the model reads it. */
  priority: number;
}
/**
 * The renderer's view of the model: CPU-canonical typed-array columns plus
 * dirty bookkeeping.  Reads are always served from these arrays; uploads are
 * byte-for-byte copies of the dirty spans.
 */
interface ModelView {
  capacity(group: GroupName): number;
  highWater(group: GroupName): number;
  column(id: ColumnId): ColumnArray;
  hasDirty(): boolean;
  /**
   * Returns the accumulated delta and clears it — the *primary* consumer's
   * cursor (the renderer's frame).  Any other reader registers its own
   * {@link DeltaConsumer} (round 106) rather than calling this, which
   * would starve the renderer.
   */
  takeDelta(): StoreDelta;
  /** `cb` fires at most once per microtask when the model becomes dirty for the primary consumer; returns an unsubscribe fn. */
  onInvalidate(cb: () => void): () => void;
  /** The 12b curve param blob backing the params-column headers; the
   * renderer mirrors [0, curveBlobLength()) into a storage buffer. */
  curveBlob(): Float32Array;
  curveBlobLength(): number;
  /** The C3 custom-polygon unit-point blob (x,y pairs; refs ride
   * borderGeom[0] as offset | count << 24). */
  polyBlob(): Float32Array;
  polyBlobLength(): number;
  /** The 15.2 background-image record blob (refs ride node.imageRef). */
  imageBlob(): Float32Array;
  imageBlobLength(): number;
  /** The mixed-word chart record blob (refs ride node.chartRef). */
  chartBlob(): Float32Array;
  chartBlobLength(): number;
  /** The unique-image pool (round 15.1) — the renderer uploads ready
   * entries into its tier arrays and reclaims freed layers from it. */
  images: ImageRegistry;
  /** The element's label on the given stream, or undefined. */
  labelAt(slot: number, group?: LabelStream): LabelEntry | undefined;
  /** Slots whose labels changed since the last call; returns-and-clears (default: nodes). */
  takeLabelDirty(group?: LabelStream): number[];
  /** The compound parent draw permutation (round 14.9): live parent
   * slots sorted (depth asc, slot asc) — the paint order of the parent
   * stream, and the reverse of the CPU pick's parent pass.  Owned by
   * the store: identity changes exactly when the hierarchy changes. */
  parentOrder(): Uint32Array;
  /** A node label's box in node-local model px (round 16.4), or null
   * when unlabelled — the CPU pick's text-events test (round 20.3). */
  nodeLabelBox(slot: number): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null;
}
/** A validated reference to an element slot; stale when `gen` no longer matches. */
interface Ref {
  group: GroupName;
  slot: number;
  gen: number;
}
//#endregion
//#region src/data-typing.d.mts
/**
 * The default of every data type parameter: "no generic was given".  It
 * is `any` so that the untyped instantiations (`Core`, `Collection`) and
 * the typed ones assign to each other both ways — the store's internals
 * build bare collections and hand them out through typed signatures —
 * and the helpers below turn it back into each position's pre-140 type,
 * so no untyped read ever surfaces as `any`.
 */
type Untyped = any;
/**
 * True when `T` is `any` — the untyped default (a generic was not given).
 * `0 extends 1 & T` holds for `any` alone.
 */
type IsUntyped<T> = 0 extends 1 & T ? true : false;
/**
 * The default `EdgeData` given the `NodeData`: untyped when the nodes are
 * (no generic at all), and a free-form record when only the nodes were
 * typed — so `cytoscape<MyNode>()` types its nodes and leaves its edges'
 * keys open, rather than an untyped edge shape turning the whole instance
 * untyped (see {@link IfTyped}).
 */
type DefaultEdgeData<NodeData> = IsUntyped<NodeData> extends true ? Untyped : Record<string, unknown>;
/**
 * `T` for a typed instance, `U` (the pre-140 type) for an untyped one.
 * The test is on the instance's shapes — both of them, so an instance
 * whose `NodeData` is `any` is untyped whatever its `EdgeData`.
 */
type IfTyped<NodeData, EdgeData, T, U> = IsUntyped<NodeData | EdgeData> extends true ? U : T;
/** The first-class keys every element answers, synthesized on read. */
type FirstClassKey = 'id' | 'source' | 'target' | 'parent';
/**
 * The keys a field reference in a sheet or a query may name: the shape's
 * string keys (either shape's, for a union) plus the first-class ones.
 * Untyped: any string.  Used by the declarative forms only, which are not
 * narrowed per collection, so testing `Data` itself is safe here.
 */
type DataKey<Data> = IsUntyped<Data> extends true ? string : (Data extends unknown ? keyof Data & string : never) | FirstClassKey;
//#endregion
//#region src/public-types.d.mts
interface ElementData {
  id?: string;
  /** edges only; required for edges */
  source?: string;
  /** edges only; required for edges */
  target?: string;
  /**
   * nodes only: the parent node's id (compound hierarchy; numbers are
   * coerced to string ids)
   */
  parent?: string | number;
  /** anything else lands in the data() sidecar */
  [key: string]: unknown;
}
/**
 * The first-class fields a definition's `data` may carry beside the
 * application's own: the typed counterpart of {@link ElementData}'s named
 * members, without its index signature.
 */
interface ElementFields {
  id?: string;
  /** edges only; required for edges */
  source?: string;
  /** edges only; required for edges */
  target?: string;
  /** nodes only: the parent node's id */
  parent?: string | number;
}
/**
 * A definition's `data`: {@link ElementData} untyped (any key), and the
 * application's shape plus the first-class fields typed — so a misspelt key
 * is an excess-property error.
 */
type DefinitionData<Data = Untyped> = IsUntyped<Data> extends true ? ElementData : Data & ElementFields;
/**
 * One element definition. Typed by `Data` — the node or edge shape given to
 * `cytoscape<NodeData, EdgeData>( …)` — and untyped by default.
 */
interface ElementDefinition<Data = Untyped> {
  /** inferred from `data.source`/`data.target` when omitted */
  group?: GroupName;
  data?: DefinitionData<Data>;
  /** nodes only */
  position?: Position;
  /** nodes only: persisted miniature-compound state */
  collapsed?: boolean;
  /** nodes only: current applied factor when collapsed; omitted uses the configured collapse-scale */
  appliedCollapseScale?: number;
  selected?: boolean;
  selectable?: boolean;
  grabbable?: boolean;
  locked?: boolean;
  /** dragging this element pans the graph instead (default: true for edges, false for nodes) */
  pannable?: boolean;
}
/**
 * Many elements: a flat array (each def's group inferred), or the `{ nodes,
 * edges }` map, whose buckets are typed by the node and edge shapes
 * respectively.
 */
type ElementsDefinition<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = ElementDefinition<NodeData | EdgeData>[] | {
  nodes?: ElementDefinition<NodeData>[];
  edges?: ElementDefinition<EdgeData>[];
};
/**
 * Ids as bytes: one UTF-8 blob + prefix byte offsets (length count + 1).
 * Zero-length entries are auto-generated.  This is the wire format's id
 * representation, and the store ingests it without materializing any JS
 * strings — id strings are decoded lazily, per element touched.
 */
interface PackedIds {
  offsets: Uint32Array;
  blob: Uint8Array;
}
/**
 * A dictionary-encoded string data column: `indices[i]` is a 1-based
 * index into `dict` (0 = absent).  Data values repeat heavily, so this
 * is both the compact in-memory shape and the wire shape.
 */
interface DictColumn {
  dict: string[];
  indices: Uint32Array;
}
/**
 * One data() column, index-aligned with the payload: a plain array
 * (holes/undefined = absent), a Float64Array (NaN = absent), or a
 * dictionary-encoded string column.
 */
type DataColumn = ArrayLike<unknown> | Float64Array | DictColumn;
/** Columnar node payload; all arrays are index-aligned with `count`. */
interface ColumnarNodes {
  count: number;
  /** unique ids; missing entries (or the whole array) are auto-generated */
  ids?: (string | undefined)[] | PackedIds;
  /** interleaved x,y pairs, length 2 × count; omitted = all (0, 0) */
  positions?: Float32Array;
  /**
   * 1 = collapsed parent; omitted = no explicit state. Loads and patches
   * adopt this alongside `positions`, without rescaling those coordinates.
   */
  collapsed?: Uint8Array;
  /**
   * Current applied factor per node. Expanded rows use 1; 0 means resolve
   * the configured `collapse-scale` for a definition-form state.
   */
  appliedCollapseScale?: Float64Array;
  /** 1 = selected; omitted = all unselected */
  selected?: Uint8Array;
  /** 0 = unselectable; omitted = all selectable */
  selectable?: Uint8Array;
  /**
   * compound parent per node as an index into the payload's nodes; 0xffffffff
   * ({@link NO_PARENT}) = orphan. Omitted = all orphans.
   */
  parent?: Uint32Array;
  /** data() sidecar columns by key */
  data?: Record<string, DataColumn>;
}
/** The columnar/wire parent-column sentinel for orphan nodes. */
declare const NO_PARENT = 4294967295;
/** Columnar edge payload; endpoints are indices into the payload's nodes
 * (and, past them, its {@link ColumnarElements.refs}). */
interface ColumnarEdges {
  count: number;
  ids?: (string | undefined)[] | PackedIds;
  /** source node index per edge (into the payload's nodes, then its
   * refs), length count */
  sources: Uint32Array;
  /** target node index per edge (into the payload's nodes, then its
   * refs), length count */
  targets: Uint32Array;
  selected?: Uint8Array;
  selectable?: Uint8Array;
  /** data() sidecar columns by key */
  data?: Record<string, DataColumn>;
}
/**
 * Columnar bulk-load form of `elements`: typed-array columns ingest directly
 * into the store with no per-element objects, and edges resolve endpoints by
 * index with no id lookups. Optional miniature-state columns preserve a
 * node's collapsed flag and applied factor with its current positions; ingest
 * does not rescale those coordinates. A payload is self-contained — every
 * edge endpoint indexes a node in the same payload — unless it carries
 * `refs`, the ids of nodes already in the graph that it indexes past its own
 * (a chunk of a progressive `cy.load()`). Convert definition-form JSON with
 * `cytoscape.toColumnarElements(json)`.
 */
interface ColumnarElements {
  /** Experimental authored annotation section, separate from graph groups. */
  annotations?: AnnotationDefinition[];
  /** discriminant so the loader can tell the forms apart */
  columnar: true;
  nodes?: ColumnarNodes;
  edges?: ColumnarEdges;
  /**
   * **Node references** (experimental with the wire format until 4.x): the
   * ids of nodes this payload does not carry but indexes — an edge endpoint
   * or a node parent `nodes.count + i` names `refs[i]`. Each must name a node
   * already in the graph when the payload loads (an earlier chunk of a
   * `cy.load()`, or anything `cy.add()` put there); one that does not throws
   * before anything is added. Each id resolves once however many edges index
   * it, which is what makes a chunk's cut edges as cheap as its own. The
   * factory's `options.elements` loads into an empty graph, so a payload with
   * refs cannot load there; `cy.patch()` refuses one. Build it from
   * definitions with `toColumnarElements( defs, { refs: true })`.
   */
  refs?: string[] | PackedIds;
  /**
   * Graph-level `data()` — the whole-graph object, not a per-element column.
   * `cy.serialize()` writes it and `deserializeElements` reads it back, but
   * the two load paths treat it differently on purpose: `options.elements`
   * applies it at construction, while `cy.add( buffer)` **ignores** it, since
   * adding elements to a populated graph must not overwrite that graph's own
   * `data()`.
   */
  data?: Record<string, unknown>;
}
/**
 * Any accepted `elements` input: the definition form (JSON objects), a
 * single definition, the columnar bulk-load form, or a binary buffer from
 * `cytoscape.serializeElements` (one little-endian ArrayBuffer +
 * header — fetch it as binary and pass it straight in; no JSON parse).
 */
type ElementsInput<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = ElementsDefinition<NodeData, EdgeData> | ElementDefinition<NodeData | EdgeData> | ColumnarElements | ArrayBuffer | ArrayBufferView;
/**
 * A data-driven style mapping: a plain serializable object appearing as a
 * prop value in the sheet.  `{ data: key }` alone is a passthrough (the
 * datum is the value; 'id' reads the first-class id — label only);
 * adding `range` (and usually `domain`) scales the datum.
 *
 * Scales: 'linear' (default) | 'log' | 'sqrt' | 'pow' | 'symlog'
 * (continuous), 'diverging' (three-point [min, mid, max] domain),
 * 'ordinal' (categories → outputs), 'threshold' (cut points → bins),
 * 'quantize' (uniform bins).  `domain` omitted or 'auto' tracks the live
 * data extent. Numeric continuous domains may also use 'auto' at either
 * outer endpoint, with finite numeric stops between them; diverging scales
 * require an explicit midpoint. An ordinal category named 'auto' remains a
 * category. Color ranges take color stops or a named scheme
 * ('viridis', 'plasma', 'magma', 'inferno', ColorBrewer ramps,
 * 'category10', 'dark2') and interpolate in OKLab unless
 * `interpolate: 'srgb'`.  Missing or unmappable data resolves to
 * `fallback`, else the channel default.
 */
interface Mapper<Data = Untyped> {
  /**
   * data() sidecar key to read — typed, one of the group's fields
   */
  data: DataKey<Data>;
  scale?: 'linear' | 'log' | 'sqrt' | 'pow' | 'symlog' | 'diverging' | 'ordinal' | 'threshold' | 'quantize';
  /**
   * Ascending numeric stops (categories for 'ordinal'); omitted or 'auto'
   * tracks the live data extent. Continuous and quantize scales may use
   * 'auto' at the first and/or last stop, with finite explicit values in
   * between. Diverging scales require an explicit middle stop.
   */
  domain?: (string | number)[] | 'auto';
  /** output stops (numbers, colors, or keywords), or a named color scheme */
  range?: (string | number)[] | string;
  /** clamp input to the domain (default true) */
  clamp?: boolean;
  /** pow only (default 2) */
  exponent?: number;
  /** log only (default 10) */
  base?: number;
  /** symlog linear-region constant (default 1) */
  constant?: number;
  /** color interpolation space (default 'oklab') */
  interpolate?: 'oklab' | 'srgb';
  /** bin count when a quantize range is a scheme name */
  bins?: number;
  /** output for missing/unmappable data (default: the channel default) */
  fallback?: string | number;
}
/**
 * A condition over one data key: exactly one comparison operator.  String
 * and boolean data support `eq`/`ne`/`in` (strict equality); numeric data
 * supports all.  Missing data fails every comparison (so an unset key
 * never matches).
 */
interface Condition<Data = Untyped> {
  /**
   * the data key to compare ('id' reads the first-class id); omitted for the
   * structural forms below. Typed, one of the group's fields
   */
  data?: DataKey<Data>;
  eq?: string | number | boolean;
  ne?: string | number | boolean;
  lt?: number;
  lte?: number;
  gt?: number;
  gte?: number;
  in?: (string | number | boolean)[];
  /**
   * structural (nodes only): the element has >= 1 child. A structural
   * condition stands alone — AND it with data conditions via the `when` array
   * form.
   */
  parent?: boolean;
  /**
   * structural (nodes only): the element has no children — exactly `{ parent:
   * false }`
   */
  childless?: boolean;
  /** structural (nodes only): the element has a parent */
  child?: boolean;
  /**
   * structural (nodes only): the element has no parent — exactly `{ child:
   * false }`
   */
  orphan?: boolean;
  /** state (nodes only): the compound is in collapsed miniature state */
  collapsed?: boolean;
  /**
   * state: the element is selected. This is what the **default stylesheet**
   * uses to give selection a colour — nodes' `background-color`, edges'
   * `line-color` and the four arrow colours are conditional mappers rather
   * than constants — so declaring any of those props in your own sheet
   * replaces the rule and the selection colour with it.
   */
  selected?: boolean;
  /**
   * state: the element is selectable
   */
  selectable?: boolean;
  /**
   * state: the element is locked
   */
  locked?: boolean;
  /**
   * state: the user is dragging the element
   */
  grabbed?: boolean;
  /**
   * state: the element can be dragged
   */
  grabbable?: boolean;
  /**
   * state: the element is under an active press. The default stylesheet draws
   * this from its `overlay-*` props, so restyling or removing
   * the affordance is a sheet edit.
   */
  active?: boolean;
  /**
   * state: the pointer is over the element. Use it in a conditional mapper for
   * hover styles.
   */
  hovered?: boolean;
  /**
   * state: the element is in the current emphasis — the set the last
   * `cy.emphasize( eles)` named.  The rest of the graph is *dimmed*
   * by the renderer (the core `dim-opacity`), not by a state: there is no
   * `dimmed` key, so styling the emphasized set costs O(set) per change and
   * the dim costs nothing per element.
   */
  emphasized?: boolean;
}
/** One case clause: `when` (a condition, or an array AND-ed together) → `then`. */
interface CaseClause<Data = Untyped> {
  when: Condition<Data> | Condition<Data>[];
  then: string | number;
}
/**
 * A conditional mapper: the first clause whose `when` holds supplies the
 * value, else `else` (or the channel default). Clauses are tried in order.
 * CPU-evaluated (multi-key, data-driven) — the declarative replacement for
 * `(ele) => cond ? a: b` style functions, and the natural form for typed
 * edges (`type == 'activation' →...`).
 */
interface CaseMapper<Data = Untyped> {
  case: CaseClause<Data>[];
  else?: string | number;
  /** value for missing/unmappable data (defaults to `else` then the channel default) */
  fallback?: string | number;
}
/** Any data-driven style value: a scale mapper or a conditional. */
type MapperSpec<Data = Untyped> = Mapper<Data> | CaseMapper<Data>;
/** A definition-owned numeric colour scale for heat/bar chart values. */
type ChartScaleSpec = Omit<Mapper, 'data'>;
/** A style prop value: a constant, mapper, or chart scale object. */
type StylePropValue<Data = Untyped> = string | number | MapperSpec<Data> | ChartScaleSpec;
/**
 * Style props for one element or group; names are kebab-case or
 * camelCase.  Values are constants, scale mappers ({@link Mapper}), conditionals ({@link CaseMapper}), or chart scale objects ({@link ChartScaleSpec}); `label` also takes the
 * `data(key)` mapper string ('id' reads the first-class id).
 * Node props: background-color, width, height, shape, opacity,
 * border-color, border-width, label, font-size, font-family (constant
 * only, effectively global — one font per glyph atlas), color.  Edge
 * props: line-color, width, opacity, source/target-arrow-shape and
 * -color.
 */
type StyleProps<Data = Untyped> = Record<string, StylePropValue<Data>>;
/** A group named by an authored stylesheet definition. */
type LegendGroup = typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES;
/** A bounded summary of style bypasses affecting one shared legend entry. */
interface LegendException {
  /** Properties overridden on the affected elements. */
  properties: string[];
  /** Number of distinct live elements carrying one or more listed overrides. */
  elementCount: number;
}
/** One shared mapper or chart description returned by {@link Core.legend}. */
interface LegendEntry {
  /** Stable stylesheet-definition/property pair, e.g. `nodes:width`. */
  id: string;
  /** The definition that authored this property. */
  group: LegendGroup;
  property: string;
  kind: 'mapping' | 'chart';
  /** Authored mapper object, retained as JSON data. */
  source?: Record<string, unknown>;
  scale?: string;
  domain?: 'auto' | (string | number)[];
  /** Resolved stops for the primary effective group, or null if unresolved. */
  resolvedDomain?: number[] | null;
  /** Separate resolved stops when one definition styles nodes and parents. */
  resolvedDomains?: Partial<Record<typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES, number[] | null>>;
  range?: string | (string | number)[];
  interpolate?: 'oklab' | 'srgb';
  clamp?: boolean;
  fallback?: string | number | null;
  missing?: {
    usesChannelDefault: boolean;
    fallback: string | number | null;
  };
  status?: 'resolved' | 'unresolved' | 'passthrough' | 'conditional' | 'exception-only';
  /** Effective groups styled by a nodes definition. */
  appliesTo?: Array<typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES>;
  /** Chart configuration, excluding per-element chart payloads and ids. */
  chart?: Record<string, unknown>;
  exceptions?: LegendException[];
}
/** JSON-safe, detached legend metadata for one Cytoscape instance. */
interface Legend {
  entries: LegendEntry[];
}
/**
 * The stylesheet — no selectors, no style functions.  Each group key
 * is a props object whose values are constants or mapper objects; all
 * per-element variation is expressed declaratively through mappers
 * ({@link Mapper} scales, {@link CaseMapper} conditionals), which
 * are analyzable, serializable, and evaluated on the GPU where possible.
 * Everything stays fresh automatically: a data write re-derives the
 * mapped channels of the affected elements (gated on the mapped keys).
 */
interface Stylesheet<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  /** node props; typed, a mapper's field is a node field */
  nodes?: StyleProps<NodeData>;
  /** edge props; typed, a mapper's field is an edge field */
  edges?: StyleProps<EdgeData>;
  /**
   * Compound-parent overlay: node props that apply to parent nodes on top of
   * the nodes group and the parent defaults (rectangle, #eee fill, 1px
   * #ccc border, padding 10) — constants or mappers — plus the compound props
   * `padding`, `padding-relative-to`, `min-width`, `min-height` and
   * `compound-sizing-wrt-labels` (constants only; sizing is `'exclude'` by
   * default, or `'include'` to add visible direct-child label bounds in model
   * space before padding. A parent's own label never sizes itself, and zoom
   * LOD does not affect the geometry).
   */
  parents?: StyleProps<NodeData>;
  /**
   * Core (viewport-level) theming props (A2), constants only:
   * `selection-box-color`/`-opacity`/`-border-color`/`-border-width` (the DOM
   * selection box) and `active-bg-color`/`-opacity`/`-size` (the
   * background-grab indicator circle) — plus `dim-opacity` (the rest of the
   * graph while `cy.emphasize()`
   * is set) and `label-declutter` (`'none'`, the default, or `'cull'` — hide
   * each node label that would overlap a higher-`label-priority` one).
   */
  core?: StyleProps;
  /**
   * Per-element bypasses: id → prop → constant. A bypass beats everything —
   * the user's group blocks and the default sheet's state conditionals
   * included — and is an id-keyed *declaration* rather than
   * element state: it survives remove/re-add of its element, may name an id
   * that does not exist yet (inert until it does), and round-trips through
   * `cy.json()`. Values are constants only — mappers belong in the group
   * blocks — and prop keys take dash-case or camelCase like every prop
   * surface. A full `cy.style( sheet)` replaces the section like any other;
   * the `ele.style( name, value)` / `removeStyle()` methods are sugar over
   * it.
   */
  bypasses?: Record<string, StyleProps>;
}
/** Dimensions and background shared by the figure formats. */
interface ExportViewOptions {
  /** background color under the graph (any CSS color).  Default:
   * transparent for png; white for jpg (JPEG has no alpha) */
  bg?: string;
  /** export the whole graph's bounds instead of the current viewport (default false) */
  full?: boolean;
  /** output pixels per rendered CSS px (viewport export) or per model
   * unit (full export); default 1.  Ignored when maxWidth/maxHeight are
   * given */
  scale?: number;
  /** cap the output width in px (the scale is computed to fit; overrides `scale`) */
  maxWidth?: number;
  /** cap the output height in px (the scale is computed to fit; overrides `scale`) */
  maxHeight?: number;
}
/** Resources and selection that participate in a figure export. */
interface ExportResourceOptions {
  /** Time in ms to wait for resources together. Default 10000; 0 uses ready resources. */
  resourceTimeout?: number;
  /** Cancels the export with CancelledError. */
  signal?: AbortSignal;
  /** Include selection styling (default true). Editing handles are always omitted. */
  includeSelection?: boolean;
}
/** Options for the asynchronous, rendered-only PNG and JPEG exports. */
interface ExportOptions extends ExportViewOptions, ExportResourceOptions {
  /** Data URI (default), raw base64, or Blob. 'blob-promise' is an alias of 'blob'. */
  output?: 'base64uri' | 'base64' | 'blob' | 'blob-promise';
  /** jpg only: encode quality in [0, 1] (default: the browser's) */
  quality?: number;
}
/** Font description supplied to an SVG character-advance reader. */
interface SvgFont {
  family: string;
  style: string;
  weight: string;
  /** Em size in model pixels. */
  size: number;
}
/** Options for the asynchronous SVG export, available in all runtime tiers. */
interface SvgExportOptions extends ExportViewOptions, ExportResourceOptions {
  /** Editable SVG string (default), data URI, raw base64, or Blob. */
  output?: 'string' | 'base64uri' | 'base64' | 'blob';
  /** Embed image bytes (default) or preserve image references. */
  imageMode?: 'embed' | 'href';
  /** Embed used bundled fonts (default) or emit the font stack alone. */
  fontMode?: 'embed' | 'reference';
  /** Returns a headless advance in model pixels, or undefined to use the default. */
  advanceOf?: (character: string, font: SvgFont) => number | undefined;
}
/** An omission or fidelity fallback that leaves the exported figure usable. */
interface ExportWarning {
  code: 'animation-active' | 'font-estimated' | 'font-unavailable' | 'image-unavailable';
  message: string;
  elementIds?: string[];
  /** A font identifier or the original image URL. */
  resource?: string;
  /** Distinct code points measured using the default approximation. */
  characters?: string[];
}
/** An encoded figure and any recoverable omissions or fallbacks. */
interface ExportResult<Output = string | Blob> {
  output: Output;
  warnings: ExportWarning[];
}
type BoundingBoxInput = {
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
  w?: number;
  h?: number;
};
/**
 * A data-driven score for a layout param (#1514) — the canonical,
 * serializable alternative to a function. Bare `{ data }` passes the column
 * value through (the value *is* the score/length); with `range`, the column's
 * extent is normalized through `scale` into `[range[0], range[1]]`, and
 * `invert: true` flips it — e.g. `edgeLength: { data: 'score', scale: 'log',
 * range: [40, 200], invert: true }` maps large scores to short edges.
 * Resolved once at layout start; a missing value takes `default` (else the
 * option's own default); an unknown key or a non-number column throws.
 */
interface LayoutScoreMapping {
  /** the numeric data column to read */
  data: string;
  /** how the extent is normalized when `range` is given (default 'linear') */
  scale?: 'linear' | 'log' | 'sqrt';
  /** the output interval the extent maps onto; omitted, values pass through */
  range?: [number, number];
  /** flip the mapping so the largest score lands at `range[0]` */
  invert?: boolean;
  /** what a missing value resolves to (else the option's own default) */
  default?: number;
}
/**
 * A data-driven sort for a layout param — the canonical, serializable
 * alternative to a comparator function: order by one column, missing values
 * last, ties broken ascending on the id (so the order is deterministic by
 * construction). A number or string column; mixed throws.
 */
interface LayoutSortMapping {
  /** the data column to order by */
  data: string;
  /** the direction (default 'ascending'); missing values sort last either way */
  order?: 'ascending' | 'descending';
}
/** Options shared by the discrete layouts (scope, fit, spacing, animation). */
interface LayoutBaseOptions {
  /** the elements to lay out (set automatically by `eles.layout()`); defaults to the whole graph */
  eles?: unknown;
  fit?: boolean;
  padding?: number;
  boundingBox?: BoundingBoxInput;
  /**
   * include labels in the node dimensions a layout spaces by — default
   * `false`. Every built-in's overlap avoidance reads the same boxes, so `true`
   * keeps labels apart too. Headless label dimensions are estimates.
   */
  nodeDimensionsIncludeLabels?: boolean;
  spacingFactor?: number;
  /** transform a computed position (e.g. to flip an axis) */
  transform?: (node: unknown, position: Position) => Position;
  /** whether to animate node positions into place */
  animate?: boolean;
  animationDuration?: number;
  animationEasing?: string;
  /** which nodes animate (others jump); all by default */
  animateFilter?: (node: unknown, i: number) => boolean;
  /** callback on layoutready */
  ready?: () => void;
  /** callback on layoutstop */
  stop?: () => void;
  /** zoom to set when fit is false */
  zoom?: number;
  /** pan to set when fit is false */
  pan?: Position;
}
/** What `componentGroup` and `componentOrder` see: one description per
 * disconnected component (121.1; shared by force, the discrete layouts
 * under `packComponents` and the `pack` layout since 123). */
interface LayoutComponentInfo {
  /** the component's nodes */
  nodes: unknown;
  /** how many nodes it has */
  size: number;
  /** its packed box's width, bodies included */
  width: number;
  /** its packed box's height, bodies included */
  height: number;
}
/**
 * The component-packing options the discrete layouts take under
 * `packComponents: true` (item 58), the same spellings a force run's settle
 * re-pack takes.
 */
interface ComponentPackingOptions {
  /**
   * lay each disconnected component out on its own — one ring, one
   * grid, one tree per component — and shelf-pack the results largest
   * first (default false: one drawing about one centre).  Locked
   * nodes are left out and the packed field is moved off their boxes.
   */
  packComponents?: boolean;
  /** the gap between packed component boxes (default 40) */
  componentSpacing?: number;
  /** group the packed components (121.1): called once per component
   * with its description, and the components sharing a key pack on
   * their own, the groups standing in a row left to right by key —
   * numbers ascending, then strings, then the unkeyed.
   * @throws at start when it is not a function */
  componentGroup?: (component: LayoutComponentInfo) => string | number | null | undefined;
  /** the order the pack lays components out in, a comparator over two
   * descriptions ahead of largest-first (121.1).
   * @throws at start when it is not a function */
  componentOrder?: (a: LayoutComponentInfo, b: LayoutComponentInfo) => number;
  /** the gap between the groups' packed boxes (default three
   * `componentSpacing`s) */
  groupSpacing?: number;
}
interface GridLayoutOptions extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'grid';
  avoidOverlap?: boolean;
  avoidOverlapPadding?: number;
  condense?: boolean;
  rows?: number;
  cols?: number;
  /** returns a fixed { row, col } for a node handle */
  position?: (node: unknown) => {
    row?: number;
    col?: number;
  } | undefined;
  /** the cell order: a `{ data, order? }` sort mapping (canonical,
   * serializable — 85.3) or a comparator over node handles */
  sort?: LayoutSortMapping | ((a: unknown, b: unknown) => number);
}
interface PresetLayoutOptions extends LayoutBaseOptions {
  name: 'preset';
  /** node id → position map, or a function of a node handle; absent nodes keep their position */
  positions?: Record<string, Position> | ((node: unknown) => Position | null | undefined);
}
interface CircleLayoutOptions extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'circle';
  /**
   * grow the ring until no two nodes overlap (default true; exact per pair)
   */
  avoidOverlap?: boolean;
  /** extra room around every node under `avoidOverlap` (default 10) */
  avoidOverlapPadding?: number;
  /**
   * size the ring by its nodes rather than by the box (125.5, grid's
   * spelling): the radius is the smallest at which no two neighbours
   * are closer than `avoidOverlapPadding`, so the gap is the option
   * and the viewport only centres.  Off (the default), the ring fills
   * the box's shorter side, and `avoidOverlap` only
   * grows it.  An explicit `radius` replaces the box's; `avoidOverlap`
   * still grows either.
   */
  condense?: boolean;
  /** the circle's radius (computed when omitted) */
  radius?: number;
  /** where nodes start in radians (default 3/2 π) */
  startAngle?: number;
  /** radians between the first and last node (default: full circle) */
  sweep?: number;
  clockwise?: boolean;
  counterclockwise?: boolean;
  /** the order around the circle: a `{ data, order? }` sort mapping
   * (canonical, serializable — 85.3) or a comparator over node handles */
  sort?: LayoutSortMapping | ((a: unknown, b: unknown) => number);
}
interface ConcentricLayoutOptions extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'concentric';
  startAngle?: number;
  sweep?: number;
  clockwise?: boolean;
  counterclockwise?: boolean;
  /** whether levels are an equal radial distance apart */
  equidistant?: boolean;
  /** min spacing between node outsides (radius adjustment) */
  minNodeSpacing?: number;
  avoidOverlap?: boolean;
  /** height/width of the layout area (override the container) */
  height?: number;
  width?: number;
  /** the score deciding ring membership — higher sits closer to the
   * center (default: degree).  A `{ data, … }` score mapping
   * (canonical, serializable — 85.3) or a function of the node handle */
  concentric?: LayoutScoreMapping | ((node: unknown) => number);
  /** the variation of concentric values per level (default: maxDegree / 4) */
  levelWidth?: (nodes: unknown) => number;
}
/**
 * Depth rows.  Without a `boundingBox` the rows and ranks are
 * spread over the viewport in *pixels*, as grid, circle, concentric and
 * radial spread theirs (125.4).  A compound parent is never a root or a placed
 * node;
 * parents derive from their children.
 */
interface BreadthFirstLayoutOptions extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'breadthfirst';
  /** whether the tree is directed downwards (default false) */
  directed?: boolean;
  /** drawing direction of the tree (default 'downward') */
  direction?: 'downward' | 'upward' | 'rightward' | 'leftward';
  /** put depths in concentric circles instead of rows */
  circle?: boolean;
  /** place the DAG on an even grid (circle: false only) */
  grid?: boolean;
  /**
   * space ranks and the nodes within them so no two overlap (default true; per
   * rank and per axis)
   */
  avoidOverlap?: boolean;
  /**
   * extra room around every node under `avoidOverlap` (default 0;
   * `spacingFactor` supplies extra room)
   */
  avoidOverlapPadding?: number;
  /** the tree roots: a collection, or an array of node ids */
  roots?: unknown;
  /** the order within a depth: a `{ data, order? }` sort mapping
   * (canonical, serializable — 85.3) or a comparator over node handles */
  depthSort?: LayoutSortMapping | ((a: unknown, b: unknown) => number);
  /** shift nodes down to their maximal depths (DAGs only) */
  maximal?: boolean;
  /** with maximal: the graph is known acyclic (no cycle bail-out) */
  acyclic?: boolean;
}
interface RandomLayoutOptions extends LayoutBaseOptions {
  name: 'random';
  /** a seed for the scatter (125.8): the same seed places the same
   * graph the same way, run after run and instance after instance —
   * the stability every other built-in has and a scatter otherwise
   * cannot.  Omitted (the default), the scatter is `Math.random`'s. */
  seed?: number;
}
/**
 * The `pack` layout (item 58): a translation-only re-pack of the components
 * at their current positions — force's settle re-pack on its own, for a
 * drawing whose structure is done (a sim, a preset, a hand arrangement) and
 * only wants its components grouped, ordered and packed. The largest
 * component holds its centre. No shapes or orientation: those need edge
 * lengths and belong to `force`.
 */
interface PackLayoutOptions extends LayoutBaseOptions, Omit<ComponentPackingOptions, 'packComponents'> {
  name: 'pack';
}
/**
 * The radial tree layout: concentric rings with hierarchy-aware angular
 * wedges — each subtree occupies a contiguous sector sized by its weight, so
 * subtrees never interleave.
 */
interface RadialLayoutOptions extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'radial';
  /** the tree roots: a collection or an array of node ids (never a
   * selector string); omitted, a component's roots are the nodes with
   * no incoming edge (125.3 — radial is a hierarchy's picture), or its
   * maximum-degree nodes when it has none (a cycle) — maximum degree
   * alone before 125.3 */
  roots?: unknown;
  /** where the sweep begins, in radians (default 3π/2 — up) */
  startAngle?: number;
  /** the total angle the trees share, in radians (default 2π) */
  sweep?: number;
  /** wedge order runs clockwise (default true) */
  clockwise?: boolean;
  /** the ring gap in model px; derived from the bounding box unset.
   * A floor under `avoidOverlap`: a ring grows past it when its nodes
   * would otherwise touch */
  levelSpacing?: number;
  /** each ring takes the smallest radius at which neither radial
   * neighbours nor angular neighbours overlap (114.6; exact per pair
   * since 115; default true) — bodies, plus labels when
   * `nodeDimensionsIncludeLabels` is true; wedge angles are never
   * changed */
  avoidOverlap?: boolean;
  /** the gap kept between neighbouring boxes (default 10) */
  avoidOverlapPadding?: number;
  /** size the rings by their nodes rather than by the box (125.3,
   * grid's spelling): every ring takes the smallest radius that
   * clears its own nodes and the ring inside it at
   * `avoidOverlapPadding`, so the gap is the option and the viewport
   * only centres.  Off (the default), the rings start at an even share
   * of the box's shorter side (or `levelSpacing`) and only grow from
   * there.  Implies `avoidOverlap`. */
  condense?: boolean;
  /** what sizes a subtree's wedge: its leaf count (default) or its
   * whole node count */
  weight?: 'leaves' | 'subtree';
}
/**
 * The built-in force layout: spring–electric with uniform-grid cutoff
 * repulsion, seeded and deterministic; runs through the extension contract.
 */
interface ForceLayoutOptions extends LayoutBaseOptions {
  name: 'force';
  /** ideal edge length: a number; a `{ data, scale?, range?, invert?,
   * default? }` score mapping (canonical, serializable — 85.3, e.g.
   * `{ data: 'score', scale: 'log', range: [40, 200], invert: true }`
   * for large scores → short edges); or a plain fn of the edge handle.
   * Resolved once at start either way */
  edgeLength?: number | LayoutScoreMapping | ((edge: unknown) => number);
  repulsion?: number;
  stiffness?: number;
  gravity?: number;
  /** alpha annealing rate per iteration */
  decay?: number;
  iterations?: number;
  /** convergence: settled when max displacement stays under this */
  threshold?: number;
  seed?: number;
  /** fresh seeded scatter (default) vs relaxing current positions */
  randomize?: boolean;
  /** tween the nodes from their current positions to the settled ones
   * (114.5 — the discrete layouts' meaning), the viewport fitting
   * alongside; `spacingFactor`, `transform`, `animateFilter`,
   * `animationDuration`, `animationEasing`, `zoom` and `pan` apply.
   * A rendered flat-graph run is async for both values — read
   * positions at `layoutstop` / `promise()`. */
  animate?: boolean;
  /** stream the run: positions land per frame while the sim runs (the
   * pre-114 `animate: true`); takes precedence over `animate` */
  animateLive?: boolean;
  /** the run has no end of its own (118.3): it streams like
   * `animateLive` and then ticks only while the field is moving — at
   * rest it costs nothing, and a drag, a `position()` write or an
   * added / removed element (whole-graph scope) heats it back up; the
   * grabbed node is pinned for the gesture and its neighbourhood
   * reflows around it.  `layout.stop()` ends it, landing the positions
   * as they stand — no separation pass, no re-pack, no fit and no
   * tween.  `avoidOverlap` therefore means the per-tick sweep
   * (`'sim'`); `iterations` is ignored; `layout.reheat()` is the
   * handle for a change the run cannot see */
  infinite?: boolean;
  /** iterations per animation frame (animateLive: true; default 3) */
  stepsPerFrame?: number;
  /**
   * where the simulation runs (default `'auto'`): `'auto'` takes the GPU
   * integrator where the renderer offers one, else the CPU simulation on a
   * worker that loaded this same bundle wherever one can be constructed —
   * headless included, so a Node process keeps its event loop free as a page
   * keeps its UI thread (the run is then asynchronous: positions at
   * `layoutstop` / `promise()`) — else in-thread. `'cpu'` is the in-thread
   * reference (bit-reproducible; the worker answers the same bits) and the
   * synchronous spelling; `'workers'` asks for the worker and throws at start
   * where none can be constructed; `'gpu'` throws at start where no
   * integrator is available
   */
  executor?: 'auto' | 'cpu' | 'gpu' | 'workers';
  /**
   * fit the settle into an explicit box (116.2 — flow's rule): scaled
   * down, never up, until every body fits, then centred; uniform, so
   * the sim's structure is kept.  Skipped when a node is pinned or
   * constraints are set (as the component re-pack is).
   */
  boundingBox?: BoundingBoxInput;
  /** keep node bodies apart — labels included when
   * `nodeDimensionsIncludeLabels` is true, locked nodes as obstacles —
   * and how (118.2): `true` or `'settle'` (the default) separates
   * them exactly after the settle (114.5; the dense case rebuilt in
   * 115, the crammed case in 118.1 — the cheapest for a one-shot run);
   * `'sim'` runs a separation sweep after every tick instead, on both
   * executors, so a streamed run holds its piles open as it streams
   * and an `infinite` run stays clear at rest, at about a grid pass
   * per tick — but a sweep is a local pass, and a field denser than
   * its boxes allow (a 25k random graph in padded 12 px bodies) is
   * only opened by the settle's expansion, so such a graph wants
   * `'both'`; `false` neither.  Any other value throws at start. */
  avoidOverlap?: boolean | 'settle' | 'sim' | 'both';
  /** the gap kept between separated bodies (default 10) */
  avoidOverlapPadding?: number;
  /**
   * the gap between disconnected components' packed boxes (default 40)
   */
  componentSpacing?: number;
  /** what a fresh placement is (59.4): 'spectral' (the default —
   * landmark-MDS per component, the global untangling) or 'scatter'
   * (the plain seeded scatter).  Ignored under `randomize: false`. */
  init?: 'spectral' | 'scatter';
  /**
   * ideal-length multiplier per compound boundary an edge spans
   * (length × levels × nestingFactor; default 1.2)
   */
  nestingFactor?: number;
  /** the compound centroid pull, as a multiple of `gravity` (59.5;
   * the Bilkent line's gravityCompound — default 1.5) */
  gravityCompound?: number;
  /** alignment constraints (85.2, fcose's shape): `horizontal` groups
   * share a y coordinate, `vertical` groups an x — id arrays,
   * serializable; groups sharing a node merge.  A locked member pins
   * its group.  Constrained runs take the CPU executor.
   * @throws at start on an unknown id, or two locked members of one
   *   group at different coordinates */
  alignment?: {
    horizontal?: string[][];
    vertical?: string[][];
  };
  /** relative-placement constraints (85.2): keep `left` at least
   * `gap` px left of `right` (`top`/`bottom` likewise vertically);
   * `gap` defaults to the run's mean ideal edge length.
   * @throws at start on an unknown id, a malformed entry, or a cycle
   *   in either axis's placement DAG */
  relativePlacement?: ({
    left: string;
    right: string;
    gap?: number;
  } | {
    top: string;
    bottom: string;
    gap?: number;
  })[];
}
/**
 * The built-in flow layout: the Sugiyama-class layered layout — greedy-FAS
 * cycle removal, network-simplex layering, crossing minimization by weighted
 * layer sweep, Brandes–Köpf coordinates. Emits node positions only: pair it
 * with `curve-style: taxi` (or bezier) and the edges route themselves,
 * staying correct when nodes are dragged. Runs through the extension
 * contract, so `cy.layout({ name: 'flow' })` returns a wrapper with
 * `promise()`.
 */
interface FlowLayoutOptions extends LayoutBaseOptions {
  name: 'flow';
  /** drawing direction of the flow (default 'downward') */
  direction?: 'downward' | 'upward' | 'leftward' | 'rightward';
  /** px gap between adjacent nodes in a rank (default 50): between
   * their boxes' facing sides, each node's own extent on that side
   * (125.2 — a label hung to one side of its body extends that side
   * alone), and along the rank's axis for the direction (a rightward
   * rank is separated by heights) */
  nodeSep?: number;
  /** px gap between rank rows (default 60): a row reaches as far
   * from its centre line as its nodes' extents on each side, and a
   * taxi edge's turn lands inside this band, which the layout keeps
   * node-free */
  rankSep?: number;
  /** px per taxi track a rank gap grows to hold (default 10, round
   * 124.5): the gap below a rank becomes `max(rankSep, tracks ×
   * edgeSep + 20)`, where `tracks` is how many of that rank's fan-outs
   * overlap on one line — the lines `taxi-turn: auto` draws; 0 leaves
   * every gap at `rankSep`
   * @throws at start when negative */
  edgeSep?: number;
  /** rank assignment: 'network-simplex' (GKNV — fewest long edges,
   * default), 'longest-path' (O(V+E), the huge-graph fast path), or
   * 'auto' (simplex up to ~50k nodes, then longest-path) */
  layering?: 'network-simplex' | 'longest-path' | 'auto';
  /** crossing-minimization effort, 1..10 (default 7): scales the
   * sweep and transpose budgets
   * @throws at start when outside 1..10 */
  thoroughness?: number;
  /** minimum ranks an edge must span (default 1): a number, a
   * `{ data, … }` score mapping (85.3), or a fn of the edge handle */
  minLength?: number | LayoutScoreMapping | ((edge: unknown) => number);
  /** edge straightening weight (default 1): heavier edges pull
   * straighter through crossing minimization and coordinates — a
   * number, a score mapping, or a fn of the edge handle */
  edgeWeight?: number | LayoutScoreMapping | ((edge: unknown) => number);
  /** the graph is known acyclic: skip cycle removal (default false) */
  acyclic?: boolean;
  /** which arcs flip on cycles: 'greedy' (Eades–Lin–Smyth bound,
   * default) or 'dfs' (input order dominates) */
  cycleRemoval?: 'greedy' | 'dfs';
  /** rank constraints as id lists (never selector strings): `min`
   * pins to the first rank, `max` to the last, each `same` group to
   * one shared rank
   * @throws at start on an unknown id, a selector string, or
   *   contradictory constraints */
  rankConstraints?: {
    min?: string[];
    max?: string[];
    same?: string[][];
  };
  /** the gap between packed disconnected components (default 40) */
  componentSpacing?: number;
  /** separate nodes by their extents (default true) — bodies, plus
   * labels when `nodeDimensionsIncludeLabels` is true (114.6);
   * false places points, `nodeSep` / `rankSep` then centre to centre */
  avoidOverlap?: boolean;
  /** extra room around each body (default 0 — `nodeSep` and `rankSep`
   * own the spacing) */
  avoidOverlapPadding?: number;
}
/**
 * The extension contract: a direct impl object/class — no name, no registry —
 * plus any custom knobs the impl reads off ctx.options.
 */
interface CustomLayoutOptions extends LayoutBaseOptions {
  impl: unknown;
  name?: undefined;
  /** internal (round 17.5): the wrapper already emitted layoutstart */
  _startEmitted?: boolean;
  [key: string]: unknown;
}
type LayoutOptions = GridLayoutOptions | PresetLayoutOptions | CircleLayoutOptions | ConcentricLayoutOptions | BreadthFirstLayoutOptions | RandomLayoutOptions | RadialLayoutOptions | PackLayoutOptions | ForceLayoutOptions | FlowLayoutOptions | CustomLayoutOptions;
/**
 * One font face for the worker-hosted renderer's labels. A worker does not
 * inherit the page's `@font-face` registrations, so the worker host registers
 * the faces listed in `renderer.fonts` in its own worker, from their bytes —
 * the family, the descriptors and the source the `FontFace` constructor
 * takes, with a url fetched rather than passed through.
 */
interface WorkerFontFace {
  /** the family name the sheet's `font-family` names */
  family: string;
  /** the face file's url (resolved against the document), or its bytes
   * (woff2, woff, ttf or otf), which are copied to the worker */
  source: string | ArrayBuffer | ArrayBufferView;
  /** CSS font-style the face covers (default 'normal') */
  style?: string;
  /** CSS font-weight the face covers, or a range (default 'normal') */
  weight?: string;
  /** CSS font-stretch the face covers (default 'normal') */
  stretch?: string;
  /** the code points the face covers (default all) */
  unicodeRange?: string;
}
/** Renderer tuning knobs (all LOD values in device px). */
interface RendererOptions {
  /**
   * Rendering backend. `'auto'` (default) prefers a non-fallback WebGPU
   * adapter with a working device, then tries WebGL2. An explicit choice
   * requires that backend in the selected host.
   */
  backend?: 'auto' | 'webgpu' | 'webgl2';
  /** minimum edge width; thinner edges are floored and alpha-compensated (default 1) */
  edgeWidthFloor?: number;
  /** below this node size, nodes draw as plain AA discs without decorations (default 3) */
  nodeLodPx?: number;
  /** below this size, elements are floored to it and alpha-compensated (default 1) */
  hidePx?: number;
  /** dim edges as zoom decreases below 1 (default false) */
  edgeDimming?: boolean;
  /** labels fade out as displayed glyph height drops below this
   * (default 6).  Displayed px: measured after any adaptive render-scale
   * upscale, so labels never pop out just because the resolution dropped
   * mid-gesture. */
  labelFadePx?: number;
  /** labels below this displayed glyph height are not rendered at all —
   * too small to read anyway (default 0 = off; the fade's own cutoff at
   * labelFadePx/2 still applies) */
  labelMinPx?: number;
  /**
   * background images are skipped on nodes below this displayed px size —
   * unreadable anyway, and far-zoom sampling is pure cost (default 8; the
   * plain-disc LOD owns the pixel below ~3px)..
   */
  imageMinPx?: number;
  /** adaptive resolution band, lower bound (default 0.5).  Under GPU
   * load the renderer drops the render scale in quarter steps toward
   * this; frames below the bound's cost budget raise it back.  Scenes
   * render at scale × native resolution and upscale to the canvas with
   * Catmull-Rom bicubic filtering (fill cost ~scale²).  Shortly after
   * drawing stops, one frame re-renders at renderScaleMax so still
   * images are always full-resolution.  Picking always runs at native
   * resolution.  Set min === max to pin a fixed scale. */
  renderScaleMin?: number;
  /** adaptive resolution band, upper bound (default 1 = native) */
  renderScaleMax?: number;
  /** device pixel ratio override; defaults to the window's */
  pixelRatio?: number | 'auto';
  /**
   * Host the renderer in a worker via OffscreenCanvas: the frame loop, GPU
   * pipelines and uploads leave the main thread, which keeps the page
   * responsive under render load. The model stays main-side and synchronous;
   * per-frame deltas cross as transferable span messages. Requires Worker,
   * OffscreenCanvas and the selected graphics API in the worker. Failure
   * to acquire the context rejects `cy.ready`. Background images
   * decode in the worker (SVG sources raster on the main thread, which has
   * the `<img>` they need). On WebGPU the GPU force integrator runs there.
   * CPU tweens cross as ordinary deltas. Worker labels use the faces listed
   * in `fonts`.
   */
  worker?: boolean;
  /**
   * The font faces the worker host registers for label text, each fetched and
   * registered from its bytes in the worker. Labels draw as soon as the
   * renderer is ready, in the fallback face for a family whose face is still
   * loading, and re-raster when a face the sheet's `font-family` names lands
   * — the same-thread renderer's web-font behaviour. A face that fails to
   * load emits one `error` event on the core and its family keeps the
   * fallback. Ignored without `worker: true`: the same-thread renderer uses
   * the page's own faces.
   */
  fonts?: WorkerFontFace[];
}
/** Snapshot returned by `cy.renderer().stats()`. */
interface RendererStats {
  /** Graphics backend selected by the renderer. */
  backend: 'webgpu' | 'webgl2';
  frames: number;
  /** CPU cost of building + submitting the last frame (encoding is fire-and-forget) */
  cpuFrameMs: number;
  /** GPU execution time of the last measured scene pass. Zero until a valid
   * WebGPU timestamp or WebGL2 elapsed query has resolved. */
  gpuFrameMs: number;
  /**
   * how many GPU timings have resolved. `gpuFrameMs` is latest-wins and
   * quantized, so a sampler cannot tell a repeated value from a stale one;
   * this counter can, and a sampler that keys off the value instead records
   * transitions rather than frames
   */
  gpuFrameReadings: number;
  /** current adaptive render scale (fraction of native resolution) */
  renderScale: number;
  uploadedBytes: number;
  nodes: number;
  edges: number;
  glyphs: number;
  /** Wall time for the latest completed edge pick tile readback. */
  pickLatencyMs: number;
  /** frames that found the pick staging ring full and deferred the request
   * to a later frame (saturation meter; requests are never dropped) */
  pickDeferrals: number;
  /** data bytes uploaded for GPU mapper evaluation (paint-channel restyles) */
  mapperUploadedBytes: number;
  /** mapper eval dispatches encoded */
  mapperDispatches: number;
  /** shaping-memo hits/misses: shared label texts shape once */
  labelShapeHits: number;
  labelShapeMisses: number;
  /**
   * the glyph atlas raster tier: 1 = the 32 px base raster, 2 = the 64 px
   * raster the zoom meter promotes to when the largest label in use displays
   * taller than ~40 device px. Promotion is one-way for the renderer's
   * lifetime.
   */
  glyphAtlasTier: number;
  /**
   * the renderer's own GPU allocation ledger — see {@link GpuMemoryStats}
   */
  gpu: GpuMemoryStats;
}
/**
 * The renderer's allocation ledger: every buffer and texture its device
 * creates, counted at creation and at `destroy()`. These are the renderer's
 * own figures — requested bytes, not what
 * the driver commits — and a figure that trends upward across a session at a
 * fixed graph size is a leak. All zero before `ready`.
 */
interface GpuMemoryStats {
  /** bytes allocated and not yet destroyed */
  liveBytes: number;
  /** the most `liveBytes` has been */
  peakBytes: number;
  /** live buffers */
  buffers: number;
  /** live textures */
  textures: number;
  /** buffers and textures created, cumulative (reallocations included) */
  allocations: number;
  /** allocations the device refused — out of memory or invalid —
   * cumulative; each also fired a `gpuerror` event */
  allocationFailures: number;
  /** uncaptured device errors, cumulative (a `gpuerror` fires for the
   * first of each distinct message) */
  errors: number;
  /** live bytes and counts by allocation label (`'cy-gpu:node.position'`,
   * `'cy-gpu:glyphs'`, …) */
  byLabel: Record<string, {
    bytes: number;
    count: number;
  }>;
}
/**
 * The payload of the core's `gpuerror` event: `cy.on( 'gpuerror', ( evt,
 * info) => …)`. Fired when the renderer's device refused an allocation,
 * reported an error nothing else caught, or when the renderer stopped drawing
 * a feature because its buffer would not fit the device — the degradation
 * order: labels, charts, images, curves, gradients, frames.
 */
interface GpuErrorInfo {
  /**
   * `'out-of-memory'` / `'validation'` / `'internal'` — the device's own
   * error class; `'unfit'` — a buffer the renderer declined to allocate
   * because it would exceed the device's limits, or an image pool past its
   * 2^24-float ref reach, or a chart pool past its u32 word-address reach
   */
  kind: 'out-of-memory' | 'validation' | 'internal' | 'unfit';
  /** the device's message, or the renderer's for `'unfit'` */
  message: string;
  /** the allocation's label, when an allocation failed or was declined
   * (a mirror column reads `'cy-gpu:<column id>'`) */
  label?: string;
  /** the bytes the allocation asked for */
  bytes?: number;
  /** what the renderer stopped drawing in response: `'labels'`,
   * `'charts'`, `'images'`, `'curves'`, `'gradients'`, or `'frames'`
   * (a core column failed: the scene holds its last frame) */
  degraded?: string;
}
/**
 * How the box-selection gesture decides what the band caught: `'contain'`
 * selects only elements wholly inside it (the default), while
 * `'overlap'` selects anything it touches.
 *
 * This is a whole-instance interaction setting. Use the `events` style property
 * to exclude individual elements from pointer interaction.
 */
type BoxSelectionMode = 'contain' | 'overlap';
/**
 * What a wheel over the canvas does (the #1905/#3287 family). The trackpad
 * pinch arrives as a ctrl+wheel, so every mode keeps pinch-zoom:
 *
 * - `'zoom'` (the default): the wheel zooms about the cursor. -
 * `'pan'`: the wheel pans by its delta (gated by `panningEnabled` and
 * `userPanningEnabled`, emitting `scrollpan`); a ctrl- or meta-wheel — the
 * pinch — still zooms. - `'modifier-zoom'`: the plain wheel is **not
 * consumed** — the page scrolls past the graph, the embedded-map idiom — and
 * a ctrl- or meta-wheel zooms.
 *
 * Whatever the mode, the library calls `preventDefault()` only on a wheel it
 * acts on, so a wheel the settings leave inert scrolls the page.
 */
type WheelBehavior = 'zoom' | 'pan' | 'modifier-zoom';
/**
 * What `cy.viewportCounts()` resolves with: how many nodes and edges the
 * renderer's cull kept for one drawn frame — the elements actually drawn,
 * after the viewport test, `visibility` and the level of detail (a node below
 * `hidePx`, a decimated hairline edge). Compound parents count as nodes;
 * labels are not counted.
 */
interface ViewportCounts {
  /** visible nodes, compound parents included */
  nodes: number;
  /** visible edges, straight and curved */
  edges: number;
}
/**
 * What the pointer is doing and what it is over, as the cursor map reads it.
 * `gesture` is the press mode the interaction layer decided at pointerdown —
 * a press outranks hover, so a drag that crosses another node keeps saying
 * `grabbing`.
 */
interface CursorState {
  /** the active press, or `'idle'` between gestures */
  gesture: 'idle' | 'pan' | 'grab' | 'box';
  /** what the hover pick found: nothing, an element, or a node the drag
   * predicate accepts (grabbable, unlocked, not animating) */
  hover: 'none' | 'element' | 'draggable-node';
  /** the pointer's `pointerType`; `'touch'` never gets a cursor */
  pointerType: string;
}
/**
 * The CSS cursor per interaction state. Every value is a CSS cursor keyword,
 * or `''` meaning inherit — which hands that state back to whatever the app's
 * own container sets, and is the default for `idle` so the canvas is silent
 * where it has nothing to say.
 *
 * The defaults use standard browser affordances.
 */
interface CursorMap {
  /** no gesture, nothing under the pointer (default `''` — inherit) */
  idle: string;
  /** hovering any interactive element (default `'pointer'`) */
  hoverElement: string;
  /** hovering a node the drag predicate accepts (default `'grab'`) */
  hoverNode: string;
  /** an active pan press (default `'grabbing'`) */
  pan: string;
  /** an active node-drag press (default `'grabbing'`) */
  grab: string;
  /** an active box-selection press (default `'crosshair'`) */
  box: string;
}
interface CytoscapeOptions<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  /**
   * Where to render. Backend acquisition failures reject `cy.ready`.
   * Omit it to run headless, including in Node.
   */
  container?: HTMLElement | null;
  /** the initial elements — typed by the instance's shapes  */
  elements?: ElementsInput<NodeData, EdgeData>;
  /** Authored visual objects, separate from graph elements. */
  annotations?: AnnotationDefinition[];
  /** Common then kind annotation styles; constants/state-conditionals only. */
  annotationStyle?: AnnotationStylesheet;
  /** CSS-pixel anchor radius; desktop 4 and touch 8 by default. */
  annotationSnapDistance?: number | {
    desktop: number;
    touch: number;
  };
  /** the stylesheet — its field references typed likewise  */
  style?: Stylesheet<NodeData, EdgeData>;
  layout?: LayoutOptions;
  zoom?: number;
  pan?: Position;
  minZoom?: number;
  maxZoom?: number;
  /** disable node dragging globally (default false) */
  autolock?: boolean;
  /** make all nodes ungrabbable globally (default false) */
  autoungrabify?: boolean;
  /** disable selection globally (default false) */
  autounselectify?: boolean;
  /** allow panning at all — programmatic and user (default true) */
  panningEnabled?: boolean;
  /** allow user (pointer) panning (default true) */
  userPanningEnabled?: boolean;
  /** allow zooming at all — programmatic and user (default true) */
  zoomingEnabled?: boolean;
  /** allow user (wheel/pinch) zooming (default true) */
  userZoomingEnabled?: boolean;
  /** allow box selection (default true) */
  boxSelectionEnabled?: boolean;
  /**
   * box selection considers label boxes too (default false). Its sense follows
   * `boxSelectionMode`: it narrows a 'contain' selection and widens an
   * 'overlap' one.
   */
  boxSelectionIncludesLabels?: boolean;
  /**
   * what the box-selection gesture counts as selected: 'contain' (default)
   * takes only elements wholly inside the band; 'overlap' takes
   * anything the band touches.
   */
  boxSelectionMode?: BoxSelectionMode;
  /** 'single' (tap/box replaces the selection) or 'additive' (taps toggle, boxes add); default 'single' */
  selectionType?: 'single' | 'additive';
  /**
   * the dbltap/onetap debounce window in ms (default 250)
   */
  multiClickDebounceTime?: number;
  /**
   * wheel-zoom rate multiplier (default 1; custom values warn once — a
   * sensitivity tuned to one mouse/OS zooms unnaturally on others).
   */
  wheelSensitivity?: number;
  /**
   * what a wheel does: 'zoom' (default), 'pan' (ctrl/meta — the pinch —
   * still zooms) or 'modifier-zoom' (only a ctrl/meta wheel zooms; a plain
   * wheel scrolls the page).
   */
  wheelBehavior?: WheelBehavior;
  /**
   * css px a mouse/pen press may move and still count as a tap (default 4).
   */
  desktopTapThreshold?: number;
  /**
   * css px a touch press may move and still count as a tap (default 8).
   */
  touchTapThreshold?: number;
  /**
   * unmoved-press duration before 'taphold' fires, in ms (default 500).
   */
  tapholdDuration?: number;
  /**
   * whether the canvas writes CSS cursors for the gesture affordances —
   * `grab`/`grabbing` around dragging, `pointer` over an element, `crosshair`
   * while boxing (default true).
   *
   * `false` means the interaction layer never touches `style.cursor`, for an
   * app that sets its own; an object overrides individual entries (`{ pan:
   * 'move' }`), where `''` means inherit.
   */
  pointerCursors?: boolean | Partial<CursorMap>;
  /** rendered dimensions used when headless */
  headlessWidth?: number;
  headlessHeight?: number;
  /** device pixel ratio override; defaults to the window's */
  pixelRatio?: number | 'auto';
  renderer?: RendererOptions;
}
/**
 * The options of the slim builds' factories — `cytoscape/headless` and
 * `cytoscape/headless-gpu`: {@link CytoscapeOptions} minus the fields only a
 * renderer or the pointer handler reads. A build with no renderer has nothing
 * to honour them with, so the type rejects them (TypeScript's excess-property
 * check) and, at run time, a `container` throws `this build has no renderer —
 * import 'cytoscape'`.
 */
type HeadlessOptions<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = Omit<CytoscapeOptions<NodeData, EdgeData>, 'container' | 'renderer' | 'pixelRatio' | 'pointerCursors' | 'wheelSensitivity' | 'wheelBehavior' | 'desktopTapThreshold' | 'touchTapThreshold' | 'tapholdDuration' | 'multiClickDebounceTime' | 'boxSelectionEnabled' | 'boxSelectionIncludesLabels' | 'boxSelectionMode' | 'userPanningEnabled' | 'userZoomingEnabled'>;
//#endregion
//#region src/label-wrap.d.mts
interface BrokenLine {
  text: string;
  width: number;
}
/** The font and wrapping inputs associated with a mounted label's laid lines. */
interface LabelLayoutSnapshot {
  key: string;
  scale: number;
  ascent: number;
  lines: BrokenLine[];
}
//#endregion
//#region src/store/table.d.mts
interface AllocResult {
  slot: number;
  /** true when the allocation grew the table's capacity */
  resized: boolean;
}
/**
 * Struct-of-arrays storage for one element group: typed-array columns with
 * ×2 growth, a free-list of reusable slots (stable slots, no compaction) and
 * per-slot generation counters so stale handles can be detected.
 */
declare class ColumnTable {
  /** Bumped whenever the column arrays are replaced (grow or compact) —
   * the precise validity key for callers that cache an array reference
   * (round 62.5's hot accessors).  Timing-safe where an epoch key is
   * not: the bump happens in the same call that swaps the arrays. */
  arraysVersion: number;
  /** which element group this table holds ('nodes' or 'edges') */
  group: GroupName;
  /** current capacity, in slots */
  cap: number;
  /** one past the highest slot ever allocated; the renderer draws this many instances */
  highWater: number;
  /** number of live slots */
  count: number;
  /** per-slot generation counters (model-only; never uploaded) */
  gen: Uint32Array;
  private specs;
  private arrays;
  private free;
  /**
   * @param group — the element group this table holds
   * @param specs — the column set, fixed for the table's lifetime: every
   *   column allocates up front and grows in lockstep, so slot `s`
   *   addresses the same element in all of them
   * @param initialCap — starting capacity in slots; pass a known final
   *   size to skip the doubling cascade of a large bulk load
   */
  constructor(group: GroupName, specs: ColumnSpec[], initialCap?: number);
  /** number of freed slots available for reuse */
  get freeCount(): number;
  /**
   * The backing typed array for a column, indexed by
   * `slot * spec.components`.  The array is *not* stable: growth and
   * compaction replace it, so re-fetch after any mutation rather than
   * holding the reference across calls.
   *
   * @param id — the column to fetch
   * @returns the live backing array (mutate in place to write)
   * @throws if the column does not belong to this group's table
   */
  column(id: ColumnId): ColumnArray;
  /** Allocate a slot, reusing a freed one when possible.  Newly allocated slots are zeroed. */
  alloc(): AllocResult;
  /**
   * Allocate `count` slots at once: freed slots first (zeroed, like
   * alloc()), then one contiguous fresh run at highWater — fresh slots
   * have never been written, so they skip the per-slot zeroing loop
   * entirely.  Returns the slots in allocation order; entries from
   * `contiguousFrom` on are the ascending fresh run.
   */
  allocBulk(count: number): {
    slots: Uint32Array;
    resized: boolean;
    contiguousFrom: number;
  };
  /** Free a slot for reuse; bumps its generation so outstanding refs go stale. */
  freeSlot(slot: number): void;
  /**
   * What adding `adding` slots would do to the table, without doing it
   * (round 138's device pre-flight): freed slots are reused first, then
   * a fresh run at the high water, and the capacity follows the ×2
   * growth `reserve` takes.
   *
   * @param adding — slots the add would allocate
   * @param freeing — slots a removal ahead of the add would free first
   *   (a `cy.patch()` removes before it adds)
   * @returns the high water and the capacity after the add
   */
  growthFor(adding: number, freeing?: number): {
    highWater: number;
    capacity: number;
  };
  /**
   * Grow capacity to at least `minCap` slots, staying on the ×2 growth
   * curve — one realloc up front instead of a doubling cascade during a
   * bulk add.  Returns whether the table grew (the caller marks resized).
   */
  reserve(minCap: number): boolean;
  /**
   * Slot-moving compaction (round 19.1): rebuild every column (and the
   * gen array) against a *monotone* remap — `remap[oldSlot]` is the new
   * slot for live elements (ascending: relative order is preserved by
   * construction, the stable-draw-order rule) or NO_SLOT for holes.
   * Capacity shrinks to the ×2 step covering the live count, `highWater`
   * drops to it, and the free-list clears (a dense prefix has no holes).
   *
   * Generations: an element whose slot is unchanged keeps its gen, so
   * refs to the stable prefix stay valid with zero repair.  Every other
   * position — moved-into, vacated, or tail — takes `oldGenAt(pos) + 1`,
   * which is strictly greater than any gen ever handed out at that
   * position: *all* stale refs fail plain validation and route to the
   * forwarding repair (19.3) instead of silently matching a mover.
   */
  compact(remap: Uint32Array, newCount: number): void;
  private grow;
}
//#endregion
//#region src/store/id-map.d.mts
interface IdEntry {
  group: GroupName;
  slot: number;
}
declare class IdMap {
  private blob;
  private blobLen;
  private table;
  private tombs;
  private scratch;
  private meta;
  private _size;
  private waste;
  /** stranded blob bytes from removed ids (the compaction meter) */
  get wasteBytes(): number;
  /** blob bytes in use, stranded bytes included */
  get blobBytes(): number;
  /** current blob capacity, in bytes */
  get blobCapacity(): number;
  /**
   * Whether any element — node or edge — holds this id.  Ids are unique
   * across both groups, so this is also the uniqueness check `set` makes.
   *
   * @param id — the id to look up
   */
  has(id: string): boolean;
  /**
   * Resolve an id to its packed `(slot << 1) | groupBit` code, or −1 —
   * the allocation-free twin of `get()` for the id-lookup hot path
   * (round 62.3: `getElementById` paid two throwaway objects per call,
   * the IdEntry here and the Ref above, and lost to v3's Map.get on
   * them alone).  Group bit 1 = edges.
   *
   * @param id — the id to look up
   * @returns the packed code, or −1 when no element holds the id
   */
  code(id: string): number;
  /**
   * `code()` for an id given as UTF-8 bytes (round 107): a packed
   * payload's ids — the wire format's id section — resolve against the
   * index without a string ever being decoded, which is what lets
   * `cy.patch( buffer )` key a 100k-element payload on the probe table
   * alone.
   *
   * @param bytes — the buffer holding the id's bytes
   * @param lo — the id's first byte
   * @param hi — one past its last byte
   * @returns the packed code (group bit 1 = edges), or −1 when no
   *   element holds the id
   */
  codeBytes(bytes: Uint8Array, lo: number, hi: number): number;
  /**
   * Resolve an id to its group and slot.  Allocates a fresh result
   * object per hit but decodes no strings — the probe compares UTF-8
   * bytes in the blob against the encoded query.
   *
   * @param id — the id to look up
   * @returns the entry, or undefined when no element holds the id
   */
  get(id: string): IdEntry | undefined;
  /**
   * The id string at a slot — the reverse direction, and the only place
   * a JS string is ever materialized.  Decoding is lazy and cached per
   * slot, so a bulk-loaded graph pays string cost only for the elements
   * something actually asks about.
   *
   * @param group — the element group
   * @param slot — the slot within that group
   * @returns the id, or undefined when the slot holds none
   */
  idAt(group: GroupName, slot: number): string | undefined;
  /** The stored id hash for a slot (0 when none) — stable across
   * sessions and machines for a given id string; the curve derivation
   * seeds hash-stable haystack angles from it (12c). */
  hashAt(group: GroupName, slot: number): number;
  /**
   * Bind an id to a (group, slot).  The id's bytes append to the blob;
   * nothing is written and no bytes are stranded when the id is already
   * taken, since the duplicate check runs before the append.
   *
   * @param id — the id to bind (unique across both groups)
   * @param group — the element group
   * @param slot — the slot within that group
   * @throws if another element already holds this id
   */
  set(id: string, group: GroupName, slot: number): void;
  /**
   * `set()` for an id given as UTF-8 bytes (round 107): `cy.patch()`
   * checks a packed payload's fresh ids for repeats in a scratch map of
   * its own, without decoding them.
   *
   * @param bytes — the buffer holding the id's bytes
   * @param lo — the id's first byte
   * @param hi — one past its last byte
   * @param group — the element group
   * @param slot — the slot within that group
   * @returns false, writing nothing, when the id is already bound
   */
  setBytes(bytes: Uint8Array, lo: number, hi: number, group: GroupName, slot: number): boolean;
  /**
   * Bulk registration for columnar ingest.  The packed form (the wire
   * format's id section) is one blob memcpy + per-id hash/probe — no JS
   * strings.  Holes (zero-length / undefined ids) get `newId()`.
   */
  setBulk(group: GroupName, slots: Uint32Array, ids: (string | undefined)[] | PackedIds | undefined, newId: () => string): void;
  /**
   * Unbind an id; a no-op when it is not registered.  The probe entry
   * becomes a tombstone and the id's blob bytes are stranded, so removal
   * itself is O(1) — but it may trigger the blob compaction (O(live
   * bytes)) once stranded bytes exceed half the blob.
   *
   * @param id — the id to unbind
   */
  remove(id: string): void;
  /** live ids across both groups (tombstones excluded) */
  get size(): number;
  /**
   * Slot-moving compaction (19.1): repoint one group's per-slot meta
   * through a monotone remap (`remap[old]` = new slot, or NO_SLOT) and
   * rebuild the probe table — its entries encode (group, slot) codes, so
   * every moved code changes.  Monotone means destinations sit at or
   * below their sources, so the ascending in-place walk never clobbers
   * an unconsumed entry (a lower slot's meta has already moved down, or
   * was a hole whose start offset is 0).  Blob offsets are untouched
   * (they key on bytes, not slots).
   */
  remapSlots(group: GroupName, remap: Uint32Array): void;
  /** Rebuild the probe table from the per-slot meta of both groups
   * (entry codes embed slots, so a slot remap invalidates them all). */
  private rehashFromMeta;
  /** Linear probe: EMPTY table code when absent (`at` = insertion point), else the entry code. */
  private probe;
  private findEntry;
  private place;
  /** Grow + rehash so live entries + tombstones stay under half the table. */
  private ensure;
  /** UTF-8 encode into the scratch buffer; returns the byte length. */
  private encodeScratch;
  private decode;
  /**
   * Reclaim stranded blob bytes: copy every live id's bytes into a fresh
   * right-sized blob and repoint the per-slot offsets.  The probe table,
   * hashes and name cache reference slots, not offsets, so they are
   * untouched.  O(live bytes); runs when stranded bytes exceed half the
   * blob, so the cost amortizes over the removals that stranded them.
   */
  private compactBlob;
  /** Append bytes to the blob (amortized-doubling growth); returns their offset. */
  private append;
}
//#endregion
//#region src/store/adjacency.d.mts
/** What adjacency queries return: iterate or index it, don't mutate it. */
type EdgeSlots = ArrayLike<number> & Iterable<number>;
declare class Adjacency {
  private csrOutOff;
  private csrOutLen;
  private csrOutE;
  private csrInnOff;
  private csrInnLen;
  private csrInnE;
  private csrN;
  private out;
  private inn;
  private overlayCount;
  private csrDead;
  /** stranded CSR entries — one per direction per removed CSR edge */
  get csrStranded(): number;
  /** overlay list entries — two per overlay edge */
  get overlayEntries(): number;
  /**
   * Register one edge.  Always lands in the overlay — CSR segments are
   * fixed-size, so an add can never grow one — which is why a graph
   * built edge-by-edge has no CSR at all until a `rebuild()`.  The
   * endpoints are passed in rather than read from the column so the
   * caller controls ordering against its own column writes.
   *
   * @param edgeSlot — the edge's slot
   * @param sourceSlot — the source node's slot
   * @param targetSlot — the target node's slot (equal to source for a loop)
   */
  addEdge(edgeSlot: number, sourceSlot: number, targetSlot: number): void;
  /**
   * Bulk registration from a columnar ingest: `endpoints` is the
   * interleaved edge.endpoints column, indexed by the slots in
   * `edgeSlots`.  On a fresh index this builds CSR in two counting
   * passes; otherwise the edges append to the overlay.
   */
  addBulk(edgeSlots: Uint32Array, endpoints: Uint32Array, nodeCap: number): void;
  /**
   * Rebuild CSR from the live edges (insertion order): folds the overlay
   * back into CSR and drops stranded entries.  O(edges); the owner
   * triggers it when the waste meters cross a threshold, so the cost
   * amortizes over the mutations that created the waste.
   */
  rebuild(edgeSlots: ArrayLike<number>, endpoints: Uint32Array, nodeCap: number): void;
  private buildCsr;
  /**
   * Unregister one edge from both directions.  O(degree): the CSR run is
   * compacted in place (order preserved) or the overlay list spliced.
   * The vacated CSR entry is stranded, not reusable — it only comes back
   * on `rebuild()`, which the owner triggers off the waste meters.
   *
   * Silently tolerates an edge that is not indexed, so a double removal
   * is harmless; the endpoints must be the ones it was added under.
   *
   * @param edgeSlot — the edge's slot
   * @param sourceSlot — the source node's slot at add time
   * @param targetSlot — the target node's slot at add time
   */
  removeEdge(edgeSlot: number, sourceSlot: number, targetSlot: number): void;
  /**
   * The node's outgoing edge slots, in incident order.  The result
   * aliases internal state — a CSR subarray view or the overlay array
   * itself — so it must be treated as read-only and re-fetched after any
   * mutation.  Only a node with both CSR *and* overlay edges allocates
   * (the concatenation); the common cases are allocation-free.
   *
   * @param nodeSlot — the node's slot
   */
  outEdges(nodeSlot: number): EdgeSlots;
  /**
   * The node's incoming edge slots, in incident order.  Same aliasing
   * and allocation rules as `outEdges`.
   *
   * @param nodeSlot — the node's slot
   */
  inEdges(nodeSlot: number): EdgeSlots;
  /**
   * Outgoing degree, counted from the CSR lengths and overlay sizes — no
   * list is materialized, so this is O(1) even where `outEdges` would
   * concatenate.  Loops count here and in `inDegree` both.
   *
   * @param nodeSlot — the node's slot
   */
  outDegree(nodeSlot: number): number;
  /**
   * Incoming degree; O(1), like `outDegree`.
   *
   * @param nodeSlot — the node's slot
   */
  inDegree(nodeSlot: number): number;
  /**
   * Append this node's incident edge slots (out then in) to `dst`,
   * skipping any slot already in `seen` and recording what it appends —
   * the allocation-free form of `outEdges`/`inEdges` for bulk traversal
   * consumers (round 62.6): the CSR rows are read in place, so no
   * subarray view is created per node.  Loops dedupe like any shared
   * slot.
   *
   * @param nodeSlot — the node's slot
   * @param seen — the caller's dedupe set, updated in place
   * @param dst — the output array, appended in incident order
   */
  appendIncident(nodeSlot: number, seen: Set<number>, dst: number[]): void;
  /** All incident edge slots (loop edges appear once). */
  connectedEdges(nodeSlot: number): number[];
  /**
   * Drop every incidence recorded *at* this node, for node removal.  It
   * clears only this node's own entries: the mirrored entry each edge
   * holds at its far endpoint is not touched, so the caller must have
   * removed the incident edges first (v3's cascade rule) or the far
   * lists will list edges that no longer exist.
   *
   * @param nodeSlot — the node's slot
   */
  clearNode(nodeSlot: number): void;
  private csrLen;
  private edgesFor;
  /** Compact `edgeSlot` out of the node's CSR run, preserving order; false when not there. */
  private removeFromCsr;
}
//#endregion
//#region src/store/data-store.d.mts
declare class DataStore {
  private cols;
  /** Bumped on every value write, clear or bulk ingest (round 62.4) —
   * the validity key for whole-object data() caches.  Dict compaction
   * and slot remaps deliberately do not bump: neither changes any
   * element's values. */
  epoch: number;
  /** Fires when a column promotes to mixed (a GPU-mirrored key must demote to CPU eval). */
  onPromote: ((group: GroupName, key: string) => void) | null;
  /** Fires after a dict compaction remapped a column's indices (see the header note). */
  onDictRemap: ((group: GroupName, key: string) => void) | null;
  /**
   * One element's value for one data key.  Absence and a stored
   * `undefined` are indistinguishable by design (v3's `data()` reads the
   * same way), and an unknown key or an out-of-range slot reads
   * undefined rather than throwing — the columns are sparse and grow
   * only where written.  For a loop over many slots use `reader`, which
   * hoists the column lookup and the kind switch out of the loop.
   *
   * @param group — the element group
   * @param slot — the slot within that group
   * @param key — the data key
   */
  get(group: GroupName, slot: number, key: string): unknown;
  /**
   * The column's kind for one key, or undefined when no such column has
   * ever been written.  A column starts in the kind of its first value
   * and promotes to mixed on conflict (see the module header) — callers
   * that require a numeric column (the layout mapping spellings, round
   * 85.3) read this to fail loudly instead of defaulting a typo'd key.
   *
   * @param group — the element group
   * @param key — the data key
   * @returns the kind, or undefined for a never-written column
   */
  kind(group: GroupName, key: string): 'number' | 'string' | 'mixed' | undefined;
  /**
   * A per-slot value reader for one key, with the column resolution
   * hoisted out of the loop — for columnar scans over data conditions.
   */
  reader(group: GroupName, key: string): (slot: number) => unknown;
  /** All present values at a slot, as a fresh object. */
  object(group: GroupName, slot: number): Record<string, unknown>;
  /**
   * Every data key a group has ever held, in first-write order.  Keys
   * are never dropped — clearing the last value leaves an empty column
   * standing — so this is the union over the group's history, not the
   * keys any particular element carries.
   *
   * @param group — the element group
   */
  keys(group: GroupName): string[];
  /**
   * Index-aligned wire/columnar export: `out[key][i]` is slot `slots[i]`'s
   * value.  Numbers export as Float64Array with NaN holes, strings as a
   * dictionary column, mixed as a plain array — the shapes `ingestColumn`
   * and the wire already accept.  Undefined when there are no columns.
   */
  exportColumns(group: GroupName, slots: ArrayLike<number>): Record<string, DataColumn> | undefined;
  /**
   * Write one element's value for one data key.  The column adopts the
   * kind of its first value and promotes to `mixed` — irreversibly, and
   * firing `onPromote` — the first time a value does not fit, so a
   * single stray write demotes a GPU-mirrored key to CPU evaluation for
   * the rest of the session.  Writing `undefined` clears instead, which
   * can drop a dict entry's last reference and trigger a compaction.
   *
   * @param group — the element group
   * @param slot — the slot within that group
   * @param key — the data key
   * @param value — the value; `undefined` clears
   */
  set(group: GroupName, slot: number, key: string, value: unknown): void;
  /**
   * Bulk column ingest for `slots[i] = column[i]`.  Classifies the column
   * (all-number → numeric, all-string → dictionary, else mixed) unless it
   * is already a dictionary column, which is adopted index-for-index.
   */
  ingestColumn(group: GroupName, slots: Uint32Array, key: string, column: ArrayLike<unknown> | DictColumn): void;
  /**
   * Slot compaction (19.2): move every column's per-slot payload through
   * the monotone remap **in place** — bound mapper evaluators close over
   * these buffers by reference (the dict-remap precedent), so the arrays
   * must keep their identity.  Dictionary refcounts are untouched: the
   * values are the same, only their slots moved.
   */
  remapSlots(group: GroupName, remap: Uint32Array): void;
  /** Clear every data value at a slot (element removal). */
  clearSlot(group: GroupName, slot: number): void;
  /** The column in wire-facing shape, for serialization. */
  column(group: GroupName, key: string): {
    kind: 'number';
    values: Float64Array;
    present: Uint8Array;
  } | {
    kind: 'string';
    indices: Uint32Array;
    dict: string[];
    epoch: number;
  } | {
    kind: 'mixed';
    values: unknown[];
  } | undefined;
  private emptyColFor;
  private fits;
  private promote;
  private write;
  private writeString;
  private clearValue;
  private maybeCompactDict;
}
//#endregion
//#region src/store/dirty.d.mts
/**
 * One reader's cursor over a {@link DirtyTracker} (round 106): its
 * pending state (what peers drained on its behalf) and its invalidation
 * callbacks.  The tracker's own `take()`/`hasDirty()`/`onInvalidate()`
 * are the primary cursor's; `registerCursor()` makes the others.
 */
declare class DirtyCursor {
  private readonly tracker;
  readonly primary: boolean;
  /**
   * @param tracker — the tracker this cursor reads
   * @param primary — whether this is the tracker's own (renderer) cursor,
   *   which never sees `dataWritten` and is never disposed
   */
  constructor(tracker: DirtyTracker, primary: boolean);
  /**
   * This cursor's delta, cleared: its pending state plus the live state,
   * which is folded into every other cursor's pending on the way.
   *
   * @param nodeHighWater — the node table's current high water mark
   * @param edgeHighWater — the edge table's current high water mark
   * @returns the spans, resize flags and high water marks
   */
  take(nodeHighWater: number, edgeHighWater: number): StoreDelta;
  /** Whether this cursor has anything to take. */
  hasDirty(): boolean;
  /**
   * Subscribe to this cursor's invalidation (see the tracker's).
   *
   * @param cb — run on the microtask after a burst this cursor must see
   * @returns an unsubscribe function
   */
  onInvalidate(cb: () => void): () => void;
  /** Unregister (idempotent): pending state and callbacks are dropped. */
  dispose(): void;
}
/**
 * Tracks one coalesced `[min, end)` dirty span per column per frame, plus a
 * per-group `resized` flag (capacity growth ⇒ the renderer reallocates the
 * group's buffers and re-uploads in full).  `take()` returns-and-clears.
 * Invalidation callbacks fire at most once per microtask so a burst of
 * mutations schedules a single frame.
 *
 * Since round 106 the tracker has **consumer cursors**: `take()`,
 * `hasDirty()` and `onInvalidate()` are the primary cursor's (the
 * renderer's frame), and `registerCursor()` adds readers that cannot
 * starve it or each other.  The mutation half (`mark` / `markResized` /
 * `touch`) is unchanged — it writes one live state — and the fan-out
 * happens at drain time (drain-and-republish): the first cursor to take
 * drains the live state and folds it into every other cursor's pending
 * buffer.  With no extra cursor registered, `take()` is the one-consumer
 * code it always was.
 */
declare class DirtyTracker {
  private spans;
  private resized;
  private scheduled;
  private touched;
  /** an unwatched data write since the last drain (round 106) */
  private dataWritten;
  private annotationsWritten;
  private readonly primary;
  /** the registered cursors beyond the primary */
  private extras;
  /** Starts clean: no spans, neither group resized, no subscribers. */
  constructor();
  /**
   * Mark non-column model state dirty (e.g. the label sidecar, which is
   * consumed separately from the span delta) so a frame gets scheduled and
   * `hasDirty()` reports work until the next `take()`.
   */
  /** Mark the authored sidecar dirty for every consumer. */
  markAnnotations(): void;
  /** Schedule a frame for non-column model state. */
  touch(): void;
  /**
   * Mark `[start, end)` of a column dirty.  Marks coalesce into the one
   * span per column: a scattered write pattern widens the span rather
   * than accumulating entries, so the renderer re-uploads a contiguous
   * range (cheap) instead of tracking every touched slot (expensive) —
   * over-uploading unchanged slots inside the hull is the accepted cost.
   *
   * @param column — the column to dirty
   * @param start — first slot touched
   * @param end — one past the last slot touched; defaults to one slot
   */
  mark(column: ColumnId, start: number, end?: number): void;
  /**
   * Flag that a group's tables grew.  Capacity growth invalidates the
   * renderer's buffers wholesale, so the flag outranks the spans: the
   * consumer reallocates and re-uploads `[0, highWater)` regardless of
   * what any span says.
   *
   * @param group — the group whose capacity changed
   */
  markResized(group: GroupName): void;
  /**
   * Record an element data write that marks no column (round 106) — for
   * the registered cursors only, as `StoreDelta.dataWritten`; the primary
   * never sees it.  A no-op, scheduling nothing, while no cursor beyond
   * the primary is registered, so a data write costs what it did.
   */
  markData(): void;
  /** Whether anything is pending for the primary cursor — spans, a resize, or a bare touch(). */
  hasDirty(): boolean;
  /**
   * The primary cursor's take: return the accumulated delta and reset to
   * clean, all at once.  A second call before the next mutation yields an
   * empty delta.  Draining is what makes the accumulated spans safe to
   * widen: nothing outlives a frame.  Any other reader registers its own
   * cursor instead ({@link registerCursor}).
   *
   * @param nodeHighWater — the node table's current high water mark
   * @param edgeHighWater — the edge table's current high water mark
   * @returns the spans, resize flags and high water marks for this frame
   */
  take(nodeHighWater: number, edgeHighWater: number): StoreDelta;
  /**
   * Subscribe to the primary cursor's invalidation.  Callbacks fire on a
   * microtask, once per burst of mutations, and are skipped entirely
   * when the state was already drained synchronously — so a caller that
   * mutates and then renders in the same task never schedules a
   * redundant frame.
   *
   * @param cb — run when the tracker goes from clean to dirty
   * @returns an unsubscribe function (safe to call from within `cb`;
   *   the callback list is snapshotted before dispatch)
   */
  onInvalidate(cb: () => void): () => void;
  /**
   * Register another reader (round 106).  It starts with a full sync —
   * both groups `resized`, `touched` and `dataWritten` — since it saw
   * none of the history, and its first wake is scheduled now.
   *
   * @returns the new cursor; `dispose()` it when done
   */
  registerCursor(): DirtyCursor;
  /** How many cursors beyond the primary are registered. */
  cursorCount(): number;
  /** Dispose every registered cursor (the owner is going away). */
  releaseAll(): void;
  private schedule;
}
//#endregion
//#region src/store/curve-index.d.mts
/**
 * The styled manual-endpoint record (12c): `source/target-endpoint` +
 * `source/target-distance-from-node`, parsed to the endpoint-block
 * float layout (see curve-geometry.mts).  Null means all-default (the
 * common case — no block is emitted and derivation is unchanged).
 */
interface EndpointSpec {
  srcMode: number;
  srcA: number;
  srcB: number;
  srcPct: number;
  srcDist: number;
  tgtMode: number;
  tgtA: number;
  tgtB: number;
  tgtPct: number;
  tgtDist: number;
}
/**
 * The 12b styled record (only stored for blob-family styles; readback
 * falls back to these defaults — v3's — when absent).  Lists are stored
 * as parsed (copies owned by the style layer, treated read-only here).
 */
interface CurveStyleExtras {
  /** control-point-distances (null = unset; v3 has no default) */
  ctrlDists: number[] | null;
  /** control-point-weights (default [0.5]) */
  ctrlWeights: number[];
  segDists: number[];
  segWeights: number[];
  segRadii: number[];
  /** radius-type per point: 1 = arc-radius, 0 = influence-radius */
  radiusTypes: number[];
  /** EDGE_DIST_* */
  edgeDistances: number;
  taxiDir: number;
  /** percent turns store the fraction (v3's pfValue); px turns the px */
  taxiTurn: number;
  taxiTurnPercent: boolean;
  /** `taxi-turn: auto` (round 124): the turn comes from the track pass,
   * delivered through the params header's n lane */
  taxiTurnAuto: boolean;
  taxiTurnMinDist: number;
  taxiRadius: number;
  /** `taxi-track`: TRACK_SOURCE | TRACK_TARGET | TRACK_FAMILY (124) */
  taxiTrack: number;
  /** `taxi-track-spacing`: px between neighbouring tracks (124) */
  taxiTrackSpacing: number;
}
/** What the index needs from the store (kept narrow for testability). */
interface CurveHost {
  /** the edge.endpoints column (source, target node slots interleaved) */
  endpoints(): Uint32Array;
  /** live edge slots in insertion order (for the lazy pair-index build) */
  aliveEdgeSlots(): number[];
  /** write the derived params (column write + FLAG_CURVED + dirty span) */
  writeParams(slot: number, p0: number, p1: number, p2: number, kind: number): void;
  /** write a blob-backed record + its header (12b families; endptPct
   * is the 12c pct-endpoint magnitude in node-half units, 0 when none) */
  writeBlobParams(slot: number, kind: number, values: ArrayLike<number>, n: number, dev: number, box: boolean, endptPct: number): void;
  /** the edge's stable id hash (haystack angle seeding, 12c) */
  idHash(slot: number): number;
  /** schedule a frame / mark non-column dirt (DirtyTracker.touch) */
  schedule(): void;
  /** display-tier shown state (round 22.3): hidden edges leave their
   * bundles and loop staggers; `visibility: 'hidden'` edges do NOT
   * (paint-only — ranks stay stable), so this reads FLAG_VISIBLE */
  edgeShown(slot: number): boolean;
  /** compound relation (round 14.10): the two nodes are in an
   * ancestor/descendant relation, or a === b names a parent — such
   * edges route around the outside regardless of curve style */
  relation(a: number, b: number): boolean;
  /** the node's outer half-width (the compound-loop stretch input) */
  outerHalfW(slot: number): number;
}
declare class CurveIndex {
  private host;
  private style;
  private step;
  private weight;
  private loopDir;
  private loopSweep;
  /** the 12b family record per slot (null for straight/bezier styles) */
  private extra;
  /** the slots whose taxi turn is `auto` (round 124): the track pass's
   * membership, kept exact so a sweep never scans the whole table and
   * costs nothing when the set is empty */
  private taxiAuto;
  /** 12c styled records: haystack-radius and the manual-endpoint spec */
  private hayRadius;
  private endpt;
  /** unordered endpoint pair → member edge slots (non-loop edges only);
   * null until some edge styles bezier */
  private pairs;
  /** node slot → its loop edge slots (always maintained; loops are rare) */
  private loops;
  private pending;
  /** non-loop blob-family edges awaiting per-edge derivation */
  private pendingSlots;
  /** inside a bulk load: per-pair marks are suppressed, and `endBulk`
   * marks the union they would have accumulated (round 67) */
  private bulk;
  private warnedCap;
  private warnedEndptDist;
  /**
   * @param host — the store's narrow callback surface; the index reads
   *   and writes columns only through it, so the store keeps sole
   *   ownership of dirty tracking and the index stays testable against
   *   a stub.  The pair map starts null — a graph where nothing styles
   *   `bezier` (and has no compound relation) never builds one.
   */
  constructor(host: CurveHost);
  /**
   * Enter a bulk load: stop accumulating per-pair marks.
   *
   * Every edge's style apply marks its pair, because in isolation any
   * one of them may change a bundle.  Over a whole load that is one
   * `Set` insert per edge — 464,657 of them on this repo's largest
   * fixture, measured at ~110 ms — deriving nothing that one pass over
   * the finished index would not: at the end of a load *every* pair is
   * new, so the union of the marks is the whole map.
   *
   * `endBulk` marks that union, so the flush's result is unchanged.
   * Per-*slot* marks (the 12b blob families) are untouched: those are
   * per-edge by nature and there is no union to take.
   *
   * Nothing may read a derived curve param inside the window — a flush
   * during it derives only what has been marked, which is deliberately
   * less than the load implies.  The bulk add path holds the window
   * across the store adds and the style pass, and nothing between them
   * reads geometry.
   */
  beginBulk(): void;
  /**
   * Leave a bulk load and mark what it implies: every pair the map
   * holds (it is only built at all once something styles bezier or a
   * compound relation appears) and every loop list.
   *
   * **A window over a subset** (round 103, a later chunk of `cy.load()`
   * into a populated graph) passes the edges it added, and marks only
   * their pairs — the union of the marks their own adds and style
   * applies would have made.  With no pair map a non-loop mark derives
   * nothing (`derivePair` answers at once), so none is made: that is
   * the whole saving, one float-keyed `Set` insert per edge on a
   * straight-edged graph (~100 ms over ndex-x-large's 465k edges).
   *
   * @param edgeSlots — the window's own edges, for a subset window; omit
   *   for a whole-graph load
   */
  endBulk(edgeSlots?: ArrayLike<number>): void;
  /**
   * Store an edge's styled curve record (the StyleEngine's write path).
   * A changed record marks the edge's pair for re-derivation; a bezier
   * record lazily builds the pair index on first use.
   */
  setStyle(slot: number, style: number, stepSize: number, weight: number, loopDirection: number, loopSweep: number, extras?: CurveStyleExtras | null, haystackRadius?: number, endpoints_?: EndpointSpec | null): void;
  /** The styled record (stored truth for the style getters).  `extras`
   * is null unless the style is a 12b family. */
  styleAt(slot: number): {
    style: number;
    stepSize: number;
    weight: number;
    loopDirection: number;
    loopSweep: number;
    extras: CurveStyleExtras | null;
    haystackRadius: number;
    endpoints: EndpointSpec | null;
  };
  /** The slots whose taxi turn is `auto` (round 124) — read-only. */
  taxiAutoSlots(): ReadonlySet<number>;
  /**
   * Register a new edge in the structural indexes.  A loop joins its
   * node's loop list and re-staggers immediately; a non-loop edge joins
   * its pair only if the pair map exists, and does *not* mark the pair
   * pending — a straight member changes no bundle, and a bezier one is
   * marked by its own style apply.  A compound relation (14.10) is the
   * exception: it routes around the outside under every style, so it
   * forces the pair map to exist and marks the pair.
   *
   * @param slot — the new edge's slot
   * @param source — the source node's slot
   * @param target — the target node's slot
   */
  onAddEdge(slot: number, source: number, target: number): void;
  /**
   * A display-tier shown/hidden flip (round 22.3): the edge's bundle
   * membership (or loop stagger) changes, so its pair re-derives —
   * v3's display semantics, where siblings re-fan around a hidden
   * member.  Visibility flips never come here, so `visibility: hidden`
   * keeps every rank stable by construction.
   */
  onEdgeShownChanged(slot: number): void;
  /**
   * A hierarchy change moved the relation of this pair (round 14.10):
   * mark it for re-derivation, building the pair map first if the pair
   * is now compound-related — the compound derivation reads bundle
   * indices, so it can not run without one.  Takes node slots, not an
   * edge slot: a single ancestry change can flip every edge between the
   * two nodes at once.
   *
   * @param a — one endpoint node's slot
   * @param b — the other endpoint node's slot (a === b names a loop)
   */
  invalidateRelation(a: number, b: number): void;
  /**
   * Unregister an edge: drop it from its loop list or pair, re-derive
   * the remaining members (a departing bezier member re-fans the
   * bundle), and reset both the styled record and the derived params so
   * a recycled slot reads benign defaults — the straight write also
   * frees any blob record the edge held.  Must be called with the
   * edge's *current* endpoints, before the store frees the slot.
   *
   * @param slot — the departing edge's slot
   * @param source — the source node's slot
   * @param target — the target node's slot
   */
  onRemoveEdge(slot: number, source: number, target: number): void;
  /**
   * Re-point an edge at new endpoints.  Unlike remove + add, the styled
   * record survives — only membership moves — so the edge keeps its
   * curve style across a `move()`.  Both the old and the new pair
   * re-derive, and an edge leaving a loop is reset to straight first,
   * since its new pair may need no derivation at all and would
   * otherwise leave the stale loop params standing.
   *
   * @param slot — the edge's slot
   * @param oldSource — the source node's slot before the move
   * @param oldTarget — the target node's slot before the move
   * @param source — the source node's slot after the move
   * @param target — the target node's slot after the move
   */
  onMoveEdge(slot: number, oldSource: number, oldTarget: number, source: number, target: number): void;
  /**
   * Whether any pair or per-edge record is awaiting derivation.  True
   * means the edge.curveParams column does not yet agree with the
   * styled records — callers that need exact params (the delta, bounds,
   * the accessors) `flush()` first.
   */
  hasPending(): boolean;
  /** Re-derive the params of every pending pair and per-edge record
   * (lazy; see module doc). */
  flush(): void;
  /**
   * The compound-loop derivation (14.10): v3's findCompoundLoopPoints
   * params — the loop distance (unbundled styles take
   * control-point-distances[0], j = 0, v3's rule) and the bundle index.
   * p2 carries a conservative derivation-time excursion bound for the
   * cull slack (the geometry itself evaluates from live inputs): the
   * control offset x the current max stretch x 2 — stretch grows only
   * logarithmically with node size, so the margin outlasts any
   * realistic auto-bounds growth, and relation changes re-derive.
   * Freshness under size changes (round 25's containment argument):
   * auto-bounds derive parents from children's *outer* halves, so an
   * ancestor's outerHalfW always dominates its descendants' — the max
   * stretch below is always the ancestor end's, and it can only move
   * when the ancestor's own box moves, which materializeParentGeom
   * invalidates.  No per-size-write invalidation is needed.
   */
  private writeCompoundDerived;
  /**
   * Slot compaction (19.2).  The per-edge styled records permute through
   * `edgeRemap` (null when only nodes compacted); the pair/loop maps —
   * keyed on *node* slots — rebuild from the live endpoints either way.
   * The remap is monotone, so bundle rank, loop stagger and the σ
   * orientation all read identically through the new slots: derived
   * params in the curveParams column (already moved with the table) stay
   * valid with **no re-derivation**.  Call after the endpoints column is
   * rewritten, with derivations flushed.
   */
  remapSlots(edgeRemap: Uint32Array | null): void;
  private markPair;
  /** Build the pair map from the live edges (first bezier record). */
  private buildPairIndex;
  private derivePair;
  private deriveLoops;
  /**
   * Per-edge derivation for the 12b blob families.  Records are
   * position-independent (the frame is applied at eval time), so only
   * style changes re-derive — never drags or layouts.  Interior counts
   * cap at the strip subdivision's limits (a recorded deviation from
   * v3's unbounded lists); weights clamp to [-1, 2] so the box cull
   * bound stays sound, and any weight outside [0, 1] marks the edge
   * box-bounded (FLAG_CURVED_BOX via the host).
   */
  private deriveEdge;
  /**
   * v3's edge-distances: 'endpoints' rule (12c): the mode only holds
   * when *both* ends are manual (point or angle forms); otherwise warn
   * once — v3's message — and fall back to 'intersection'.
   */
  private resolveEdgeDistances;
  /** Straight-styled derivation: plain straight params, or — with a
   * manual-endpoint spec — the CURVE_MULTI n = 0 chord record. */
  private writeStraightDerived;
  /** Bundled-bezier derivation: fixed-column params, or — with a
   * manual-endpoint spec — the promoted CURVE_MULTI n = 1 record (the
   * control formula is identical, so the curve is unchanged). */
  private writeBezierDerived;
  /**
   * Blob write with the 12c endpoint prefix: when the slot has a
   * manual-endpoint spec, the record is prefixed by the 10-float block
   * and the kind carries CURVE_HAS_ENDPT; px point offsets fold into
   * the header deviation, and pct offsets past the node half mark the
   * edge box-bounded and feed the store's monotone pct slack.  `taxi`
   * drops the endpoint *modes* (v3 forces outside-to-node for taxi)
   * while keeping the distances.
   */
  private writeBlob;
  private capCount;
  private clampWeight;
  private ensure;
}
//#endregion
//#region src/store/hierarchy.d.mts
/** One side's padding override (85.4): px, or a pfValue fraction when
 * `unit` is '%', resolved against the children bb per the record's
 * `relativeTo` — the same convention as the uniform `padding`. */
interface SidePadding {
  value: number;
  unit: 'px' | '%';
}
/**
 * Per-parent compound style inputs (CPU-only; written by the StyleEngine
 * via GraphStore.setCompoundStyle).  `padding` is px, or a fraction when
 * `paddingUnit` is '%' (v3's pfValue convention) resolved against the
 * children bb per `relativeTo`.  The four v3 min-size bias props are
 * dropped by decided design (round 14): the min clamp splits overflow
 * evenly about the children center — exactly v3's default-bias behavior.
 * The per-side paddings (85.4 — the hook that decision logged) default
 * to the uniform `padding` when unset; a set side replaces it on that
 * side only, growing the box asymmetrically about the untouched
 * centered clamp.
 */
interface CompoundStyle {
  padding: number;
  paddingUnit: 'px' | '%';
  relativeTo: 'width' | 'height' | 'average' | 'min' | 'max';
  minWidth: number;
  minHeight: number;
  sizingWrtLabels: 'include' | 'exclude';
  paddingLeft?: SidePadding;
  paddingRight?: SidePadding;
  paddingTop?: SidePadding;
  paddingBottom?: SidePadding;
}
//#endregion
//#region src/curve-geometry/bezier.d.mts
/**
 * Per-end arrow shortenings for one edge, in model px (round 56).
 *
 * v3 keeps *two* shortened points per end and they are not the same
 * point: the drawn line stops `gap` behind the node boundary, while the
 * arrow tip sits `spacing` behind it.  Both are supplied by the caller
 * rather than derived here, because the arrow shape and scale live in
 * columns this module deliberately does not read — the same reason the
 * node halves arrive as numbers.
 *
 * The WGSL twins take the same two quantities out of `edge.width`'s
 * lane 1 and compute them with generated copies of `arrowGap` /
 * `arrowSpacing`, so the two sides agree by construction.
 */
interface ArrowTrim {
  /** where the drawn line stops, behind the source/target boundary */
  srcGap: number;
  tgtGap: number;
  /** where the arrow tip sits, behind the source/target boundary */
  srcSpacing: number;
  tgtSpacing: number;
}
/** One edge's evaluated curve: endpoints on the node boundaries, the
 * control point(s), and the label-anchor midpoint. */
interface CurveEval {
  kind: number;
  /** start point (source-boundary) */
  sx: number;
  sy: number;
  /** end point (target-boundary) */
  ex: number;
  ey: number;
  /** control point (bezier), or the loop's first control */
  c1x: number;
  c1y: number;
  /** the loop's second control (loop only) */
  c2x: number;
  c2y: number;
  /** curve midpoint: bezier Q(0.5); loop: the control midpoint */
  mx: number;
  my: number;
  /** the *arrow* points (round 56) — `spacing` behind each boundary,
   * where `sx/sy` and `ex/ey` are `gap` behind it.  v3 keeps both
   * (`rs.arrowStartX/Y` against `rs.startX/Y`) and the public endpoint
   * accessors report these, not the line ends. */
  asx: number;
  asy: number;
  aex: number;
  aey: number;
}
//#endregion
//#region src/curve-geometry/route.d.mts
/**
 * One evaluated route: the two boundary endpoints plus the interior
 * points (multibezier: the control points; segments/taxi: the segment
 * points), stored as q[0] = start, q[1..n] = interior, q[n+1] = end.
 * Round variants carry a radius + arc-mode per interior point.
 */
interface CurveRoute {
  kind: number;
  /** interior point count */
  n: number;
  qx: Float64Array;
  qy: Float64Array;
  round: boolean;
  radius: Float64Array;
  arcMode: Uint8Array;
  /** the *arrow* points (round 56): `spacing` behind each resolved
   * endpoint, where `q[0]`/`q[n+1]` are `gap` behind it. */
  asx: number;
  asy: number;
  aex: number;
  aey: number;
  /** round 93: the bend-weighted subdivision map — the piece count and
   * the cumulative piece end indices (`segEnd[p]` = the first
   * subdivision index after piece p) at the `allocSegs` the map was
   * built for.  `allocSegs` 0 means not built: `evalRoute` invalidates
   * it (the evaluators share scratch instances) and `routeQuadPiece`
   * rebuilds on first read. */
  pieces: number;
  allocSegs: number;
  segEnd: Uint8Array;
}
//#endregion
//#region src/store/graph-store/consumers.d.mts
/** A registered store consumer (see `DeltaConsumer` in the contract). */
declare class StoreConsumer implements DeltaConsumer {
  private readonly gs;
  private readonly cursor;
  private disposed;
  /**
   * @param gs — the store read
   * @param cursor — the tracker cursor carrying the column half
   */
  constructor(gs: GraphStore, cursor: DirtyCursor);
  /**
   * This consumer's delta, cleared: derivations flushed first, then the
   * column spans and the blob ranges, each folded for the peers.
   *
   * @returns the delta; an empty one once disposed
   */
  take(): StoreDelta;
  /**
   * This consumer's watched-key data-write spans, cleared (the renderer's
   * `takeMapperSpans()` channel, per consumer).
   *
   * @returns the spans; empty once disposed
   */
  takeMapperSpans(): MapperSpan[];
  /** Whether this consumer has anything to take. */
  hasDirty(): boolean;
  /**
   * Subscribe to this consumer's invalidation.
   *
   * @param cb — run on the microtask after a burst this consumer must see
   * @returns an unsubscribe function
   */
  onInvalidate(cb: () => void): () => void;
  /** Unregister (idempotent); the other consumers are unaffected. */
  dispose(): void;
}
//#endregion
//#region src/store/graph-store.d.mts
interface BgLen {
  v: number;
  pct: boolean;
}
/** A background-width/-height value: mode 0 auto, 1 px, 2 percent. */
interface BgSize {
  mode: number;
  v: number;
}
/** One styled background image, as the style engine hands it over. */
interface NodeImageSpec {
  url: string;
  sdf: boolean;
  crossOrigin: string;
  fit: number;
  repeat: number;
  clip: number;
  containment: number;
  smoothing: boolean;
  opacity: number;
  posX: BgLen;
  posY: BgLen;
  offX: BgLen;
  offY: BgLen;
  w: BgSize;
  h: BgSize;
  tint: [number, number, number, number];
}
/** A stored image record decoded back out of the pool (readback). */
interface NodeImageRecord extends Omit<NodeImageSpec, 'url' | 'crossOrigin'> {
  entryId: number;
  url: string;
}
interface AddElementOpts {
  selected?: boolean;
  selectable?: boolean;
  visible?: boolean;
  grabbable?: boolean;
  locked?: boolean;
  /** defaults true for edges, false for nodes (as in v3) */
  pannable?: boolean;
}
/** A coalesced [start, end) span of data writes to one watched (group, key). */
interface MapperSpan {
  group: GroupName;
  key: string;
  start: number;
  end: number;
}
/** One group's slot-moving compaction result (round 19.1). */
interface GroupCompaction {
  /** old slot → new slot; NO_SLOT where the old slot was a hole */
  remap: Uint32Array;
  /** live elements whose slot actually changed */
  moved: number;
  oldHighWater: number;
}
/**
 * The CPU-canonical columnar model: NodeTable + EdgeTable + IdMap +
 * Adjacency, with per-column dirty spans for the renderer.  Synchronous API
 * reads always hit these typed-array columns; the store works headless (no
 * GPU, Node-testable).  The store itself never emits events — the core does.
 */
declare class GraphStore implements ModelView {
  /** the node table: one typed-array column per `node.*` column id */
  readonly nodes: ColumnTable;
  /** the edge table: one typed-array column per `edge.*` column id */
  readonly edges: ColumnTable;
  /** id <-> (group, slot) index; owns id uniqueness across both groups */
  readonly ids: IdMap;
  /** the incident-edge index (CSR + overlay); rebuilt on waste */
  readonly adj: Adjacency;
  /** the sidecar `data()` store (typed columns + dictionaries) */
  readonly data: DataStore;
  /** per-column dirty spans, drained by takeDelta() once per frame */
  readonly dirty: DirtyTracker;
  /** styled curve records + the lazy derivation of edge.curveParams */
  readonly curves: CurveIndex;
  /** Authored/resolved node dimensions, before inherited miniature scaling. */
  baseSize: Map<number, [number, number]>;
  /** Authored arrow widths; their stored columns follow internal edges. */
  baseArrowWidths: Map<number, [number, number]>;
  /** fires on the compounds 0 <-> >0 transitions (the core re-configures
   * paint eval: the opacity fold demotes the GPU mapper, round 14.4) */
  onCompoundsToggled: (() => void) | null;
  /** fires when a node flips leaf <-> parent (the core restyles the slot
   * against the right sheet group, round 14.6) */
  onParentFlip: ((slot: number) => void) | null;
  /** fires when a node's parent changes (structural case conditions on
   * the moved node re-evaluate, round 14.7) */
  onReparented: ((slot: number) => void) | null;
  /** the unique-image registry (round 15.1); style writes acquire/release */
  readonly images: ImageRegistry;
  /** global label font-family (one font per glyph atlas); style-owned */
  labelFont: string;
  /** global label font-style ('normal' / 'italic'); style-owned (13 D1) */
  labelFontStyle: string;
  /** global label font-weight ('normal', 'bold', a number); style-owned */
  labelFontWeight: string;
  /**
   * Told when a styled state bit flips on live slots — the core wires
   * this to the StyleEngine's state refresh (round 57.1; the round-61
   * partition-record diff since).  Null until then, and consulted
   * before any per-slot bookkeeping, so a store with no style attached
   * does the flag write and nothing else.
   */
  onStateChange: ((group: GroupName, key: string, slots: readonly number[]) => void) | null;
  /**
   * Monotonic counter of structural changes — every element added or
   * removed, and every slot compaction (round 34.2; a plain field since
   * round 62.5b, because the getter call showed on the memo-hit reads
   * that consult it).  Treat as read-only outside the store.
   */
  structureEpoch: number;
  /**
   * Monotonic counter of reparentings (round 106): bumped by every
   * `setParent` that changed a node's parent — the one structural change
   * `structureEpoch` does not count.  A following clone's trigger reads
   * it.  Treat as read-only outside the store.
   */
  hierarchyEpoch: number;
  /** Advances for collapsed-state and applied-factor changes; selection and
   * other node-flag writes do not move it. Follow uses this to sync a
   * scale-one collapse without treating view-state changes as graph edits. */
  miniatureEpoch: number;
  /**
   * Monotonic counter of position writes (round 106): bumped by every
   * explicit write to the position column — `setPosition(s)` and the
   * offsets — and never by a compound parent's derived bounds, so a
   * restyle that resizes children does not read as a move.  A following
   * clone's trigger reads it.  Treat as read-only outside the store.
   */
  positionEpoch: number;
  /** Told when structureEpoch moves (round 62.5b) — the core nulls its
   * whole-graph collection cache here, so the memo-hit read needs no
   * epoch compare at all. */
  onStructureChange: (() => void) | null;
  /**
   * Build an empty store: both tables at zero capacity, empty id /
   * adjacency / data / hierarchy / curve indexes, and the sub-index
   * callbacks wired.  Those callbacks are the whole point of the
   * constructor — the blob pools' relocation hooks rewrite their
   * owning header columns, the dict-remap hook re-uploads a watched
   * data column, the CurveIndex reads endpoints/flags/hierarchy back
   * out of the store, and the HierarchyIndex writes derived parent
   * geometry back into the columns.  Takes no arguments: the store is
   * headless and grows on demand.
   */
  constructor();
  /**
   * The ColumnTable for a group — the group-generic dispatch every
   * other method routes through, so callers never branch on 'nodes' /
   * 'edges' themselves.
   *
   * @param group — 'nodes' or 'edges'
   * @returns the live table (not a copy; its columns are reallocated on
   * growth, so never cache the arrays across a mutation)
   */
  table(group: GroupName): ColumnTable;
  /**
   * The group's allocated slot capacity — the length the renderer sizes
   * its GPU buffers to.  Always >= highWater(); grows by doubling and
   * shrinks only in a compaction.
   */
  capacity(group: GroupName): number;
  /**
   * One past the highest slot ever allocated in the group — the only
   * range the renderer must upload or scan.  Holes below it are
   * tombstones (flags 0, no FLAG_ALIVE), which collapse to degenerate
   * quads rather than being skipped.
   */
  highWater(group: GroupName): number;
  /**
   * The live typed array backing a column, addressed by column id (the
   * group is looked up from the contract's spec).  The array is the
   * store's own storage — writing through it bypasses the dirty
   * tracker, so readers must not mutate it.
   */
  column(id: ColumnId): ColumnArray;
  /** The node position column through the hot cache (round 62.4/5). */
  nodePositions(): Float32Array;
  /** The edge endpoints column through the hot cache (round 62.4/5). */
  edgeEndpoints(): Uint32Array;
  /** Whether any column write or touch() is pending a frame. */
  hasDirty(): boolean;
  /**
   * Drain the frame's pending writes: flushes the lazy derivations
   * first (so parent auto-bounds and curve params land as ordinary
   * column spans inside this delta), then takes the column spans and
   * each blob pool's dirty range.  Destructive — this is the *primary*
   * consumer's cursor (the renderer's frame); any other reader registers
   * its own with {@link registerConsumer} (round 106).
   *
   * @returns the delta, with the four blob ranges attached only when
   * that pool actually changed
   */
  takeDelta(): StoreDelta;
  /**
   * Register a second reader of the dirty stream (round 106) — a
   * following clone's trigger, a devtools observer.  Drain-and-republish:
   * whichever consumer takes first folds the drained spans, blob ranges
   * and mapper spans into every other consumer's pending state, so no
   * reader starves another and the mutation paths are unchanged.  The
   * consumer starts with a full sync.
   *
   * @returns the consumer; `dispose()` it when done
   */
  registerConsumer(): StoreConsumer;
  /** Dispose every registered consumer (the owning core is being destroyed). */
  disposeConsumers(): void;
  /** The 12b curve param pool's backing array (the renderer's upload
   * source); reallocated on growth, so re-read it every frame. */
  curveBlob(): Float32Array;
  /** Floats in use in the curve pool — the upload length (data() may be
   * longer: the pool over-allocates). */
  curveBlobLength(): number;
  /** The C3 custom-polygon unit-point pool's backing array. */
  polyBlob(): Float32Array;
  /** Floats in use in the polygon pool — the upload length. */
  polyBlobLength(): number;
  /**
   * Store a node's custom polygon points (round 13 C3): flat unit
   * [x, y, ...] pairs, or null to clear.  Returns the packed record
   * ref (offset | pointCount << 24) for borderGeom[0].
   */
  setPolygonPoints(slot: number, points: number[] | null): number;
  /** The 15.2 background-image record pool's backing array. */
  imageBlob(): Float32Array;
  /** Floats in use in the image pool — the upload length. */
  imageBlobLength(): number;
  /** The round-23 chart record pool's backing array. */
  chartBlob(): Float32Array;
  /** Floats in use in the chart pool — the upload length. */
  chartBlobLength(): number;
  /** Live charted nodes (round 23) — the renderer's pass-skip gate. */
  chartCount(): number;
  /** Live nodes carrying background images (15.3) — the renderer's
   * pass-skip gate, so an imageless graph pays nothing. */
  imageCount(): number;
  /**
   * Store a node's background-image records (round 15.2), or null to
   * clear.  Acquires the new urls' registry entries *before* releasing
   * the old ones, so a shared url surviving a restyle never transits
   * refcount 0.  Encoding per image (IMG_STRIDE floats): [entryId,
   * modeFlags (fit | repeat<<2 | clip<<4 | containment<<5 |
   * smoothing<<6 | sdf<<7), opacity, posX, posY, offX, offY, w, h,
   * unitFlags (posXPct | posYPct<<1 | offXPct<<2 | offYPct<<3 |
   * wMode<<4 | hMode<<6), tintRG (r + g×256), tintBA (b + a×256),
   * inherited size factor (round 148; preserves base image units while
   * the drawn rectangle follows the miniature node size)].
   * Draw-only paint: no geoEpoch bump, no bb/pick involvement.
   *
   * @param slot — the node slot
   * @param specs — the styled images in paint order, or null/empty to
   * clear (clearing an already-imageless node is a no-op fast path)
   */
  setNodeImages(slot: number, specs: NodeImageSpec[] | null): void;
  /**
   * Write (or clear) a node's chart record (round 80.1). The mixed
   * u32/f32 word layout is defined in contract.mts. Colors are passed
   * alpha-folded (chart-opacity, the B1 pattern); pie and stripe values
   * are stored as cumulative stops for the shader's binary search.
   */
  setChart(slot: number, rec: {
    kind: number;
    size: number;
    hole: number;
    startAngle: number;
    direction: number;
    opacity: number;
    values: (number | null)[];
    colors: [number, number, number, number][];
    barDomain?: [number, number] | null;
  } | null): void;
  /** A node's decoded chart record, or null when chartless (round 80.1). */
  chartAt(slot: number): {
    kind: number;
    size: number;
    hole: number;
    startAngle: number;
    direction: number;
    opacity: number;
    values: (number | null)[];
    colors: [number, number, number, number][];
    barDomain: [number, number] | null;
  } | null;
  /** A node's decoded background-image records, or null when imageless. */
  nodeImagesAt(slot: number): NodeImageRecord[] | null;
  /** A node's custom polygon points (unit pairs), or null. */
  polygonPointsAt(slot: number): Float64Array | null;
  /**
   * Subscribe to "the model changed, a frame is needed".  Fires on the
   * clean -> dirty transition only (not per write), so it is safe to
   * hook a requestAnimationFrame schedule to it.
   *
   * @param cb — called when the store goes dirty
   * @returns an unsubscribe function
   */
  onInvalidate(cb: () => void): () => void;
  /**
   * Register the data keys whose writes feed GPU-evaluated mappers.
   * Replaces the group's whole set (the StyleEngine re-derives it per
   * sheet).  Writes to unwatched keys cost one Set lookup and nothing
   * else.
   */
  watchDataKeys(group: GroupName, keys: Iterable<string>): void;
  /**
   * Register the reserved state keys (`'::selected'`, `'::active'`, …)
   * the current sheet's `case` conditions read.  Flag writes outside
   * this set skip the change notification entirely, which is what makes
   * an unstyled state cost one mask test per flip.
   *
   * Separate from `watchDataKeys` because the two sets answer different
   * questions: that one is "which data writes feed the GPU eval kernel"
   * and excludes conditionals on principle, while a state condition is
   * always a conditional and may sit on any property.
   *
   * @param group — the element group the keys belong to
   * @param keys — the reserved keys; replaces the previous set
   */
  watchStateKeys(group: GroupName, keys: Iterable<string>): void;
  /** Data write through the mapper-span choke point (the collection's data setter). */
  setData(group: GroupName, slot: number, key: string, value: unknown): void;
  /**
   * Coalesce a watched-key write span.  Schedules a frame via touch() —
   * deliberately not a column span, so paint-only data writes leave the
   * pick-tile cache valid.
   */
  markDataWrite(group: GroupName, key: string, start: number, end: number): void;
  /** Pending watched-key write spans, returned and cleared. */
  takeMapperSpans(): MapperSpan[];
  /**
   * Mint a ref for a slot: the (group, slot, gen) triple collections
   * hold instead of element objects.  The generation stamp is what
   * makes a recycled slot detectable — see isCurrent().  Cheap (one
   * object); no validity check, so minting a ref for a dead slot yields
   * a ref that immediately reads as stale.
   */
  ref(group: GroupName, slot: number): Ref;
  /**
   * Whether a ref still points at the live element it was created for.
   * Since round 19.3 a stale ref whose element merely *moved* in a slot
   * compaction is repaired **in place** through the forwarding chain
   * (fixing every holder of that ref object) and reads as current;
   * a removed element's ref stays dead — repair never resurrects.
   */
  isCurrent(ref: Ref): boolean;
  /** Bumped once per slot-moving compaction; collections use it to
   * invalidate cached packed-key membership sets (19.3). */
  get compactEpoch(): number;
  /**
   * Resolve an element id to a fresh ref (backs cy.getElementById).
   * Ids are unique across both groups, so no group argument is needed.
   *
   * @returns undefined when no live element carries the id
   */
  lookup(id: string): Ref | undefined;
  /**
   * The allocation-free twin of `lookup()` (round 62.3): the id's packed
   * `(slot << 1) | groupBit` code, or −1.  For callers that only need to
   * reach the interned handle — `getElementById` — the two objects
   * `lookup()` allocates per call are pure cost.
   *
   * @param id — the element id
   * @returns the packed code (group bit 1 = edges), or −1 when absent
   */
  lookupCode(id: string): number;
  /**
   * The id occupying a slot, or undefined when the slot is a hole.
   * The reverse of lookup(); ids are stored out of line, so this is the
   * only string the columnar hot paths ever touch.
   */
  idAt(group: GroupName, slot: number): string | undefined;
  /**
   * Preallocate ahead of a bulk add: grows each table at most once for the
   * incoming element counts (net of reusable free slots), so the adds
   * themselves never hit the doubling cascade.
   */
  reserve(nodeCount: number, edgeCount: number): void;
  /**
   * Add one node at a model position, reusing a free slot when there is
   * one.  Only position and flags are written — every style column keeps
   * its zero default until the StyleEngine writes it.
   *
   * @param id — must be unused across both groups
   * @param opts — initial state bits; unset ones take v3's defaults
   * (visible, selectable, grabbable, unselected, unlocked, not pannable)
   * @returns the allocated slot
   * @throws when the id already exists
   */
  addNode(id: string, x: number, y: number, opts?: AddElementOpts): number;
  /**
   * Add one edge between two existing nodes, given by *id* (the def
   * path; the columnar path takes payload indices instead).  Registers
   * the edge with the adjacency index and the CurveIndex — the latter
   * makes it a member of its endpoint pair's bundle, so its siblings
   * re-fan lazily.
   *
   * @param opts — as addNode, except `pannable` defaults true (v3)
   * @returns the allocated slot
   * @throws when the id already exists, or either endpoint id is not a
   * live node
   */
  addEdge(id: string, sourceId: string, targetId: string, opts?: AddElementOpts): number;
  /**
   * Columnar bulk node add: typed-array columns write straight into the
   * store (one memcpy for the contiguous fresh run), with no per-element
   * def objects.  Returns the allocated slots, index-aligned with the
   * payload arrays.  On error the graph may be partially mutated (as with
   * a mid-list throw in the def path).  A parent index past the payload's
   * nodes is a node reference (round 103), read from `refSlots` — the
   * live slot each ref resolved to, −1 where the graph holds no such
   * node (warned and orphaned, as the def path does).
   */
  addNodesColumnar(cols: ColumnarNodes, newId: () => string, refSlots?: Int32Array): Uint32Array;
  /**
   * Columnar bulk edge add: endpoints are indices into `nodeSlots` (the
   * same payload's nodes, then — round 103 — the slots its node
   * references resolved to) — no id lookups per edge.
   */
  addEdgesColumnar(cols: ColumnarEdges, nodeSlots: Uint32Array, newId: () => string): Uint32Array;
  /**
   * Remove one edge: unlinks it from the adjacency index and its curve
   * bundle (siblings re-fan), then tombstones the slot for reuse.  The
   * slot's generation bumps, so every outstanding ref to it goes stale
   * — and stays stale, since ref repair never resurrects a removal.
   */
  removeEdge(slot: number): void;
  /** Re-point an existing edge at new endpoint node slots (updates adjacency in place). */
  moveEdge(slot: number, source: number, target: number): void;
  /** The node must have no incident edges or children left; the caller cascades removal of them first. */
  removeNode(slot: number): void;
  /**
   * Bring every lazily-derived structure up to date: stale parent
   * auto-bounds first (materialized into node.size/node.position), then
   * pending curve derivations — curve geometry reads the sizes and
   * positions the hierarchy flush writes.  Cheap when nothing is
   * pending; called from takeDelta, the bb/refsInBox scans, and the
   * geometry accessors.
   */
  flushDerived(): void;
  /**
   * Open a bulk-load window on the derived indexes (round 67): the curve
   * index stops accumulating one pair mark per edge and takes their
   * union at `endBulkLoad`, which on a whole-graph load is the whole
   * pair map.  Must be paired in a `finally` — see `CurveIndex.beginBulk`
   * for what may not happen inside the window.
   */
  beginBulkLoad(): void;
  /**
   * Close a bulk-load window and mark the derivations it implies.
   *
   * @param edgeSlots — for a window over a subset (round 103: a later
   *   chunk of `cy.load()`), the edges it added; omit for a whole load
   */
  endBulkLoad(edgeSlots?: ArrayLike<number>): void;
  /**
   * Copy every style-owned edge column from the run's first slot across
   * the rest of it (round 67.2), and mark each column's span once.
   *
   * The run must be contiguous and ascending — the caller checks, and a
   * bulk load's slots are exactly that.  Filling proceeds by doubling
   * (`copyWithin` over an ever-larger prefix), so a 464,657-slot run is
   * ~19 MB of `memmove` rather than 464,657 × 17 setter calls: measured
   * 0.1 ns per element against 26 ns for one `setScalar`, whose cost is
   * mostly the two string-keyed lookups behind `column( id )`.
   *
   * Safety rests entirely on {@link EDGE_PER_ELEMENT_COLUMNS} being the
   * complete list of edge columns a shared styled record does *not*
   * determine; a spec pins the two lists against `COLUMN_SPECS`.
   *
   * @param start — the run's first slot, which is also the template
   * @param count — how many slots the run covers, template included
   */
  replicateEdgeStyle(start: number, count: number): void;
  /** Mark a node's ancestor chain (and its own derived bounds when it is
   * a parent) stale; flushed lazily by flushDerived(). */
  markNodeGeo(slot: number): void;
  /** Store a parent's compound style inputs (padding / min size); the
   * StyleEngine's write path in 14.6, and testable directly. */
  setCompoundStyle(slot: number, style: Partial<CompoundStyle>): void;
  /** Partial compound-style update over the current record — the
   * padding tween's write (round 25.4; see HierarchyIndex). */
  updateCompoundStyle(slot: number, style: Partial<CompoundStyle>): void;
  /** The parent's resolved px padding (0 for leaves); flush first.
   * Always the uniform prop's value, per-side overrides or not (85.4). */
  paddingOf(slot: number): number;
  /** The parent's per-axis padding sums [left+right, top+bottom]
   * (85.4) — what core-size readbacks subtract; flush first. */
  paddingSumsOf(slot: number): [number, number];
  /** The declared compound style record (the style readbacks' truth). */
  compoundStyleOf(slot: number): CompoundStyle;
  /** Resolved dimensions from style, before inherited miniature scaling. */
  baseSizeOf(slot: number): [number, number];
  /** Product of collapsed ancestors' applied scales. */
  sizeFactorOf(slot: number): number;
  /** Product of collapsed ancestors shared by both endpoints of an edge. */
  edgeSizeFactorOf(edgeSlot: number): number;
  /** Size factor used by a node or edge label stream. */
  labelFactorOf(slot: number, group: LabelStream): number;
  /** Authored node border width before inherited miniature scaling. */
  baseBorderWidthOf(slot: number): number;
  /** Authored edge width before shared-ancestor scaling. */
  baseEdgeWidthOf(slot: number): number;
  /** Authored arrow stroke widths before shared-ancestor scaling. */
  baseArrowWidthsOf(slot: number): [number, number];
  /** Current applied scale for a collapsed parent, else one. */
  appliedCollapseScaleOf(slot: number): number;
  /** Scale unlocked descendant positions around a parent centre. */
  rescaleDescendants(slot: number, ratio: number, lockAll?: boolean): number[];
  /** Store and read back the parent style's configured scale. */
  setCollapseScaleStyle(slot: number, value: number): void;
  /** Read the parent's configured miniature target scale. */
  collapseScaleOf(slot: number): number;
  /** Whether this node carries collapsed compound state. */
  isCollapsed(slot: number): boolean;
  /** Whether this node has a collapsed strict ancestor. */
  insideCollapsed(slot: number): boolean;
  /** Set the parent's collapsed state and its applied scale. */
  setCollapsed(slot: number, collapsed: boolean, scale?: number): void;
  /**
   * Link a node under a parent node slot (-1 to orphan).  Cycle-safe:
   * a link that would make the node its own ancestor warns and no-ops
   * (v3's dropped-ref rule).  Maintains FLAG_PARENT/FLAG_CHILD, depths
   * and the parent draw permutation.
   */
  setParent(slot: number, parentSlot: number): void;
  /**
   * show()/hide() (round 14.4): FLAG_SELF_HIDDEN records the element's
   * own state; the effective FLAG_VISIBLE recomputes over affected node
   * subtrees (pruned — an unchanged effective bit means an unchanged
   * subtree).  Hidden children leave their ancestors' auto-bounds.
   * Returns the refs-array indices whose own state changed.
   */
  setVisibility(refs: readonly Ref[], visible: boolean, changedIdx?: number[] | null): number;
  /**
   * The `visibility` style prop (round 22): paint-only invisibility.
   * Sets the element's own FLAG_SELF_INVISIBLE and re-derives FLAG_DRAWN
   * (over the subtree for nodes — descendants of an invisible parent are
   * invisible, v3's rule).  Deliberately touches nothing else: space
   * consumers (bb, auto-bounds) and the curve bundles read FLAG_VISIBLE,
   * so an invisible element keeps its space and its bundle rank.
   */
  setInvisibility(group: GroupName, slot: number, invisible: boolean): void;
  /** Whether the element renders (round 22): the derived FLAG_DRAWN, with
   * edges additionally folding their endpoints (v3's visible() rule). */
  isDrawn(ref: Ref): boolean;
  /** The node's declared (pre-fold) opacity — what style('opacity') reads. */
  baseOpacityOf(slot: number): number;
  /** The node's parent slot, or -1 for orphans. */
  parentOf(slot: number): number;
  /** The node's child slots in link order (read-only; empty for leaves). */
  childrenOf(slot: number): readonly number[];
  /** Nesting depth (0 = top-level). */
  depthOf(slot: number): number;
  /** True when `ancestor` is on `slot`'s parent chain (not reflexive). */
  isAncestorOf(ancestor: number, slot: number): boolean;
  /** Count of live parent nodes. */
  parentCount(): number;
  /** Whether any compound parent exists (backs cy.hasCompoundNodes()). */
  hasCompounds(): boolean;
  /** The parent draw permutation: live parents sorted (depth asc, slot asc). */
  parentOrder(): Uint32Array;
  /** A node's model x.  Raw column read: a parent's derived position may
   * be stale, so call flushDerived() first when that matters. */
  getX(slot: number): number;
  /** A node's model y (raw column read; see getX on staleness). */
  getY(slot: number): number;
  /**
   * Move one node.  Under compounds this carries v3's beforePositionSet
   * semantics: moving a parent translates its whole subtree by the
   * delta (so the parent's own auto-derived position then equals the
   * written one exactly), and moving a child marks its ancestor chain's
   * bounds stale.  Bumps the geometry epoch, invalidating the exact
   * curve-bb memo.
   */
  setPosition(slot: number, x: number, y: number): void;
  /** Bulk position write (e.g. from a layout): one coalesced dirty span.
   * With compounds, each slot takes the sequential setPosition semantics
   * (a parent's write shifts its subtree first — v3's per-element order). */
  setPositions(slots: number[], xy: number[] | Float32Array): void;
  /**
   * Bulk constant/axis position write over node slots: sets x and/or y
   * (null leaves that axis unchanged) with one coalesced dirty span.
   */
  setPositionsConst(slots: ArrayLike<number>, x: number | null, y: number | null): void;
  /** Bulk position offset over node slots: one coalesced dirty span.
   * With compounds, v3's shift dedupe applies: a slot whose ancestor is
   * also in the set is skipped (the ancestor's subtree shift moves it). */
  shiftPositions(slots: ArrayLike<number>, dx: number, dy: number): void;
  /** The whole flags word for a slot (see the FLAG_* bits in
   * contract.mts); 0 for a tombstoned slot. */
  flags(group: GroupName, slot: number): number;
  private hotNodeV;
  private hotEdgeV;
  private hotNFlags;
  private hotNPos;
  private hotEFlags;
  private hotEEnds;
  /** The node flags column through the hot cache (round 62.5). */
  hotNodeFlags(): Uint32Array;
  /** The edge flags column through the hot cache (round 62.5). */
  hotEdgeFlags(): Uint32Array;
  /** Whether every bit of `bit` is set — the single-bit tests read as
   * a predicate, not a mask compare. */
  hasFlag(group: GroupName, slot: number, bit: number): boolean;
  /**
   * Set or clear flag bits on one slot, marking the flags column dirty
   * only when the word actually changes.  Raw: derived bits (VISIBLE,
   * DRAWN, PARENT, CHILD, CURVED) have owners that recompute them —
   * write those through setVisibility / setInvisibility / setParent /
   * the curve writers rather than here.
   */
  setFlag(group: GroupName, slot: number, bit: number, on: boolean): void;
  /**
   * Bulk flag write over a refs array (a collection's _refs): sets or
   * clears `bit` on every live ref, with the flags/gen columns hoisted out
   * of the loop and one coalesced dirty span per touched group.  Refs
   * lacking `requireBit` (when non-zero) are skipped, as are refs already
   * in the target state.  When `changedIdx` is given, the refs-array index
   * of each changed ref is appended (for per-element restyle/emit).
   * Returns the changed count.
   */
  flagRefs(refs: readonly Ref[], bit: number, on: boolean, requireBit?: number, changedIdx?: number[] | null): number;
  /**
   * Write a single-component numeric column (the StyleEngine's scalar
   * channel).  No-ops when the value is unchanged, so an idempotent
   * restyle costs no upload.  Two columns carry a cascade: `node.opacity`
   * under compounds is a *base* (the column stores the ancestor-folded
   * product, and a parent's write refolds its subtree — round 14.4), and
   * `node.borderWidth` refreshes the derived outerHalf column, feeds the
   * monotone cull slack, and marks the ancestors' auto-bounds stale.
   * Bumps the geometry epoch: scalar channels can move geometry.
   */
  setScalar(id: ColumnId, slot: number, value: number): void;
  /**
   * Write a two-component numeric column (sizes, positions-like pairs).
   * No-ops on an unchanged pair.  `node.size` runs the size cascade:
   * the monotone node-half meter, the parent style-size stash (a parent's
   * column is owned by auto-bounds, so the declared size lives in the
   * stash — tracked before the no-op check so it can never go stale),
   * the derived outerHalf write, the label re-anchor (25.1) and the
   * ancestors' auto-bounds staleness.
   */
  setPair(id: ColumnId, slot: number, a: number, b: number): void;
  /**
   * Write one component of a multi-lane column (round 25): the tween
   * executor's entry for lane writes.  `node.size` routes through
   * `setPair`, which runs the size cascade (outerHalf, label re-anchor,
   * compound auto-bounds staleness); other float columns write the lane
   * raw with a dirty mark.
   */
  setLane(id: ColumnId, slot: number, lane: number, value: number): void;
  /**
   * Write the packed arrow-shapes word, mirroring it bit-for-bit into
   * lane 1 of `edge.width` (round 56).
   *
   * The mirror exists because all four edge vertex stages already bind
   * `edge.width` and none has a spare storage-buffer slot, so this is how
   * the shape word — and with it v3's per-shape `gap` and `spacing` —
   * reaches the vertex stage that has to shorten the line.
   *
   * The copy goes through a `Uint32Array` view of the column's own
   * buffer rather than a bitcast via a JS number: an `arrow-scale` of
   * 7.94 or more sets bits 30..24, and with a mid-target shape ≥ 4
   * setting bit 23 the word *is* an f32 NaN pattern, whose payload a
   * round trip through a JS double would not preserve.
   *
   * @param slot — the edge slot
   * @param word — the packed word (see `edge.arrowShapes` in the contract)
   */
  setArrowShapes(slot: number, word: number): void;
  /** Live ghost-enabled nodes (13 A1) — the renderer's pass-skip gate;
   * the bb scan also uses it to skip the ghost term. */
  ghostCount(): number;
  /**
   * Write a node's ghost record [offsetX, offsetY, ghostOpacity,
   * enabled] (the StyleEngine's write path).  Offsets are geometry —
   * they grow the bb scans — so writes bump the geometry epoch.
   */
  setGhost(slot: number, offX: number, offY: number, opacity: number, enabled: boolean): void;
  /** Nodes with a visible overlay (13 A2) — the pass-skip gate. */
  overlayCount(): number;
  /** Nodes with a visible underlay (13 A2) — the pass-skip gate. */
  underlayCount(): number;
  /**
   * Write a node's overlay or underlay record (the StyleEngine's write
   * path): [rgba (opacity folded), padding×256, shape, radius×256 |
   * 0xffffffff = auto].  Padding is geometry (it grows the bb scans),
   * so writes bump the geometry epoch.
   */
  setNodeLayer(id: typeof COL.NODE_OVERLAY | typeof COL.NODE_UNDERLAY, slot: number, rgba: number, padding: number, shape: number, radius: number): void;
  /** Edges with a visible overlay (13 A2) — the pass-skip gate. */
  edgeOverlayCount(): number;
  /** Edges with a visible underlay (13 A2) — the pass-skip gate. */
  edgeUnderlayCount(): number;
  /** Edges with a visible line casing — the pass-skip gate. */
  casingCount(): number;
  /**
   * Write an edge's overlay or underlay record (round 13 A2):
   * [rgba (opacity folded), strokeWidth×256] — the stroke width is the
   * edge width + 2 × padding, derived at style-write time.
   */
  setEdgeLayer(id: typeof COL.EDGE_OVERLAY | typeof COL.EDGE_UNDERLAY | typeof COL.EDGE_CASING, slot: number, rgba: number, strokeWidth: number): void;
  /** Edges with any visible mid arrow (13 C1) — the renderer skips the
   * mid-arrow draws entirely at 0. */
  midArrowCount(): number;
  /** setColor wrapper for the mid-arrow columns that keeps the count. */
  setMidArrow(id: typeof COL.EDGE_MID_SOURCE_ARROW | typeof COL.EDGE_MID_TARGET_ARROW, slot: number, r: number, g: number, b: number, a: number, otherId: typeof COL.EDGE_MID_SOURCE_ARROW | typeof COL.EDGE_MID_TARGET_ARROW): void;
  /** monotone (round 13 B7): the largest arrow-scale any edge styles —
   * the arrow quads size for it and the FS renders the exact scale */
  private arrowScaleMaxV;
  /** The largest arrow-scale any edge has styled (13 B7): the arrow
   * quads size for it and the FS renders the exact per-edge scale.
   * Monotone — never shrinks, which only costs quad area. */
  arrowScaleMax(): number;
  /** Raise the monotone arrow-scale maximum (the style layer's report;
   * arrow scale is not a store column). */
  noteArrowScale(scale: number): void;
  private arrowWidthMaxV;
  /**
   * The largest hollow-arrow stroke width any edge has styled, model px
   * (round 56).
   *
   * A hollow head strokes its *outline*, so the ink reaches half a stroke
   * width **outside** the polygon — furthest out at the back corners,
   * where two edges meet at an acute angle.  The arrow vertex stage has
   * no spare storage binding for `edge.arrowWidths`, so the quad grows by
   * this frame-level maximum instead, exactly as it already does for
   * `arrowScaleMax`.  Monotone, and it only costs quad area.
   */
  arrowWidthMax(): number;
  /**
   * The emphasis composite (round 102): the core `dim-opacity` while an
   * emphasis is set, -1 while none is.  The frame uniform reads it — a
   * value ≥ 0 draws the scene in two tiers (the rest composited at this
   * opacity, then the `FLAG_EMPHASIZED` elements above it) — so it is
   * one of the scalars a worker renderer receives with every batch.
   */
  emphasisDim(): number;
  /**
   * The core `label-declutter` mode (round 104): LABEL_DECLUTTER_NONE
   * or LABEL_DECLUTTER_CULL.  A frame scalar, like `emphasisDim()`, so
   * a worker renderer receives it with every batch.
   */
  labelDeclutter(): number;
  /** Raise the monotone hollow-stroke maximum (the style layer's
   * report, after 'match-line' and percent forms are resolved). */
  noteArrowWidth(width: number): void;
  /** The largest outward outline extent any node has styled (13 B5) —
   * the ghost cull grows its tests by this.  Monotone: never shrinks on
   * a restyle, which costs cull efficiency, never correctness. */
  outlineSlack(): number;
  /**
   * Write a node's border/corner/outline record (rounds 13 B2/B5):
   * cornerRadius model px (-1 = auto), borderPosition id, the outline
   * rgba (opacity pre-folded), outline width/offset (model px,
   * u16 fixed-point), and — round 38 — the border/outline stroke-style
   * enums, packed into bits 8..11 of the position word (see the
   * contract's stroke style constants).  Corner radius and outline
   * extents are geometry (pick + bb read them), so writes bump the
   * geometry epoch.
   */
  setBorderGeom(slot: number, cornerRadius: number, borderPos: number, outlineRgba: number, outlineWidth: number, outlineOffset: number, shapeId?: number, polyRef?: number, borderStyle?: number, outlineStyle?: number): void;
  /** Elements with a gradient fill (13 C2) — the pass-skip gate. */
  gradientCount(): number;
  /**
   * Write a gradient record (round 13 C2): kind 0 clears; stops are
   * [rgba, pos-fraction] pairs, capped at 5 by the style layer.
   */
  setGradient(id: typeof COL.NODE_GRADIENT | typeof COL.EDGE_GRADIENT, slot: number, kind: number, dir: number, stops: {
    rgba: number;
    pos: number;
  }[]): void;
  /** Four-component f32 write (dash patterns etc.). */
  setVec4(id: ColumnId, slot: number, a: number, b: number, c: number, d: number): void;
  /** RGBA bytes on [0, 255]. */
  setColor(id: ColumnId, slot: number, r: number, g: number, b: number, a: number): void;
  /**
   * Store an edge's styled curve record (the StyleEngine's write path);
   * the derived edge.curveParams re-derive lazily via the CurveIndex.
   * `extras` carries the 12b family lists/params (null for
   * straight/bezier styles).
   */
  setCurveStyle(slot: number, style: number, stepSize: number, weight: number, loopDirection: number, loopSweep: number, extras?: CurveStyleExtras | null, haystackRadius?: number, endpoints?: EndpointSpec | null): void;
  /** The styled curve record — the stored truth the style getters read. */
  curveStyleAt(slot: number): ReturnType<CurveIndex['styleAt']>;
  /**
   * The derived curve params [p0, p1, p2, kind] for one edge, with any
   * pending derivation flushed first (the accessors' read path).
   */
  curveParamsAt(slot: number): [number, number, number, number];
  /**
   * v3's two per-end shortenings for one edge, resolved from the arrow
   * and width columns (round 56).
   *
   * This is the CPU side of what `edge.width` lane 1 carries to the
   * vertex stages: the same packed word, the same `arrowGap` /
   * `arrowSpacing`, so the drawn line and every accessor agree by
   * construction rather than by two hand-kept copies of v3's table.
   *
   * Haystack is the one exception, and it is v3's: haystack edges draw
   * no heads at all and route through a different path, so they take no
   * shortening.
   *
   * @param slot — the edge slot
   * @returns a shared scratch — consume it before the next call
   */
  arrowTrimAt(slot: number, draw?: boolean): ArrowTrim;
  /**
   * Evaluate one curved edge's geometry from the live columns (null for
   * straight edges).  The returned object is a shared scratch unless
   * `out` is given — consume it before the next call.  This is the CPU
   * twin of the curve vertex shader: same params, same boundary math,
   * same frame (see curve-geometry.mts).
   */
  curveEvalAt(slot: number, out?: CurveEval, draw?: boolean): CurveEval | null;
  /**
   * Evaluate a blob-backed curved edge's route from the live columns
   * (null for straight/bezier/loop edges — those use curveEvalAt).
   * The returned object is a shared scratch unless `out` is given.
   * The CPU twin of the 12b route vertex shader: same blob record,
   * same outerHalf frame, same routing (see curve-geometry.mts).
   */
  curveRouteAt(slot: number, out?: CurveRoute, draw?: boolean): CurveRoute | null;
  /**
   * The same route evaluation at *hypothetical* endpoint centres —
   * `Collection.boundingBoxAt`'s taxi term (round 54).  Everything but
   * the two positions (blob record, outer halves, shapes, trim) reads
   * the live columns; the caller supplies where the nodes would be.
   *
   * @param slot — the edge slot
   * @param sx — hypothetical source centre x
   * @param sy — hypothetical source centre y
   * @param tx — hypothetical target centre x
   * @param ty — hypothetical target centre y
   * @param out — optional route to fill (the shared scratch otherwise)
   * @returns the route, or null for a non-blob-backed edge
   */
  curveRouteAtPositions(slot: number, sx: number, sy: number, tx: number, ty: number, out?: CurveRoute): CurveRoute | null;
  /**
   * The same curve evaluation as `curveEvalAt`, at *hypothetical*
   * endpoint centres (round 92) — `curveBBAtPositions`' eval-kind half,
   * the CurveEval twin of `curveRouteAtPositions`.  Everything but the
   * two positions (params, outer halves, shapes, trim) reads the live
   * columns; the caller supplies where the nodes would be.
   *
   * @param slot — the edge slot
   * @param sx — hypothetical source centre x
   * @param sy — hypothetical source centre y
   * @param tx — hypothetical target centre x
   * @param ty — hypothetical target centre y
   * @param out — optional eval to fill (the shared scratch otherwise)
   * @returns the eval, or null for a blob-backed or straight edge
   */
  curveEvalAtPositions(slot: number, sx: number, sy: number, tx: number, ty: number, out?: CurveEval): CurveEval | null;
  /**
   * The haystack endpoint pair of an edge (12c; null unless the edge's
   * derived kind is CURVE_HAYSTACK): the hash-stable offset points
   * inside each node body, computed from the params column + live
   * positions/outer halves — the CPU twin of the straight edge
   * shader's haystack branch.
   */
  haystackPointsAt(slot: number): {
    sx: number;
    sy: number;
    tx: number;
    ty: number;
  } | null;
  /**
   * Where a **straight** edge meets a node's boundary, along the chord
   * between the two node centres (round 55).
   *
   * This is the CPU twin of the straight arrow shader's tip placement
   * (`tip = tipC - dir * boundaryOffset(...)`), so the accessor built on
   * it reports the point the renderer actually draws to.
   *
   * It exists because v4 previously answered the node *centre* here —
   * `Collection._endpointPoint` fell through to the raw positions for
   * every straight edge — which is off by a whole node radius from v3
   * and from what is on screen.
   *
   * @param slot — the edge's slot
   * @param which — 0 for the source end, 1 for the target end
   * @returns the boundary point in model space
   */
  straightEndpointAt(slot: number, which: 0 | 1, arrows?: boolean, draw?: boolean): {
    x: number;
    y: number;
  };
  /**
   * Where a straight edge's **drawn line** ends — `gap` behind the node
   * boundary, which is further back than the arrow point
   * `straightEndpointAt` answers (round 56).
   *
   * v3 keeps both (`rs.startX/Y` against `rs.arrowStartX/Y`) and its
   * straight midpoint is the mean of all four, which is the only public
   * caller of this today.
   *
   * @param slot — the edge slot
   * @param which — 0 for the source end, 1 for the target end
   * @returns the drawn line's end in model space
   */
  straightLineEndAt(slot: number, which: 0 | 1): {
    x: number;
    y: number;
  };
  /**
   * The exact bounding box of a curved edge (null for straight ones):
   * the flattened polyline at the drawn subdivision, memoized per slot
   * against the geometry epoch — the "exact lazy CPU eval" tier of the
   * expensive-geometry design (public `.bb()`, and since round 92 the
   * fit scan's box-bounded kinds, read this; the cull kernels keep
   * their conservative bounds).
   */
  curveBBAt(slot: number): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null;
  /**
   * The exact bounding box of a curved edge at *hypothetical* endpoint
   * centres (round 92) — `Collection.boundingBoxAt`'s tier for the
   * box-bounded kinds, twinned with what `curveBBAt` answers at the
   * live centres.  Not memoized: hypothetical positions have no epoch,
   * and the caller (a layout's fit target) evaluates each edge once
   * per call anyway.
   *
   * @param slot — the edge slot
   * @param sx — hypothetical source centre x
   * @param sy — hypothetical source centre y
   * @param tx — hypothetical target centre x
   * @param ty — hypothetical target centre y
   * @returns the box, or null for a straight/haystack edge
   */
  curveBBAtPositions(slot: number, sx: number, sy: number, tx: number, ty: number): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null;
  /**
   * Conservative model-px bound on how far any curved edge strays from
   * the segment between its endpoint node centers — the cull kernels
   * grow their straight-chord tests by this (per-edge params can't bind
   * everywhere within the 8-storage-buffer budgets).  Monotone maxima:
   * never shrinks on removals/restyles, which only costs cull
   * efficiency, never correctness; 0 while nothing is curved.
   */
  curveSlack(): number;
  /**
   * Whether any edge has ever entered the curved draw stream (FLAG_CURVED
   * — every kind but straight, haystack and triangle, which draw in the
   * straight pipeline).  The renderer gates its curved edge and curved
   * arrow pipelines on this, so a graph that never curves an edge never
   * compiles their shaders.
   *
   * Monotone on purpose: it never goes back to false when the last curved
   * edge is removed or restyled straight.  A pipeline that has been needed
   * once is far cheaper to keep than to compile again, and the flag is
   * read once per frame.
   *
   * @returns true once any edge has carried a curved-stream curve-style
   */
  hasCurvedEdges(): boolean;
  /**
   * The conservative model-px bound on how far a haystack endpoint can
   * sit from its node center (12c): radius × the largest outer half.
   * The *straight*-stream cull/pick-tile tests grow by this (haystack
   * rides the straight pipeline), and it stays 0 until some edge
   * styles haystack.  Monotone, like the curve slack.
   */
  haystackSlack(): number;
  /**
   * The sidecar label entry for a slot in one stream, or undefined when
   * unlabelled.  The live object the store holds — treat it as
   * read-only and write changes back through setLabel(), which is what
   * marks the glyph run for rebuild.
   *
   * @param group — which of the four label streams; defaults 'nodes'
   * so the node-side call sites read unchanged (round 10)
   */
  labelAt(slot: number, group?: LabelStream): LabelEntry | undefined;
  /**
   * Set the global label font — family, style and weight (round 13
   * D1); one font per glyph atlas.  Every labelled element, in all four
   * streams, re-lays-out against the new font's metrics via the
   * label-dirty channel; the renderer's atlas resets when it observes
   * the change.
   */
  setLabelFont(font: string, style?: string, weight?: string): void;
  /** Queue every labelled slot (both groups) for a glyph-run rebuild. */
  markAllLabelsDirty(): void;
  /** Set or clear (null) an element's label; no-ops when nothing changed. */
  setLabel(slot: number, entry: LabelEntry | null, group?: LabelStream): void;
  /**
   * The font-size tween's per-tick write (round 25.5): patch the
   * sidecar entry's fontSize without an engine round trip (the
   * reanchorLabel pattern).  The edge streams' anchorY is
   * fontSize-derived (-fs/2 + marginY) and re-derives with it; node
   * anchors are size-derived, not font-derived.  One edge font-size
   * drives all three of its streams (mid + end labels).
   */
  setLabelFontSize(slot: number, group: GroupName, fontSize: number): void;
  /** A label's laid (or headless-estimated) block dims, model px. */
  labelDimsAt(slot: number, group?: LabelStream): {
    w: number;
    h: number;
    exact: boolean;
    layout?: LabelLayoutSnapshot;
  } | null;
  /**
   * The renderer's exact-dims feedback (16.2): the glyph build lays the
   * block with real atlas advances and reports the true extent.  Never
   * marks label-dirty (no rebuild loop) — only the bb consumers wake.
   */
  setLabelDims(slot: number, group: LabelStream, w: number, h: number, layout?: LabelLayoutSnapshot): void;
  /**
   * Drain one stream's queue of slots needing a glyph-run rebuild.
   * Destructive (the set is cleared), so exactly one consumer — the
   * renderer's label layer — may call it per stream.
   *
   * @returns the queued slots; an empty array when nothing is pending
   */
  takeLabelDirty(group?: LabelStream): number[];
  /** Live elements in the group (holes excluded) — not highWater(). */
  count(group: GroupName): number;
  /**
   * Visit every live slot in insertion order, skipping tombstones by
   * generation compare.  A reused slot is visited at its *re-insertion*
   * position, not its original one.  The callback must not add or
   * remove elements in the group being walked.
   */
  forEachAlive(group: GroupName, cb: (slot: number) => void): void;
  /**
   * The slot-only twin of `scanRefsInto` (round 34.2/34.4): the same
   * insertion-order walk with the same `(mask, want)` flag test, writing
   * bare slot numbers instead of allocating a `Ref` each.  Callers that
   * work in slot space — the layout contract's `nodeSlots()`/
   * `edgeSlots()` — used to reach them through element handles, which
   * cost a handle intern per element for information the order list
   * already has.
   *
   * Same order as `scanRefsInto`, which is what keeps layouts placing
   * elements where they placed them before.
   *
   * @param out — destination array, written from `at`
   * @param at — first index to write
   * @param group — which group to scan
   * @param mask — flag bits to test
   * @param want — the value those bits must have
   * @returns the index one past the last slot written
   */
  scanSlotsInto(out: number[], at: number, group: GroupName, mask: number, want: number): number;
  /**
   * Scan one group's flags column, writing a ref into `out` (from index
   * `at`) for every live slot (insertion order) whose flags satisfy
   * (flags & mask) === want.  Returns the index one past the last write —
   * the columnar scan behind the whole-graph materializers and structured
   * queries, callable back to back so `out` covers several groups.  The
   * caller preallocates `out` to the live count (the exact match count for
   * a mask-0 scan, an upper bound otherwise) and trims afterwards.
   */
  scanRefsInto(out: Ref[], at: number, group: GroupName, mask: number, want: number, dataTests?: {
    test: (v: unknown) => boolean;
    key: string;
  }[]): number;
  /**
   * Live, visible elements in the model-coordinate box — the
   * box-selection query, answered by one columnar scan.  Corners may be
   * given in any order.
   *
   * **'contain'** (the default, v3's): a node counts when its bounding
   * box (position ± size/2 ± border/2) lies fully inside the box; an edge
   * counts when both of its endpoints do.  Since 12b, curved edges test
   * their *curve* boundary endpoints (exactly v3's on-boundary rule — the
   * revisit deferred from 12a); straight edges keep the endpoint-center
   * approximation (a recorded deviation).  `includeLabels` **narrows**
   * this: the node's label box must be contained too.
   *
   * **'overlap'** (round 39.1): a node counts when its bounding box
   * *intersects* the box; an edge counts when any part of its drawn path
   * does — either endpoint inside, or a flattened segment crossing, by
   * the Liang-Barsky clip the cull pass runs per frame (`segmentHitsBox`
   * is its CPU twin).  `includeLabels` **widens** this instead: a node
   * whose body misses but whose label box overlaps counts.  The
   * asymmetry is v3's and is the only thing either mode can mean —
   * containment is an AND over parts, overlap an OR.
   */
  refsInBox(x1: number, y1: number, x2: number, y2: number, includeLabels?: boolean, mode?: BoxSelectionMode): Ref[];
  /**
   * Does any part of an edge's drawn path lie in the model-space box?
   * The 'overlap' box-selection test (round 39.1), and the exact one:
   * a segment crossing the band counts even when neither endpoint is in
   * it, which is the case containment can never express.
   *
   * Curved edges take the **conservative-then-exact** shape the rest of
   * the curve geometry uses: the memoized exact bb rejects the common
   * miss for the price of a cached box, and only a survivor pays for the
   * flattened walk at the drawn subdivision — the same polyline the
   * renderer strips, so what the band catches is what the band crosses.
   *
   * @param slot — the edge slot
   * @param lx — the box's low x, in model coordinates
   * @param ly — the box's low y
   * @param hx — the box's high x
   * @param hy — the box's high y
   * @returns whether the drawn path meets the box
   */
  edgeHitsBox(slot: number, lx: number, ly: number, hx: number, hy: number): boolean;
  /** Live slots in insertion order (reused slots re-appear at their re-insertion position). */
  slotsOrdered(group: GroupName): number[];
  /**
   * A node label's box in node-local model px (round 16.4): the laid
   * (or headless-estimated) block at its D3 anchor, grown by the
   * text-background padding when a box draws.  Null when unlabelled.
   */
  nodeLabelBox(slot: number): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null;
  /**
   * The conservative edge-label slack (16.4): a radius covering the
   * label block wherever its anchor lands on the drawn path (mid or
   * end streams, rotation included), added to the edge term's growth.
   */
  edgeLabelSlack(slot: number): number;
  /** true when any edge-stream label exists (the scan's cheap gate) */
  hasEdgeLabels(): boolean;
  /** true when any node label exists (the scan's cheap gate) */
  hasNodeLabels(): boolean;
  /**
   * Whole-graph bounding box as a direct columnar scan — no element
   * handles (a no-arg fit() on a 500k-element graph is a fraction of a
   * millisecond instead of hundreds).  Nodes contribute position ±
   * (size/2 + border/2), grown by their outline, overlay/underlay
   * padding, ghost offset and label box where those apply.  Edges
   * contribute their own extent as a first-class term: the two endpoint
   * node centers, grown by the conservative hull deviation for
   * chord-bounded curved kinds (rounds 12a/12b), while the box-bounded
   * kinds — compound loops, taxi, extrapolated weights — read the
   * exact memoized curve bb (rounds 54/92: conservative margins for
   * them misframed compound fits).  Future edge geometry (arrow
   * heads, 12c endpoints) extends the edge term here and there
   * together.  Only the space tier counts (round 22): display-hidden
   * elements are excluded, `visibility: 'hidden'` ones still take
   * space.  Conservative by design — fit may over-fit, never under.
   *
   * @param includeLabels — whether label boxes join the box (v3's
   * default, on)
   * @returns null when nothing visible remains
   */
  boundingBox(includeLabels?: boolean): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  } | null;
  /** Sidecar data() values from a def's data object (id/source/target/parent stay first-class). */
  setDefData(group: GroupName, slot: number, data: Record<string, unknown> | undefined): void;
  /**
   * Slot-moving compaction (round 19.1, store core): move live elements
   * down to a dense slot prefix per group with a **monotone** remap —
   * relative slot order is preserved, so draw order, curve bundle ranks
   * and CSR incident order are all unchanged by construction (the
   * round-19 stable-draw-order call).  Shrinks `highWater` to the live
   * count (and column capacity with it), rewrites `edge.endpoints` when
   * nodes move, fuses the id index and the insertion-order list, rebuilds
   * CSR, and marks the compacted groups `resized` so the renderer's
   * existing realloc + full re-upload path takes over.  Returns each
   * group's remap (null where nothing needed doing) for the callers that
   * hold slots — 19.2 wires the dependent store indexes, 19.3 the ref
   * forwarding, 19.4 the renderer, 19.5 the triggers; until then nothing
   * calls this in production.
   */
  compact(): {
    nodes: GroupCompaction | null;
    edges: GroupCompaction | null;
  };
}
//#endregion
//#region src/animation/animation.d.mts
/** Options accepted by animate()/animation(). */
interface AnimateOptions {
  style?: Record<string, string | number>;
  position?: Partial<Position$1>;
  /**
   * Target the collapsed state of compound parents. This is an element-only
   * animation channel and may be combined with timing options, but not with
   * other style, position, or viewport targets.
   */
  collapsed?: boolean;
  /** viewport targets (core.animate) */
  pan?: Position$1;
  /**
   * viewport target: pan by a delta rather than to an absolute position.
   * Resolved against the pan at creation time, so a manual
   * pan afterwards does not move the target.  Throws alongside `pan` —
   * the two spell the same channel.
   * Core-only: an element animation ignores it.
   */
  panBy?: Position$1;
  zoom?: number;
  /**
   * viewport target: animate to the viewport that fits the given elements
   * (or an explicit model-space box).  Resolved to pan/zoom when the animation
   * is created.
   */
  fit?: {
    eles?: unknown;
    boundingBox?: {
      x1: number;
      y1: number;
      x2?: number;
      y2?: number;
      w?: number;
      h?: number;
    };
    padding?: number;
  };
  /** viewport target: animate the pan that centers the given elements */
  center?: {
    eles?: unknown;
  };
  duration?: number;
  /**
   * A named easing, `cubic-bezier()`, `linear()` or
   * `spring(bounce)`.  For a spring, `duration` is the *perceptual*
   * duration and the animation runs on past it to settle, so its total
   * length is longer (see `durationMs`).
   */
  easing?: string;
  delay?: number;
  complete?: () => void;
}
//#endregion
//#region src/animation/manager.d.mts
/**
 * Per-core animation manager (no queue). Every started animation runs
 * immediately; animations sharing an element compose when their channel
 * columns are disjoint, and starting one that overlaps a running animation's
 * columns stops that older animation in place (its promise resolves, values
 * freeze where they got to, any GPU lease settles) — whole-animation
 * eviction, never a half-stopped animation. Sequencing is the caller's job
 * via `await animation.promise()`. An auto-driver ticks via rAF (or
 * setTimeout when headless) while anything is active; tests can drive
 * `tick(now)` directly.
 */
declare class AnimationManager {
  private running;
  /**
   * every running element animation, once each (the tick walks animations,
   * not refs — a layout tween is one animation over the whole scope, and a
   * per-ref walk was O(nodes) a frame)
   */
  private all;
  private viewportRunning;
  private onTick;
  private ticking;
  private raf;
  /** the renderer's GPU tween runtime (position animations offload here) */
  private sink;
  /** true while the renderer drives ticks (its frame clock replaces the auto-loop) */
  private driven;
  private gpuCounter;
  /**
   * @param onTick — run after each tick; the core uses it to request a
   *   redraw and to emit viewport events while a viewport animation
   *   pans or zooms
   */
  constructor(onTick: () => void);
  /** Every distinct running element animation (one entry per animation,
   * however many refs it spans). */
  private allRunning;
  /** Drop an animation from every ref's running set. */
  private remove;
  /**
   * True while any animation is running.
   *
   * @returns whether anything at all is tweening, element or viewport —
   *   the renderer cedes its auto-loop and drives the frame clock while
   *   this holds
   */
  active(): boolean;
  /**
   * True when a specific element has a running animation.
   *
   * @param ref — the element to check
   * @returns whether anything is tweening it
   */
  isAnimating(ref: Ref): boolean;
  /**
   * Whether any element animation is running at all — the O(1) gate in front
   * of per-ref queries.
   *
   * @returns true when any element animation is live
   */
  anyRunning(): boolean;
  /**
   * True when the viewport is animating.
   *
   * @returns whether a pan/zoom animation is live; element animations do
   *   not count, which is the split `cy.animated()` exposes
   */
  isViewportAnimating(): boolean;
  /**
   * Stop every running animation on the given refs (there is no queue to
   * clear — all of them are running).
   *
   * @param refs — the elements whose animations stop
   * @param jumpToEnd — apply each animation's final frame first
   */
  stop(refs: Ref[], jumpToEnd: boolean): void;
  /**
   * Stop whole collapsed-state tweens whose geometry scope intersects refs.
   *
   * @param refs — the elements being written or whose topology is changing
   */
  interruptCollapsedRefs(refs: readonly Ref[]): void;
  /** Stop every collapsed-state tween before a topology rewrite. */
  interruptAllCollapsed(): void;
  /** Per running animation, the packed refs of `refs` it covers. */
  private touching;
  /**
   * Detach `keys` from one animation: the entries freeze (or land, with
   * `jumpToEnd`), the device stops writing them, and a ref with nothing left
   * moving leaves the running set — so `animated()` reads false for it and it
   * can be grabbed. An animation left with nothing to move finishes.
   */
  private detachFrom;
  /** Drop one ref's entry for `ani` from the running map. */
  private removeKey;
  /**
   * Stop one animation.  A GPU-driven one settles instead of plain-stopping:
   * its columns are leased to the device, so it has to write the value it
   * actually reached back onto the CPU (v3 leaves a stopped animation where
   * it got to) or the two would diverge with nothing to reconcile them.
   */
  private stopOne;
  /** Advance one animation; returns true when it is finished. */
  private advanceOne;
  private schedule;
}
//#endregion
//#region src/animation/handle.d.mts
interface Position$1 {
  x: number;
  y: number;
}
/** A handle to a built-but-controllable animation (from `animation()`). */
interface AnimationHandle {
  /** Start immediately; resolves when it completes. */
  play(): Promise<void>;
  stop(jumpToEnd?: boolean): void;
  promise(): Promise<void>;
  playing(): boolean;
  /**
   * : freeze in place — values hold, the promise stays pending, and the
   * paused span is excluded from the timeline.
   */
  pause(): AnimationHandle;
  resume(): AnimationHandle;
  /** Swap the tween's ends, remapping elapsed so the current value is
   * continuous (exactly for point-symmetric easings — linear included). */
  reverse(): AnimationHandle;
  /** Elapsed fraction of the duration (read-only — no scrubbing). */
  progress(): number;
  paused(): boolean;
}
//#endregion
//#region src/algorithms/cancel.d.mts
/**
 * Thrown (as a rejection) by a cancelled run: an async algorithm whose
 * handle's `cancel()` was called, a layout's `promise()` after
 * `layout.cancel()`, or either when `cy.destroy()` ran while the run
 * was in flight.  `error.name` is `'CancelledError'`, so a `.catch`
 * can tell a cancellation from a defect without importing the class.
 *
 * @example
 * const error = new cytoscape.CancelledError();
 * console.log(error instanceof cytoscape.CancelledError); // true
 */
declare class CancelledError extends Error {
  /**
   * @param message — what was cancelled; a default names the run
   */
  constructor(message?: string);
}
/**
 * The promise an async algorithm returns: a `Promise` of the result
 * plus `cancel()`.  A caller that never cancels sees an ordinary
 * promise.
 */
type AlgoRun<T> = Promise<T> & {
  /**
   * Cancel the run: the promise rejects with a `CancelledError` and
   * whatever the executor can reclaim is reclaimed (see the module
   * note).
   *
   * @returns true when the run was still pending and is now rejected;
   *   false when it had already settled — a `'cpu'` run always answers
   *   false, since the reference completes inside the call
   */
  cancel(): boolean;
};
//#endregion
//#region src/algorithms/search.d.mts
/**
 * Visit callback: `(v, e, u, i, depth)` — the visited node, the edge and
 * node it was reached from (undefined at roots), the visit counter, and the
 * depth from the nearest root.  Return `true` to stop and record `v` as
 * found; `false` to stop without.
 */
type SearchVisitFn = (v: Collection, e: Collection | undefined, u: Collection | undefined, i: number, depth: number) => boolean | void;
interface SearchOptions {
  roots?: Collection;
  root?: Collection;
  visit?: SearchVisitFn;
  directed?: boolean;
}
interface SearchResult {
  path: Collection;
  found: Collection;
}
type SearchArgs = [
/** Starting node or an object containing root, visit and directed. */
rootOrOptions?: SearchOptions | Collection,
/** Visit callback, or a direction flag when no callback is needed. */
visitOrDirected?: SearchVisitFn | boolean,
/** True to follow outgoing edges only; defaults to false. */
directed?: boolean];
//#endregion
//#region src/algorithms/algo-shared.d.mts
/** Edge weighting function: receives the edge handle, returns its weight. */
type WeightFn = (edge: Collection) => number;
//#endregion
//#region src/algorithms/dijkstra.d.mts
interface DijkstraOptions {
  /** Starting node in this collection; required at runtime. */
  root?: Collection | null;
  /** Non-negative edge cost; defaults to 1 for each edge. */
  weight?: WeightFn;
  /** Follow outgoing edges only when true; defaults to false. */
  directed?: boolean;
}
interface DijkstraResult {
  distanceTo(node: Collection): number | undefined;
  pathTo(node: Collection): Collection;
}
type DijkstraArgs = [root?: DijkstraOptions | Collection, weight?: WeightFn, directed?: boolean];
//#endregion
//#region src/algorithms/a-star.d.mts
type AStarHeuristicFn = (node: Collection) => number;
interface AStarOptions {
  root?: Collection | null;
  goal?: Collection | null;
  weight?: WeightFn;
  heuristic?: AStarHeuristicFn;
  directed?: boolean;
}
interface AStarResult {
  found: boolean;
  distance: number | undefined;
  path: Collection | undefined;
  steps: number;
}
//#endregion
//#region src/algorithms/bellman-ford.d.mts
interface BellmanFordOptions {
  root?: Collection | null;
  weight?: WeightFn;
  directed?: boolean;
  findNegativeWeightCycles?: boolean;
}
interface BellmanFordResult {
  distanceTo(node: Collection): number | undefined;
  pathTo(node: Collection, thisStart?: Collection): Collection;
  hasNegativeWeightCycle: boolean;
  negativeWeightCycles: Collection[];
}
//#endregion
//#region src/algorithms/clustering-distances.d.mts
type DistanceMetricName = 'euclidean' | 'squaredEuclidean' | 'squared-euclidean' | 'squaredeuclidean' | 'manhattan' | 'max';
/**
 * A user-supplied distance function.  With no attributes (length 0) it
 * receives the two operands directly; otherwise the per-dimension accessors.
 */
type CustomDistanceFn = (...args: any[]) => number;
type DistanceMetric = DistanceMetricName | CustomDistanceFn;
//#endregion
//#region src/algorithms/affinity-propagation.d.mts
type AffinityAttributeFn = (node: Collection) => number;
type AffinityPreference = 'median' | 'mean' | 'min' | 'max' | number;
interface AffinityPropagationOptions {
  distance?: DistanceMetric;
  preference?: AffinityPreference;
  damping?: number;
  maxIterations?: number;
  minIterations?: number;
  attributes?: AffinityAttributeFn[];
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
//#endregion
//#region src/algorithms/betweenness-centrality.d.mts
interface BetweennessCentralityOptions {
  weight?: WeightFn | null;
  directed?: boolean;
  /**
   * how `betweennessNormalized` scales: `'max'` (default)
   * divides by the largest score, `'size'` by the number of pairs a
   * node can sit between — (n − 1)(n − 2)/2 undirected, (n − 1)(n − 2)
   * directed — as NetworkX's `normalized=True` and igraph's
   * `normalized = TRUE` do
   */
  normalization?: 'max' | 'size';
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * Weighted runs have no GPU path: 'auto' uses workers from 128 nodes
   * when available, and an explicit 'gpu' rejects. Unweighted runs prefer
   * a suitable GPU under 'auto', then workers where no adapter fits. */
  executor?: AlgoExecutor;
}
interface BetweennessCentralityResult {
  betweenness(node: Collection): number | undefined;
  betweennessNormalized(node: Collection): number;
  betweennessNormalised(node: Collection): number;
}
//#endregion
//#region src/algorithms/closeness-centrality.d.mts
interface ClosenessCentralityOptions {
  root?: Collection | null;
  weight?: WeightFn;
  directed?: boolean;
  /**
   * which distances a directed run sums: `'out'` (default)
   * from the node to the others — R igraph's `mode = "out"` and
   * graph-tool's — or `'in'`, from the others to the node — NetworkX's,
   * Neo4j GDS's and Boldi–Vigna's.  Ignored when undirected.
   */
  direction?: 'out' | 'in';
  /**
   * Σ 1/d (default, tolerates disconnection), or the classic
   * (n − 1)/Σd with the Wasserman–Faust correction: over
   * the r nodes reachable, (r/Σd)·(r/(n − 1)), 0 when none is
   */
  harmonic?: boolean;
  /**
   * read by `closenessCentralityNormalized` only: `'max'`
   * (default) divides by the largest score; `'size'` divides a harmonic
   * score by n − 1 (igraph's and graph-tool's normalized harmonic
   * centrality) and leaves a classic one as is, (n − 1) already being
   * in its formula
   */
  normalization?: 'max' | 'size';
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * Read by the whole-collection `closenessCentralityNormalized` only —
   * the single-root `closenessCentrality` is a cheap Dijkstra walk and
   * stays synchronous on the CPU.  Unweighted runs walk a BFS per
   * source on either executor (72.3); weighted runs relax
   * Floyd–Warshall. */
  executor?: AlgoExecutor;
}
interface ClosenessCentralityNormalizedResult {
  closeness(node: Collection): number;
}
//#endregion
//#region src/algorithms/effective-resistance.d.mts
interface EffectiveResistanceOptions {
  weight?: WeightFn;
  /**
   * what `weight` measures: `'conductance'` (default, a
   * heavier edge conducts more) or `'resistance'` (a heavier edge
   * resists more — NetworkX's `invert_weight=True` default)
   */
  weightAs?: 'conductance' | 'resistance';
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
interface EffectiveResistanceResult {
  /** the effective resistance between the nodes (Infinity across
   * components), or undefined when either node is outside the
   * collection */
  resistance(a: Collection, b: Collection): number | undefined;
  /** the expected round-trip steps of the random walk — the
   * component volume times the resistance */
  commuteTime(a: Collection, b: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/heat-kernel.d.mts
interface HeatDiffusionOptions {
  /** the nodes the heat starts on (required for the seed form) */
  seeds?: Collection | null;
  /** how long the heat flows (default 0.1); must be positive */
  time?: number;
  weight?: WeightFn;
  /** which Laplacian drives the diffusion (default 'combinatorial',
   * L = D − A, heat-conserving); 'normalized' is I − D^{-½}AD^{-½},
   * whose spectrum is bounded by 2 so the scaling exponent depends on
   * `time` alone — heat is then not conserved */
  laplacian?: HeatLaplacian;
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * The seed form has no GPU path; the kernel form takes the GPU from
   * `GPU_MIN_N` nodes at any density (72.6). */
  executor?: AlgoExecutor;
}
/** The Laplacian a heat run diffuses over. */
type HeatLaplacian = 'combinatorial' | 'normalized';
interface HeatDiffusionResult {
  /** the node's share of the diffused heat, or undefined outside the
   * collection */
  score(node: Collection): number | undefined;
}
interface HeatKernelResult {
  /** the heat at `to` after unit heat starts at `from` (symmetric),
   * or undefined when either node is outside the collection */
  heat(from: Collection, to: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/hierarchical-clustering.d.mts
type HierarchicalAttributeFn = (node: Collection) => number;
interface HierarchicalClusteringOptions {
  distance?: DistanceMetric;
  /** linkage criterion: 'min' (single), 'max' (complete), 'mean', or per-pair */
  linkage?: string;
  mode?: 'threshold' | 'dendrogram';
  /** threshold mode merges pairs at most this far apart (default
   * Infinity) */
  threshold?: number;
  addDendrogram?: boolean;
  dendrogramDepth?: number;
  attributes?: HierarchicalAttributeFn[];
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
//#endregion
//#region src/algorithms/k-clustering.d.mts
/** A node attribute accessor used as a clustering feature. */
type KAttributeFn = (node: Collection) => number;
type FeatureCentroid = number[];
interface KClusteringOptions {
  k?: number;
  m?: number;
  sensitivityThreshold?: number;
  distance?: DistanceMetric;
  maxIterations?: number;
  attributes?: KAttributeFn[];
  testMode?: boolean;
  testCentroids?: number | FeatureCentroid[] | Collection[] | null;
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
interface FuzzyCMeansResult {
  clusters: Collection[];
  degreeOfMembership: number[][];
}
//#endregion
//#region src/algorithms/katz-centrality.d.mts
interface KatzCentralityOptions {
  /** the walk attenuation per step (default 0.1); must be positive,
   * and under 1/λ_max of the adjacency for the iteration to converge */
  alpha?: number;
  /** the baseline every node starts each step with (default 1) */
  beta?: number;
  /** iteration cap when the tolerance is never met (default 200) */
  maxIterations?: number;
  /** stop once Σ|Δx| < n · tolerance (default 1e-6) */
  tolerance?: number;
  /** count incoming walks only */
  directed?: boolean;
  weight?: WeightFn;
  /**
   * how `katzNormalized` scales: `'max'` (default) divides
   * by the largest score, `'l2'` by the scores' Euclidean norm —
   * NetworkX's `katz_centrality(normalized=True)`
   */
  normalization?: 'max' | 'l2';
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * Like `pageRank`, 'auto' stays on the sparse CPU iteration at
   * every measured size (`KATZ_GPU_MIN_N`); the GPU path serves an
   * explicit 'gpu'. */
  executor?: AlgoExecutor;
}
interface KatzCentralityResult {
  /** the node's converged walk sum, or undefined outside the collection */
  katz(node: Collection): number | undefined;
  /** the same, normalized by the maximum or the L2 norm */
  katzNormalized(node: Collection): number;
  /** British-spelling alias of `katzNormalized` */
  katzNormalised(node: Collection): number;
}
//#endregion
//#region src/algorithms/markov-clustering.d.mts
/** A similarity function: maps an edge to a numeric contribution. */
type MarkovAttributeFn = (edge: Collection) => number;
interface MarkovClusteringOptions {
  expandFactor?: number;
  inflateFactor?: number;
  multFactor?: number;
  /** the iteration cap (default 100, as Python
   * `markov_clustering` and R `MCL`) */
  maxIterations?: number;
  /**
   * after each inflation, drop entries under this to 0, keeping each
   * column's largest (default 0: no pruning) — Python
   * `markov_clustering`'s `pruning_threshold`
   */
  pruneThreshold?: number;
  attributes?: MarkovAttributeFn[];
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
//#endregion
//#region src/algorithms/motif-census.d.mts
/** The sixteen triad classes, in Holland–Leinhardt order. */
declare const TRIAD_CLASSES: readonly ['003', '012', '102', '021D', '021U', '021C', '111D', '111U', '030T', '030C', '201', '120D', '120U', '120C', '210', '300'];
type TriadClass = (typeof TRIAD_CLASSES)[number];
interface MotifCensusOptions {
  /** read edge direction (default true — the census is a directed
   * notion; `false` reads every edge as mutual, so only 003/102/201/
   * 300 can be non-zero) */
  directed?: boolean;
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * 'auto' routes to the GPU only on graphs dense enough that the
   * O(n³) trace products beat the CPU's O(Σ deg²) wedge walks. */
  executor?: AlgoExecutor;
}
interface MotifCensusResult {
  /** the sixteen counts; they sum to C(n, 3) */
  counts: Record<TriadClass, number>;
}
//#endregion
//#region src/algorithms/neighborhood-similarity.d.mts
/** How a pair's shared-neighbor count is normalized: Jaccard divides
 * by the union, cosine by the geometric mean of the sizes, overlap by
 * the smaller size. */
type SimilarityMetric = 'jaccard' | 'cosine' | 'overlap';
interface NeighborhoodSimilarityOptions {
  /** the normalization (default 'jaccard') */
  metric?: SimilarityMetric;
  /** compare out-neighborhoods instead of undirected ones */
  directed?: boolean;
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * 'auto' routes to the GPU only on graphs dense enough that the
   * O(n³) matmul beats the CPU's O(n² + Σ deg²) wedge walk. */
  executor?: AlgoExecutor;
}
interface NeighborhoodSimilarityResult {
  /** the two nodes' similarity in [0, 1], or undefined when either
   * node is outside the collection */
  similarity(a: Collection, b: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/page-rank.d.mts
interface PageRankOptions {
  /**
   * the probability of following an out-edge rather than teleporting —
   * the textbook α, in (0, 1] (default 0.85)
   */
  dampingFactor?: number;
  precision?: number;
  iterations?: number;
  weight?: WeightFn;
  /**
   * walk edges source → target only (default false: an undirected run
   * walks each edge both ways, as NetworkX and igraph do)
   */
  directed?: boolean;
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
interface PageRankResult {
  rank(node: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/random-walk.d.mts
interface RandomWalkWithRestartOptions {
  /** the nodes the walk restarts at (required for the seed form) */
  seeds?: Collection | null;
  /** the restart probability c (default 0.15); must sit in (0, 1) */
  restartProbability?: number;
  /** iteration cap when the tolerance is never met (default 200) */
  maxIterations?: number;
  /** stop once the L1 step drops under `tolerance` (default 1e-6) —
   * per column, for the proximity form */
  tolerance?: number;
  /** walk out-edges only */
  directed?: boolean;
  weight?: WeightFn;
  /**
   * where a walker at a node with no out-edges goes:
   * `'restart'` (default) back to the seeds, as NetworkX's personalised
   * PageRank does, so scores sum to 1; `'absorb'` nowhere — the walk
   * ends there and its mass is lost
   */
  dangling?: 'restart' | 'absorb';
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * The seed form has no GPU path; the proximity form takes the GPU
   * from `GPU_MIN_N` nodes at any density (72.6). */
  executor?: AlgoExecutor;
}
interface RandomWalkWithRestartResult {
  /** the node's stationary probability, or undefined outside the
   * collection */
  score(node: Collection): number | undefined;
}
interface RandomWalkWithRestartProximityResult {
  /** the stationary probability of `to` for the walk restarting at
   * `from`, or undefined when either node is outside the collection */
  proximity(from: Collection, to: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/sim-rank.d.mts
interface SimRankOptions {
  /** the decay per neighborhood step (default 0.8); must sit in (0, 1) */
  dampingFactor?: number;
  /** iteration cap when the tolerance is never met (default 50) */
  maxIterations?: number;
  /** stop once max |Δs| ≤ tolerance (default 1e-4) */
  tolerance?: number;
  /** compare in-neighborhoods (the classic form) instead of undirected ones */
  directed?: boolean;
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * 'auto' takes the GPU from `GPU_MIN_N` nodes at any density
   * (72.6: the products beat the per-pair CPU iteration everywhere). */
  executor?: AlgoExecutor;
}
interface SimRankResult {
  /** the pair's SimRank score in [0, 1], or undefined when either
   * node is outside the collection */
  similarity(a: Collection, b: Collection): number | undefined;
}
//#endregion
//#region src/algorithms/triangle-counting.d.mts
interface TriangleCountOptions {
  /** where the run executes; see `AlgoExecutor` (default 'auto').
   * 'auto' routes to the GPU only on graphs dense enough that the
   * O(n³) matmul beats the CPU's O(Σ deg²) sparse walk. */
  executor?: AlgoExecutor;
}
interface TriangleCountResult {
  /** how many triangles pass through the node */
  triangles(node: Collection): number | undefined;
  /** 2T / (deg · (deg − 1)) — the local clustering coefficient */
  clusteringCoefficient(node: Collection): number | undefined;
  /** distinct triangles in the collection */
  totalTriangles: number;
  /** 3 · triangles / connected triples — the global coefficient */
  transitivity: number;
}
//#endregion
//#region src/algorithms/gpu-registry.d.mts
/**
 * A graph or algorithm input exceeds the GPU device's limits.
 *
 * Adding, loading or patching elements on a rendered core can throw this
 * error before changing the graph. Mounting a graph that does not fit rejects
 * `cy.ready`.
 *
 * An explicit GPU algorithm rejects with this error when its input does not
 * fit. With `executor: 'auto'`, that algorithm falls back to the CPU instead.
 * Other GPU errors still propagate.
 *
 * Test `error instanceof cytoscape.GpuUnfitError`, or check
 * `error.name === 'GpuUnfitError'`, to distinguish this failure.
 *
 * @example
 * // Catch an algorithm or layout error before choosing a CPU fallback.
 * const isDeviceLimit = error => error instanceof cytoscape.GpuUnfitError;
 * console.log(isDeviceLimit(new Error('application error'))); // false
 */
declare class GpuUnfitError extends Error {
  /**
   * @param message — what did not fit, the byte or slot count and the
   *   device's limit
   */
  constructor(message: string);
}
//#endregion
//#region src/algorithms/executor.d.mts
/** Where an async algorithm runs: the reference CPU path, the WGSL
 * kernels, the worker pool (round 74), or (the default) whichever fits
 * the input and environment. */
type AlgoExecutor = 'cpu' | 'gpu' | 'workers' | 'auto';
//#endregion
//#region src/algorithms/floyd-warshall.d.mts
interface FloydWarshallOptions {
  weight?: WeightFn;
  directed?: boolean;
  /** where the run executes; see `AlgoExecutor` (default 'auto') */
  executor?: AlgoExecutor;
}
interface FloydWarshallResult {
  distance(from: Collection, to: Collection): number | undefined;
  path(from: Collection, to: Collection): Collection;
}
//#endregion
//#region src/algorithms/tarjan-strongly-connected.d.mts
interface TarjanStronglyConnectedResult {
  /** the elements not inside any component: the edges between components */
  cut: Collection;
  components: Collection[];
}
//#endregion
//#region src/algorithms/hopcroft-tarjan-biconnected.d.mts
interface HopcroftTarjanBiconnectedResult {
  /** the cut vertices (articulation points), in discovery order */
  cut: Collection;
  components: Collection[];
}
//#endregion
//#region src/algorithms/hierholzer.d.mts
interface HierholzerOptions {
  root?: Collection;
  directed?: boolean;
}
interface HierholzerResult {
  found: boolean;
  /**
   * the trail's elements in first-traversal order (a collection is a set, so
   * revisited nodes appear once — v3's trail dedupes the same way)
   */
  trail: Collection | undefined;
}
type HierholzerArgs = [
/** Starting node or an options object; omit to choose an eligible node. */
rootOrOptions?: HierholzerOptions | Collection,
/** True to follow outgoing edges only; defaults to false. */
directed?: boolean];
//#endregion
//#region src/algorithms/karger-stein.d.mts
interface KargerSteinResult {
  cut: Collection;
  components: Collection[];
  partition1: Collection;
  partition2: Collection;
}
//#endregion
//#region src/algorithms/degree-centrality.d.mts
interface DegreeCentralityOptions {
  root?: Collection | null;
  weight?: WeightFn;
  directed?: boolean;
  /** 0 = count degree, 1 = weight sum (Opsahl's generalized degree) */
  alpha?: number;
  /**
   * read by `degreeCentralityNormalized` only: `'max'`
   * (default) divides by the largest degree, `'size'` by n − 1 —
   * NetworkX's `degree_centrality` and igraph's `normalized = TRUE`
   */
  normalization?: 'max' | 'size';
}
interface UndirectedDegreeCentrality {
  degree: number;
}
interface DirectedDegreeCentrality {
  indegree: number;
  outdegree: number;
}
type DegreeCentralityResult = UndirectedDegreeCentrality | DirectedDegreeCentrality;
interface UndirectedDegreeCentralityNormalized {
  degree(node: Collection): number;
}
interface DirectedDegreeCentralityNormalized {
  indegree(node: Collection): number;
  outdegree(node: Collection): number;
}
type DegreeCentralityNormalizedResult = UndirectedDegreeCentralityNormalized | DirectedDegreeCentralityNormalized;
//#endregion
//#region src/matcher.d.mts
/** One data comparison; exactly one op per condition object. */
interface DataCondition {
  eq?: unknown;
  ne?: unknown;
  lt?: number;
  lte?: number;
  gt?: number;
  gte?: number;
  in?: (string | number)[];
}
/**
 * A structured element query; every present key must hold.
 *
 * The state keys are the ones a `case` mapper's `when` takes, from the
 * same table (`STATE_CONDITIONS` in style-scales.mts) — so anything you
 * can style on, you can query for.  Each is a boolean, which is how v3's
 * paired selectors collapse: `{ selected: false }` is `:unselected`,
 * `{ grabbed: false }` is `:free`, `{ parent: false }` is `:childless`.
 */
interface Query<Data = Untyped> {
  /** restrict to one group */
  group?: GroupName;
  /** require the element (not) to be selected */
  selected?: boolean;
  /** whether the element may be selected by the user */
  selectable?: boolean;
  /** whether the element is locked in place */
  locked?: boolean;
  /** whether the user is dragging the element */
  grabbed?: boolean;
  /** whether the element may be dragged */
  grabbable?: boolean;
  /** whether the element is under an active press */
  active?: boolean;
  /** whether the pointer is over the element */
  hovered?: boolean;
  /** whether the element is in the current emphasis (* `cy.emphasize()`) */
  emphasized?: boolean;
  /** structural (nodes only): has at least one child */
  parent?: boolean;
  /**
   * structural (nodes only): has no children — exactly `{ parent: false }`
   */
  childless?: boolean;
  /** structural (nodes only): has a parent */
  child?: boolean;
  /**
   * structural (nodes only): has no parent — exactly `{ child: false }`
   */
  orphan?: boolean;
  /** whether this compound parent is in collapsed miniature state (nodes only) */
  collapsed?: boolean;
  /**
   * data-sidecar conditions per key; a bare value means equality. Typed, the
   * keys are the queried elements' fields.
   */
  data?: QueryData<Data>;
}
/** A query's `data` block: any key untyped, the shape's keys typed. */
type QueryData<Data> = IsUntyped<Data> extends true ? Record<string, QueryValue> : { [K in DataKey<Data>]?: QueryValue; };
/** One key's query: a condition, or a bare value meaning equality. */
type QueryValue = DataCondition | string | number | boolean | null;
//#endregion
//#region src/collection/shared.d.mts
/** A per-element predicate; typed by the collection it filters (round
 * 140), untyped by default. */
type EleFilterFn<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>, Data = NodeData | EdgeData> = {
  bivarianceHack(ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>): boolean;
}['bivarianceHack'];
/** A per-element position function (`positions( fn )`); typed as
 * {@link EleFilterFn} is. */
type ElePositionFn<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>, Data = NodeData | EdgeData> = {
  bivarianceHack(ele: Collection<NodeData, EdgeData, Data>, i: number): Position | false | undefined;
}['bivarianceHack'];
/**
 * A subset criterion: a structured query or a per-element predicate —
 * both typed by the elements they test (round 140), untyped by default.
 *
 * `QueryData` is the shape the query's keys come from, `Data` unless
 * given.  A collection's own subset members (`filter`, `is`, `allAre`)
 * pass both shapes: `Query<D>` is invariant in `D` (its keys are a
 * `keyof`), so keying it on the collection's narrowed `Data` would stop
 * a node collection widening to a mixed one.
 */
type FilterLike<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>, Data = NodeData | EdgeData, QueryData = Data> = Query<QueryData> | EleFilterFn<NodeData, EdgeData, Data>;
//#endregion
//#region src/collection.d.mts
/**
 * A collection over the columnar store: an element is a length-1
 * collection, interned per live slot so `eles[0]`, `forEach` args and
 * `same()` behave as expected.  Handles hold `{ group, slot, gen }` refs
 * validated on access; stale refs (removed elements) read as no-ops or
 * `undefined`, though cached `id()`/`group()` stay readable.
 */
declare class Collection<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>, Data = NodeData | EdgeData> implements Iterable<Collection<NodeData, EdgeData, Data>> {
  [index: number]: Collection<NodeData, EdgeData, Data>;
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
  /** the store's compactEpoch this collection last synced against (19.3) */
  private _syncEpoch;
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
  _sgView?: {
    epoch: number;
    view: unknown;
  };
  /**
   * The collection's refs, repaired lazily after a slot compaction
   * (19.3): on first access past a new compaction epoch, every stale-
   * but-forwarded ref rewrites in place (fixing all holders of that ref
   * object) and the packed membership cache drops.  The array identity
   * and length never change — dead refs stay dead in place, matching
   * removed-element semantics.
   */
  get _refs(): Ref[];
  set _refs(refs: Ref[]);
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
  constructor(cy: Core, refs: Ref[], opts?: {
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
  });
  _first(): Ref | undefined;
  /** the event system's view of this collection (see events.mts) */
  _eventRef(): Ref | null;
  _liveRefs(): Ref[];
  _spawn(refs: Ref[]): Collection;
  /**
   * Like `_spawn`, but for refs already known to be distinct (a subset of this
   * collection's deduped refs). Skips the dedupe Set build.
   */
  _spawnUnique(refs: Ref[]): Collection;
  /**
   * Like `_spawnUnique`, but for refs also known to be current (freshly
   * read off the store, e.g. traversal output): interning skips the
   * per-element gen re-validation of `_eleFromRef`.
   */
  _spawnLive(refs: Ref[]): Collection;
  /**
   * A cached Map of this collection's packed element keys to their first
   * index, for set membership (`.has()`) and `indexOf` alike.
   * Sound to cache: `_refs` is fixed at construction, and a packed key encodes
   * the ref's own {group, slot, gen}, so it stays valid even as the store
   * mutates. Built lazily — collections that never do a set op or an
   * `indexOf` pay nothing.
   */
  _keySet(): Map<number, number>;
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
  cy(): Core<NodeData, EdgeData>;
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
  collection(): Collection<NodeData, EdgeData, Data>;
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
  hasElementWithId(id: string): boolean;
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
  indexOf(ele: Collection): number;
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
  indexOfId(id: string): number;
  /**
   * The number of elements — the method form of `length`.
   *
   * @returns the element count
   *
   * @example
   * console.log(eles.size()); // 5
   */
  size(): number;
  /**
   * Whether the collection holds no elements.
   *
   * @returns true when empty
   *
   * @example
   * console.log(eles.empty()); // false
   */
  empty(): boolean;
  /**
   * Whether the collection holds at least one element.
   *
   * @returns true when non-empty
   *
   * @example
   * console.log(eles.nonempty()); // true
   */
  nonempty(): boolean;
  /** The interned handles as a cached dense array — the iteration
   * family's backing (round 62.5).  Internal: never handed out (the
   * public form is toArray(), which copies). */
  _arr(): Collection[];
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
  forEach(fn: (ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>) => void | false, thisArg?: unknown): this;
  each: this['forEach'];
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
  [Symbol.iterator](): IterableIterator<Collection<NodeData, EdgeData, Data>>;
  /**
   * The elements as a plain array of length-1 collections.
   *
   * @returns a new array of the members
   *
   * @example
   * console.log(eles.toArray().map(ele => ele.id())); // ['a', 'b', 'c', 'ab', 'bc']
   */
  toArray(): Collection<NodeData, EdgeData, Data>[];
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
  slice(start?: number, end?: number): Collection<NodeData, EdgeData, Data>;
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
  sort(sortFn: (a: Collection<NodeData, EdgeData, Data>, b: Collection<NodeData, EdgeData, Data>) => number): Collection<NodeData, EdgeData, Data>;
  /**
   * The element at an index, as a length-1 collection.
   *
   * @param i — the index
   * @returns that element, or an empty collection when out of range
   *
   * @example
   * console.log(eles.eq(0).id()); // 'a'
   */
  eq(i: number): Collection<NodeData, EdgeData, Data>;
  /**
   * The first element, as a length-1 collection.
   *
   * @returns the first element, or an empty collection
   *
   * @example
   * console.log(eles.first().map(ele => ele.id())); // ["a"]
   */
  first(): Collection<NodeData, EdgeData, Data>;
  /**
   * The last element, as a length-1 collection.
   *
   * @returns the last element, or an empty collection
   *
   * @example
   * console.log(eles.last().map(ele => ele.id())); // ["bc"]
   */
  last(): Collection<NodeData, EdgeData, Data>;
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
  map<T>(fn: (ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>) => T, thisArg?: unknown): T[];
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
  some(fn: EleFilterFn<NodeData, EdgeData, Data>, thisArg?: unknown): boolean;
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
  every(fn: EleFilterFn<NodeData, EdgeData, Data>, thisArg?: unknown): boolean;
  /**
   * The first element's id.  Cached on the handle, so it stays readable
   * after the element is removed.
   *
   * @returns the id, or undefined when the collection is empty
   *
   * @example
   * console.log(eles.id()); // "a"
   */
  id(): string | undefined;
  /**
   * The first element's group.  Cached on the handle, so it stays
   * readable after removal.
   *
   * @returns `'nodes'` or `'edges'`, or undefined when empty
   *
   * @example
   * console.log(eles.group()); // "nodes"
   */
  group(): GroupName | undefined;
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
  json(): Record<string, unknown> | undefined;
  /**
   * Plain-object form of every element.
   *
   * @returns one object per element, in collection order — the plural of
   *   `json()`, not a graph-level export
   *
   * @example
   * console.log(eles.jsons().map(def => def.data.id)); // ['a', 'b', 'c', 'ab', 'bc']
   */
  jsons(): (Record<string, unknown> | undefined)[];
  /**
   * Whether the first element is a node.
   *
   * @returns true for a node
   *
   * @example
   * console.log(eles.isNode()); // true
   */
  isNode(): boolean;
  /**
   * Whether the first element is an edge.
   *
   * @returns true for an edge
   *
   * @example
   * console.log(eles.isEdge()); // false
   */
  isEdge(): boolean;
  /**
   * Whether the first element is a self-loop — an edge whose source and
   * target are the same node.
   *
   * @returns true for a loop edge; false for nodes and removed elements
   *
   * @example
   * console.log(eles.isLoop()); // false
   */
  isLoop(): boolean;
  /**
   * Whether the first element is a non-loop edge.
   *
   * @returns true for an edge between two distinct nodes
   *
   * @example
   * console.log(eles.isSimple()); // false
   */
  isSimple(): boolean;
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
  removed(): boolean;
  /**
   * Whether the first element is still in the graph — the complement of
   * `removed()`.
   *
   * @returns true when the element is live
   *
   * @example
   * console.log(eles.inside()); // true
   */
  inside(): boolean;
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
  same(other: Collection): boolean;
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
  anySame(other: Collection): boolean;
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
  contains(other: Collection): boolean;
  has: this['contains'];
  equal: this['same'];
  equals: this['same'];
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
  allAreNeighbors(other: Collection): boolean;
  allAreNeighbours: this['allAreNeighbors'];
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
  allAre(criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>): boolean;
  /**
   * Whether any element matches the criterion.
   *
   * @param criterion — a query object or an `( ele) => boolean` predicate
   * @returns true when at least one element matches
   *
   * @example
   * console.log(cy.getElementById('a').is(ele => ele.id() === 'a')); // true
   */
  is(criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>): boolean;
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
  union<OtherData = Data>(other: Collection<NodeData, EdgeData, OtherData>): Collection<NodeData, EdgeData, Data | OtherData>;
  u: this['union'];
  or: this['union'];
  add: this['union'];
  merge: this['union'];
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
  difference(other: Collection): Collection<NodeData, EdgeData, Data>;
  not: this['difference'];
  subtract: this['difference'];
  unmerge: this['difference'];
  relativeComplement: this['difference'];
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
  intersection(other: Collection): Collection<NodeData, EdgeData, Data>;
  intersect: this['intersection'];
  and: this['intersection'];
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
  symmetricDifference<OtherData = Data>(other: Collection<NodeData, EdgeData, OtherData>): Collection<NodeData, EdgeData, Data | OtherData>;
  symdiff: this['symmetricDifference'];
  xor: this['symmetricDifference'];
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
  filter(criterion: FilterLike<NodeData, EdgeData, Data, NodeData | EdgeData>, thisArg?: unknown): Collection<NodeData, EdgeData, Data>;
  /**
   * The nodes in this collection, optionally filtered.
   *
   * @param criterion — a query object or predicate; omit for all nodes
   * @returns a new collection of nodes
   *
   * @example
   * console.log(eles.nodes().map(ele => ele.id())); // ["a","b","c"]
   */
  nodes(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
  /**
   * The edges in this collection, optionally filtered.
   *
   * @param criterion — a query object or predicate; omit for all edges
   * @returns a new collection of edges
   *
   * @example
   * console.log(eles.edges().map(ele => ele.id())); // ["ab","bc"]
   */
  edges(criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, EdgeData>;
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
  getElementById(id: string): Collection<NodeData, EdgeData, Data>;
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
  absoluteComplement(): Collection<NodeData, EdgeData>;
  complement: this['absoluteComplement'];
  abscomp: this['absoluteComplement'];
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
  diff<OtherData = Data>(other: Collection<NodeData, EdgeData, OtherData>): {
    left: Collection<NodeData, EdgeData, Data>;
    right: Collection<NodeData, EdgeData, OtherData>;
    both: Collection<NodeData, EdgeData, Data>;
  };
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
  reduce<T>(fn: (acc: T, ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>) => T, initial: T): T;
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
  max(valFn: (ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>) => number, thisArg?: unknown): {
    value: number;
    ele: Collection<NodeData, EdgeData, Data> | undefined;
  };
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
  min(valFn: (ele: Collection<NodeData, EdgeData, Data>, i: number, eles: Collection<NodeData, EdgeData, Data>) => number, thisArg?: unknown): {
    value: number;
    ele: Collection<NodeData, EdgeData, Data> | undefined;
  };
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
  position(dim?: string | Position, value?: number): Position | number | undefined | this;
  modelPosition: this['position'];
  point: this['position'];
  /**
   * Set every node's position, from a constant or per-element function.
   *
   * @param pos — a `{ x, y }` for all of them, or `( ele, i) => ( { x, y })`
   * @returns this collection, for chaining
   * @example
   * cy.nodes().positions((node, i) => ({ x: i * 50, y: 0 }));
   * console.log(cy.getElementById('b').position('x')); // 50
   */
  positions(pos: Position | ElePositionFn<NodeData, EdgeData, Data>): this;
  modelPositions: this['positions'];
  points: this['positions'];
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
  animate(opts: AnimateOptions): this;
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
  animation(opts: AnimateOptions): AnimationHandle;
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
  delay(duration: number, complete?: () => void): this;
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
  delayAnimation(duration: number, complete?: () => void): AnimationHandle;
  /**
   * True when any of these elements has a running animation.
   *
   * @returns whether **any** element here is animating — not whether all
   *   are, and not whether the viewport is (that is `cy.animated()`)
   *
   * @example
   * console.log(eles.animated()); // false
   */
  animated(): boolean;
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
  stop(jumpToEnd?: boolean): this;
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
  shift(dim: string | Position, value?: number): this;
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
  relativePosition(dim?: string | Position, value?: number): Position | number | undefined | this;
  relativePoint: this['relativePosition'];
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
  renderedPosition(dim?: string | Position, value?: number): Position | number | undefined | this;
  renderedPoint: this['renderedPosition'];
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
  width(): number | undefined;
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
  height(): number | undefined;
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
  data(key: FirstClassKey): IfTyped<NodeData, EdgeData, string | undefined, unknown>;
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
  data<K extends keyof Data & string>(key: K): IfTyped<NodeData, EdgeData, Data[K] | undefined, unknown>;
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
  data<K extends keyof Data & string>(key: K, value: IfTyped<NodeData, EdgeData, Data[K], unknown>): this;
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
  data(patch: IfTyped<NodeData, EdgeData, Partial<Data>, Record<string, unknown>>): this;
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
  attr: this['data'];
  removeAttr: this['removeData'];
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
  scratch(...args: [] | [key: string] | [key: string, value: unknown] | [patch: Record<string, unknown>]): unknown;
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
  css: this['style'];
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
  removeCss: this['removeStyle'];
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
  renderedStyle(name?: string): unknown;
  renderedCss: this['renderedStyle'];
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
  numericStyle(name: string): number | undefined;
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
  effectiveOpacity(): number | undefined;
  /**
   * Whether the first element is fully transparent — its effective
   * opacity, with compound ancestors folded in, is exactly 0.
   *
   * @returns true when invisible through opacity
   *
   * @example
   * console.log(eles.transparent()); // false
   */
  transparent(): boolean;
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
  takesUpSpace(): boolean;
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
  interactive(): boolean;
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
  label(): string | undefined;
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
  padding(): number | undefined;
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
  paddedWidth(): number | undefined;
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
  paddedHeight(): number | undefined;
  /**
   * The full drawn width including the border — padded width plus the
   * border width.  This is the box bounds and endpoint clipping use.
   *
   * @returns the outer width, or undefined when empty or removed
   *
   * @example
   * console.log(eles.outerWidth()); // 30
   */
  outerWidth(): number | undefined;
  /**
   * The full drawn height including the border.
   *
   * @returns the outer height, or undefined when empty or removed
   *
   * @example
   * console.log(eles.outerHeight()); // 30
   */
  outerHeight(): number | undefined;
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
  boundingBox(options?: {
    includeLabels?: boolean;
  }): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  };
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
  };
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
  renderedBoundingBox(options?: {
    includeLabels?: boolean;
  }): {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    w: number;
    h: number;
  };
  renderedBoundingbox: this['renderedBoundingBox'];
  /**
   * `width()` scaled by the current zoom — the on-screen width in CSS px.
   *
   * @returns the rendered width, or undefined when empty or removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedWidth()); // 60
   */
  renderedWidth(): number | undefined;
  /**
   * `height()` scaled by the current zoom.
   *
   * @returns the rendered height, or undefined when empty or removed
   *
   * @example
   * cy.zoom(2);
   * console.log(cy.getElementById('a').renderedHeight()); // 60
   */
  renderedHeight(): number | undefined;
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
  renderedOuterWidth(): number | undefined;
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
  renderedOuterHeight(): number | undefined;
  private _rendered;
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
  midpoint(): Position | undefined;
  /**
   * `midpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered midpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedMidpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedMidpoint(): Position | undefined;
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
  sourceEndpoint(): Position | undefined;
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
  targetEndpoint(): Position | undefined;
  /**
   * `sourceEndpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedSourceEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedSourceEndpoint(): Position | undefined;
  /**
   * `targetEndpoint()` in rendered (CSS px) space.
   *
   * @returns the rendered endpoint, or undefined for non-edges
   *
   * @example
   * const point = cy.getElementById('ab').renderedTargetEndpoint();
   * console.log(Number.isFinite(point.x)); // true
   */
  renderedTargetEndpoint(): Position | undefined;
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
  controlPoints(): Position[] | undefined;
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
  renderedControlPoints(): Position[] | undefined;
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
  segmentPoints(): Position[] | undefined;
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
  renderedSegmentPoints(): Position[] | undefined;
  /**
   * Whether the first element is selected.
   *
   * @returns true when selected
   *
   * @example
   * console.log(eles.selected()); // false
   */
  selected(): boolean;
  /**
   * Whether the first element may be selected by the user.  The
   * graph-wide `cy.autounselectify()` overrides this for user gestures.
   *
   * @returns true when selectable
   *
   * @example
   * console.log(eles.selectable()); // true
   */
  selectable(): boolean;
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
  select(): this;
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
  unselect(): this;
  deselect: this['unselect'];
  /**
   * Make these elements selectable.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.selectify();
   * console.log(node.selectable()); // true
   */
  selectify(): this;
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
  unselectify(): this;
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
  grabbable(): boolean;
  /**
   * Whether the first element is currently held by a drag gesture.
   *
   * @returns true while grabbed
   *
   * @example
   * console.log(eles.grabbed()); // false
   */
  grabbed(): boolean;
  /**
   * Make these elements grabbable.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.grabify();
   * console.log(node.grabbable()); // true
   */
  grabify(): this;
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
  ungrabify(): this;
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
  visible(): boolean;
  /**
   * The complement of `visible()`.
   *
   * @returns true when the first element does not draw
   *
   * @example
   * console.log(eles.hidden()); // false
   */
  hidden(): boolean;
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
  show(): this;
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
  hide(): this;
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
  locked(): boolean;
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
  lock(): this;
  /**
   * Unlock these elements.
   *
   * @returns this collection, for chaining
   * @example
   * const node = cy.getElementById('a');
   * node.unlock();
   * console.log(node.locked()); // false
   */
  unlock(): this;
  /**
   * Whether the first element is in the transient pressed ("active") state.
   *
   * @returns the pressed flag the pointer layer sets while a press is
   *   held — transient interaction state, not a persisted property
   *
   * @example
   * console.log(eles.active()); // false
   */
  active(): boolean;
  /**
   * Whether dragging the first element pans the graph instead of grabbing it.
   *
   * @returns the raw pannable flag; because pannable overrides grabbable,
   *   a true here forces `grabbable()` false
   *
   * @example
   * console.log(eles.pannable()); // false
   */
  pannable(): boolean;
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
  panify(): this;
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
  unpanify(): this;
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
  emphasized(): boolean;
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
  remove(): Collection<NodeData, EdgeData, Data>;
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
  }): this;
  /**
   * The source node of the first edge.
   *
   * @returns the source node, or an empty collection for a non-edge
   *
   * @example
   * console.log(cy.getElementById('ab').source().id()); // 'a'
   */
  source(): Collection<NodeData, EdgeData, NodeData>;
  /**
   * The target node of the first edge.
   *
   * @returns the target node, or an empty collection for a non-edge
   *
   * @example
   * console.log(cy.getElementById('ab').target().id()); // 'b'
   */
  target(): Collection<NodeData, EdgeData, NodeData>;
  /**
   * The source nodes of every edge in the collection, deduped.
   *
   * @returns the source nodes
   *
   * @example
   * console.log(eles.sources().map(ele => ele.id())); // ["a","b"]
   */
  sources(): Collection<NodeData, EdgeData, NodeData>;
  /**
   * The target nodes of every edge in the collection, deduped.
   *
   * @returns the target nodes
   *
   * @example
   * console.log(eles.targets().map(ele => ele.id())); // ["b","c"]
   */
  targets(): Collection<NodeData, EdgeData, NodeData>;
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
  connectedEdges(criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, EdgeData>;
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
  connectedNodes(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  outgoers(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  incomers(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  neighborhood(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
  openNeighborhood: this['neighborhood'];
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
  closedNeighborhood(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  parent(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  parents(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
  ancestors: this['parents'];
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
  children(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  descendants(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  collapse(timing?: Pick<AnimateOptions, 'duration' | 'easing'>): this;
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
  expand(timing?: Pick<AnimateOptions, 'duration' | 'easing'>): this;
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
  siblings(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
  /**
   * The collection's nodes without a parent.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the parentless nodes
   *
   * @example
   * console.log(eles.orphans().map(ele => ele.id())); // ["a","b","c"]
   */
  orphans(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  nonorphans(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  commonAncestors(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
  /**
   * Whether the first element is a node with at least one child.
   *
   * @returns true for a parent node; false for edges and for
   *   removed elements, which are nodes of no hierarchy
   *
   * @example
   * console.log(eles.isParent()); // false
   */
  isParent(): boolean;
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
  isChildless(): boolean;
  /**
   * Whether the first element is a node with a parent.
   *
   * @returns true for a node with a parent; false for edges and removed
   * elements
   *
   * @example
   * console.log(eles.isChild()); // false
   */
  isChild(): boolean;
  /** Whether the first live node is a collapsed compound parent.
   *
   * @returns true from collapse start until expansion completes; false
   *   for leaves, edges and removed elements
   *
   * @example
   * console.log(eles.collapsed()); // false
   */
  collapsed(): boolean;
  /** Whether the first live node has a collapsed strict ancestor.
   * The collapsed parent itself answers false.
   *
   * @returns true when the node is a descendant of a collapsed parent
   *
   * @example
   * console.log(eles.insideCollapsed()); // false
   */
  insideCollapsed(): boolean;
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
  isOrphan(): boolean;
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
  roots(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
  /**
   * Collection nodes with no non-loop outgoing edge.
   * @param criterion — an optional query object or predicate applied to
   *   the result, exactly as `filter()` takes it
   * @returns the sink nodes
   *
   * @example
   * console.log(eles.leaves().map(ele => ele.id())); // ["c"]
   */
  leaves(criterion?: FilterLike<NodeData, EdgeData, NodeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, NodeData>;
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
  successors(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  predecessors(criterion?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  edgesWith(others: Collection): Collection<NodeData, EdgeData, EdgeData>;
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
  edgesTo(others: Collection): Collection<NodeData, EdgeData, EdgeData>;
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
  parallelEdges(criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, EdgeData>;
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
  codirectedEdges(criterion?: FilterLike<NodeData, EdgeData, EdgeData, NodeData | EdgeData>): Collection<NodeData, EdgeData, EdgeData>;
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
  components(root?: Collection | null): Collection<NodeData, EdgeData>[];
  componentsOf: this['components'];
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
  component(): Collection<NodeData, EdgeData>;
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
  layoutDimensions(options?: {
    nodeDimensionsIncludeLabels?: boolean;
  }): {
    w: number;
    h: number;
  };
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
  layoutPositions(layout: object, options: LayoutBaseOptions, fn: (node: Collection<NodeData, EdgeData, Data>, i: number) => Position): this;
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
  layout(options: LayoutOptions): ReturnType<Core['layout']>;
  makeLayout: this['layout'];
  createLayout: this['layout'];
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
  breadthFirstSearch(...args: SearchArgs): SearchResult;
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
  depthFirstSearch(...args: SearchArgs): SearchResult;
  bfs: this['breadthFirstSearch'];
  dfs: this['depthFirstSearch'];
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
  dijkstra(root: Collection, weight?: WeightFn, directed?: boolean): DijkstraResult;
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
  aStar(options?: AStarOptions): AStarResult;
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
  bellmanFord(options?: BellmanFordOptions): BellmanFordResult;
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
  floydWarshall(options?: FloydWarshallOptions): AlgoRun<FloydWarshallResult>;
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
  kruskal(weight?: WeightFn): Collection<NodeData, EdgeData>;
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
  tarjanStronglyConnected(): TarjanStronglyConnectedResult;
  tsc: this['tarjanStronglyConnected'];
  tscc: this['tarjanStronglyConnected'];
  tarjanStronglyConnectedComponents: this['tarjanStronglyConnected'];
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
  hopcroftTarjanBiconnected(): HopcroftTarjanBiconnectedResult;
  htbc: this['hopcroftTarjanBiconnected'];
  htb: this['hopcroftTarjanBiconnected'];
  hopcroftTarjanBiconnectedComponents: this['hopcroftTarjanBiconnected'];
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
  hierholzer(...args: HierholzerArgs): HierholzerResult;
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
  kargerStein(): KargerSteinResult;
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
  pageRank(options?: PageRankOptions): AlgoRun<PageRankResult>;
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
  degreeCentrality(options?: DegreeCentralityOptions): DegreeCentralityResult;
  dc: this['degreeCentrality'];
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
  degreeCentralityNormalized(options?: DegreeCentralityOptions): DegreeCentralityNormalizedResult;
  dcn: this['degreeCentralityNormalized'];
  degreeCentralityNormalised: this['degreeCentralityNormalized'];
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
  closenessCentrality(options?: ClosenessCentralityOptions): number;
  cc: this['closenessCentrality'];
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
  closenessCentralityNormalized(options?: ClosenessCentralityOptions): AlgoRun<ClosenessCentralityNormalizedResult>;
  ccn: this['closenessCentralityNormalized'];
  closenessCentralityNormalised: this['closenessCentralityNormalized'];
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
  betweennessCentrality(options?: BetweennessCentralityOptions): AlgoRun<BetweennessCentralityResult>;
  bc: this['betweennessCentrality'];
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
  katzCentrality(options?: KatzCentralityOptions): AlgoRun<KatzCentralityResult>;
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
  triangleCount(options?: TriangleCountOptions): AlgoRun<TriangleCountResult>;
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
  neighborhoodSimilarity(options?: NeighborhoodSimilarityOptions): AlgoRun<NeighborhoodSimilarityResult>;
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
  simRank(options?: SimRankOptions): AlgoRun<SimRankResult>;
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
  randomWalkWithRestart(options?: RandomWalkWithRestartOptions): AlgoRun<RandomWalkWithRestartResult>;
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
  randomWalkWithRestartProximity(options?: RandomWalkWithRestartOptions): AlgoRun<RandomWalkWithRestartProximityResult>;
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
  heatDiffusion(options?: HeatDiffusionOptions): AlgoRun<HeatDiffusionResult>;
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
  heatKernel(options?: HeatDiffusionOptions): AlgoRun<HeatKernelResult>;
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
  effectiveResistance(options?: EffectiveResistanceOptions): AlgoRun<EffectiveResistanceResult>;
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
  motifCensus(options?: MotifCensusOptions): AlgoRun<MotifCensusResult>;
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
  kMeans(options?: KClusteringOptions): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]>;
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
  kMedoids(options?: KClusteringOptions): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]>;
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
  fuzzyCMeans(options?: KClusteringOptions): AlgoRun<FuzzyCMeansResult>;
  fcm: this['fuzzyCMeans'];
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
  hierarchicalClustering(options?: HierarchicalClusteringOptions): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]>;
  hca: this['hierarchicalClustering'];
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
  markovClustering(options?: MarkovClusteringOptions): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]>;
  mcl: this['markovClustering'];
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
  affinityPropagation(options?: AffinityPropagationOptions): AlgoRun<Collection<NodeData, EdgeData, NodeData>[]>;
  ap: this['affinityPropagation'];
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
  degree(includeLoops?: boolean): number | undefined;
  /**
   * The first element's out-degree, in O(1).  Singular, like `degree()`.
   *
   * @param includeLoops — whether self-loops count
   * @returns the out-degree, or undefined when not a live node
   *
   * @example
   * console.log(eles.outdegree()); // 1
   */
  outdegree(includeLoops?: boolean): number | undefined;
  /**
   * The first element's in-degree, in O(1).  Singular, like `degree()`.
   *
   * @param includeLoops — whether self-loops count
   * @returns the in-degree, or undefined when not a live node
   *
   * @example
   * console.log(eles.indegree()); // 0
   */
  indegree(includeLoops?: boolean): number | undefined;
  /**
   * The smallest total degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the minimum degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.minDegree()); // 1
   */
  minDegree(includeLoops?: boolean): number | undefined;
  /**
   * The largest total degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the maximum degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.maxDegree()); // 2
   */
  maxDegree(includeLoops?: boolean): number | undefined;
  /**
   * The smallest in-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the minimum in-degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.minIndegree()); // 0
   */
  minIndegree(includeLoops?: boolean): number | undefined;
  /**
   * The largest in-degree among the collection's nodes.
   *
   * @param includeLoops — whether self-loops count
   * @returns the maximum in-degree, or undefined when there are no nodes
   *
   * @example
   * console.log(eles.maxIndegree()); // 1
   */
  maxIndegree(includeLoops?: boolean): number | undefined;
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
  minOutdegree(includeLoops?: boolean): number | undefined;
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
  maxOutdegree(includeLoops?: boolean): number | undefined;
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
  totalDegree(includeLoops?: boolean): number;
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
  on(events: string, callback?: EventHandler<NodeData, EdgeData>): this;
  addListener: this['on'];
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
  one(events: string, callback?: EventHandler<NodeData, EdgeData>): this;
  once: this['one'];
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
  off(events: string, callback?: EventHandler<NodeData, EdgeData>): this;
  removeListener: this['off'];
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
  emit(events: string, extraParams?: unknown[]): this;
  trigger: this['emit'];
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
  promiseOn(events: string): Promise<Event<NodeData, EdgeData>>;
  pon: this['promiseOn'];
}
//#endregion
//#region src/columnar.d.mts
/** Options for {@link toColumnarElements}. */
interface ToColumnarOptions {
  /**
   * Carry what the payload names but does not hold as **node references**
   * instead of throwing: an edge endpoint or a node parent that is not a node
   * in the payload goes into the result's `refs`, indexed past its own nodes,
   * to be resolved against the graph the payload loads into. This is how a
   * chunk of a progressive `cy.load()` carries its cut edges in the columnar
   * and wire forms. Default false: the payload must be self-contained.
   */
  refs?: boolean;
}
/**
 * Convert element definitions to a compact columnar payload for bulk loading
 * or binary serialization. Node fields use typed arrays, and edge endpoints
 * refer to indices in the payload's node list.
 *
 * This form does not preserve `locked`, `grabbable` or `pannable` overrides.
 * Pass definitions directly to the constructor when those flags must survive.
 * Use the `refs` option to include references to nodes already in the graph.
 *
 * @param defs — one element, an array, or `{ nodes, edges }`
 * @param options — `{ refs }`: carry endpoints and parents the payload does
 * not hold as node references rather than throwing
 * @returns the equivalent columnar payload — self-contained, or with `refs`
 * when that option is on and something was referenced
 * @throws if an edge lacks a source or target; without `refs`, also if an
 * edge names a source or target that is not a node in the same payload —
 * columnar payloads are self-contained unless they carry references; and on
 * an unknown option
 *
 * @example
 * const columns = cytoscape.toColumnarElements([{ data: { id: 'new' } }]);
 * console.log(cy.add(columns).length); // 1
 */
declare const toColumnarElements: (defs: ElementsDefinition | ElementDefinition, options?: ToColumnarOptions) => ColumnarElements;
//#endregion
//#region src/store/patch.d.mts
/**
 * How a patch treats the live elements its payload does not name:
 * `'reconcile'` removes them (the payload is the new state), `'merge'`
 * keeps them (the payload is a set of upserts).
 */
type PatchMode = 'reconcile' | 'merge';
//#endregion
//#region src/core/patch.d.mts
/** Options for `cy.patch()`. */
interface PatchOptions {
  /**
   * `'reconcile'` (the default): the payload is the new state, and a live
   * element it does not name is removed.  `'merge'`: the payload is a set
   * of upserts, and a live element it does not name is kept — a
   * definition-form payload may then name kept nodes as endpoints and
   * parents.
   */
  mode?: PatchMode;
}
/**
 * What a patch did — returned by `cy.patch()` and carried by its `patch`
 * event as `event.diff`.  An edge the payload rewired (the same id, a new
 * source or target) is in both `removed` and `added`, since it was removed
 * and re-added; an element is never in `updated` and either of the others.
 */
interface PatchDiff<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  /** the elements the patch added, nodes before edges, in payload order */
  added: Collection<NodeData, EdgeData>;
  /** the elements it removed, cascades included (the incident edges and
   * descendants of a removed node); removed elements keep their `id()`
   * and `group()` */
  removed: Collection<NodeData, EdgeData>;
  /** the surviving elements it changed — data, position, parent or
   * miniature state — nodes before edges, in payload order */
  updated: Collection<NodeData, EdgeData>;
}
//#endregion
//#region src/core/load.d.mts
/** Options for `cy.load()`. */
interface LoadOptions {
  /**
   * Fit the viewport **once**, to the first chunk, and then hold it —
   * a load never re-fits per chunk, so the screen does not jump as the
   * graph fills in.  Default: true for an initial load (one that starts
   * on an instance holding no elements), false for a load into a
   * populated graph.
   */
  fit?: boolean;
  /** the rendered-space padding of that fit, in px (default 0, as `cy.fit()`) */
  padding?: number;
}
/** How far a load has got: the chunks ingested and the elements they added. */
interface LoadProgress {
  /** chunks ingested so far (1 on the first `loadchunk`) */
  chunks: number;
  /** nodes added by this load so far */
  nodes: number;
  /** edges added by this load so far */
  edges: number;
}
/**
 * The promise `cy.load()` returns: it resolves with the final
 * {@link LoadProgress} once the source is exhausted and the last chunk is
 * ingested. Call `cancel()` to stop an unfinished load.
 */
type LoadRun = Promise<LoadProgress> & {
  /**
   * Stop pulling chunks: the promise rejects with a `CancelledError`, the
   * source's iterator is closed (`return()`), `loadstop` fires with
   * `cancelled: true`, and every chunk already ingested stays.
   *
   * @returns true when the load was still running and is now cancelled;
   *   false when it had already settled
   */
  cancel(): boolean;
};
//#endregion
//#region src/event.d.mts
/** The DOM event a gesture came from, when there was one. */
type NativeEvent = globalThis.Event;
/**
 * What an event can target: the core for core-level events (viewport
 * gestures, `layoutstart`, graph `data`), or a one-element collection for
 * element events. Typed by the instance's data shapes, untyped by default.
 */
type EventTarget<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = Core<NodeData, EdgeData> | Collection<NodeData, EdgeData> | AnnotationCollection;
/** The fields an emit may carry. */
interface EventProps {
  type?: string;
  /** Hit part on an authored annotation; caption overflow reports label. */
  annotationPart?: 'body' | 'label';
  target?: EventTarget;
  cy?: Core;
  /** model-space position, for pointer-derived events */
  position?: Position;
  /** rendered-space position; derived from `position` when omitted */
  renderedPosition?: Position;
  /** the DOM event behind a gesture  */
  originalEvent?: NativeEvent;
  /** the layout instance, on `layoutstart`/`layoutready`/`layoutstop` */
  layout?: unknown;
  /**
   * on `layoutstop`: true when the run was abandoned by `layout.cancel()` or
   * `cy.destroy()` rather than finished or stopped; on `loadstop`, when the
   * load was cancelled
   */
  cancelled?: boolean;
  /** on `patch`: what the patch added, removed and updated  */
  diff?: PatchDiff;
  /**
   * on `loadstart`/`loadchunk`/`loadready`/`loadstop`: how far the load has
   * got
   */
  progress?: LoadProgress;
  timeStamp?: number;
}
/**
 * An event. Handlers receive one of these; `cy.emit()` and `eles.emit()`
 * accept either a type string or a props object, and build it.
 *
 * @see Core#on for what a name may be, and which names never fire
 */
declare class Event<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  /**
   * the event type, e.g. `'tap'` — never namespaced
   *
   * @example
   * console.log(event.type); // "example"
   */
  type: string;
  /**
   * the core for core-level events, the element for element events
   *
   * @example
   * console.log(event.target === cy); // true
   */
  target?: EventTarget<NodeData, EdgeData>;
  /**
   * the core the event was raised on
   *
   * @example
   * console.log(event.cy === cy); // true
   */
  cy?: Core<NodeData, EdgeData>;
  /** Hit part on an authored annotation event.
   * @example
   * console.log(event.annotationPart); // undefined
   */
  annotationPart?: 'body' | 'label';
  /**
   * model-space position, on pointer-derived events
   *
   * @example
   * console.log(event.position); // undefined
   */
  position?: Position;
  /**
   * rendered-space position; derived from `position` and the viewport
   *
   * @example
   * console.log(event.renderedPosition); // undefined
   */
  renderedPosition?: Position;
  /**
   * the DOM event behind a gesture, when there was one
   *
   * @example
   * console.log(event.originalEvent); // undefined
   */
  originalEvent?: NativeEvent;
  /**
   * the layout instance, on the layout lifecycle events
   *
   * @example
   * console.log(event.layout); // undefined
   */
  layout?: unknown;
  /**
   * on `layoutstop`, whether the run was cancelled; on `loadstop`, whether
   * the load was
   *
   * @example
   * console.log(event.cancelled); // undefined
   */
  cancelled?: boolean;
  /**
   * on `patch`, what the patch added, removed and updated
   *
   * @example
   * console.log(event.diff); // undefined
   */
  diff?: PatchDiff<NodeData, EdgeData>;
  /** on the load lifecycle events, the chunks and elements so far
   *
   * @example
   * console.log(event.progress); // undefined
   */
  progress?: LoadProgress;
  /**
   * when the event was built, `Date.now()` unless the caller supplied one
   *
   * @example
   * console.log(Number.isFinite(event.timeStamp)); // true
   */
  timeStamp: number;
  /**
   * Whether `preventDefault()` was called on this event. This flag concerns
   * the browser's default behaviour, such as page scrolling. Use the core's
   * interaction controls to disable graph selection, dragging or box
   * selection.
   *
   * @example
   * console.log(event.isDefaultPrevented()); // false
   */
  isDefaultPrevented: () => boolean;
  /**
   * Whether `stopPropagation()` has been called — read by the compound
   * bubbling walk, where it halts the phase sequence.
   *
   * @example
   * console.log(event.isPropagationStopped()); // false
   */
  isPropagationStopped: () => boolean;
  /**
   * Build an event.
   *
   * @param props — the fields to carry; `type` is required in practice and
   *   defaults to the empty string so a malformed emit is inert rather than
   *   throwing inside a handler loop
   */
  constructor(props?: EventProps);
  /**
   * Prevent the original browser event's default behaviour when one is
   * attached, for example page scrolling. This does not disable graph
   * selection or dragging; use core controls such as `autounselectify()`,
   * `autoungrabify()` and `boxSelectionEnabled()` for graph gestures.
   *
   * @example
   * event.preventDefault();
   * console.log(event.isDefaultPrevented()); // true
   */
  preventDefault(): void;
  /**
   * Stop the event bubbling to further phases: the remaining ancestors and
   * the core do not see it. Returning `false` from a handler does the same.
   * With `originalEvent` attached this also calls the DOM event's
   * `stopPropagation()`, so an outer DOM listener stops seeing it too.
   *
   * @example
   * event.stopPropagation();
   * console.log(event.isPropagationStopped()); // true
   */
  stopPropagation(): void;
}
//#endregion
//#region src/emitter.d.mts
/** An event handler.  `this` is the callback context the emitter's options
 * choose — the core, or the phase element during compound bubbling. */
type EventHandler<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = (this: unknown, event: Event<NodeData, EdgeData>, ...extraParams: unknown[]) => unknown;
/** A registered listener. */
interface Listener<TQualifier = unknown> {
  /** the event type, matched whole (no namespace splitting) */
  type: string;
  callback: EventHandler;
  /** what restricts this listener — an element ref or a predicate */
  qualifier?: TQualifier | null;
  /** remove after the first matching emit */
  one?: boolean;
}
/** The hooks that make one emitter behave as v4's qualified-listener model;
 * `events.mts` supplies all four. */
interface EmitterOptions<TContext, TQualifier> {
  /** the emitter context — the core */
  context: TContext;
  /** whether two qualifiers denote the same restriction, for `off()` */
  qualifierCompare(q1: TQualifier | null | undefined, q2: TQualifier | null | undefined): boolean;
  /** whether this listener should fire for this event (the phase rules) */
  eventMatches(context: TContext, listener: Listener<TQualifier>, event: Event): boolean;
  /** fill in fields every event carries (`cy`, a default `target`) */
  addEventFields(context: TContext, props: EventProps): void;
  /** what `this` is inside the callback (v3's currentTarget semantics) */
  callbackContext(context: TContext, listener: Listener<TQualifier>, event: Event): unknown;
}
/** Anything `emit()` accepts: one or more space-separated type names, a
 * props object, or an already-built event (the bubbling walk re-emits one). */
type EmitInput = string | EventProps | Event;
/**
 * The one emitter a v4 core owns (round 41.2).
 *
 * @see makeCoreEmitter in `events.mts`, which is the only place one is built
 */
declare class Emitter<TContext = unknown, TQualifier = unknown> {
  /** every listener on this core, in registration order */
  listeners: Listener<TQualifier>[];
  /** emit depth, so `off()` during an emit copies rather than mutates */
  emitting: number;
  private opts;
  /**
   * @param opts — the context and the four matching hooks
   */
  constructor(opts: EmitterOptions<TContext, TQualifier>);
  /**
   * Register a listener for one or more space-separated event names.
   *
   * @param events — the name(s); any name is legal, and one v4 never emits
   *   simply never fires
   * @param qualifier — the restriction, or null for an unqualified listener
   * @param callback — the handler; a non-function is ignored, so
   *   `cy.on( 'tap' )` registers nothing rather than throwing
   * @param one — remove the listener after its first matching emit
   * @returns this emitter
   */
  on(events: string, qualifier?: TQualifier | null, callback?: EventHandler, one?: boolean): this;
  /**
   * Register a listener that fires at most once.
   *
   * @param events — the name(s)
   * @param qualifier — the restriction, or null
   * @param callback — the handler
   * @returns this emitter
   */
  one(events: string, qualifier?: TQualifier | null, callback?: EventHandler): this;
  /**
   * Remove listeners.  A listener matches when its type matches (or `events`
   * is `'*'`), its qualifier compares equal (when one is given), and its
   * callback is identical (when one is given).
   *
   * @param events — the name(s), or `'*'` for every type
   * @param qualifier — restrict the removal to this qualifier
   * @param callback — restrict the removal to this handler
   * @returns this emitter
   */
  off(events: string, qualifier?: TQualifier | null, callback?: EventHandler): this;
  /**
   * Remove every listener on this core.
   *
   * @returns this emitter
   */
  removeAllListeners(): this;
  /**
   * Emit one or more events.
   *
   * @param events — space-separated names, a props object, or a built event
   * @param extraParams — extra arguments passed to each handler after the
   *   event; a non-array is wrapped
   * @returns this emitter
   */
  emit(events: EmitInput, extraParams?: unknown): this;
  /** Build an event from props, letting the options fill in `cy`/`target`. */
  private build;
  /** Run one event past the listener list as it stood when the emit began. */
  private emitOne;
}
//#endregion
//#region src/annotation-geometry.d.mts
/** An axis-aligned model-space box. */
interface AnnotationBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
}
//#endregion
//#region src/annotations.d.mts
/** A predicate over one annotation and its insertion-order index. */
type AnnotationPredicate = (annotation: AnnotationCollection, index: number) => boolean;
/** Separate ordered collection of authored annotations, with first-item reads and atomic bulk writes. */
declare class AnnotationCollection implements Iterable<AnnotationCollection> {
  [index: number]: AnnotationCollection;
  /** Number of identities, including terminally removed handles in a retained collection.
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.length); // 1
   */
  readonly length: number;
  /** Iterate one annotation at a time. @returns an iterator */
  [Symbol.iterator](): Iterator<AnnotationCollection>;
  /** Apply a callback in paint order.
   * @param callback — receives handle and index
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * annotations.forEach(() => count++);
   * console.log(count); // 1
   */
  forEach(callback: (annotation: AnnotationCollection, index: number) => void): this;
  /** Materialize callback results.
   * @param callback — receives handle and index
   * @returns mapped values
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.map(a => a.id())); // ["note"]
   */
  map<T>(callback: (annotation: AnnotationCollection, index: number) => T): T[];
  /** The first handle or an empty collection.
   * @returns a collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.first().id()); // 'note'
   */
  first(): AnnotationCollection;
  /** Whether this collection contains no identities.
   * @returns true when empty
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.empty()); // false
   */
  empty(): boolean;
  /** Immutable identity, retained after removal.
   * @returns the first ID or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.id()); // 'note'
   */
  id(): string | undefined;
  /** Built-in kind; metadata named kind is independent.
   * @returns first built-in kind or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.kind()); // 'shape'
   */
  kind(): AnnotationDefinition['kind'] | undefined;
  /** First structural paint tier.
   * @returns the layer or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.layer()); // 'foreground'
   */
  layer(): 'background' | 'foreground' | undefined;
  /** Whether the first identity is terminally removed.
   * @returns true for removed or empty
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.removed()); // false
   */
  removed(): boolean;
  /** Filter by predicate or structured kind, layer, state and metadata query.
   * @param query — filter, preserving order
   * @returns matching identities
   * @throws for unknown query keys
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.filter({ kind: 'shape' }).length); // 1
   */
  filter(query: AnnotationPredicate | AnnotationQuery): AnnotationCollection;
  /** Read application metadata plus immutable id.
   * @returns a shallow snapshot or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.data().id); // 'note'
   */
  data(): Record<string, unknown> | undefined;
  /** Read one application field.
   * @param key — field name
   * @returns value or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.data('id')); // 'note'
   */
  data(key: string): unknown;
  /** Replace one application field on every live identity.
   * @param key — field name
   * @param value — undefined removes a field
   * @returns this collection
   * @throws for a changed identity
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data('score', 9);
   * console.log(annotations.data('score')); // 9
   */
  data(key: string, value: unknown): this;
  /** Merge application fields once per annotation, suppressing unchanged values by identity.
   * @param patch — fields to replace
   * @returns this collection
   * @throws for changed identities, before any writes
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data({ score: 9 });
   * console.log(annotations.data('score')); // 9
   */
  data(patch: Record<string, unknown>): this;
  /** Clear application fields while preserving identity.
   * @param names — optional whitespace-separated keys
   * @returns this collection
   * @throws when explicitly removing id
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data('score', 9);
   * annotations.removeData('score');
   * annotations.removeData();
   * console.log(annotations.data('score')); // undefined
   */
  removeData(names?: string): this;
  /** Read the resolved center in model pixels.
   * @returns first position or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.position({ x: 20, y: 10 });
   * console.log(annotations.position().x); // 20
   */
  position(): Position | undefined;
  /** Move every unlocked annotation, detaching its live attachment.
   * @param position — model center
   * @returns this collection
   * @throws for invalid geometry before mutation
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.position({ x: 20, y: 10 });
   * console.log(annotations.position().x); // 20
   */
  position(position: Position): this;
  /** Authored width, unaffected by text wrapping.
   * @returns first width or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.width()); // 40
   */
  width(): number | undefined;
  /** Authored height, unaffected by text wrapping.
   * @returns first height or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.height()); // 20
   */
  height(): number | undefined;
  /** Read authored caption text.
   * @returns first text or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.text('new caption');
   * console.log(annotations.text()); // 'new caption'
   */
  text(): string | undefined;
  /** Replace authored text on text-bearing annotations.
   * @param text — displayed caption
   * @returns this collection
   * @throws on kinds with no authored text
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.text('new caption');
   * console.log(annotations.text()); // 'new caption'
   */
  text(text: string): this;
  /** Read the first image resource URL.
   * @returns URL or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'image' });
   * annotations.image('image.png');
   * console.log(annotations.image()); // 'image.png'
   */
  image(): string | undefined;
  /** Replace the image resource independently of metadata.
   * @param image — resource URL
   * @returns this collection
   * @throws on non-image kinds
   * @example
   * const annotations = cy.addAnnotation({ kind: 'image' });
   * annotations.image('image.png');
   * console.log(annotations.image()); // 'image.png'
   */
  image(image: string): this;
  /** Read a caption or line-end attachment.
   * @param end — start/end for lines and arrows
   * @returns a copied attachment or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(annotations.attachment().targetId); // 'a'
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.attachment('start');
   */
  attachment(end?: 'start' | 'end'): AnnotationAttachment | undefined;
  /** Replace caption attachment.
   * @param attachment — validated live link
   * @returns this collection
   * @throws for invalid targets, points or cycles, leaving prior links intact
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(annotations.attachment().targetId); // 'a'
   */
  attachment(attachment: AnnotationAttachment): this;
  /** Replace one line-end attachment.
   * @param end — endpoint
   * @param attachment — validated live link
   * @returns this collection
   * @throws for invalid links
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.attachment('start', { targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(arrow.attachment('start').targetId); // 'a'
   */
  attachment(end: 'start' | 'end', attachment: AnnotationAttachment): this;
  /** Release a caption or line end at its last resolved position.
   * @param end — start/end, or omit to release all links
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * annotations.detach();
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.detach('start');
   * console.log(annotations.attachment()); // undefined
   */
  detach(end?: 'start' | 'end'): this;
  /** Validate all authored changes and attachments before replacing anything.
   * @param patch — immutable kind/identity cannot change
   * @returns this collection
   * @throws for invalid updates or removed handles
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.update({ text: 'updated' });
   * console.log(annotations.text()); // 'updated'
   */
  update(patch: AnnotationPatch): this;
  /** Resize by corners or top-left/dimensions; line bends scale, stroke and head size stay fixed.
   * @param box — non-negative model rectangle
   * @returns this collection
   * @throws before any mutation for invalid rectangles
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.resize({ x1: 0, y1: 0, w: 80, h: 40 });
   * console.log(annotations.width()); // 80
   */
  resize(box: AnnotationResize): this;
  /** Read first authored bypasses.
   * @returns a copy or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.style({ backgroundColor: '#ff0000' });
   * console.log(annotations.style()['background-color']); // '#ff0000'
   */
  style(): AnnotationStyle | undefined;
  /** Merge constants/state-conditionals into every object's bypasses.
   * @param style — applicable properties
   * @returns this collection
   * @throws for unsupported style names or values
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.style({ backgroundColor: '#ff0000' });
   * console.log(annotations.style()['background-color']); // '#ff0000'
   */
  style(style: AnnotationStyle): this;
  /** First selection state, local to this view.
   * @returns selected state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.selected()); // false
   */
  selected(): boolean;
  /** First selection permission.
   * @returns selectable state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.selectable()); // true
   */
  selectable(): boolean;
  /** First lock state, including the instance gate.
   * @returns locked state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.locked()); // false
   */
  locked(): boolean;
  /** First body-drag permission.
   * @returns grabbable state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.grabbable()); // true
   */
  grabbable(): boolean;
  /** Select every eligible annotation; application bulk selection remains explicit.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.select();
   * console.log(annotations.selected()); // true
   */
  select(): this;
  /** Clear selection.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.select().unselect();
   * console.log(annotations.selected()); // false
   */
  unselect(): this;
  /** Lock authored geometry.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.lock();
   * console.log(annotations.locked()); // true
   */
  lock(): this;
  /** Unlock authored geometry.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.lock().unlock();
   * console.log(annotations.locked()); // false
   */
  unlock(): this;
  /** Remove every identity and detach followers at their current positions.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.remove();
   * console.log(annotations.removed()); // true
   */
  remove(): this;
  /** Visible bounds, including wrapped overflow, stroke and arrow heads.
   * @param options — omit captions with includeLabels:false
   * @returns union, or an empty box
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.boundingBox({ includeLabels: false }).w); // 40
   * annotations.boundingBox();
   */
  boundingBox(options?: {
    includeLabels?: boolean;
  }): AnnotationBounds;
  /** Save first authored declaration and resolved fallback, excluding per-view selection.
   * @returns deep JSON snapshot or undefined
   * @throws with annotation ID/key for metadata that cannot round-trip
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.json().data.id); // 'note'
   */
  json(): AnnotationDefinition | undefined;
  /** Save all live annotations in collection order.
   * @returns independent JSON declarations
   * @throws for unsavable metadata
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.jsons().length); // 1
   */
  jsons(): AnnotationDefinition[];
  /** Listen only to these identities, through the shared core emitter.
   * @param events — space-separated names
   * @param callback — handler
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * annotations.on('data', () => count++);
   * annotations.data('score', 9);
   * console.log(count); // 1
   */
  on(events: string, callback: EventHandler): this;
  /** Remove annotation-qualified handlers.
   * @param events — optional names
   * @param callback — optional handler
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * const handler = () => count++;
   * annotations.on('data', handler).off('data', handler);
   * annotations.off('data');
   * annotations.off();
   * annotations.data('score', 9);
   * console.log(count); // 0
   */
  off(events?: string, callback?: EventHandler): this;
}
//#endregion
//#region src/store/annotation-table.d.mts
/** CPU-owned record. Handles retain this identity, never a reusable slot. */
interface AnnotationRecord {
  definition: AnnotationDefinition;
  alive: boolean;
  selected: boolean;
  active: boolean;
  generation: number;
  imageId?: number;
  imageUrl?: string;
}
//#endregion
//#region src/events.d.mts
/** A delegation predicate over an element event target; typed by the
 * instance's data shapes (round 140), untyped by default. */
type ElePredicate<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> = (ele: Collection<NodeData, EdgeData>) => boolean;
/** What a listener is restricted to: a single element ref, or a predicate. */
interface Qualifier {
  annotation?: AnnotationRecord;
  key?: string;
  ref?: Ref;
  fn?: ElePredicate;
}
//#endregion
//#region src/viewport.d.mts
interface ZoomOptions {
  /** New zoom level, clamped to the graph's zoomRange(). */
  level: number;
  /** model point to keep fixed while zooming */
  position?: Position;
  /** rendered (on-screen) point to keep fixed while zooming */
  renderedPosition?: Position;
}
interface Extent {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
}
//#endregion
//#region src/style.d.mts
declare class StyleEngine {
  /**
   * : styled-generation marks (gen + 1; 0 = never styled). A slot joins
   * transition diffs only when its *current* element has been styled before —
   * the first application on add is instant (v3's rule), and a recycled
   * slot's fresh generation fails the check on its own.
   */
  private styledGen;
  /**
   * How many edge runs have taken the round-67.2 bulk route.
   *
   * Internal, and not a statistic anyone needs at runtime — it exists so
   * `test/bulk-style-apply.test.mjs` can assert that the route *ran*.  Without
   * it a comparison against the per-element route passes just as well
   * when the gate declined, which is exactly what the first version of
   * that spec did: its fixture mapped `curve-style` and `label`, neither
   * of which has a narrow writer, so every assertion compared the
   * per-element path against itself.
   */
  _bulkRuns: number;
  /** Whether any bypass is declared — the zero-cost gate every touched
   * path checks first (the round-63 performance contract).
   *
   * @returns true when at least one id has a live bypass declaration
   */
  hasBypasses(): boolean;
  /**
   * Set bypass props for one live element — the sugar path behind `ele.style(
   * name, value)`. Unlike the sheet section, whose entries parse against both
   * groups because their ids may not have resolved yet, this validates
   * against the element's own group, so a wrong-group prop throws with the
   * group's own message. The slot re-applies through the normal single-slot
   * apply afterwards, which is what makes transitions and the write-funnel
   * merge ride the same path every restyle does.
   *
   * @param ref — the live element's ref (the caller validates liveness)
   * @param id — its id, the declaration key
   * @param props — prop → constant, dash-case or camelCase
   * @throws on a mapper value, a global font prop, a transition config prop,
   * a wrong-group prop, or an invalid value
   */
  setBypass(ref: Ref, id: string, props: Record<string, unknown>): void;
  /**
   * Remove bypass props for one live element — the path behind
   * `ele.removeStyle( name?)`. Removing re-applies the slot, so the
   * sheet-resolved values return through the normal funnel (transitions
   * included).
   *
   * @param ref — the live element's ref
   * @param id — its id, the declaration key
   * @param name — the prop to remove, either spelling; omit to clear the
   * element's whole declaration
   */
  removeBypass(ref: Ref, id: string, name?: string): void;
  private pendingCollapseScaleRetargets;
  private flushingCollapseScaleRetargets;
  /**
   * @param store — the columnar store whose channel columns this engine
   *   resolves style into
   */
  constructor(store: GraphStore);
  /**
   * Replace the stylesheet and re-apply it to every live element, mapped
   * channels included — as a diff against the installed sheet: only the
   * channels whose declaration changed are re-written, with the end state a
   * whole-sheet re-apply leaves.
   *
   * The sheet is a plain `{ nodes, edges, parents, core }` object of prop
   * objects — no selector blocks, no style functions. The `parents` group
   * overlays the `nodes` block under v3's `:parent` defaults.
   *
   * @param sheet — the stylesheet to install
   * @param apply — when false, compile and validate without applying; the
   * core uses this to defer the apply to the outermost `endBatch()` while
   * still throwing on a bad sheet at the call site
   * @throws on an unknown sheet key, an unknown property, or an invalid value
   */
  setSheet(sheet: Stylesheet, apply?: boolean): void;
  /**
   * The installed stylesheet, as given.  Part of `cy.json()`'s export.
   *
   * @returns the sheet object (live, not a copy — treat as read-only)
   */
  json(): Stylesheet;
  /** Re-apply the current sheet (e.g. to re-snapshot live auto-domain extents). */
  update(): void;
  private flushCollapseScaleRetargets;
}
//#endregion
//#region src/layout/pack.d.mts
interface Components {
  /** per sim-node component id (first-seen order — deterministic) */
  compOf: Int32Array;
  /** per component member count */
  sizes: Int32Array;
  count: number;
}
//#endregion
//#region src/layout/dims.d.mts
/** Slot-parallel node-local boxes, one entry per requested node. */
interface LayoutNodeDims {
  /** how many nodes the arrays describe */
  n: number;
  /** left edge relative to the node position (negative) */
  x1: Float32Array;
  /** top edge relative to the node position (negative) */
  y1: Float32Array;
  /** right edge relative to the node position */
  x2: Float32Array;
  /** bottom edge relative to the node position */
  y2: Float32Array;
  /** the widest box's width */
  maxW: number;
  /** the tallest box's height */
  maxH: number;
}
/** What a dimensions read includes. */
interface DimsOptions {
  /** union the label box into each node's box (default true here; the
   * layouts pass their `nodeDimensionsIncludeLabels`, default false) */
  includeLabels?: boolean;
  /** extra room around every node, split half per side (default 0) */
  padding?: number;
}
//#endregion
//#region src/layout/contract.d.mts
interface LayoutImpl {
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
declare class LayoutContext {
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
  private _eles;
  private _nodes;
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
  get eles(): Collection;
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
  get nodes(): Collection;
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
  refreshScope(): void;
  /** the discrete finisher ran: its lifecycle covers the run */
  _finisherUsed: boolean;
  private layout;
  private slots;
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
  constructor(cy: Core, layout: object, options: CustomLayoutOptions);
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
  nodeSlots(): number[];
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
  edgeSlots(): number[];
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
  positions(): Float32Array;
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
  endpoints(): Uint32Array;
  /**
   * O(1) degree off the CSR adjacency.
   *
   * @param slot — a node slot, as handed out by `nodeSlots()`
   * @returns its whole-graph degree, loops counted twice
   *
   * @example
   * // Inside a custom layout, ctx is supplied by the library.
   * cy.layout({ impl: { run(ctx) {
   *   const slots = ctx.nodeSlots();
   *   console.log(ctx.degreeOf(slots[0])); // 1
   * } } }).run();
   */
  degreeOf(slot: number): number;
  /**
   * The layout boxes of the scope's nodes: slot-parallel node-local extents
   * read off the size, border and label columns — the one reading every
   * built-in spaces by. Labels are included when the run's
   * `nodeDimensionsIncludeLabels` is `true` (default false), making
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
  nodeDimensions(slots?: ArrayLike<number>, options?: DimsOptions): LayoutNodeDims;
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
  boundingBox(): ReturnType<Collection['boundingBox']>;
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
  width(): number;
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
  height(): number;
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
  setPositions(slots: number[], xy: number[] | Float32Array): void;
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
  components(): Components;
  /**
   * Separate the scope's disconnected components: a one-call, translation-only
   * post-pass. Per-component bounding boxes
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
  packComponents(spacing?: number, options?: {
    bodies?: boolean;
    includeLabels?: boolean;
    positions?: Float32Array | Float64Array;
  }): void;
  /**
   * The discrete layout finisher over the scope —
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
  layoutPositions(fn: (node: Collection, i: number) => Position, overrides?: LayoutBaseOptions): void;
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
  finish(slots: number[], xy: ArrayLike<number>, overrides?: LayoutBaseOptions): void;
}
/** The wrapper cy.layout({ impl }) returns: the builtins' shape plus
 * promise() (resolves at this run's layoutstop). */
declare class CustomLayout {
  /**
   * the resolved options this run was created with
   *
   * @example
   * console.log(!!layout.options.impl); // true
   */
  options: CustomLayoutOptions;
  private cy;
  private impl;
  private donePromise;
  /**
   * Wrap a layout impl. Reached through `cy.layout( { impl })` /
   * `eles.layout( { impl })` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — must carry `impl`, a class constructed with no arguments
   * or a plain object, implementing `{ run( ctx), stop?() }`
   * @throws if `impl` is missing, or does not implement `run( ctx)`
   */
  constructor(cy: Core, options: CustomLayoutOptions);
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
  run(): this;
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
  promise(): Promise<void>;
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
  stop(): this;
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
  cancel(): this;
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
  reheat(alpha?: number): this;
}
//#endregion
//#region src/layout/grid.d.mts
/**
 * Place nodes on a regular grid, sized to fit the viewport or an explicit `boundingBox`.
 *
 * The cell-packing maths is v3's verbatim.  The default path never materializes element handles — cells come off the size and border columns by slot and land in one bulk `setPositions` write; the `sort` and `position` callbacks, which take handles by contract, fall back to the per-element path.
 */
declare class GridLayout {
  /** the resolved options this layout was created with */
  options: GridLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'grid' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: GridLayoutOptions);
  /**
   * Run the layout.  The bare call takes the columnar bulk path (one
   * dirty span, no handles) and emits `layoutstart`/`layoutready`/
   * `layoutstop` synchronously.  Any handle-demanding option — `sort`,
   * `position`, a subset scope, `animate`, `animateFilter`,
   * `transform`, or the `ready`/`stop` callbacks — routes through the
   * per-element path, which finishes with the shared `layoutPositions`
   * plumbing: under `animate: true` the nodes tween to their targets
   * and a `fit` animates the viewport to the box at the *final*
   * positions, concurrently (87.3 — previously grid ignored `animate`,
   * `animateFilter` and `transform` and never called `ready`/`stop`).
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /** Columnar path: cell sizes from the size/border columns, one bulk write. */
  private runBySlot;
  /** Per-element path for the `sort`/`position` callback options,
   * subset scopes, and the finisher plumbing (animate/transform/
   * callbacks — 87.3).  Finishes through the shared
   * `eles.layoutPositions`; `spacingFactor` is handed to it unset
   * because `cellPositions` already applied it, identically on both
   * paths. */
  private runWithHandles;
  /** The ported v3 grid cell-packing math, indexed by node ordinal. */
  private cellPositions;
  /** Scale positions about their bounding-box center (as v3 layoutPositions does). */
  private applySpacing;
}
//#endregion
//#region src/layout/preset.d.mts
/**
 * Place nodes at explicitly supplied positions.
 *
 * `positions` is a map from element id to `{ x, y }`, or a function of the node; nodes without a position keep the one they have.
 */
declare class PresetLayout {
  /** the resolved options this layout was created with */
  options: PresetLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'preset' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: PresetLayoutOptions);
  /**
   * Run the layout.  The bare call writes positions directly — the map
   * form straight to slots, one dirty span — and emits `layoutstart`/
   * `layoutready`/`layoutstop` synchronously.  With `animate`,
   * `animateFilter`, `transform` or the `ready`/`stop` callbacks
   * present, the run finishes through the shared `layoutPositions`
   * plumbing instead: under `animate: true` the nodes tween to their
   * targets and a `fit` animates the viewport to the box at the
   * *final* positions, concurrently (87.3 — previously preset ignored
   * all four and never called `ready`/`stop`).  Nodes without a
   * supplied position keep the one they have on every path.
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /** The finisher path (87.3): both forms resolve to a position per
   * node — absent entries resolve to the node's current position, so
   * an unmentioned node tweens nowhere — and the shared
   * `layoutPositions` plumbing owns animate/transform/callbacks and
   * the viewport.  `spacingFactor` is handed to it unset: the discrete
   * path ignores it (explicit positions are not scaled), and the two
   * paths must agree. */
  private runWithFinisher;
}
//#endregion
//#region src/layout/circle.d.mts
/**
 * Place nodes evenly around a single circle.
 *
 * The radius derives from the node count and spacing unless given explicitly; `sort` controls the order around the ring.
 */
declare class CircleLayout {
  /** the resolved options this layout was created with */
  options: CircleLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'circle' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: CircleLayoutOptions);
  /**
   * Run the layout: emits `layoutstart`, writes the positions, then
   * emits `layoutready`/`layoutstop`.  Under `animate: true` the nodes
   * tween to their targets and a `fit` animates the viewport to the box
   * at the *final* positions, concurrently.
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /**
   * One ring: `nodes` evenly around the centre of `bb`, at the given
   * radius, or the box's, grown under `avoidOverlap` until no two
   * overlap.
   *
   * @param nodes — the nodes, in ring order
   * @param bb — the box the ring is centred in and sized by
   * @returns the position of a node by its index in `nodes`
   */
  private ring;
}
//#endregion
//#region src/layout/concentric.d.mts
/**
 * Place nodes on concentric rings, most important innermost.
 *
 * `concentric` scores each node (degree by default) and `levelWidth` decides how wide a score band a ring covers.
 */
declare class ConcentricLayout {
  /** the resolved options this layout was created with */
  options: ConcentricLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'concentric' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: ConcentricLayoutOptions);
  /**
   * Run the layout: emits `layoutstart`, writes the positions, then
   * emits `layoutready`/`layoutstop`.  Under `animate: true` the nodes
   * tween to their targets and a `fit` animates the viewport to the box
   * at the *final* positions, concurrently.
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /**
   * One set of rings: `nodes` binned into levels by score and
   * `levelWidth`, each ring at the radius that clears its own nodes
   * and the ring inside it, about the centre of `bb`.
   *
   * @param nodes — the nodes to place
   * @param bb — the box the rings are centred in
   * @param valueOf — each node's score
   * @returns the position of a node by handle
   */
  private rings;
}
//#endregion
//#region src/layout/breadthfirst.d.mts
/**
 * Place nodes in hierarchical rows by breadth-first depth from the roots.
 *
 * `roots` is a collection (never a selector string); omitted, the roots are inferred.  `circle` lays the levels out as rings instead of rows.
 */
declare class BreadthFirstLayout {
  /** the resolved options this layout was created with */
  options: BreadthFirstLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'breadthfirst' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: BreadthFirstLayoutOptions);
  /**
   * Run the layout: emits `layoutstart`, writes the positions, then
   * emits `layoutready`/`layoutstop`.  Under `animate: true` the nodes
   * tween to their targets and a `fit` animates the viewport to the box
   * at the *final* positions, concurrently.
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /**
   * One drawing: the BFS depths from `roots` over `nodes`, the ranks
   * sorted, the overlap floors, the rows (or rings) about the centre
   * of `bb`, rotated for `direction`.
   *
   * @param eles — the scope the BFS walks
   * @param nodes — the nodes to place
   * @param roots — the roots among them
   * @param bb — the box the drawing is centred in and sized by
   * @param sizing — how the rows are spaced: `'box'` fills an explicit
   *   `boundingBox` to its edges, `'margin'` leaves v3's margin inside
   *   the viewport, and `'compact'` (a packed component, 123.4) spaces
   *   by the overlap need alone — bodies apart, `spacingFactor` the air
   *   — so a packed tree is as small as it can be drawn
   * @returns the position of a node by handle
   */
  private place;
}
//#endregion
//#region src/layout/random.d.mts
/**
 * Scatter nodes uniformly at random within the viewport or an explicit `boundingBox`.
 *
 * Useful as a starting state for a force layout that is not seeding its own.
 */
declare class RandomLayout {
  /** the resolved options this layout was created with */
  options: RandomLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'random' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: RandomLayoutOptions);
  /**
   * Run the layout: emits `layoutstart`, writes the positions, then
   * emits `layoutready`/`layoutstop`.  Under `animate: true` the nodes
   * tween to their targets and a `fit` animates the viewport to the box
   * at the *final* positions, concurrently.
   *
   * @returns this layout, for chaining
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
}
//#endregion
//#region src/layout/radial.d.mts
/**
 * Place a tree in concentric rings with hierarchy-aware angular
 * wedges: each subtree occupies a contiguous sector sized by its
 * weight, so children sit inside their parent's wedge and subtrees
 * never interleave (#2493, the Vega radial-tree behaviour).
 *
 * `roots` is a collection or an array of node ids (never a selector
 * string); omitted, a component's roots are its true roots — the
 * nodes with no incoming edge (125.3) — or, for a component with
 * none, its nodes of maximum degree, as breadthfirst infers them.
 */
declare class RadialLayout {
  /** the resolved options this layout was created with */
  options: RadialLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'radial' } )` /
   * `eles.layout( … )` rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `spacingFactor`,
   *   `transform`, `animate`, the lifecycle callbacks)
   */
  constructor(cy: Core, options: RadialLayoutOptions);
  /**
   * Run the layout: grow the BFS trees, weigh every subtree, allocate
   * wedges, and finish through the shared `layoutPositions` plumbing
   * (spacingFactor / transform / animate / fit and the lifecycle).
   *
   * @returns this layout, for chaining
   * @throws when `roots` is a selector string — v4 has no selector
   *   strings, so the string is a v3 call site rather than a value
   *   that could mean anything here
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
  /**
   * One radial: the BFS trees grown from `roots` over `nodes` (unreached
   * nodes seed their own, in order), every subtree a wedge, every ring
   * at the radius that clears it, about the centre of `bb`.
   *
   * @param eles — the scope the BFS walks
   * @param nodes — the nodes to place
   * @param roots — the roots among them
   * @param bb — the box the drawing is centred in and sized by
   * @returns the position of a node by handle
   */
  private tree;
}
//#endregion
//#region src/layout/pack-layout.d.mts
/**
 * Pack the disconnected components at their current positions: each
 * component translated as one body, the boxes shelf-packed largest
 * first with `componentSpacing` between, grouped and ordered by
 * `componentGroup` and `componentOrder`, the largest component's centre
 * held.  A re-pack for a drawing that is otherwise done.
 */
declare class PackLayout {
  /** the resolved options this layout was created with */
  options: PackLayoutOptions;
  private cy;
  /**
   * Reached through `cy.layout( { name: 'pack' } )` / `eles.layout( … )`
   * rather than constructed directly.
   *
   * @param cy — the core to lay out
   * @param options — this layout's options merged over its defaults,
   *   plus the shared plumbing (`fit`, `padding`, `transform`, `animate`,
   *   the lifecycle callbacks)
   */
  constructor(cy: Core, options: PackLayoutOptions);
  /**
   * Run the layout: emits `layoutstart`, writes the packed positions,
   * then emits `layoutready`/`layoutstop`.  Under `animate: true` every
   * component tweens to its packed place.
   *
   * @returns this layout, for chaining
   * @throws at start when `componentGroup` or `componentOrder` is set
   *   and is not a function
   */
  run(): this;
  /**
   * End a run still in flight where it stands (round 144) — the tween
   * an `animate: true` run started stops where it got to, the positions
   * it reached stay, and `layoutstop` fires now, once, without the
   * `cancelled` flag (v3's `layout.stop()`).  A run that has already
   * finished is unchanged.
   *
   * @returns this layout, for chaining
   * @see cancel to put the nodes back instead
   */
  stop(): this;
  /**
   * Abandon a run still in flight (round 128) — the tween a
   * `animate: true` run started is dropped where it is, the scope's
   * nodes go back to where `run()` found them, the viewport is left
   * alone, `layoutstop` fires with `cancelled: true`.  A run that has
   * already finished (the bare synchronous call has, by the time this
   * can be called) is unchanged.
   *
   * @returns this layout, for chaining
   */
  cancel(): this;
}
//#endregion
//#region src/layout/run-state.d.mts
/** One layout run, from `run()` to its `layoutstop`. */
declare class LayoutRun {
  /** set by `cancel()`; the finisher and the wrappers read it */
  cancelled: boolean;
  /** the run has closed (its `layoutstop` fired) */
  closed: boolean;
  /** the tweens the finisher started under `animate: true` */
  anis: AnimationHandle[];
  /** a custom impl's `run` has settled (its wrapper's `.then` ran): a
   * later cancel closes at once rather than waiting for it */
  implSettled: boolean;
  /** the wrapper's hook: a custom layout resolves or rejects its
   * `promise()` here */
  onClose: ((cancelled: boolean) => void) | null;
  /** what `cy.destroy()` calls: the owner's own `cancel()`, so an impl
   * is asked to stop as well as the run being closed */
  cancelNow: () => void;
  private readonly cy;
  private readonly layout;
  private readonly slots;
  private readonly xy;
  private readonly stop;
  /**
   * Open a run: snapshot the scope's positions and register it.
   *
   * @param cy — the core being laid out
   * @param layout — the wrapper (the object `event.layout` carries)
   * @param eles — the scope, or undefined for the whole graph
   * @param stop — the caller's `stop` callback, called on a cancel too
   * @param cancelNow — the owner's `cancel()`, for `destroy()`
   */
  constructor(cy: Core, layout: object, eles: Collection | undefined, stop: (() => void) | undefined, cancelNow: () => void);
  /** `destroy()`'s entry point: the owner's cancel, then the close. */
  cancel(): void;
  /**
   * End the run.  Idempotent: the first call closes, later ones are
   * ignored — so an impl settling after a cancel closed the run
   * changes nothing.
   *
   * @param cancelled — true to abandon: drop the tweens, restore the
   *   snapshot, fire `layoutstop` with `cancelled: true`
   */
  close(cancelled: boolean): void;
  /**
   * `layout.stop()` mid-tween (round 144): the finisher's tweens stop
   * where they got to, and the run closes now with its ordinary
   * `layoutstop` — v3's stop, which emits it on the spot.  The tweens'
   * promises resolve afterwards; the finisher sees the run closed and
   * fires nothing more.  A closed run is unchanged.
   */
  halt(): void;
  /** Put the scope's leaves back where `run()` found them. */
  private restore;
  private unregister;
}
//#endregion
//#region src/core/clone.d.mts
/** How a following clone synchronizes with its source. */
interface FollowOptions {
  /**
   * The least time, in ms, between two syncs (default 50).  A sync also
   * waits at least as long as the previous one took, so following never
   * holds more than half of the main thread however large the graph.
   * `0` syncs on the first macrotask after a burst of changes.
   */
  throttle?: number;
}
/** Options for `cy.clone()`. */
interface CloneOptions<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> extends Omit<CytoscapeOptions<NodeData, EdgeData>, 'elements'> {
  /**
   * Keep the clone current: `true`, or `{ throttle }`.  Each sync is
   * `clone.patch( source.serialize() )` — the source's elements, data,
   * positions and hierarchy; never its sheet, viewport, selection or
   * graph-level data.  Stops when either instance is destroyed.
   */
  follow?: boolean | FollowOptions;
}
//#endregion
//#region src/core.d.mts
type Layout = CustomLayout | GridLayout | PresetLayout | CircleLayout | ConcentricLayout | BreadthFirstLayout | RandomLayout | RadialLayout | PackLayout;
/** What the core needs from the renderer (wired by the factory), plus the
 * documented public surface reachable via `cy.renderer()` (e.g. `stats()`). */
interface RendererLike {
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
/**
 * The Core facade: the familiar synchronous core API over the columnar
 * store (#3486): viewport, events, graph manipulation, compounds, style/mappers/
 * transitions, layouts, animation, algorithms, image export,
 * mount/unmount.
 */
declare class Core<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>> {
  _store: GraphStore;
  _emitter: Emitter<Core, Qualifier>;
  _styleEngine: StyleEngine;
  _renderer: RendererLike | null;
  /** the pointer handler paired with the renderer (torn down on unmount) */
  _pointer: {
    destroy(): void;
    applyCursor(): void;
  } | null;
  /** wired by the factory: (re)attaches a renderer + pointer to a container */
  _attachFn: ((container: HTMLElement) => void) | null;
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
  /** interned singleton handles, dense by slot (slots are dense, so an array beats a Map) */
  _pool: {
    nodes: (Collection | undefined)[];
    edges: (Collection | undefined)[];
  };
  private _headlessWidth;
  private _headlessHeight;
  private _scratch;
  /** round 89: whether — and how — the canvas writes gesture cursors */
  private _pointerCursors;
  private _multiClickDebounceTime;
  /** round 20.1: the interaction option quartet (v3 defaults) */
  private _wheelSensitivity;
  private _wheelSensitivityWarned;
  private _wheelBehavior;
  private _desktopTapThreshold;
  private _touchTapThreshold;
  private _tapholdDuration;
  _animations: AnimationManager;
  /**
   * The runs in flight on this instance (round 128): every pending
   * async algorithm handle and every running layout registers here and
   * leaves on settle, so `destroy()` can cancel whatever is still
   * running before the renderer goes.
   */
  _inflight: Set<{
    cancel(): unknown;
  }>;
  /** the open layout run per layout object (round 128), for `cancel()` */
  _layoutRuns: Map<object, LayoutRun>;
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
  constructor(options?: CytoscapeOptions);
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
  legend(): Legend;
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
  compact(): this;
  /**
   * Alias of `compact()`. Reclaims unused storage while preserving live
   * handles, listeners and drawing order.
   *
   * @see Core#compact — the documented form, and where the semantics live
   */
  gc: this['compact'];
  /**
   * The automatic trigger (19.5), checked at safe boundaries — a
   * completed removal, the outermost endBatch: compact when a group's
   * dead slots exceed its live count (the round-11 waste-over-half
   * policy) past a floor that keeps small graphs from churning.  Defers
   * silently while batching or while a GPU force run owns positions.
   */
  _maybeCompact(): void;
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
  _compact(): void;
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
  startBatch(): this;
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
  endBatch(): this;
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
  batch(fn: () => void): this;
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
  layout(options: LayoutOptions): Layout;
  makeLayout: this['layout'];
  createLayout: this['layout'];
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
  add(input: ElementsInput<NodeData, EdgeData> | Iterable<ElementDefinition<NodeData | EdgeData>>): Collection<NodeData, EdgeData>;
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
  _bulkAdd(input: ElementsInput): void;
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
  remove<Data>(eles: Collection<NodeData, EdgeData, Data>): Collection<NodeData, EdgeData, Data>;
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
  patch(input: ElementsInput<NodeData, EdgeData>, options?: PatchOptions): PatchDiff<NodeData, EdgeData>;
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
  load(source: AsyncIterable<ElementsInput<NodeData, EdgeData>> | Iterable<ElementsInput<NodeData, EdgeData>>, options?: LoadOptions): LoadRun;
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
  collection(): Collection<NodeData, EdgeData>;
  /**
   * Look up one element by id through the O(1) id index.
   *
   * @param id — the element id
   * @returns a collection of one element, or an empty collection when no element has that id
   * @example
   * console.log(cy.getElementById('a').id()); // 'a'
   */
  getElementById(id: string): Collection<NodeData, EdgeData>;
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
  elements(query?: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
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
  nodes(query?: FilterLike<NodeData, EdgeData, NodeData>): Collection<NodeData, EdgeData, NodeData>;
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
  edges(query?: FilterLike<NodeData, EdgeData, EdgeData>): Collection<NodeData, EdgeData, EdgeData>;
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
  filter(query: FilterLike<NodeData, EdgeData>): Collection<NodeData, EdgeData>;
  $: this['filter'];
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
  elementsInBox(x1: number, y1: number, x2: number, y2: number): Collection<NodeData, EdgeData>;
  /**
   * The *gesture's* box query: `elementsInBox` with this instance's
   * `boxSelectionMode` applied (round 39.1).  Internal because the mode
   * is an interaction preference — the public query stays geometric, and
   * both pointer paths (mouse/pen release and the three-finger touch box)
   * come through here so they cannot drift apart.
   */
  _elementsInGestureBox(x1: number, y1: number, x2: number, y2: number): Collection;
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
  emphasize(eles: Collection): this;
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
  unemphasize(): this;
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
  on(events: string, predicate: ElePredicate<NodeData, EdgeData>, callback: EventHandler<NodeData, EdgeData>): this;
  addListener: this['on'];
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
  one(events: string, predicate: ElePredicate<NodeData, EdgeData>, callback: EventHandler<NodeData, EdgeData>): this;
  once: this['one'];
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
  off(events: string, predicate: ElePredicate<NodeData, EdgeData>, callback: EventHandler<NodeData, EdgeData>): this;
  removeListener: this['off'];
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
  removeAllListeners(): this;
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
  emit(events: string | EventProps, extraParams?: unknown[]): this;
  trigger: this['emit'];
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
  promiseOn(events: string, predicate?: ElePredicate<NodeData, EdgeData>): Promise<Event<NodeData, EdgeData>>;
  pon: this['promiseOn'];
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
  panBy(delta: Position): this;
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
  fit(eles?: Collection, padding?: number, options?: {
    includeAnnotations?: boolean;
  }): this;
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
  center(eles?: Collection): this;
  centre: this['center'];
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
  animate(opts: AnimateOptions): this;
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
  animation(opts: AnimateOptions): AnimationHandle;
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
  animated(): boolean;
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
  stop(jumpToEnd?: boolean): this;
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
  extent(): Extent;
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
  renderedExtent(): Extent;
  /**
   * Rendered dimensions as { width, height }.
   *
   * @example
   * console.log(cy.size()); // { width: 800, height: 600 }
   */
  size(): {
    width: number;
    height: number;
  };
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
  zoomRange(min: number | {
    min?: number;
    max?: number;
  }, max?: number): this;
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
  viewport(opts: {
    zoom?: number;
    pan?: Position;
  }): this;
  /**
   * Reset the viewport to zoom 1, pan (0, 0).
   * @example
   * cy.pan({ x: 40, y: 20 });
   * cy.zoom(2);
   * cy.reset();
   * cy.zoom(1);
   * console.log(cy.zoom()); // 1
   */
  reset(): this;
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
  pick(x: number, y: number): Promise<Collection<NodeData, EdgeData> | null>;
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
  nodeAt(x: number, y: number): Collection<NodeData, EdgeData, NodeData> | null;
  pickNode: this['nodeAt'];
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
  viewportCounts(): Promise<ViewportCounts | null>;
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
  stats(): RendererStats | null;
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
  resize(): this;
  invalidateSize: this['resize'];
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
  svg<O extends SvgExportOptions['output'] = 'string'>(options?: SvgExportOptions & {
    output?: O;
  }): Promise<ExportResult<O extends 'blob' ? Blob : string>>;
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
  png<O extends ExportOptions['output'] = 'base64uri'>(options?: ExportOptions & {
    output?: O;
  }): Promise<ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>>;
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
  jpg<O extends ExportOptions['output'] = 'base64uri'>(options?: ExportOptions & {
    output?: O;
  }): Promise<ExportResult<O extends 'blob' | 'blob-promise' ? Blob : string>>;
  jpeg: this['jpg'];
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
  data(...args: [] | [key: string] | [key: string, value: unknown] | [patch: Record<string, unknown>]): unknown;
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
  attr: this['data'];
  removeAttr: this['removeData'];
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
  scratch(...args: [] | [key: string] | [key: string, value: unknown] | [patch: Record<string, unknown>]): unknown;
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
  autolockNodes: this['autolock'];
  autoungrabifyNodes: this['autoungrabify'];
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
  pointerCursors(cursors?: boolean | Partial<CursorMap>): boolean | Partial<CursorMap> | this;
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
   * Whether the render pipeline is usable yet. Always true on a headless
   * instance; on a rendered one this flips when `cy.ready` resolves.
   *
   *
   * @returns true once rendering can proceed
   *
   * @example
   * console.log(cy.isReady()); // true
   */
  isReady(): boolean;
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
  headless(): boolean;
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
  styleEnabled(): boolean;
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
  hasCompoundNodes(): boolean;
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
  hasElementWithId(id: string): boolean;
  $id: this['getElementById'];
  byId: this['getElementById'];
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
  window(): (Window & typeof globalThis) | null;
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
  options(): CytoscapeOptions<NodeData, EdgeData>;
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
  serialize(): ArrayBuffer;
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
  json(flat?: boolean): Record<string, unknown>;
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
  clone(options?: CloneOptions<NodeData, EdgeData>): Core<NodeData, EdgeData>;
  /**
   * Detach the renderer: the instance becomes headless (the model is
   * CPU-canonical, so nothing is lost).  No-op when already headless.
   * @example
   * // Detach a rendered core without removing its graph data.
   * cy.unmount();
   * console.log(cy.nodes().length); // 3
   */
  unmount(): this;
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
  mount(container: HTMLElement): this;
  /**
   * Device-loss recovery (round 10 policy): auto-recover once per loss —
   * emit 'devicelost', re-mount a fresh renderer against the same
   * container (the model is CPU-canonical, so everything rebuilds), then
   * emit 'devicerestored'.  If a loss arrives while a recovery is already
   * in flight, or re-acquisition fails, the instance goes headless-dead
   * and emits 'error' (the pre-round-10 behavior).
   */
  _handleDeviceLost(message: string, restored?: Promise<void>): void;
  /**
   * The DOM element this instance renders into, or null when headless or
   * unmounted.
   *
   * @returns the container element, or null
   *
   * @example
   * console.log(cy.container()); // null
   */
  container(): HTMLElement | null;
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
  width(): number;
  /**
   * The rendered height in CSS px.  Headless instances report the
   * configured `headlessHeight` (default 600).
   *
   * @returns the viewport height in CSS px
   *
   * @example
   * console.log(cy.height()); // 600
   */
  height(): number;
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
  destroy(): this;
  /**
   * Whether `destroy()` has run.
   *
   * @returns true once destroyed
   * @example
   * console.log(cy.destroyed()); // false
   * cy.destroy();
   * console.log(cy.destroyed()); // true
   */
  destroyed(): boolean;
  /** Interned singleton handle for a live slot. */
  _ele(group: GroupName, slot: number): Collection;
  /** Handle for a ref that may be stale (prefers the interned pre-removal handle). */
  _eleFromRef(ref: Ref): Collection;
  /** True when writing any of these data() keys can change the group's computed style. */
  _stylesDependOnData(group: GroupName, keys: string[]): boolean;
  /** Refresh style channels computed from data() (mapped channels + labels), deferred while batching. */
  _refreshMappedStyles(group: GroupName, slots: number[], keys: string[]): void;
  _emitOnEle(type: string, ele: Collection, extraParams?: unknown[], props?: Partial<EventProps>): void;
  /** Add one authored object without joining graph selectors or algorithms.
   * @param definition — kind, geometry, content, application data and optional live links
   * @returns its stable one-annotation collection
   * @throws for duplicate identity, invalid geometry/style or invalid attachments
   * @example
   * const caption = cy.addAnnotation({ kind: 'text', data: { id: 'note' }, text: 'Hello' });
   * console.log(caption.id()); // 'note'
   */
  addAnnotation(definition: AnnotationDefinition): AnnotationCollection;
  /** Read the separate annotation collection in structural paint order.
   * @param query — optional predicate or structured kind/layer/state/data filter
   * @returns annotations, separate from elements()
   * @throws for unknown annotation query keys
   * @example
   * console.log(cy.annotations().length); // 0
   */
  annotations(query?: AnnotationPredicate | AnnotationQuery): AnnotationCollection;
  /** Pick an authored object at a model-space point in structural paint order.
   * @param position — model pixels
   * @returns owning annotation or null; visible caption overflow belongs to its owner
   * @example
   * console.log(cy.annotationAt({ x: 10000, y: 10000 })); // null
   */
  annotationAt(position: Position): AnnotationCollection | null;
  /** Whole-graph visible bounds, including authored objects by default.
   * @param options — set includeAnnotations false to count only graph elements
   * @returns visible model rectangle, or null for an empty view
   * @example
   * console.log(cy.boundingBox({ includeAnnotations: false }).w > 0); // true
   */
  boundingBox(options?: {
    includeAnnotations?: boolean;
  }): ReturnType<Collection['boundingBox']> | null;
  _hasListeners(type: string): boolean;
  _emitViewportEvents(types: string[]): void;
}
//#endregion
//#region src/wire.d.mts
/**
 * Serialize elements (definition form or columnar form) into one
 * transferable/fetchable ArrayBuffer. `deserializeElements` (or passing the
 * buffer straight to `options.elements`/`cy.add()`) reverses it.
 *
 * @param elements — the elements to serialize, in either accepted form; a
 * definition-form payload is converted to columnar first. A columnar
 * payload's optional graph-level `data` rides along; the definition form has
 * nowhere to put it, so it carries none. Its node references (`refs`) ride
 * too — convert definitions with `toColumnarElements( defs, { refs: true })`
 * first to carry cut edges
 * @returns one little-endian ArrayBuffer holding the whole payload — fixed
 * header, columns, and ids as a UTF-8 blob with prefix offsets. Every section
 * starts at an offset aligned to its element width (8 for f64 columns), and
 * that alignment is the encoder's contract: `deserializeElements` returns
 * views over the buffer rather than copies because of it (census measured the
 * decode at zero copies), so a reader may rely on it and a future encoder
 * must keep it
 * @throws if the platform is big-endian, or if a definition-form payload
 * names an edge endpoint that is not a node in the same payload
 *
 * @example
 * const buffer = cytoscape.serializeElements([{ data: { id: 'new' } }]);
 * console.log(cy.add(buffer).length); // 1
 */
declare const serializeElements: (elements: ElementsDefinition | ElementDefinition | ColumnarElements) => ArrayBuffer;
/**
 * Deserialize a `serializeElements` buffer (or a view over one) back into
 * the columnar elements form.  Numeric columns are zero-copy views into
 * the given buffer; a misaligned view is copied once to realign.
 *
 * @param input — a `serializeElements` buffer, or a view over one
 * @returns the columnar form, whose numeric columns are **views into the
 *   input** rather than copies — so the buffer must outlive the result,
 *   and writing into either is visible through the other.  Graph-level
 *   `data` is the exception in two ways: it is decoded from JSON rather
 *   than viewed, and `cy.add()` deliberately ignores it (see
 *   `ColumnarElements.data`)
 * @throws if the platform is big-endian, or the buffer is too short,
 *   truncated or of an unsupported format version
 *
 * @example
 * const payload = cytoscape.deserializeElements(cy.serialize());
 * console.log(payload.nodes.count); // 3
 */
declare const deserializeElements: (input: ArrayBuffer | ArrayBufferView) => ColumnarElements;
//#endregion
//#region src/index.d.mts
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
declare function cytoscape<NodeData = Untyped, EdgeData = DefaultEdgeData<NodeData>>(options?: CytoscapeOptions<NoInfer<NodeData>, NoInfer<EdgeData>>): Core<NodeData, EdgeData>;
declare namespace cytoscape {
  export { toColumnarElements };
  export { serializeElements };
  export { deserializeElements };
  export { CancelledError };
  export { GpuUnfitError };
  export { annotationsFromCx };
  export { annotationsToCx };
}
//#endregion
export { type AlgoRun, type AnnotationAttachment, type AnnotationBase, type AnnotationCollection, type AnnotationDefinition, type AnnotationLayer, type AnnotationPatch, type AnnotationPoint, type AnnotationPredicate, type AnnotationQuery, type AnnotationResize, type AnnotationStyle, type AnnotationStyleValue, type AnnotationStylesheet, type AnnotationTargetPoint, type BoundingBoxInput, type BoxSelectionMode, type BreadthFirstLayoutOptions, type CaseClause, type CaseMapper, type ChartScaleSpec, type CircleLayoutOptions, type CloneOptions, type Collection, type ColumnarEdges, type ColumnarElements, type ColumnarNodes, type ComponentPackingOptions, type ConcentricLayoutOptions, type Condition, type Core, type CursorMap, type CursorState, type CustomLayout, type CustomLayoutOptions, type CytoscapeOptions, type DataColumn, type DefinitionData, type DictColumn, type ElementData, type ElementDefinition, type ElementFields, type ElementsDefinition, type ElementsInput, type Event, type EventHandler, type EventProps, type EventTarget, type ExportOptions, type ExportResourceOptions, type ExportResult, type ExportViewOptions, type ExportWarning, type FlowLayoutOptions, type FollowOptions, type ForceLayoutOptions, type GpuErrorInfo, type GpuMemoryStats, type GridLayoutOptions, type HeadlessOptions, type LayoutBaseOptions, type LayoutComponentInfo, type LayoutContext, type LayoutImpl, type LayoutOptions, type LayoutScoreMapping, type LayoutSortMapping, type Legend, type LegendEntry, type LegendException, type LegendGroup, type LoadOptions, type LoadProgress, type LoadRun, type Mapper, type MapperSpec, type NO_PARENT, type PackLayoutOptions, type PackedIds, type PatchDiff, type PatchMode, type PatchOptions, type Position, type PresetLayoutOptions, type RadialLayoutOptions, type RandomLayoutOptions, type RendererOptions, type RendererStats, type StylePropValue, type StyleProps, type Stylesheet, type SvgExportOptions, type SvgFont, type ToColumnarOptions, type ViewportCounts, type WheelBehavior, type WorkerFontFace, annotationsFromCx, annotationsToCx, cytoscape as default };
export as namespace cytoscape;
