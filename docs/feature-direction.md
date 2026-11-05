# V4 feature direction

The first categories in [the feature inventory](features.csv) express the
maintainer's priorities, in descending order: performance, simpler development
for library consumers, Cytoscape Web v2, workflows in apps such as EnrichmentMap
and GeneMANIA, and lessons from v3 worth incorporating into core. These rows
complement the member-by-member API and style comparison; they are not additional
independent features to sum into a completion percentage.

**Proposed** means an analytical extrapolation in this review, not an approved
roadmap commitment. **Planned** requires an existing scoped development record.
**Undecided** preserves ideas or unresolved decisions already in that record.
Implemented remains a prototype status. Row order expresses areas of priority,
not an implementation schedule or a promise to deliver every proposal.

## Performance is the first acceptance criterion

The September 2, 2026 published archives provide a reproducible comparison:
269 core-operation p50 pairs have a geometric-mean v3/v4 ratio of 10.70;
104 rendering pairs have a ratio of 31.21. The 57 GPU-algorithm pairs instead
compare **v4 CPU with v4 GPU**, averaging 7.73, with individual GPU regressions.
These figures were recomputed from matching baseline and `gpu` benches in
the published results under `benchmark/published/` (the inventory cites each
archive). They are historical
same-machine measurements, not current-build certification or application SLAs.
First-call and device-only timings are separate series, and the rendering mean
combines operations rather than describing a universal frame rate.

The next useful evidence is application-shaped: time to first useful frame,
p95 interaction latency during work, peak CPU/GPU memory, and long-session
behaviour. Chart and hull cost must be measured as data dimensions, memberships
and overlaps grow. Set budgets from those measurements; do not invent a target
graph size or allow an aggregate speedup to hide a critical regression.

## Simplification should remove application work

The layout portfolio audit already covers the major families needed by the
reviewed Cytoscape Web and EnrichmentMap versions. Builtin force, flow, tree and
radial views, circle/concentric, grid, preset and random plus component packing
are a substantial v4 capability. “All major use cases” is bounded by that audit;
tidy trees, specialized circular optimization and another force solver still
need demonstrated demand. A task-oriented guide is a better next proposal than
adding algorithms merely to lengthen the list.

Layout quality audit and iteration remain **Partial / WIP**, as clarified by
the maintainer. Existing quality tests and targeted improvements provide a
starting point; completing the portfolio audit does not complete this work.
Review representative application graphs for overlaps, crossings, spacing,
hierarchy readability, component packing and stability. Iterate on algorithms
and defaults using visual review and repeatable fixtures, measuring runtime
alongside quality so improvements respect the performance priority. Round 125
plans this as one sub-round per layout plus one for packing, each landed only
once a maintainer review sitting is recorded on the round file.

Measure simplification by porting real tasks: dependencies removed, custom glue
eliminated, setup and diagnostics improved, and migration effort incurred.
Declarative styles and queries can simplify a running app while still requiring
a significant v3 migration. Planned reconciliation and worker execution should
be evaluated on that same basis.

## Portable visual meaning and useful biological workflows

Round 80 scopes heat strips, radial heat and signed bars, colour scales and a
measured larger slice ceiling. Donuts already exist; a heat grid is not that
plan. A proposed desktop/web style subset should specify supported semantics and
report losses explicitly. CX2 translation remains outside core under the
recorded decision; adapter fixtures can test portability without reversing it.

Round 82 now plans compound hull shapes in two geometry subtasks: convex
first, then automatic organic/concave contours around direct child outlines.
Label inclusion completes the existing compound-sizing property. Nonmember
obstacle avoidance and a public tightness control remain future maintainer
calls; overlapping membership stays outside 4.0. Round 148 miniaturizes
compounds by scaling actual child positions and effective sizes, keeping the
original nodes and edges. Aggregate edges are a separate deferred design,
not an alpha collapse dependency. GeneMANIA's parallel evidence edges retain
their own scale fixtures and measured curve-style costs.

