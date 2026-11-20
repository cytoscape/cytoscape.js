# Changelog

All notable changes to Cytoscape.js are recorded here. This file starts at
the 4.0 line; for the 3.x history see the [releases
page](https://github.com/cytoscape/cytoscape.js/releases).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [semantic versioning](https://semver.org/).

---

## [Unreleased] — 4.0.0

v4 is a rewrite of the model and the renderer. The public API keeps v3's
*shape* — `cy.add()`, `eles.filter()`, `node.position()`, the traversal and
algorithm surfaces, the alias spellings — while several v3 mechanisms were
removed rather than reimplemented.

**Porting a v3 app: read [`MIGRATING.md`](MIGRATING.md).** It carries the
recipe tables, the measured property-by-property diff, and the list of things
that compile and then behave differently.

> Not released. `cytoscape@3` remains the released library.

### Added

- `cy.svg()` exports editable vector figures from mounted and headless
  graphs, including annotations, chart geometry and pinned label lines.
  The bundled label faces cover Greek and Western European characters.
  SVG, PNG and JPEG resolve to `{ output, warnings }`.

- **WebGL2 rendering** supports the graph and annotation scene, picking,
  worker hosting and raster export. The default selection tries WebGPU
  with a non-fallback adapter and then WebGL2. Read the selected backend
  from `cy.stats().backend`.

- **Authored annotations** add store-owned shapes, text, lines, arrows and
  images. They support selection, body dragging with live anchor snapping,
  application metadata, JSON and experimental binary persistence, and clone
  synchronization. v3 had no core annotations. The `annotationsFromCx()` and
  `annotationsToCx()` helpers bridge Cytoscape Desktop's `__Annotations` values.

- **Native Bun verification** (round 99): the complete public, module/packaging,
  soak and throw-coverage tiers pass under Bun 1.4.0 and 1.4.3 with exact Node
  test identity/outcome parity. CI gates the floor and latest stable; browser
  tests remain in Playwright.

- **v4 documentation sources** (round 46 scoped pass): all twelve non-demo
  v3 prose sections have v4 equivalents, with loading, raster-export and
  provisional-contract pages plus style/layout catalogs. The API audit
  accounts for every v3 function name and flags five unresolved dispositions.
  Site integration, demos and publication remain follow-up work.

- **A price for the gradient path** (round 76.1).  `background-fill` and
  `line-fill` gradients landed in round 13 C2 as v3's own props (#2091,
  #3407 and #2207 are answered by them — v3 has had both since
  3.6/3.7); the renderer benchmark now prices them as a pair over one
  geometry: 25k nodes × 50k edges, every fill a linear gradient, costs
  **+0.7–1.2% device time** against solid fills (≈0.04 ms a frame, RX 580,
  two runs); v3 on the same pair goes from 632 to 1171 ms a fit-all frame.
