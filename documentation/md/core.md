# Core

The core (`cy`) is the graph, its stylesheet and its viewport. It owns
instance-wide data, events, loading, layouts, exports and renderer lifetime.
An application creates one core per independent graph/view. `cy.clone()` makes
a second model and renderer when the same graph should appear in another
container; it is not a second renderer attached to one mutable store.

## Construction and readiness

The factory reads `options.elements` through the bulk path and runs
`options.layout` if supplied. It returns a usable core synchronously. With a
container, it also installs the renderer and pointer handler and requires
WebGPU. Missing `navigator.gpu` is a synchronous constructor error; adapter
acquisition is asynchronous and settles through `cy.ready`. In headless mode,
there is no renderer readiness wait and no GPU requirement.

Unknown options are ignored at runtime. TypeScript catches excess option keys
at compile time; runtime option validation does not try to recreate that type
check. Style sheets and structured queries are stricter: their unknown keys
throw because a typo there could otherwise silently alter rendering or match
the whole graph.

## Loading, mutation and batching

`add()` inserts new definitions, columnar data or wire data. Edges in a payload
can refer to nodes supplied alongside them. `patch()` reconciles a fresh view
of the same graph by id: it updates surviving elements, removes absent ones in
reconcile mode and returns added/removed/updated collections. Reconciliation
keeps the surviving element's session state such as listeners and selection;
the payload replaces data fields rather than deep-merging them. Rewiring an
edge is a removal/addition, not an update to its identity.

## Progressive loading

`load()` progressively consumes an iterable or async iterable of chunks. It
bulk-applies each chunk and gives the renderer a frame between chunks, so a
partial graph can appear while a stream continues. Its promise resolves with
progress counts and can be cancelled. Cancellation stops pulling the source
but keeps already loaded chunks. A layout should start after the load promise
resolves. See [progressive loading](loading.md) for readiness, fit, event and
failure details. `cy.destroy()` cancels active work owned by the core and
disposes its renderer.

## Batching and compaction

Use `cy.batch(fn)` when multiple writes should defer style application to one
outermost flush. Batches nest; the close happens even if the callback throws.
Inside a batch, the model writes have landed but style-derived reads such as
`width()` and `label()` can be stale until `endBatch()`. This is different from
deferred graph writes. Sheet parsing and validation still occur at the
`cy.style(sheet)` call site, while the style application waits for the batch
flush.

```js
cy.batch(() => {
  cy.getElementById('a').data('score', 0.9);
  cy.getElementById('b').position({ x: 120, y: 80 });
  cy.add({ data: { id: 'a-to-b', source: 'a', target: 'b' } });
});
```

A `cy.load()` is not a transaction: it spans macrotasks and has its own
lifecycle. Layouts, animations and gestures write outside any batch unless the
app wraps them. `cy.style(sheet)` in a batch applies at the flush, but the wire
format carries no style, so an app undoing sheet changes keeps its own sheet
history.

To build undo, listen for `batchstart` and `batchend` around application
changes. Save element payloads with `serialize()` and reconcile them with
`patch()` when appropriate. Keep stylesheet, viewport and selection history
separately if your undo operation must restore them: an element patch does
not restore those parts of the session.

## Core data, viewport and events

`cy.data()` holds graph-level application data; `cy.scratch()` is transient
application metadata. Graph data can be serialized, while scratch is not.

## Pan, zoom, fit and bounds

The viewport is a zoom factor and pan offset. Programmatic `pan()`/`zoom()` respect
the corresponding enabled flags, and user-gesture gates are separate controls.
`fit()`, `center()`, and the extent readers use the renderer/model bounds
contract rather than changing element positions.

## Core event methods

The core can listen, delegate by an element predicate, emit custom events and
remove listeners. `removeAllListeners()` on the core also removes
element-bound and delegated listeners. The event vocabulary and bubbling rules
are described in [events](events.md). Layout lifecycle events are raised on
the core. Async algorithm runs and progressive loads also report their own
events and can be cancelled through their returned handles.

