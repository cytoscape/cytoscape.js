import cytoscape, { type Core, type Collection } from '../../dist/cytoscape';

// Assignments pin overload inference, while broad callers keep compiling.
const cy = cytoscape();
const zoom: number = cy.zoom();
const zoomWrite: Core = cy.zoom(2);
const zoomOptions: Core = cy.zoom({ level: 2 });
const graphData: Record<string, unknown> = cy.data();
const dataWrite: Core = cy.data('title', 'Graph');
const patchWrite: Core = cy.data({ title: 'Graph' });
const scratch: Record<string, unknown> = cy.scratch();
const min: number = cy.minZoom();
const unlocked: boolean = cy.autolock();
const node = cy.nodes();
const data: unknown = node.data();
const write: Collection = node.data('score', 1);
const position: { x: number; y: number } | undefined = node.position();
const coordinate: number | undefined = node.position('x');
const positionWrite: Collection = node.position({ x: 0, y: 0 });
const route = node.dijkstra({ root: node.first() });
const positional = node.dijkstra(node.first(), () => 1, true);
const optionalZoom: number | undefined = undefined as number | undefined;
cy.zoom(optionalZoom);
const zoomUnion = {} as number | { level: number } | undefined;
cy.zoom(zoomUnion);
const tuple = [] as
  | []
  | [string]
  | [string, unknown]
  | [Record<string, unknown>];
cy.data(...tuple);
cy.scratch(...tuple);
const broadRoot = undefined as Collection | { root?: Collection } | undefined;
node.dijkstra(broadRoot, undefined, false);
node.dijkstra();
void [
  zoom,
  zoomWrite,
  zoomOptions,
  graphData,
  dataWrite,
  patchWrite,
  scratch,
  min,
  unlocked,
  data,
  write,
  position,
  coordinate,
  positionWrite,
  route,
  positional,
];