Prefer shared rendering, layout, selection and aggregation primitives in core;
use examples and adapters for domain formats and application UI. Promote more
extension behaviour only when representative apps demonstrate shared value and
the performance budget holds. The inventory also preserves international labels
and lifecycle reliability as cross-cutting gaps: the five priorities do not
make these disappear. Accessibility is an application responsibility: the
library draws a figure, and keyboard navigation, assistive descriptions and
reduced motion belong to the app, built on the public selection, event and
animation API.

## Semantic zoom

General declarative detail rules remain a proposed direction. The 3 October
alpha interview chose a narrower compound foundation: manual miniaturization
(round 148), with original children and edges still present. Zooming reveals
that detail naturally, without automatically expanding or rearranging the
compound. Explicit collapse/expand can animate; no zoom threshold controller
is required for alpha. Viewport snapping to a compound for a full-screen view
is a possible future feature, not current scope. Screen-space sizing is not
implicitly included by this decision.

The public scale/state/geometry contract is designed now so later navigation
and detail rules can build on it. Aggregate-edge presentation remains deferred,
with persistence and developer-specified direction explicitly unresolved.

## Unmet features for alpha

The first alpha should be a best effort to settle foreseen public API and
architectural decisions. The following high-level gaps need defined contracts
and scope decisions before that release, with working implementations or
representative prototypes wherever feasibility could materially change the
design. A deliberate exclusion or deferral must explain how later work can fit
without an expected breaking redesign. Alpha may still uncover unforeseen
changes; this is a readiness gate, not a guarantee of API immutability or a
requirement to finish every feature in the inventory.

- **Performance architecture and execution model:** settle CPU/GPU/worker
  ownership, synchronization, asynchronous completion, cancellation and error
  semantics across algorithms, layouts and worker-hosted rendering. Use the
  copy census and representative application workloads to validate transfer
  costs, memory limits and graceful failure before these contracts become
  consumer dependencies.
- **Graph updates, table access and state ownership:** define column views
  and filters, including batching and event ordering. Progressive ingestion
  (round 103: `cy.load()`, `cy.ready` as the first chunk drawn, every drawn
  element correct and completeness arriving) and ID-keyed reconciliation
  (round 107: `cy.patch()`) are settled. Viewer cloning
  (round 106) isolates view state — a clone owns its selection, hover, sheet
  and viewport and follows elements only; settle whether any view state should
  be shareable by opt-in, and whether undo requires transaction hooks in the
  core before those boundaries solidify.
- **Public API, types and data contracts:** resolve remaining compatibility and
  replacement decisions; define application-data typing and element, style and
  layout schemas. Bring declarations, reference documentation and migration
  guidance into agreement, including errors and asynchronous return values.
  Existing generated declarations alone do not settle the outstanding design.
- **Persistence and exchange boundaries:** define serialization versioning,
  ownership on load, round-trip guarantees and transient-state omissions for
  graphs, styles, positions and future collapse/view state. Preserve the
  recorded CX2 extension boundary while specifying what adapters can rely on.
- **Style portability and node charts:** settle the desktop/web portable style
  contract, chart data and colour-scale model, signed bars and heat-chart
  semantics, and slice/storage limits. Validate representative charts and
  unsupported-style diagnostics before fixing the public style schema.
- **Cluster regions and compound collapse:** implement the scoped compound
  hulls and miniature model with explicit geometry, label sizing, interaction,
  layout scope, animation, persistence and clone-follow contracts. Convex and
  concave shapes share CPU-derivable contours with export. No hidden-child or
  aggregate-proxy requirement: aggregate display objects are deferred, with
  their independent persistence/direction calls left open.
- **Semantic zoom, including compounds:** validate miniatures across zoom,
  picking, selection, layout and export. Automatic expansion and viewport
  snapping are future work; the applied-scale state is their extension point.
  General detail rules remain proposed rather than silently counted as built.
- **Layout quality audit and iteration:** complete enough representative app
  review to settle layout choice, constraints, options, defaults, packing and
  lifecycle contracts. Exercise quality and runtime together; correct findings
  that require API or architectural changes before alpha. Further quality
  tuning can continue once those foundations are credible.
- **Dense-network rendering and interaction:** settle label priority and
  decluttering, transient emphasis, parallel evidence-edge handling and edge
  bundling contracts. Decide spatial-query/lasso scope and resolve picking and
  gesture ownership where it affects public events. Validate that these
  features compose with semantic zoom and aggregation at application scale.
