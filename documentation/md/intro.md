# Introduction

Cytoscape.js lets you model, analyse and display networks. A network consists
of nodes, which represent things, and edges, which connect them. Store your
application's attributes on each element, find paths and groups, then use
layouts and styles to make the relationships visible.

A graph instance is called the **core**, usually named `cy`. Methods such as
`cy.nodes()` return a **collection**: an ordered set of nodes or edges. A
single element is also a collection, so the same methods work on one element
or many. Begin with [Getting started](getting-started.md), then read
[Notation](notation.md) for coordinates, graph data and element identity.

Choose one of three package entries:

| Entry | Use it for |
| --- | --- |
| `cytoscape` | Interactive graphs in a browser, including rendering and pointer gestures. |
| `cytoscape/headless` | Graph queries, CPU algorithms and layouts without a canvas. |
| `cytoscape/headless-gpu` | Headless work that also needs GPU algorithms or GPU force layouts. |

Graph reads and writes are synchronous. Some algorithms, layouts and image
exports return promises; their method documentation explains when to await
completion. See [Supported environments](environments.md) for runtime and
rendering requirements.

<aside class="version-aside" aria-label="Differences from v3">

**Coming from v3?** v4 uses query objects or predicates instead of selector
strings, structured stylesheets instead of selector blocks, and immediate
animations instead of queues. Layout extensions are passed directly to the
layout method. Removed elements cannot be restored. Read the
[migration guide](../../MIGRATING.md) before porting an application.

</aside>

These pages describe the v4 preview. The package version is
`4.0.0-unstable`; a public v4 release is not yet available. For applications
using v3, use the [v3 documentation](/v3/).