## Exports and independent views

`cy.json()` returns a plain inspection/export object. It is export-only;
`cy.json(object)` is not a restore form. `cy.serialize()` writes the compact
binary wire representation.

## Raster image export

`svg()` creates editable vector figures from mounted or headless cores.
Mounted cores also export PNG and JPEG by reading pixels from the renderer.
[Figure export](exports.md) describes output forms, viewport and whole-graph
scaling, resources and warnings.

## Independent views

`cy.clone(options)` builds another independent instance. It can override its
container, stylesheet, zoom, pan or layout; optional follow mode syncs element
payload changes by serialize-and-patch. The follower owns its own view and
interaction state. Selection and hover do not become linked automatically;
an application that needs linked brushing should connect the two cores'
events. Scratch and active animations/layouts are not copied.

See the API reference for parameters, return values and errors. The
[notation](notation.md) page distinguishes JSON, columnar and wire forms; the
[getting-started](getting-started.md) page distinguishes rendered and headless
entries.

## Authored annotations

`annotations` holds explanatory shapes, text, images and lines/arrows separately
from graph elements. `cy.addAnnotation(definition)` returns a one-annotation
collection; `cy.annotations()` returns them in background then foreground paint
order. Graph selectors, layouts and algorithms continue to see only nodes and
edges. IDs share the graph's namespace and live in immutable `data.id`.

Annotation metadata is independent of built-in kind, authored geometry and
content. Use `kind()`, `position()`, `resize()`, `text()` and `image()` for those
properties, and `data()` for application values. A complete data row can include
its existing ID. Changing the ID throws. Complete node and edge data rows also
accept matching structural fields. Use `move()` to change topology.

Metadata writes compare primitives and reference identity, without deep equality.
A changed row emits one `data` event after applying all fields. Use replacement
through `data()` for observable nested edits. Direct shared-reference mutation
has no event or redraw guarantee. Saving rejects metadata that JSON would lose,
naming the annotation and key. `removeData()` preserves identity.

Attachments use `{ targetId, targetPoint, ownPoint, offset? }`. Node and
annotation geometry has nine points (`top-left` through `bottom-right`, with
`center`). Edges expose `source`, `midpoint`, and `target`. Offsets use model
pixels. Use `attachment(object)` for a caption, `attachment('start', object)`
or `attachment('end', object)` for a line end, and `detach()` to preserve its
resolved position while releasing a link. Acyclic chains follow layout/moves.
Removing a target detaches followers. Adding its ID later leaves them detached.

JSON and the experimental binary annotations section preserve metadata, authored
geometry, content, paint order and live links. Missing imported targets warn and
load detached at the saved fallback. Selection stays local to each view, including
following clones. Text wraps to authored width and can overflow its box. The
visible caption counts in whole-graph fit and raster exports. Authored geometry
and anchor points stay fixed.

Body drags keep an attachment while its target moves with the selected group. A
solo drag detaches after the tap movement threshold, shows nearby valid anchors,
and rechecks on release. `annotationSnapDistance` sets the per-instance CSS-pixel
radius (a number or `{ desktop, touch }`, with defaults of 4 and 8). Invalid drop targets
leave a free annotation at the drop position. Cancel restores the authored state.
Events identify the owner, and `annotationPart` distinguishes body from caption.

`cy.boundingBox()` includes annotations by default. Use
`cy.boundingBox({ includeAnnotations: false })` or
`cy.fit(undefined, 20, { includeAnnotations: false })` for graph elements alone.
Graph collection bounds remain scoped to the elements in that collection.

`cytoscape.annotationsFromCx(strings)` imports Desktop's `__Annotations` values.
`cytoscape.annotationsToCx(cy.annotations().jsons())` exports them. ESM also
exports the two helpers by name. Unknown Desktop keys survive in `foreign`.
cyjs-prefixed percent-encoded JSON fields preserve application metadata and live
links. Raw pipes in authored Desktop field values fail explicitly because the
Desktop dialect uses that character as its separator.