- **Rendering output and compatibility:** working rendering in environments
  without WebGPU and SVG vector export are minimum requirements for the first
  alpha. WebGL is the likely fallback; settle the backend and supported
  environment matrix, automatic capability selection, shared rendering
  semantics and any explicit limits. Validate representative graph, style and
  label fixtures through both rendering paths and SVG export. These require
  working output before alpha, not only a feasibility decision; current
  WebGPU-only rendering and raster export do not meet this minimum.
- **Annotations, draw layers and export:** define annotation identity, storage,
  styling, picking and draw order, plus the rendering information shared by
  raster, SVG and headless export. Decide PDF and additional-layer scope so
  exporters or overlays do not later force a renderer or scene-model redesign.
- **Platform and text foundations:** decide supported browser and headless
  capabilities beyond the rendering minimum above, and worker image/font
  limitations. Settle font/shaping dependencies and international-text scope.
  Accessibility is out of the library's scope (an application responsibility).
- **Core versus extension integration:** resolve which outstanding extension
  points are public and which remain excluded; only layouts currently have a
  public extension contract. Validate the chosen boundary with representative
  app adapters and lifecycle integrations, including cleanup and batching.
  Extension tooling and framework wrappers should exercise a defined contract.

These gates concern the remaining design work, not a claim that each foundation
is absent. The inventory retains its current Implemented, Partial, Planned,
Proposed and Undecided distinctions. Visual polish, further optimization,
codemods, additional examples and tooling can continue during alpha when they
do not conceal a foreseeable API or architectural change.

The next scoped batch is 146 (arrows), 147 (shared scale domains and legend
JSON), 80 (charts), 82 (convex then concave hulls), and 148 (miniatures).
The alpha interview in the plan record records the decisions and deferrals;
this sequence does not replace the remaining alpha gates above.

## Recorded design inputs

- **WebGL2 feasibility**. Per pipeline, WebGL2
  binds data textures read with `texelFetch`, measured free against instanced
  attributes. The compute cull becomes a vertex-stage collapse, +0.03–0.33 ms
  of GPU from 100k to 800k elements with no CPU walk. The edge pick goes through
  an `R32UI` tile, a PBO ring and a fence, no slower than WebGPU's. Mapper
  evaluation, tweens, force and the algorithm tier fall back to the CPU paths
  they already have. Capability selection would take WebGPU only on a
  non-fallback adapter that yields a device, which is why tween pipelines are
  not warmed at init.
- **Undo in core**. A core snapshot would make the take about 25×
  cheaper, but not the restore, which must rebuild the id map, adjacency,
  hierarchy, blob pools and label sidecars. An inverse log is far cheaper per
  transaction (ten node removals record in ~150 µs), but every mutator must
  record its inverse, and per-element events cannot carry one today because
  they fire after the write with no old value. That is where transaction hooks
  in the core would have to go.
- **Viewport counts:** `cy.viewportCounts()` reads four words back. The visible
  list as a Collection (#2283) would be a readback of the compacted slot lists,
  with a compaction-order contract to define.
- **Sheet replacement:** a replace changing a property with no narrow writer
  (`width`, `height`, the label family, shapes, curve properties, the edge
  opacity cluster) still takes its group through the full pass, 235 ms for an
  edge `width` on ndex-x-large. Each new writer must write every column its
  property affects.
- **Progressive ingest:** a layout is refused while a load runs, and a queued
  layout is unbuilt. `cy.patch()` refuses node references, even in `'merge'`
  mode.
- **Low-overlap patch:** a bulk removal and a contiguous re-add would move the
  ~70% crossover.
- **Following clones:** a clone syncs per burst, about 50 ms at 100k elements,
  shares no view state and duplicates the model, about 50 MB per 100k elements.
  A clone of a worker-hosted instance is an untested combination.

## Maintaining the review

Each inventory row cites its implementation, scoped plan or this proposal
rationale. Promote Proposed to Planned only with a recorded scope decision, and
to Implemented only with shipped prototype evidence. Refresh benchmark claims
from comparable archived runs; do not mix hardware, harness epochs or CPU/GPU
baselines. Revisit application assumptions when the pinned audits change.
