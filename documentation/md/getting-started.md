# Getting started

## Package and runtime

The preview is currently `4.0.0-unstable` and has not been published to
npm. Use a local build of this repository to try it. The import examples
below assume your project resolves `cytoscape` to that local package.

To build locally, use Node 24 or later in the repository root:

```sh
npm install
npm run build
npm run build:types
```

Then install the local package in your application (replace the path):

```sh
npm install /absolute/path/to/cytoscape.js
```

Choose the full entry for an interactive browser graph, or the headless entry
for analysis on a server. Node 24 or later and Bun 1.4.0 or later support
headless work. See [Supported environments](environments.md) for details.

## First graph and readiness

In a browser application with a module bundler and WebGPU, put the container,
its size and the script together. You will see two labelled nodes, Alpha and
Beta, joined by an edge:

```html
<div id="graph" style="width: 800px; max-width: 100%; height: 600px"></div>
<script type="module">
  import cytoscape from 'cytoscape';

  try {
    const cy = cytoscape({
      container: document.getElementById('graph'),
      elements: [
        { data: { id: 'a', label: 'Alpha' } },
        { data: { id: 'b', label: 'Beta' } },
        { data: { id: 'ab', source: 'a', target: 'b' } },
      ],
      style: { nodes: { label: 'data(label)' } },
      layout: { name: 'grid' },
    });
    await cy.ready;
  } catch (error) {
    document.getElementById('graph').textContent = error.message;
  }
</script>
```

The rendered build needs a non-zero-size container and WebGPU. The factory
throws immediately if the browser has no `navigator.gpu`; a browser can still
expose WebGPU while failing to acquire a usable adapter, in which case
`cy.ready` rejects. Keep both stages in the error path of an application. The
factory creates the model synchronously, ingests initial elements through a
bulk path and starts the requested layout; `ready` reports renderer readiness,
not a general promise that makes graph reads asynchronous.

For CPU-only work, omit the container or import the explicit headless entry:

```js
import cytoscape from 'cytoscape/headless';

const cy = cytoscape({
  elements: [
    { data: { id: 'a' } },
    { data: { id: 'b' } },
    { data: { id: 'ab', source: 'a', target: 'b', weight: 2 } },
  ],
});

const path = cy.elements().dijkstra({
  root: cy.getElementById('a'),
  weight: edge => edge.data('weight'),
}).pathTo(cy.getElementById('b'));
```

`cytoscape/headless` has no renderer or WebGPU code. It includes the CPU
algorithm path and all layouts, with a worker pool where available. If a
headless process needs an explicit GPU algorithm executor or GPU force host,
use `cytoscape/headless-gpu`; it does not provide `png()`, `jpg()`, pointer
gestures or a canvas. An explicit GPU executor rejects when the required device
is not available. An `auto` executor can choose a supported CPU or worker lane
according to that algorithm's documented policy.

In a browser without a module bundler, the full package also builds UMD files.
Serve the locally built UMD bundle from your application and use the global
`cytoscape` factory:

```html
<div id="graph" style="width: 800px; max-width: 100%; height: 600px"></div>
<script src="/vendor/cytoscape.min.js"></script>
<script>
  const cy = cytoscape({
    container: document.getElementById('graph'),
    elements: [{ data: { id: 'a' } }],
  });
</script>
```

Serve the bundle from your application, replacing `/vendor/cytoscape.min.js`
with its actual path. A container-backed
instance has the same WebGPU requirement regardless of how its JavaScript was
loaded.

## Layout and size

The first-graph examples set the container's width and height inline. You can
move these rules into your stylesheet; keep a non-zero width and height.

After construction, query `cy.ready`, then read or mutate the core and its
collections synchronously. For a later layout, create a handle, call `run()`,
and await `promise()` when completion matters:

```js
const layout = cy.layout({ name: 'circle', fit: true });
layout.run();
await layout.promise();
```

Layout lifecycle events are emitted on the core (`layoutstart`,
`layoutready`, `layoutstop`). Layout objects are handles, not event emitters.

The API reference describes the contract for constructor options, built-in
layouts, algorithms and their failure modes. See [notation](notation.md) for
the graph data forms, [styles](style.md) for sheet values and [layouts](layouts.md)
for layout scope and extension behavior.
