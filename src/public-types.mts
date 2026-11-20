import type {
  AnnotationDefinition,
  AnnotationStylesheet,
} from './annotation-types.mjs';
/*
Public option/type surface of the GPU prototype entry point.
*/

import type { Position } from './types.mjs';
import type { GroupName, GROUP_NODES, GROUP_EDGES } from './contract.mjs';
import type {
  DataKey,
  DefaultEdgeData,
  IsUntyped,
  Untyped,
} from './data-typing.mjs';

export type { Position };

export interface ElementData {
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
export interface ElementFields {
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
export type DefinitionData<Data = Untyped> =
  IsUntyped<Data> extends true ? ElementData : Data & ElementFields;

/**
 * One element definition. Typed by `Data` — the node or edge shape given to
 * `cytoscape<NodeData, EdgeData>( …)` — and untyped by default.
 */
export interface ElementDefinition<Data = Untyped> {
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
export type ElementsDefinition<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> =
  | ElementDefinition<NodeData | EdgeData>[]
  | {
      nodes?: ElementDefinition<NodeData>[];
      edges?: ElementDefinition<EdgeData>[];
    };

/**
 * Ids as bytes: one UTF-8 blob + prefix byte offsets (length count + 1).
 * Zero-length entries are auto-generated.  This is the wire format's id
 * representation, and the store ingests it without materializing any JS
 * strings — id strings are decoded lazily, per element touched.
 */
export interface PackedIds {
  offsets: Uint32Array;
  blob: Uint8Array;
}

/**
 * A dictionary-encoded string data column: `indices[i]` is a 1-based
 * index into `dict` (0 = absent).  Data values repeat heavily, so this
 * is both the compact in-memory shape and the wire shape.
 */
export interface DictColumn {
  dict: string[];
  indices: Uint32Array;
}

/**
 * One data() column, index-aligned with the payload: a plain array
 * (holes/undefined = absent), a Float64Array (NaN = absent), or a
 * dictionary-encoded string column.
 */
export type DataColumn = ArrayLike<unknown> | Float64Array | DictColumn;

/** Columnar node payload; all arrays are index-aligned with `count`. */
export interface ColumnarNodes {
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
export const NO_PARENT = 0xffffffff;

/** Columnar edge payload; endpoints are indices into the payload's nodes
 * (and, past them, its {@link ColumnarElements.refs}). */
export interface ColumnarEdges {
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
export interface ColumnarElements {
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
export type ElementsInput<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> =
  | ElementsDefinition<NodeData, EdgeData>
  | ElementDefinition<NodeData | EdgeData>
  | ColumnarElements
  | ArrayBuffer
  | ArrayBufferView;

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
export interface Mapper<Data = Untyped> {
  /**
   * data() sidecar key to read — typed, one of the group's fields
   */
  data: DataKey<Data>;
  scale?:
    | 'linear'
    | 'log'
    | 'sqrt'
    | 'pow'
    | 'symlog'
    | 'diverging'
    | 'ordinal'
    | 'threshold'
    | 'quantize';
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
export interface Condition<Data = Untyped> {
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
export interface CaseClause<Data = Untyped> {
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
export interface CaseMapper<Data = Untyped> {
  case: CaseClause<Data>[];
  else?: string | number;
  /** value for missing/unmappable data (defaults to `else` then the channel default) */
  fallback?: string | number;
}

/** Any data-driven style value: a scale mapper or a conditional. */
export type MapperSpec<Data = Untyped> = Mapper<Data> | CaseMapper<Data>;

/** A definition-owned numeric colour scale for heat/bar chart values. */
export type ChartScaleSpec = Omit<Mapper, 'data'>;

/** A style prop value: a constant, mapper, or chart scale object. */
export type StylePropValue<Data = Untyped> =
  | string
  | number
  | MapperSpec<Data>
  | ChartScaleSpec;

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
export type StyleProps<Data = Untyped> = Record<string, StylePropValue<Data>>;

/** A group named by an authored stylesheet definition. */
export type LegendGroup = typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES;

/** A bounded summary of style bypasses affecting one shared legend entry. */
export interface LegendException {
  /** Properties overridden on the affected elements. */
  properties: string[];
  /** Number of distinct live elements carrying one or more listed overrides. */
  elementCount: number;
}

/** One shared mapper or chart description returned by {@link Core.legend}. */
export interface LegendEntry {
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
  resolvedDomains?: Partial<
    Record<typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES, number[] | null>
  >;
  range?: string | (string | number)[];
  interpolate?: 'oklab' | 'srgb';
  clamp?: boolean;
  fallback?: string | number | null;
  missing?: { usesChannelDefault: boolean; fallback: string | number | null };
  status?:
    | 'resolved'
    | 'unresolved'
    | 'passthrough'
    | 'conditional'
    | 'exception-only';
  /** Effective groups styled by a nodes definition. */
  appliesTo?: Array<typeof GROUP_NODES | 'parents' | typeof GROUP_EDGES>;
  /** Chart configuration, excluding per-element chart payloads and ids. */
  chart?: Record<string, unknown>;
  exceptions?: LegendException[];
}

/** JSON-safe, detached legend metadata for one Cytoscape instance. */
export interface Legend {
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
export interface Stylesheet<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> {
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
export interface ExportViewOptions {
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
export interface ExportResourceOptions {
  /** Time in ms to wait for resources together. Default 10000; 0 uses ready resources. */
  resourceTimeout?: number;
  /** Cancels the export with CancelledError. */
  signal?: AbortSignal;
  /** Include selection styling (default true). Editing handles are always omitted. */
  includeSelection?: boolean;
}

/** Options for the asynchronous, rendered-only PNG and JPEG exports. */
export interface ExportOptions
  extends ExportViewOptions, ExportResourceOptions {
  /** Data URI (default), raw base64, or Blob. 'blob-promise' is an alias of 'blob'. */
  output?: 'base64uri' | 'base64' | 'blob' | 'blob-promise';
  /** jpg only: encode quality in [0, 1] (default: the browser's) */
  quality?: number;
}

/** Font description supplied to an SVG character-advance reader. */
export interface SvgFont {
  family: string;
  style: string;
  weight: string;
  /** Em size in model pixels. */
  size: number;
}

/** Options for the asynchronous SVG export, available in all runtime tiers. */
export interface SvgExportOptions
  extends ExportViewOptions, ExportResourceOptions {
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
export interface ExportWarning {
  code:
    | 'animation-active'
    | 'font-estimated'
    | 'font-unavailable'
    | 'image-unavailable';
  message: string;
  elementIds?: string[];
  /** A font identifier or the original image URL. */
  resource?: string;
  /** Distinct code points measured using the default approximation. */
  characters?: string[];
}

/** An encoded figure and any recoverable omissions or fallbacks. */
export interface ExportResult<Output = string | Blob> {
  output: Output;
  warnings: ExportWarning[];
}

export type BoundingBoxInput = {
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
export interface LayoutScoreMapping {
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
export interface LayoutSortMapping {
  /** the data column to order by */
  data: string;
  /** the direction (default 'ascending'); missing values sort last either way */
  order?: 'ascending' | 'descending';
}

/** Options shared by the discrete layouts (scope, fit, spacing, animation). */
export interface LayoutBaseOptions {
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
export interface LayoutComponentInfo {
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
export interface ComponentPackingOptions {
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
  componentGroup?: (
    component: LayoutComponentInfo,
  ) => string | number | null | undefined;
  /** the order the pack lays components out in, a comparator over two
   * descriptions ahead of largest-first (121.1).
   * @throws at start when it is not a function */
  componentOrder?: (a: LayoutComponentInfo, b: LayoutComponentInfo) => number;
  /** the gap between the groups' packed boxes (default three
   * `componentSpacing`s) */
  groupSpacing?: number;
}

export interface GridLayoutOptions
  extends LayoutBaseOptions, ComponentPackingOptions {
  name: 'grid';
  avoidOverlap?: boolean;
  avoidOverlapPadding?: number;
  condense?: boolean;
  rows?: number;
  cols?: number;
  /** returns a fixed { row, col } for a node handle */
  position?: (node: unknown) => { row?: number; col?: number } | undefined;
  /** the cell order: a `{ data, order? }` sort mapping (canonical,
   * serializable — 85.3) or a comparator over node handles */
  sort?: LayoutSortMapping | ((a: unknown, b: unknown) => number);
}

export interface PresetLayoutOptions extends LayoutBaseOptions {
  name: 'preset';
  /** node id → position map, or a function of a node handle; absent nodes keep their position */
  positions?:
    | Record<string, Position>
    | ((node: unknown) => Position | null | undefined);
}

export interface CircleLayoutOptions
  extends LayoutBaseOptions, ComponentPackingOptions {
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

export interface ConcentricLayoutOptions
  extends LayoutBaseOptions, ComponentPackingOptions {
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
export interface BreadthFirstLayoutOptions
  extends LayoutBaseOptions, ComponentPackingOptions {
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

export interface RandomLayoutOptions extends LayoutBaseOptions {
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
export interface PackLayoutOptions
  extends LayoutBaseOptions, Omit<ComponentPackingOptions, 'packComponents'> {
  name: 'pack';
}

/**
 * The radial tree layout: concentric rings with hierarchy-aware angular
 * wedges — each subtree occupies a contiguous sector sized by its weight, so
 * subtrees never interleave.
 */
export interface RadialLayoutOptions
  extends LayoutBaseOptions, ComponentPackingOptions {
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
export interface ForceLayoutOptions extends LayoutBaseOptions {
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
  alignment?: { horizontal?: string[][]; vertical?: string[][] };
  /** relative-placement constraints (85.2): keep `left` at least
   * `gap` px left of `right` (`top`/`bottom` likewise vertically);
   * `gap` defaults to the run's mean ideal edge length.
   * @throws at start on an unknown id, a malformed entry, or a cycle
   *   in either axis's placement DAG */
  relativePlacement?: (
    | { left: string; right: string; gap?: number }
    | { top: string; bottom: string; gap?: number }
  )[];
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
export interface FlowLayoutOptions extends LayoutBaseOptions {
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
  rankConstraints?: { min?: string[]; max?: string[]; same?: string[][] };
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
export interface CustomLayoutOptions extends LayoutBaseOptions {
  impl: unknown;
  name?: undefined;
  /** internal (round 17.5): the wrapper already emitted layoutstart */
  _startEmitted?: boolean;
  [key: string]: unknown;
}

export type LayoutOptions =
  | GridLayoutOptions
  | PresetLayoutOptions
  | CircleLayoutOptions
  | ConcentricLayoutOptions
  | BreadthFirstLayoutOptions
  | RandomLayoutOptions
  | RadialLayoutOptions
  | PackLayoutOptions
  | ForceLayoutOptions
  | FlowLayoutOptions
  | CustomLayoutOptions;

/**
 * One font face for the worker-hosted renderer's labels. A worker does not
 * inherit the page's `@font-face` registrations, so the worker host registers
 * the faces listed in `renderer.fonts` in its own worker, from their bytes —
 * the family, the descriptors and the source the `FontFace` constructor
 * takes, with a url fetched rather than passed through.
 */
export interface WorkerFontFace {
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
export interface RendererOptions {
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
export interface RendererStats {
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
export interface GpuMemoryStats {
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
  byLabel: Record<string, { bytes: number; count: number }>;
}

/**
 * The payload of the core's `gpuerror` event: `cy.on( 'gpuerror', ( evt,
 * info) => …)`. Fired when the renderer's device refused an allocation,
 * reported an error nothing else caught, or when the renderer stopped drawing
 * a feature because its buffer would not fit the device — the degradation
 * order: labels, charts, images, curves, gradients, frames.
 */
export interface GpuErrorInfo {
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
export type BoxSelectionMode = 'contain' | 'overlap';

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
export type WheelBehavior = 'zoom' | 'pan' | 'modifier-zoom';

/**
 * What `cy.viewportCounts()` resolves with: how many nodes and edges the
 * renderer's cull kept for one drawn frame — the elements actually drawn,
 * after the viewport test, `visibility` and the level of detail (a node below
 * `hidePx`, a decimated hairline edge). Compound parents count as nodes;
 * labels are not counted.
 */
export interface ViewportCounts {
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
export interface CursorState {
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
export interface CursorMap {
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

export interface CytoscapeOptions<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> {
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
  annotationSnapDistance?: number | { desktop: number; touch: number };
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
export type HeadlessOptions<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> = Omit<
  CytoscapeOptions<NodeData, EdgeData>,
  | 'container'
  | 'renderer'
  | 'pixelRatio'
  | 'pointerCursors'
  | 'wheelSensitivity'
  | 'wheelBehavior'
  | 'desktopTapThreshold'
  | 'touchTapThreshold'
  | 'tapholdDuration'
  | 'multiClickDebounceTime'
  | 'boxSelectionEnabled'
  | 'boxSelectionIncludesLabels'
  | 'boxSelectionMode'
  | 'userPanningEnabled'
  | 'userZoomingEnabled'
>;