- **`text-border-style`** (round 76.3): v3's `solid | dashed | dotted |
  double` on the label box, on node and edge labels, mapper-capable.
  Dashes use v3's hardcoded patterns (`[4, 2]`, dotted `[1, 1]`, model
  px) laid along v3's own stroke path from the box's top-left corner;
  `double` is v3's two quarter-width lines.  The label box border now
  straddles the padded box's edge as v3's stroke does (it was drawn
  inward before).  Live parity at zoom 3: 0.384% against v3, 7.5% with
  the style ignored.
- **`mid-source-arrow-width` / `mid-target-arrow-width`** (round 76, PLAN.md
  item 21's width half).  v3's hollow-stroke width for the mid heads —
  a number, `'match-line'` or a percent of the edge width, constants-only
  like the end widths — accepted, bypassable and read back resolved
  against the edge width.  Mid heads are always filled, and v3 reads a
  head's width only to stroke a hollow one, so it draws nothing in either
  library.
- **Transaction events: `batchstart` and `batchend`** (round 139, PLAN.md
  item 41).  The outermost `startBatch()`/`endBatch()` pair — and so
  `cy.batch()` and every `cy.patch()` — is bracketed on the core:
  `batchstart` before the batch's first mutation, `batchend` last, after
  the style flush and after a patch's `patch` summary.  Nested pairs fire
  nothing, `batchend` carries no diff, and a throwing `cy.batch()` still
  ends in `batchend` (no rollback).  They are the hooks an app's undo
  stack records against; v4 ships no stack, and `benchmark/undo-cost.mjs`
  prices the snapshot one at 100k elements (`cy.serialize()` 27 ms and
  3.07 MB a step, `cy.patch()` back 18–31 ms) — see `documentation/md/core.md`.
- **Device limits, `GpuUnfitError` and `gpuerror`** (round 138, PLAN.md
  items 34–36).  Every device requests its adapter's own buffer and
  dispatch limits (the default 128 MiB storage binding blanked every
  frame past 4,194,304 elements).  `cy.add()`, `cy.load()` and
  `cy.patch()` throw **`cytoscape.GpuUnfitError`** — before anything is
  added — when the grown tables would not fit the mounted device, and
  `cy.ready` rejects with it for a graph mounted on a device too small
  for it.  A refused allocation, an uncaptured device error or a
  degraded feature fires the new **`gpuerror`** event; the renderer
  degrades labels first, then charts and images, then gradients (whose
  columns are now allocated only once a gradient is used — 32 bytes a
  slot saved on every other scene).  **`cy.stats().gpu`** is the
  renderer's own allocation ledger: live bytes, peak, counts and
  failures by label.  A browser soak over that ledger found the label
  shaping memo unbounded under label churn; it is bounded now.
- **`cy.viewportCounts()`** (round 75.6, #2283): the visible node and
  edge counts of the next drawn frame, read back from the GPU cull —
  after the viewport test, `visibility` and level of detail.  Async;
  resolves null headless.
- **`wheelBehavior`** (option and `cy.wheelBehavior()`, round 75.5):
  `'zoom'` (default), `'pan'` (the wheel pans and emits the new
  `scrollpan`; a ctrl/meta wheel — the trackpad pinch — still zooms) or
  `'modifier-zoom'` (the plain wheel scrolls the page; ctrl/meta zooms).
  And a fix: the canvas prevents default only on a wheel it acts on, so
  a zoom-disabled canvas lets the page scroll again, as v3 did.
- **`cy.nodeAt( x, y )`** (alias `cy.pickNode`, round 75.4, #1209): the
  node at a rendered point, synchronously — the CPU pick the pointer's
  pan-vs-grab already trusted, public beside the async `cy.pick()`.
  Nodes only and exact; headless it computes from the viewport at dpr 1.
- **Iterable collections** (round 75.3): `for (const ele of eles)`,
  spread and `Array.from( eles )` yield the interned length-1 handles
  in collection order, and `cy.add()` takes any iterable of element
  definitions (a generator, a `Set`); a wire buffer's typed-array view
  still decodes as a wire payload.  `cy.add( collection )` throws —
  v4 restores no removed element.
- **Use-case builds: `cytoscape/headless` and `cytoscape/headless-gpu`**
  (round 131).  `cytoscape/headless` is the whole model, style engine,
  CPU algorithms, every layout and the worker pool with no renderer and
  no WebGPU code — ~525 KB minified against the full build's ~893 KB,
  gated under a 1,000,000-byte budget for edge isolates;
  `cytoscape/headless-gpu` adds the WGSL algorithm kernels and a
  compute-only host for an explicit force `executor: 'gpu'`.  Each ships
  ESM, minified ESM and CJS with its own declaration; their factories
  take `HeadlessOptions`.  A slim build asked for what it lacks throws or
  rejects naming the build to import instead.
- **The layout audit's instrument** (round 125.10 / 125.11): the debug
  page's live spacing slider and airiness readout, an options panel
  with every option the selected layout takes and the `cy.layout()`
  call it spells, `debug/airiness.js`'s
  nearest-box probe shared with the suites, and
  `npm run benchmark:layout-audit` — one layout on one of the page's
  networks, headless, with the page's own sheet, printing the columns
  a sitting reads.
- **`condense` on `circle` and `radial`** (round 125.3 / 125.5, grid's
  spelling): size the ring(s) by the nodes and `avoidOverlapPadding`
  rather than by the viewport box, so the gap between neighbours is the
  option and the box only centres.  Off by default; the rings fill the
  box as before.
- **A `seed` on the `random` layout** (round 125.8): the same seed places
  the same graph the same way, run after run — the stability every other
  built-in has.  Omitted, the scatter is unseeded as before.
- **Taxi tracks — automatic turn distances per bundle** (round 124,
  item 59): `taxi-turn: auto` takes an edge's px turn from a track the
  store assigns from live positions, so the runs of different fan-outs
  sit on distinct lines in the gap instead of one; `taxi-track:
  source | target | family` (default `source`) says which edges share
  a track and `taxi-track-spacing` (default 10) how far apart tracks
  sit.  Style-side: edges keep routing themselves after a drag, under
  every layout.  Flow gains `edgeSep` (default 10): the gap below a
  rank grows to `max(rankSep, tracks × edgeSep + 20)`, and the long
  edges into one target share one chain anchored at the target so the
  taxi leg meets no node body on the way down.  The track sweep runs
  whole once per geometry epoch (8 ms on a 1.9k-edge DAG, 160 ms on a
  pathological 8.7k-edge one); a conflict component past 128 bundles
  keeps the staircase order rather than the crossing rule (124.7).
- **Component packing on the discrete layouts, and the `pack` layout**
  (round 123, item 58): `packComponents: true` on `circle`,
  `concentric`, `grid`, `breadthfirst` and `radial` lays each
  disconnected component out on its own — one ring, one set of rings,
  one grid, one tree per component — and shelf-packs the drawings
  largest first under `componentSpacing`, `componentGroup`,
  `componentOrder` and `groupSpacing`, force's spellings; off (the
  default) every layout is v3's one figure.  Locked nodes are left out
  and the packed field is moved off them; an explicit `boundingBox`
  holds the field.  `cy.layout({ name: 'pack' })` re-packs the
  components where they stand under the same options, the largest
  held — layout-utilities' `separateComponents` with grouping and
  order, translation only.  **Breadthfirst draws its trees as blocks
  by default**: each rank ordered tree-first, each tree a column band
  with its root over the middle of its subtree, the singletons a
  block of rows, the bands wrapped into shelves; one component is
  v3's picture exactly.
- **Force's re-pack takes a grouping and an order** (round 121,
  `componentGroup`, `componentOrder`, `groupSpacing`): a function of
  each disconnected component's description (`{ nodes, size, width,
  height }`) keys the groups, which pack on their own and stand in a
  row by key; a comparator orders the components ahead of the
  largest-first order — so the EnrichmentMap shape (negatives left,
  positives right, rows by size with each row by score) is one force
  call.  And components of five nodes and up turn to a canonical
  angle at the settle — the principal axis flat, or a ring's farthest
  node up — under `tidyComponents`.
- **Force's smallest components take canonical shapes** (round 120,
  `tidyComponents`, default true): a pair stands as a vertical
  barbell, three make a point-up triangle, four a diamond, sized to
  the edge length and the bodies' clearance — so the re-pack lays
  small components out in rows by size, and two centre-aligned labels
  on a pair never sit side by side.  A component with a locked node,
  or with mixed per-edge lengths, keeps the sim's shape.

- **The infinite force run** (round 118.3, `infinite: true`): the live
  force-directed layout that never ends, ticking only while the field
  moves — at rest it costs nothing — and reheating on a drag (the
  grabbed node pinned for the gesture, its neighbourhood reflowing), a
  `position()` write, an added or removed element, or
  `layout.reheat()`; `stop()` lands the positions as they stand.  On
  both executors.  v3 had this only as the cola extension's
  `infinite`.
- **Force's overlap separation reaches 25k** (round 118.1, open call
  57).  The settle's separation handed the 25k random scene back with
  more overlap than the sim gave it; a component of a thousand nodes or
  more with most of its nodes touching is now expanded about its
  centroid by what its median overlapping pair asks for before the
  local passes run, and a best-state guard restores the shallowest
  field any stage reached.  5k, 10k and 25k random scenes come out
  with no overlapping bodies, the pass runs in under 3 s at 25k, and
  the settled field grows under 2x.
- **Force can keep bodies apart in the sim, and honours `boundingBox`**
  (rounds 116–118).  `avoidOverlap` on `force` now says *how*:
  `true` / `'settle'` (the default) separates the padded node boxes
  exactly after the settle; `'sim'` runs a separation sweep — the
  settle's own primitive — after every tick on the CPU and GPU
  executors alike, so a streamed run is held open as it streams and
  ends clear with no settle pass; `'both'` does both; `false` neither.
  The per-tick sweep is opt-in (117, open call 56): the settle's pass
  is cheaper for a one-shot run.  (116.1 built the in-sim half as a
  short-range contact force and 117 made it opt-in as
  `avoidOverlapInSim`; 118.2 replaced the force with the projection —
  a force bounded by its gap clamp lost to a dense graph's spring
  pressure and annealed every run to the floor — and the flag with the
  mode.)
  `boundingBox` on `force` now holds the drawing —
  scaled down, never up, so every body lies inside, then centred (flow's
  rule, shared as `fitBodiesToBox`); a pinned node or constraints hold
  it back, as they hold the component re-pack.  A locked child stays
  where it is when its compound parent is positioned, shifted or
  dragged — its own subtree with it — and the parent re-derives about
  the stayers and the movers (v3's rule).
- **Layout cleanup** (round 114): every layout reads one set of node
  dimensions, with labels included on request
  (`nodeDimensionsIncludeLabels`, default `false`); locked nodes hold their place against
  position writes, position tweens and every layout, and are obstacles
  for overlap avoidance; `force` gains `animateLive` (the streaming
  run), `avoidOverlap` and `avoidOverlapPadding`, and its `animate:
  true` tweens to the settle like every other layout, with the shared
  finisher options (`spacingFactor`, `transform`, `animateFilter`,
  duration, easing, `zoom`, `pan`) applying; the extension contract
  gains `ctx.nodeDimensions()`, `ctx.components()`, `ctx.finish()`,
  overrides on `ctx.layoutPositions()` and body-box `packComponents`;
  flow's animated runs fit again, and a lone `zoom` or `pan` animates.
  Radial gains `avoidOverlap` (rings grow to clear it); concentric's
  chord rule reads a box's diagonal so two squares cannot meet
  corner-on; flow's `boundingBox` holds the bodies rather than their
  centres.  `test/layout-quality.mjs` asserts placement, fit, overlap,
  locks, animation and component separation for every layout.
- **The flow layout** (round 112): a built-in Sugiyama-class layered
  layout — `cy.layout({ name: 'flow' })` — with greedy-FAS cycle
  removal, GKNV network-simplex layering, weighted crossing
  minimization and Brandes–Köpf coordinates, replacing the dagre
  extension for most uses.  Emits node positions only: pair it with
  `curve-style: taxi` and edges route themselves, staying correct when
  nodes are dragged.  Options include `direction`, `nodeSep`/`rankSep`,
  `layering` (`network-simplex` | `longest-path` | `auto`),
  `thoroughness`, per-edge `minLength`/`edgeWeight` (numbers, score
  mappings or functions) and `rankConstraints` (`min`/`max`/`same` id
  lists).  Measured against dagre and elkjs by the layout-quality
  harness (`npm run benchmark:layout-quality`).
- **Faithful positionless round-trips** (round 112):
  `cytoscape.toColumnarElements` now omits the positions column when no
  input definition carries a position (previously it fabricated an
  all-zero column), so a positionless graph serialized through the wire
  comes back positionless — consumers that lay out at load can tell the
  difference again.
- **Force-layout constraints** (round 85.2, absorbing fcose's main
  draw): `alignment: { horizontal, vertical }` id-array groups (a
  locked member pins its group) and `relativePlacement:
  [{ left, right, gap? } | { top, bottom, gap? }]`, with fixed nodes
  spelled `lock()`.  Projection after each integration step; unknown
  ids, placement cycles, and contradictory locked members throw at
  start.  Constrained runs take the CPU executor (measured: ~26 s vs
  ~0.4 s silent GPU at 25k — accepted for v1, since the constraint
  population runs at fcose sizes where the CPU settle is seconds).
- **A columnar, CPU-canonical model.** Elements live in typed-array columns
  with stable slots, per-column coalesced dirty spans, a CSR adjacency index
  and a dictionary-encoded `data()` sidecar. Reads stay synchronous.
- **A WebGPU renderer**: SDF node shapes, curved-edge families evaluated in
  the vertex stage from live positions, compute culling with indirect draws,
  GPU picking with a synchronous CPU fast path for nodes, an SDF glyph atlas,
  early-z, and an adaptive render scale.  Gestures hit-test with v3's
  halos (8/24 rendered px around edges for mouse/touch, 2/8 around
  nodes), arrowheads are hit targets (hollow counts as filled, as in
  v3), and pressing any element — edges included — shows v3's `:active`
  overlay; `cy.pick( x, y )` stays exact.
- **Pointer cursors** (round 89): the canvas carries the standard
  affordances — `grab` over a draggable node, `grabbing` while it or the
  background is being dragged, `pointer` over any other interactive
  element, `crosshair` while box-selecting — and mirrors an active drag
  onto the document element, so the affordance survives a pointer-captured
  drag that leaves the canvas.  v3 set no cursors at all, so idle over
  background stays `''` (inherit) and the userland `mouseover`/`mouseout`
  recipe every v3 app used still shows through.  `pointerCursors: false`
  turns the writer off entirely; an object overrides individual entries
  (`{ pan: 'move' }`).  A touch pointer never gets a cursor.
- **`cy.$()` is back** (round 64) as a plain alias of `cy.filter()`
  over the query/predicate forms (selector strings still throw), and
  **`cy.byId()`** joins `$id`/`getElementById` as the brevity id
  lookup.  **`cy.collection()` now throws if passed any argument** —
  it used to silently ignore one where v3 builds from it.
- **Per-element bypasses** (round 63): the stylesheet's `bypasses`
  section — `{ bypasses: { id: { prop: constant } } }` — with v3's
  method spellings as sugar (`ele.style( name, value )`, the object
  form, `removeStyle( name? )`, `removeCss`).  A bypass beats every
  sheet rule (default-sheet selection included), survives remove/
  re-add of its element, and exports from `cy.json()` — better than
  v3, which drops bypasses on export.  Constants only; a full
  `cy.style( sheet )` replaces the section (spread the exported sheet
  to keep it).  Style prop keys accept dash-case and camelCase
  everywhere (`foo-bar` ≡ `fooBar`), the bypasses included.
- **Structured queries and predicates** replacing the selector language —
  `cy.nodes( { selected: true } )`, `cy.nodes( { data: { w: { gt: 1 } } } )`,
  and plain functions for everything richer.
- **Element state is a style condition**, which is what replaces v3's state
  selectors: `{ when: { selected: true } }`, `{ active: true }`,
  `{ locked: true }`, `{ grabbed: true }` and the rest, on any property.
  Each takes a boolean, so v3's negative selectors are the same key with
  `false`, and the same keys work as query keys. v4's default stylesheet
  carries v3's `:selected`, `:parent:selected` and `:active` blocks, spread
  before your own — so declaring the property replaces the rule, exactly as
  in v3.
- **A serializable mapper DSL** for style: `linear`/`log`/`sqrt`/`pow`/
  `symlog`/`diverging`/`ordinal`/`threshold`/`quantize` scales, OKLab colour
  interpolation with named schemes, and `case` conditionals. Paint channels
  evaluate in a compute kernel; anything read by culling, picking or a
  columnar scan stays CPU-canonical.
- **Columnar and binary loading.** `cytoscape.toColumnarElements()`,
  `cytoscape.serializeElements()` / `deserializeElements()`, both accepted
  directly by `options.elements` and `cy.add()`. Numeric columns deserialize
  as zero-copy views.
- **`cy.load( asyncIterable, { fit, padding } )`** (round 103) —
  progressive ingest: the graph arrives chunk by chunk (any input form per
  chunk; later chunks name earlier nodes by id or through node
  references), every chunk takes the bulk path, and the renderer draws
  between chunks, so a correct partial graph is on screen before the last
  byte.  An initial load holds `cy.ready` until its first chunk is drawn,
  fits once to it and then holds the viewport.  `loadstart` /
  `loadchunk` / `loadready` / `loadstop` carry `event.progress`; the
  returned promise is completion and carries `cancel()`; `cy.destroy()`
  cancels a running load; a layout started mid-load throws.
- **Node references in the columnar and wire forms** (round 103): a
  payload's `refs` names nodes already in the graph, indexed past its own
  nodes, so a chunk's cut edges travel columnar instead of as definitions
  (`toColumnarElements( defs, { refs: true } )` builds them; the wire
  carries them as a new trailing section, flag bit 2048, version still 4
  under the format's experimental rule).  A reference an edge needs and
  the graph lacks throws before anything is added; `cy.patch()` refuses
  them.
- **`cy.patch( payload, { mode } )`** — an id-keyed reconcile of a fresh
  payload (definition, columnar or wire form) into the live graph: adds,
  removes (`'reconcile'`, the default) or keeps (`'merge'`) what the payload
  does not name, replaces survivors' data, writes positions the payload
  carries, re-adds rewired edges, and returns `{ added, removed, updated }`;
  per-element events fire once each inside one batch, then one `patch`
  event carries the diff. Survivors keep selection, scratch, listeners and
  animations.
- **`cy.clone( options )`** (round 106) — a second view of a graph is a
  second instance: a copy built from the wire format, carrying elements,
  data, positions, hierarchy, selection and the lock/grab/pan flags, the
  sheet with its bypasses, the viewport and the interaction settings, with
  `options` over any of it (a `container`, the minimap's own `style`).
  `follow: true | { throttle }` keeps it current by a throttled
  `clone.patch( cy.serialize() )`, driven by a new dirty-stream consumer on
  the source; the clone owns its selection, hover, sheet and viewport.
- **`cy.emphasize( eles )` / `cy.unemphasize()`** (round 102) — the hover
  highlight as view state: the set is an `emphasized` state the sheet can
  style and a query can find, and everything else is dimmed by the
  renderer as one composite at the core `dim-opacity`, the set drawn above
  it — O(set) per change (0.42 ms at a 733-degree hub on a 484k-element
  graph, against 2.9 s for the per-element opacity spelling).  Not
  serialized, not shared by `clone()`; `png()`/`jpg()` draw it.
- **Label decluttering** (round 104) — the core `label-declutter: 'cull'`
  (default `'none'`) hides each node label that would overlap a
  higher-`label-priority` one: a renderer-local claim over a grid anchored
  in model space, so a pan re-decides nothing, with hysteresis so a zoom
  does not strobe the winners (ndex-x-large: 19,607 labels at fit, 99.4%
  overlapping, culled to 1,545 with none overlapping, ~2 ms a frame).
  `label-priority` (a node prop, mapper-able, default 0) also orders the
  zoom fade — the lowest rank fades first — and the emphasized set ranks
  above all.  `png()`/`jpg()` declutter their own view.  Edge labels do not
  join the pass.
- **Style transitions** (`transition-property`/`-duration`/`-delay`/
  `-timing-function`) and animation controls (`pause`/`resume`/`reverse`,
  read-only `progress`/`paused`).
- **The `force` layout** — GPU-native force-directed layout, animating live
  at 100k nodes, with a CPU reference executor for headless and compound
  graphs; spectral (landmark-MDS) initial placement, degree-normalised
  springs, grid-pyramid long-range repulsion, per-compound gravity and
  nesting (`gravityCompound`, `nestingFactor`), and component packing
  (`componentSpacing`).
- **The `radial` tree layout** (round 85.1, #2493) — hierarchy-aware:
  each subtree takes a contiguous angular wedge sized by its weight,
  multiple roots partition the circle in caller order, and orphan
  components get wedges of their own.  Measured 2.8× faster than the
  breadthfirst-circle recipe at 2,000 nodes.
- **Data-driven layout mappings** (round 85.3, #1514):
  `{ data, scale?, range?, invert?, default? }` on `force.edgeLength`
  and `concentric.concentric`, `{ data, order? }` on `grid.sort`,
  `circle.sort` and `breadthfirst.depthSort`.  Function forms stay as
  escape hatches; the objects are the canonical, serializable
  spellings, resolved once at layout start, with loud validation
  (unknown keys, wrong-kind columns, `scale`/`invert` without a
  `range` all throw naming the option).
- **A registry-free extension contract**: `cy.layout( { impl } )` runs an
  imported class or object; `LayoutContext` is columnar-first, and it,
  `LayoutImpl` and `CustomLayout` are exported types, so an external layout
  author writes against real types rather than `any`.
  `ctx.packComponents( spacing? )` (round 87.1) packs laid-out
  disconnected components into non-overlapping shelves — v3
  layout-utilities' `separateComponents` in one call, and the same
  packing the `force` layout's `componentSpacing` uses.
- **Border and outline stroke styles on every shape** — `border-style`
  (`solid`/`dashed`/`dotted`/`double`, with v3's erase behaviour for
  `double`), `outline-style`, and `border-dash-pattern`/`-offset`. Dash
  patterns follow each shape's outline with the phase anchored where v3's
  canvas path starts, including exact elliptic arc length.
- **`chart`** — v3's 101 numbered pie/stripe properties as one list-valued
  family with data-driven values, scheme palettes and donut holes.
- **`visibility`** as a paint-only style property beside the structural
  `show()`/`hide()`.
- **Per-side compound padding** (round 85.4):
  `padding-left`/`-right`/`-top`/`-bottom` in the `parents` sheet
  group, each a number of px or `'N%'` resolved per
  `padding-relative-to`; an unset side takes the uniform `padding`.
- **Slot compaction** — `cy.compact()` (alias `cy.gc()`) plus an automatic
  trigger, shrinking scan widths and buffers to the current graph rather than
  its peak.
- **`boxSelectionMode`** (`'contain'` | `'overlap'`),
  `boxSelectionIncludesLabels`, `wheelSensitivity`, `desktopTapThreshold`,
  `touchTapThreshold`, `tapholdDuration`.
- **`eles.labelBoundingBox()`**, and labels join `boundingBox()`/`fit()` by
  default.
- **TypeScript declarations** built from the source JSDoc, so the API
  documentation is hover text in an editor.
- **Typed element data** (round 140): `cytoscape<NodeData, EdgeData>( … )`
  types `data()` reads and writes, group-aware collections (`cy.nodes()`
  reads `NodeData`), events, the `add`/`patch`/`load`/`clone` payloads,
  queries and the stylesheet's mapper fields.  Without the generics every
  type is the untyped one.
- **GPU executors for the expensive whole-graph algorithms** (round 65).
  `markovClustering`, `affinityPropagation`, `pageRank`,
  `floydWarshall`, `betweennessCentrality`, `kMeans`, `kMedoids`,
  `fuzzyCMeans` and `hierarchicalClustering` accept
  `executor: 'cpu' | 'gpu' | 'auto'` (default `'auto'`): the CPU is
  the bit-reproducible reference, the GPU runs WGSL compute kernels
  where WebGPU exists, and `'auto'` picks per measured per-family
  crossovers.  Measured on an RX 570-class adapter: Markov clustering
  up to 663× (31.3 s → 47 ms at 1,024 nodes), k-medoids up to 146×,
  fuzzy c-means up to 70×, Floyd–Warshall up to 28×, betweenness up
  to 18×, k-means up to 25×.  PageRank and hierarchical clustering
  route to the CPU under `'auto'`: the CPU PageRank iterates sparsely
  (O(E) per iteration — orders of magnitude on sparse graphs) and the
  hierarchical merge engine went flat-typed, leaving the GPU no edge
  to win there.
- **Eight new algorithm families, designed matmul-first for the GPU
  tier** (rounds 69–70), all on the same async `executor` contract
  and with no v3 counterpart.  Round 69: **`eles.triangleCount()`**
  (per-node triangle counts, local clustering coefficients, total
  triangles and transitivity — A²∘A on the GPU),
  **`eles.neighborhoodSimilarity()`** (pairwise Jaccard / cosine /
  overlap coefficients over neighbor sets — A·Aᵀ on the GPU) and
  **`eles.katzCentrality()`** (attenuated walk counting; like
  PageRank its sparse CPU iteration owns `'auto'` and the GPU path
  serves an explicit `'gpu'`).  Round 70, aimed at network-biology
  workloads: **`eles.randomWalkWithRestart()`** (seed-set network
  propagation — the disease-gene-prioritization primitive) and
  **`eles.randomWalkWithRestartProximity()`** (the all-pairs
  proximity matrix, a Neumann matmul iteration on the GPU),
  **`eles.heatDiffusion()`** / **`eles.heatKernel()`** (HotNet-style
  heat propagation; exp(−t·L) by scaling-and-squaring on the GPU),
  **`eles.effectiveResistance()`** (resistance distance and commute
  time off the Laplacian pseudo-inverse — f64 elimination on the CPU,
  Newton–Schulz matmul iteration on the GPU; O(n³) on both sides, so
  the GPU wins at every density), **`eles.simRank()`** (the Jeh–Widom
  recursive similarity, two matmuls per iteration) and
  **`eles.motifCensus()`** (the sixteen-class Holland–Leinhardt triad
  census — '030T' is the feed-forward loop — computed from seven
  trace primitives and pinned by a brute-force classifier spec).
  The whole-collection `closenessCentralityNormalized` joined the
  async tier in round 69: its GPU path rides the blocked
  Floyd–Warshall kernels and folds each distance row on the device,
  reading back n floats instead of the n² matrix.  Round 72 made the
  tier faster where the measurements said so: unweighted closeness
  walks a BFS per source on both executors (O(n·(n+E)) — 18–47× on
  the CPU at the bench sizes; the weighted form keeps Floyd–Warshall),
  pageRank and Katz run a sparse CSR kernel under `executor: 'gpu'`
  (2–19× cheaper, though `'auto'` still keeps both on the sparse CPU
  iteration, which is faster than one GPU readback), affinity
  propagation's availability update is coalesced (−42% per run), and
  the heat family takes **`laplacian: 'normalized'`** (72.4:
  I − D^{-½}AD^{-½} instead of D − A — a bounded spectrum, so the
  scaling exponent depends on `time` alone, at the price of heat
  conservation).

- **Official JSON schemas** (round 79, #3487): draft 2020-12 documents
  for element definitions, the stylesheet, layout options and the
  factory's options, shipped as `cytoscape/schemas/*.json`.  The
  stylesheet schema enumerates every property the style compiler accepts
  per group and whether it takes a mapper; all five are gated against
  the running library.  A pass means well-formed, not guaranteed to load
  — colour strings, data keys and mapper domains are judged when the
  sheet compiles.  The `$id` base is a placeholder until the
  documentation site; there is no runtime `validate()`.

- **Options that reach the standard libraries' definitions** (round
  150).  `closenessCentrality` and `closenessCentralityNormalized` take
  `direction: 'out' | 'in'` for directed runs: `'out'` (the default) is
  v3's and R igraph's, `'in'` is NetworkX's.  `normalization` picks a
  `*Normalized` score's scale, with `'max'` still the default:
  `degreeCentralityNormalized`, `closenessCentralityNormalized` and
  `betweennessCentrality` take `'size'`, and `katzCentrality` takes
  `'l2'`; a value that does not apply throws.  `effectiveResistance`
  takes `weightAs: 'conductance' | 'resistance'`, defaulting to
  conductance; `'resistance'` matches NetworkX's default.
  `randomWalkWithRestart` and its proximity form take
  `dangling: 'restart' | 'absorb'`: by default a walker at a dead end
  now returns to the seeds, so scores sum to 1, and `'absorb'` keeps the
  leak.  `markovClustering` takes `pruneThreshold`, default 0.

### Changed

- **Renderers in one page (or worker) share a WebGPU device and its
  compiled pipelines.**  A second instance's first frame no longer
  recompiles every shader (~3.4 s to ~0.1 s on SwiftShader).
  `stats().gpu` still counts one instance's allocations; a device loss
  now reaches every instance in the realm, and each recovers as before.

- Completed worker betweenness runs release their source graph even when a
  caller retains the result or settled algorithm handle. Queue recovery,
  cancellation, weight evaluation and numeric results retain their contracts.

- **Edge overlay and underlay strokes end, turn and reach as v3's**
  (round 88).  Every layer stroke ends in a round cap (they were cut
  square); on the curved and route families a translucent layer blends
  once at a corner, with a round join, where it used to darken each
  fold and spike at sharp corners; and the overlay spans the path's
  gap-shortened end, so its cap paints over a hollow head as v3's does
  (the underlay keeps a flat end at a hollow or translucent head, where
  v3's head erase cuts it).  Anyone styling edge overlays sees rounder
  ends and cleaner corners; the band width stays `width + 2 × padding`
  (a documented deviation — see MIGRATING.md).
- **One worker for the algorithms the pool cannot partition** (round
  129.1).  `pageRank`, `katzCentrality`, `floydWarshall`, weighted
  `closenessCentralityNormalized`, `triangleCount`,
  `neighborhoodSimilarity`, `motifCensus`, `simRank`,
  `effectiveResistance`, `markovClustering` and `affinityPropagation`
  run their reference on one pool worker under `executor: 'workers'`
  (which rejected on them before) and under `'auto'` from a
  per-family size wherever neither the GPU nor the pool runs — so the
  calling thread is free for the run's length.  The reference *is*
  the worker's kernel (one function, carried as source text), so the
  answer is bit-identical to `'cpu'`.  The pool spawns lazily: one
  worker for offloads, the full size on the first partitioned run.
- **The k-clusterings and hierarchical clustering join the offload
  lane** (round 134).  For a named `distance`, `kMeans`, `kMedoids`,
  `fuzzyCMeans` and `hierarchicalClustering` (with a `'min'` / `'max'`
  / `'mean'` linkage) run one kernel over the attribute vectors —
  in-thread under `'cpu'`, on one pool worker under `executor:
  'workers'` (which rejected on them before) and under `'auto'` from a
  per-family size — so the calling thread is free for the run.  The
  in-thread reference runs the same kernel and answers the same
  clusters and memberships as before, bit for bit, 3–10× faster
  (k-medoids at 5,120 nodes: 2.98 s → 0.31 s).  A custom `distance`
  function, or a per-pair linkage, is called inside the loop and keeps
  running on the calling thread; `'workers'` rejects it with that
  reason.  `kMeans` no longer writes into the caller's
  `testCentroids` arrays.
- **The force layout's CPU simulation runs on a worker** (round
  129.3).  A new `executor` option (`'auto' | 'cpu' | 'gpu' |
  'workers'`, default `'auto'`) names the three executors; under
  `'auto'` a rendered instance whose run cannot take the GPU
  integrator (a compound graph, a constrained run, no adapter) runs
  the simulation on a worker that loaded the same bundle, so the main
  thread stays free — such runs are asynchronous now (positions at
  `layoutstop` / `promise()`); headless runs keep their synchronous
  contract, `'cpu'` is the in-thread reference, `'workers'` asks for
  the worker anywhere.  The worker's trajectory is bit-identical to
  the in-thread simulation's.
- **The force integrator runs in the worker host** (round 129.2).
  Under `renderer: { worker: true }` the force layout now drives the
  GPU integrator in the worker — `startForce` crosses the boundary as
  one message, the run's state and its one readback come back as
  messages, and `stop()` / `cancel()` / `destroy()` propagate — where
  it ran the CPU simulation synchronously on the main thread before.
  Measured on a 19.6k-node, 465k-edge graph: 12.8 s with the main
  thread held became 1.4 s with it ticking.
- **Background images and label fonts in the worker host** (round
  141).  Under `renderer: { worker: true }` background images draw —
  decoded in the worker (SVG sources raster on the main thread, which
  has the `<img>` they need) — where they were not drawn before, and
  the new `renderer.fonts` option lists the faces the sheet names
  (`{ family, source: url | bytes, style?, weight?, stretch?,
  unicodeRange? }`), registered from their bytes in the worker, since a
  worker does not inherit the page's `@font-face` rules.  Verified end
  to end in Chromium; WebKit's worker font and image mechanics are
  verified, its worker-side WebGPU is not.
- **Image export converts on the device** (round 110.4).  The export
  target's premultiplied pixels are un-premultiplied, swizzled and
  row-compacted by a compute pass, so the readback maps final bytes
  instead of walking every pixel in JavaScript: the readback drops
  from 81 to 12 ms for a 4k-wide figure of a 465k-edge graph and from
  332 to 52 ms at 8k, on both hosts.  Output pixels are the same to
  within the two rounding rules' ties; the goldens are unchanged.
- **Cancellation** (round 128).  Every async algorithm returns its
  promise with `cancel()` on it: a pending run rejects with
  `cytoscape.CancelledError` at once and answers `true`; a run that
  has settled answers `false` (a `'cpu'` run has, inside the call).
  What a cancel reclaims is per executor — a GPU run's submitted work
  runs to its readback and is discarded undecoded; a workers run stops
  posting ranges, drops the partials in flight and leaves the pool
  standing.  Layouts gain `cancel()` beside `stop()`: the run is
  abandoned, a tween under way is dropped where it is, the scope's
  nodes go back to where `run()` found them, the viewport is left
  alone, `layoutstop` fires with `cancelled: true`, and `promise()`
  rejects with `CancelledError` (marked handled for a caller who never
  awaits it).  A custom impl may implement `cancel()`; one without is
  asked to `stop()`.  `cy.destroy()` cancels every run still open
  before the renderer goes, so an `await` outstanding across a destroy
  rejects rather than hanging.
- **A worker-pool executor for the per-source-parallel algorithms**
  (round 74).  `executor: 'workers'` runs both betweenness forms,
  unweighted `closenessCentralityNormalized`, `heatKernel` and
  `randomWalkWithRestartProximity` on a pool of plain workers — Node
  `worker_threads` or browser `Worker`s, at most eight — with the
  worker entry carried as source text inside every bundle (nothing to
  configure, the bundles stay single-file), and `'auto'` takes the
  pool from 256 nodes wherever the GPU does not run.  Results are
  bit-stable across runs and pool sizes; closeness, heat and RWR are
  bit-identical to `'cpu'`, betweenness f64-tight.  Measured on the
  8-core benchmark machine: weighted betweenness at 2,048 nodes 12.2×
  the sequential reference warm (7.2× cold, spawn included).
- **Label boxes are measured where a canvas exists** (round 125.1): the
  store measures label blocks with `measureText` at style time in a
  document or with an `OffscreenCanvas`, so a layout run before the
  first frame — the `layout:` option, an app's load — separates the
  boxes the frame will draw.  Before, an estimate stood in until the
  first frame and 154 of em-web's 569 labels lay wider than it, so
  label-inclusive `avoidOverlap` left 14 overlapping pairs at load.
  Headless keeps the estimate.  `boundingBox()` and `fit()` before the
  first frame see the same boxes.
- **Force's small-component shapes survive the settle's separation
  pass** (125.1): the tidy pair, triangle and diamond are sized by the
  exact per-pair separation and the separation sweeps stay within a
  component when a re-pack follows, so `avoidOverlap` no longer pulls
  a diamond apart.
- **Flow reads extents per side and per direction** (125.2): a label
  hung to one side of its body no longer counts on both sides, a
  rightward flow separates its ranks by heights and its rows by widths
  rather than the reverse, and a node nothing aligned (a free
  singleton) moves to the median of its neighbours within its rank's
  slack instead of the leftmost feasible x — the "IRAK1 far from its
  only parent" case, 1,632 px to 68.  Reactome with labels: 21.7 to
  17.0 Mpx²; the Greek gods rightward with labels: 3.42 to 1.62.
- **Radial infers a component's true roots** (125.3, the maintainer's
  sitting): the nodes with no incoming edge, falling back to the
  maximum-degree rule only for a component that has none (a cycle).
  Reactome's centre was *Innate Immune System* (degree 17) with the one
  true root on ring 1; the hierarchy now reads outward from its root.
- **Breadthfirst is sized by the pixel viewport** (125.4), as grid,
  circle, concentric and radial are; it read `cy.extent()` in model
  coordinates, so its drawing scaled with the zoom at the moment it
  ran (nine times airier on a page fitted at zoom 0.11).  At zoom 1
  nothing changes.  A compound parent is never a root (an edgeless
  scope parent made every npm-deps position `NaN` under the undirected
  default).
- **The shelf packer stacks short components under earlier columns**
  (125.9): a row holding one tall component and several short ones
  used to leave the short columns empty below; now a box goes under the
  leftmost earlier column of its row with the room (first fit, spacing
  kept, like-sized boxes never stacked, off under a `componentOrder`).
  em-web under radial + `packComponents`: packing efficiency 0.66 to
  0.83; the pack layout 0.58 to 0.67.
- **Preset rejects a half position** (125.8): a map entry of
  `{ x: 100 }` wrote `y: NaN` into the store and a `null` axis became
  0; both now throw a `TypeError` naming the node.

- **The line casing draws per edge, in v3's order** (round 124.4):
  `line-outline-*` used to be a global pass under all lines — a halo
  against nodes only; now each edge draws its casing then its line in
  z order, so a later edge's casing gaps an earlier edge's line where
  they cross, as v3 draws it (the parity scene's difference fell from
  72 px to 10).  Anyone using a casing sees gapped crossings now; the
  old global-halo look is the edge underlay.
- **The non-presenting GPU force batch is priced before doubling**
  (round 121.5): the device's time on the last completed batch bounds
  the next to what a 100 ms budget buys, so the ramp no longer
  overshoots on a heavy scene (the 25k scene's batch rides 3–16, and
  no run frame passes 50 ms).  And the run's synchronous start is
  shorter (121.6): the spectral seed's BFS is typed, 190–204 → 70–75
  ms at 25k × 50k, bit-identical.
- **The GPU force executor's iteration cost** (round 119): the grid's
  cell scan is a 256-thread workgroup scan rather than one thread
  walking every cell (3.2 ms an iteration on 569 nodes before, 19 ms
  at 10k), and a run nobody watches mid-run — `animate: false`, or
  `animate: true`'s tween — batches up to 64 iterations per frame by
  what the device keeps up with instead of the live stream's three.
  em-web's silent run 1.5 s → 0.3 s; the 25k scene 11.8 s → 3.3 s.
  `stepsPerFrame` now paces only `animateLive` and `infinite`.
- **Force's `threshold` defaults to 2% of the mean ideal edge length**
  (round 119.3; 1.2 px at the default length) for `animate: false` and
  the tween, measured to reproduce the 0.1 px settle's edge lengths,
  stress and overlaps within noise on seven fixtures at 2–3× the
  speed; `animateLive` and `infinite` keep 0.1 px, since a stream's
  stop is visible.  Pass `threshold` to pin either.  em-web's silent
  run on the page: 0.3 → 0.15–0.24 s.

- **The stylesheet is `{ nodes, edges, parents, core }`** — an object of
  property objects, not a list of selector blocks. State-dependent styling
  is a `case` condition rather than a `:selected`-style block.
- **Draw order is structural** and stays that way: compound parents, then
  edges, then leaf nodes, then labels; slot order within a stream.
- **Picking answers in the reverse of that order: leaf, then edge, then
  compound parent** (round 97), so what you see is what you pick.  A click
  or hover on an edge crossing a parent's body now answers the *edge*,
  where it used to answer the parent the renderer had drawn underneath it;
  nesting depth does not change the order, and among parents the deepest
  still wins.  `cy.pick()` states the order as contract.  Two visible
  consequences: hover styling on a parent body stops firing where an edge
  lies under the cursor (v3 behaves this way, so it is parity restored),
  and a click inside a parent body waits for the edge tile — one GPU
  roundtrip — where it used to answer synchronously.  v3 ordered these by
  `z-index` / `z-compound-depth`, which v4 does not have, so a deeply
  nested v3 parent could beat a shallower edge where v4's edge wins.
  Dragging is unchanged: a press still grabs the parent body it lands on.
- **`force` under `animate: false` on a rendered flat graph is async**
  (round 87.2): executor choice is availability-driven, so a flat
  rendered graph with a device hands integration to the GPU for both
  animate values, where it used to run the CPU sim synchronously on
  the main thread.  Presentation does not pick the executor: since
  round 114 `animateLive: true` streams positions to the screen per
  frame, `animate: true` integrates silently and then tweens to the
  settle, and `animate: false` integrates silently off-mirror while
  the screen holds the pre-run frame until the settle lands in one
  write.  The visible consequence: positions are readable at
  `layoutstop` / `promise()`, not on the line after `run()`.
  Headless and compound-graph runs keep the synchronous CPU path, so
  specs and servers are unaffected.
- **Animations run concurrently by channel** and sequence by promise;
  overlapping channels evict the older animation in place.
- **The expensive whole-graph algorithms are async** (round 65; the
  closeness family joined in round 69): the executor-tier methods
  above return promises — `await` the call, then use the result
  exactly as in v3.  Runtime option validation on them surfaces as a
  rejection; a bad `executor` value still throws synchronously.  The
  traversal tier (`bfs`, `dfs`, `dijkstra`, `aStar`, `bellmanFord`,
  `kruskal`, components, degree centrality and the single-root
  `closenessCentrality`) stays synchronous; only the O(n³)
  whole-collection `closenessCentralityNormalized` moved.
- **`hierarchicalClustering`'s `mean` linkage works** (round 65.10) —
  a deliberate deviation: v3's mean linkage never assigned the cluster
  sizes its weighted-average formula read, so the first mean merge
  produced NaN distances and the linkage silently degenerated.  v4
  tracks sizes; `mean` is the weighted-average linkage the docs always
  claimed.
- **Colours tween in OKLab**, matching the mapper default (v3 tweened
  per-channel in sRGB).
- **`spring( bounce )`** replaces `spring( tension, friction )`.
- **Default `curve-style` is `straight`** (v3: `bezier`), and default
  `text-valign` is `bottom` (v3: `top`).
- **`cy.elements()` returns nodes then edges**, not mixed insertion order.
- **Positions are Float32** (~7 significant digits).
- **Compound event bubbling** is v3's, with the remaining ordering deviation
  confined to within a phase (registration order).
- **`stop( jumpToEnd )`** — the `clearQueue` argument is gone with the queue.
- **`font-family`, `font-style`, `font-weight` are global constants**, one
  face per glyph atlas.
- **Rendering requires WebGPU or WebGL2.** Headless graph operations work without a graphics context.

- **Comparing elements across two instances throws** instead of answering
  wrongly. Element identity is a slot in *one* store, so the first node of
  one graph and the first node of another used to compare as the same
  element: `same()` returned true, `intersection()` returned everything,
  `difference()` returned nothing, and `union()` silently dropped the other
  graph's elements. The twelve affected methods (`same`, `anySame`,
  `contains`, `indexOf`, `union`, `difference`, `intersection`,
  `symmetricDifference`, `diff`, `allAreNeighbors`, `edgesWith`, `edgesTo`)
  now reject a collection from another instance.
- **A corrupt binary payload fails fast** rather than allocating for what it
  declares. Three cases found by fuzzing — an out-of-range dictionary index,
  an over-long packed-id blob length, and an impossible data-key count —
  could hang a load or take tens of seconds before erroring; each now throws
  a contract error naming the field.

- **`pageRank`'s `dampingFactor` is the textbook α**, default 0.85.  v3's d
  left the damping off the link term, so it behaved as α = 1/(2 − d) — its
  default 0.8 was α ≈ 0.833 — and ranks matched no other implementation at
  the same number.  Ranks change for every call; to reproduce a v3 run, pass
  `dampingFactor: 1 / (2 − d)`.  A value outside (0, 1], or not a number,
  throws `TypeError`.

- **`bellmanFord` reports a negative undirected edge as a negative cycle.**
  An undirected edge is both arcs, so a negative one reachable from the root
  is a 2-node negative cycle, as in NetworkX and Boost.  v3 never relaxed back
  over the edge that reached a node, which hid it while still letting longer
  walks cross the edge twice.  Positive-weight and directed runs are
  unchanged.

- **Default algorithm results now match the standard definitions**
  (round 150, #3543), checked one to one against NetworkX, SciPy,
  scikit-learn and R.  Each of these changes the numbers without an
  error:
  - Undirected `betweennessCentrality` counts each pair once, so a v3
    score is twice v4's.  Directed scores and `betweennessNormalized`
    are unchanged.
  - `pageRank` takes `directed`, default `false`: each edge is walked
    both ways.  `directed: true` reproduces v3's source → target walk.
  - Classic closeness (`harmonic: false`) is (n − 1)/Σd, with the
    Wasserman–Faust correction on disconnected graphs.  v3's was 1/Σd,
    and 0 once any node was unreachable.  The harmonic default is
    unchanged.
  - `hierarchicalClustering` merges at exactly `threshold`, as SciPy's
    `fcluster` and R's `cutree` do.  v3 merged only strictly under it.
  - `markovClustering`'s `maxIterations` defaults to 100, not 20.  Runs
    that converged sooner are unchanged; `maxIterations: 20` restores
    the old cap.

### Removed

- Deno runtime support, probes, npm test scripts and CI jobs (round 99).
  Alpha distribution targets npm; JSR may be reconsidered after alpha.

- **The `cytoscape/gpu` export** (round 131; the eleventh design
  sitting): the pre-release alias of the full entry, ambiguous beside
  `cytoscape/headless-gpu`.  Import `cytoscape`.
- **The round-90 API review's parity baggage**: `cy.forceRender()`,
  `cy.batchData()`, `cy.mutableElements()` (it was `elements()` by
  another name), `onRender`/`offRender` (use `cy.on( 'render', … )`),
  and the `bind`/`unbind`/`listen`/`unlisten` listener aliases — the
  event surface follows Node's `EventEmitter` spellings, plus `pon`.
  Demoted rather than removed (working, but `@internal` and out of the
  typed surface): `cy.renderer()` — `cy.stats()` is the public
  frame-stats snapshot in its place — `instanceString()`, the
  `silentPosition(s)`/`silentShift` writes, the `StyleEngine` and
  animation machinery, and the `Viewport` class.
- **Selector strings**, everywhere — and `cy.$()` with them (`cy.$id()` is
  the id lookup). Passing one throws, naming the replacement.
- **Classes** (`addClass`/`removeClass`/`toggleClass`/`hasClass`/
  `flashClass`) — `data()` plus mappers is the replacement.
- **Style functions** (`( ele ) => props`) throw; per-element bypasses
  are back since round 63 (see Added), spelled as in v3 and canonically
  the stylesheet's `bypasses` section.
- **CSS-string stylesheets** and `cytoscape.stylesheet()`.
- **`z-index`**, `z-compound-depth`, `z-index-compare`, `sortByZIndex`,
  `zDepth`.
- **`restore()`, `clone()`, `copy()`** and the import form of `cy.json()`:
  removed elements are terminally dead.
- **The animation queue**, the `queue` option and the `step` callback (all
  three spellings throw).
- **Custom easing functions** — `cubic-bezier()` and `linear()` cover any
  drawable curve.
- **Event namespaces**: a type is matched whole, so `'tap.ns'` is one literal
  name.
- **The `vmouse*` aliases and raw mouse/touch re-emits** (`mousedown`,
  `click`, `touchstart`, …) — `pointer*` is their modern spelling.
  `mouseover`/`mouseout` still fire. *These names still register and then
  never fire*, because custom event names must stay legal.
- **`cy.notify()` / `noNotifications()`** — the renderer is dirty-driven.
- **`renderTo`**; per-element `font-family`; viewport-fixed labels.
- **The canvas-era performance options** — `hideEdgesOnViewport`,
  `textureOnViewport` (+ `outside-texture-bg-*`), `motionBlur`,
  `motionBlurOpacity`.
- **Style properties**: `background-blacken`, `bounds-expansion`, `content`,
  `position`, `display`, `text-metrics`,
  `box-selection`, `box-select-labels`, `edge-text-rotation`, the
  `min-*-bias-*` quartet, the singular `control-point-distance`/
  `segment-distance`/`segment-weight`/`segment-radius` spellings, the
  `mid-*-arrow-fill` pair (mid heads are always filled), and the numbered
  `pie-N-*`/`stripe-N-*` families. The no-dash shape spellings (`roundrectangle`, `cutrectangle`,
  `concavehexagon`) throw in all three enums that took them.
- **The `cose` layout** — not ported; `force` is v4's answer.
- **The extension registry** — no `cytoscape.use()`; extensions are imports.

### Not yet implemented

- Core, collection and renderer extension points.

Decided against rather than pending: `cytoscape.warnings()` (errors throw
and warnings warn, with no toggle over either — the fail-loudly contract
stands whole) and functional `preventDefault()` for v4's own gesture
defaults (the explicit toggles are the gesture-control surface; the call
reaches the browser's default only).

### Known deviations

Accepted differences from v3's rendering and semantics — arrow tips on
approximate boundaries for some shapes, outline
dash phase on polygon-family shapes, a conservative edge-label bounding term, no
decimation on the curved edge stream, and others — are enumerated in
`MIGRATING.md`. Each is recorded where the
feature is described, with the reason.

One is worth naming here because it is visible in ordinary styling: v3 makes
a hollow or translucent arrowhead read as one shape with its edge by erasing
the head's footprint from the canvas, and v4 shortens the line instead — no
extra pass, and the same pixels wherever the head covers the line. It does
not reach **mid arrows**, which sit mid-line, so v4 draws mid heads filled
only: `mid-*-arrow-fill` is not accepted, and `mid-*-arrow-width` — the
hollow stroke width — reads back but draws nothing, as it does in v3 on a
filled head.
