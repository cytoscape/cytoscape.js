## Details

Note that this function performs Hierholzer's algorithm on only the subset of the graph in the calling collection.

This function returns an object of the following form:

```js
{
  found, /* true or false */
  trail /* Ordered collection of elements in the Eulerian trail or cycle, if found */
}
```

Regarding optional options:

* If no root node is provided for an open trail, the algorithm chooses an odd-degree endpoint in an undirected graph or the node with one more outgoing edge than incoming edge in a directed graph.
* If no root node is provided for a circuit, the algorithm starts at the first node with an incident edge in the calling collection. If there are no eligible edges, it starts at the first node.
* The graph is assumed to be undirected unless specified otherwise.


## Examples

```js
var hierholzer = cy.elements().hierholzer({ root: "#k", directed: true });

hierholzer.trail.select();
```
