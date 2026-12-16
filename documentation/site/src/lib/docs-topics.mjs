// Accepted documentation hierarchy (01m7jv5z). Contracts remain source JSDoc.
// Paths are stable topic identities; each prose fragment/member has one home.
const definitions = [];
function topic(path, title, overview) {
  definitions.push({
    id: path,
    title,
    overview,
    parent: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null,
  });
}
function children(parent, entries) {
  for (const [id, title, overview] of entries)
    topic(`${parent}/${id}`, title, overview);
}
topic(
  'introduction',
  'Introduction',
  'Explore graph modelling, analysis and interactive visualisation.',
);
topic(
  'notation',
  'Notation & glossary',
  'Understand graph elements, coordinates and the data forms used throughout the API.',
);
children('notation', [
  [
    'elements',
    'Nodes, edges and compound graphs',
    'Understand element identity and compound containment.',
  ],
  [
    'coordinates',
    'Model and rendered coordinates',
    'Choose the coordinate system that matches the operation.',
  ],
  [
    'input-forms',
    'Element input forms: objects, columnar data and wire buffers',
    'Choose an input form and understand what each form carries.',
  ],
  [
    'snapshots',
    'Graph snapshots and session state',
    'Distinguish graph payloads from the state of a live session.',
  ],
  [
    'types-and-schemas',
    'Type boundaries and JSON schemas',
    'Type your graph data and validate saved configurations.',
  ],
]);
topic(
  'getting-started',
  'Getting started',
  'Choose a runtime entry, create a graph and handle readiness.',
);
children('getting-started', [
  [
    'package',
    'Package and runtime entries',
    'Choose the full, headless or headless GPU entry.',
  ],
  [
    'first-graph',
    'First graph and readiness',
    'Create a core and handle synchronous construction and asynchronous renderer readiness.',
  ],
  [
    'layout-size',
    'Layout and container size',
    'Give the container a size and wait for layout completion when needed.',
  ],
  [
    'environments',
    'Supported environments',
    'Choose a supported runtime for rendering or headless analysis.',
  ],
  [
    'errors',
    'Error types',
    'Handle cancellation and unavailable GPU execution using the documented error types.',
  ],
]);
topic(
  'recipes',
  'Task recipes',
  'Combine reference methods into common application tasks.',
);
topic(
  'core',
  'Core',
  'The core owns a graph, its viewport and instance-wide operations.',
);
children('core', [
  [
    'lifecycle',
    'Initialisation and lifecycle',
    'Construct, mount, inspect readiness and dispose of a core.',
  ],
  [
    'graph-manipulation',
    'Graph manipulation',
    'Add, reconcile or progressively load graph data, and batch related writes.',
  ],
  [
    'accessing-elements',
    'Accessing elements',
    'Look up elements by identity, region, query object or predicate.',
  ],
  [
    'data',
    'Data and scratch',
    'Keep serializable graph data separate from transient application scratch.',
  ],
  [
    'metadata',
    'Metadata and environment',
    'Inspect core configuration, environment and graph metadata.',
  ],
  [
    'events',
    'Events',
    'Bind core listeners or delegate to elements using predicates.',
  ],
  [
    'viewport',
    'Viewport manipulation',
    'Read and change the view without changing model positions.',
  ],
  [
    'interaction',
    'Interaction controls',
    'Control programmatic operations, user gestures and interaction defaults.',
  ],
  [
    'emphasis',
    'Emphasis',
    'Emphasize a neighbourhood through core-owned view state.',
  ],
  [
    'animation',
    'Animation',
    'Animate viewport channels and control running core animations.',
  ],
  [
    'layout',
    'Layout',
    'Create a whole-graph layout handle; run it explicitly.',
  ],
  [
    'style',
    'Style and legends',
    'Apply a declarative stylesheet and inspect its legend.',
  ],
  [
    'exports',
    'Export and snapshots',
    'Export graph payloads or render a raster image.',
  ],
  [
    'views',
    'Independent views',
    'Clone into an independent core with its own renderer and interaction state.',
  ],
]);
children('core/graph-manipulation', [
  [
    'mutation',
    'Adding, removing and reconciling',
    'Insert definitions or reconcile a fresh graph payload by identity.',
  ],
  [
    'loading',
    'Progressive loading',
    'Consume chunks progressively and understand cancellation and partial failure.',
  ],
  [
    'batching',
    'Batching and compaction',
    'Defer style application across related writes; understand stale reads and undo costs.',
  ],
]);
children('core/viewport', [
  [
    'bounds',
    'Pan, zoom, fit and bounds',
    'Move the viewport and read its model and rendered bounds.',
  ],
  [
    'picking',
    'Picking and visible counts',
    'Query exact geometry and the visible graph.',
  ],
]);
children('core/exports', [
  [
    'data',
    'Graph data and wire format',
    'Inspect JSON or serialize graph payloads; snapshots do not contain all session state.',
  ],
  ['images', 'Image export', 'Export PNG or JPEG from a rendered core.'],
]);
topic(
  'collection',
  'Collection',
  'Collections are ordered sets of handles tied to one core; scalar reads and bulk writes have distinct contracts.',
);
children('collection', [
  [
    'metadata',
    'Metadata and identity',
    'Inspect identity and collection membership.',
  ],
  [
    'iteration',
    'Iteration and aggregation',
    'Visit, map, reduce and aggregate elements in collection order.',
  ],
  [
    'comparison',
    'Comparison',
    'Compare collections without mutating the graph.',
  ],
  [
    'building',
    'Building and filtering',
    'Build ordered sets and filter with queries or predicates.',
  ],
  [
    'data',
    'Data and scratch',
    'Read and update application data or transient scratch on elements.',
  ],
  [
    'mutation',
    'Graph manipulation',
    'Remove elements or change topology while respecting terminal removed handles.',
  ],
  [
    'position',
    'Position and dimensions',
    'Read geometry and write node positions in the documented coordinate space.',
  ],
  [
    'edge-points',
    'Edge points',
    'Read rendered or model-space endpoints and route geometry.',
  ],
  [
    'selection',
    'Selection',
    'Inspect and change element selection and selectability.',
  ],
  [
    'interaction',
    'Grab, lock and pannability',
    'Inspect active state and control which elements can move through gestures.',
  ],
  [
    'visibility',
    'Visibility and emphasis',
    'Inspect visibility and core-owned emphasis state.',
  ],
  ['style', 'Style', 'Read resolved styling and manage supported bypasses.'],
  ['events', 'Events', 'Bind event handlers to each element in a collection.'],
  [
    'animation',
    'Animation',
    'Animate model position and supported style channels, with promise-based sequencing.',
  ],
  [
    'layout',
    'Layout',
    'Scope a layout to a collection and use shared placement helpers.',
  ],
  [
    'traversing',
    'Traversing',
    'Follow incidence, directed reachability, edge relations and connectivity.',
  ],
  [
    'compound',
    'Compound nodes',
    'Traverse compound containment and manage collapse state.',
  ],
  [
    'algorithms',
    'Algorithms',
    'Choose graph algorithms by task; read each executor and cancellation contract.',
  ],
]);
children('collection/traversing', [
  [
    'incidence',
    'Incidence and neighbourhood',
    'Follow incident nodes, edges and immediate neighbours.',
  ],
  [
    'directed',
    'Directed reachability',
    'Find roots, leaves, successors and predecessors.',
  ],
  [
    'edges',
    'Edge relations',
    'Find edges between collections and parallel or codirected edges.',
  ],
  [
    'components',
    'Connected components',
    'Split the graph into connected components.',
  ],
]);
children('collection/algorithms', [
  [
    'search',
    'Search and shortest paths',
    'Search a graph or compute paths with the documented weight and direction rules.',
  ],
  ['spanning', 'Spanning', 'Compute a spanning forest.'],
  [
    'connectivity',
    'Connectivity and Eulerian paths',
    'Find strong or biconnected components and Eulerian traversals.',
  ],
  ['cut', 'Cut', 'Compute graph cuts.'],
  [
    'centrality',
    'Centrality',
    'Measure node importance under each algorithm’s definition.',
  ],
  [
    'similarity',
    'Similarity, diffusion and resistance',
    'Compare neighbourhoods and compute diffusion, walks or resistance.',
  ],
  [
    'structural',
    'Structural measures',
    'Read degree and count local graph structures.',
  ],
  [
    'clustering',
    'Clustering',
    'Group elements using the documented distance and clustering contracts.',
  ],
]);
topic(
  'queries',
  'Queries',
  'Use query objects or predicates to select elements.',
);
children('queries', [
  [
    'objects',
    'Query objects and predicates',
    'Combine validated query terms or use a per-element predicate.',
  ],
  [
    'tests',
    'State, structure and data tests',
    'Match indexed state, structural flags and typed data comparisons.',
  ],
]);
topic(
  'style',
  'Style',
  'Use declarative stylesheet values, mappers and conditions.',
);
children('style', [
  [
    'values',
    'Constants, mappers and conditions',
    'Choose constant values, data mappers and conditional styles.',
  ],
  [
    'groups',
    'Groups and compound parents',
    'Understand group defaults and compound-parent styling.',
  ],
  [
    'reads',
    'Bypasses and reads',
    'Read computed values and understand supported bypass behavior.',
  ],
  [
    'properties',
    'Property reference',
    'Find supported style properties, groups and defaults.',
  ],
  [
    'limits',
    'Mapper support and rendering limits',
    'Check mapper coverage and current curved-edge limits.',
  ],
]);
children('style/properties', [
  ['shared', 'Shared channels', 'Shared channels apply across element groups.'],
  [
    'nodes',
    'Node geometry and paint',
    'Configure node body geometry and paint.',
  ],
  [
    'labels',
    'Labels and typography',
    'Configure node label typography and placement.',
  ],
  [
    'overlays',
    'Ghosts and overlays',
    'Configure additional node paint layers.',
  ],
  ['images', 'Background images', 'Configure node background images.'],
  ['charts', 'Node charts', 'Configure supported data charts on nodes.'],
  ['edges', 'Edge paint and arrows', 'Configure edge lines and arrow paint.'],
  [
    'routes',
    'Edge routes and endpoints',
    'Configure supported routes and endpoints.',
  ],
  ['edge-labels', 'Edge labels', 'Configure labels on edges.'],
  [
    'compound',
    'Compound sizing and miniatures',
    'Configure compound-parent sizing and miniature rendering.',
  ],
  ['core', 'Core properties', 'Configure core-wide styling.'],
  [
    'transitions',
    'Transitions',
    'Configure supported stylesheet transition channels and timing.',
  ],
]);
topic(
  'events',
  'Events',
  'Understand ownership, bubbling, vocabulary and event objects.',
);
children('events', [
  [
    'ownership',
    'Ownership, delegation and bubbling',
    'Choose the event owner and delegate with a stable predicate identity.',
  ],
  [
    'vocabulary',
    'Event vocabulary',
    'Use literal event names and distinguish pointer gestures from exact picking.',
  ],
  [
    'object',
    'Event object',
    'Inspect event payloads and control propagation or browser defaults.',
  ],
]);
children('events/object', [
  [
    'payload',
    'Payload and state',
    'Read the target, core, coordinates and lifecycle-specific payload.',
  ],
  [
    'propagation',
    'Propagation and browser defaults',
    'Control bubbling and browser defaults; gesture options control graph interactions.',
  ],
]);
topic(
  'layouts',
  'Layouts',
  'Compute model-space node positions using built-ins or direct implementations.',
);
children('layouts', [
  [
    'options',
    'Shared options',
    'Configure finishing, scope, dimensions, packing and mapping.',
  ],
  [
    'built-in',
    'Built-in layouts',
    'Choose among the ten current built-in layouts.',
  ],
  ['handle', 'Layout handle', 'Run, await, stop, cancel or reheat a layout.'],
  [
    'events',
    'Lifecycle events',
    'Observe layoutstart, layoutready and layoutstop on the core.',
  ],
]);
children('layouts/options', [
  [
    'mappings',
    'Score and sort mappings',
    'Map scores and sorting criteria for built-in options.',
  ],
  [
    'packing',
    'Component packing',
    'Configure packing without changing component-internal geometry.',
  ],
]);
for (const name of [
  'Grid',
  'Preset',
  'Circle',
  'Concentric',
  'Breadthfirst',
  'Random',
  'Radial',
  'Pack',
  'Force',
  'Flow',
])
  children('layouts/built-in', [
    [
      name.toLowerCase(),
      name,
      `Options, defaults and constraints for ${name.toLowerCase()}.`,
    ],
  ]);
topic(
  'animations',
  'Animations',
  'Animations use immediate channels and handles rather than a queue.',
);
children('animations', [
  [
    'channels',
    'Channels, concurrency and sequencing',
    'Sequence handles through promises and understand overlapping channels.',
  ],
  [
    'targets',
    'Targets and easing',
    'Choose supported element or viewport targets and declarative easing.',
  ],
  [
    'handle',
    'Animation handle',
    'Play, pause, resume, reverse and observe an animation handle.',
  ],
  [
    'transitions',
    'Stylesheet transitions',
    'Animate sheet changes with the supported transition properties.',
  ],
]);
topic(
  'extensions',
  'Extensions',
  'The supported extension seam is direct layout implementation.',
);
children('extensions', [
  [
    'direct-layouts',
    'Direct layout implementations',
    'Pass a class or object with run(ctx); no global registry is needed.',
  ],
  [
    'context',
    'Layout context',
    'Read scoped graph data and write positions through the tracked helpers.',
  ],
  [
    'scope',
    'Supported extension scope',
    'Layout context support does not promise core, collection or renderer registries.',
  ],
]);
children('extensions/context', [
  ['scope', 'Scope', 'Read the core, options and lazily materialized scope.'],
  [
    'columns',
    'Columnar reads',
    'Read slots, positions, endpoints and topology without unnecessary collections.',
  ],
  ['bounds', 'Bounds', 'Read layout bounds and node dimensions.'],
  [
    'writing',
    'Writing positions and finishing',
    'Use tracked writes and finish to apply shared layout options.',
  ],
]);
topic(
  'performance',
  'Performance',
  'Choose efficient graph operations and understand measured scale and rendering limits.',
);
children('performance', [
  ['loading', 'Loading and mutation', 'Choose bulk input and mutation paths.'],
  [
    'queries',
    'Queries and collections',
    'Avoid unnecessary materialization and repeated scans.',
  ],
  [
    'algorithms',
    'Algorithms and layouts',
    'Choose execution lanes within each method’s limits.',
  ],
  [
    'rendering',
    'Rendering costs and limits',
    'Understand rendering costs and geometry limits.',
  ],
  [
    'scale',
    'Scale limits',
    'Plan graph sizes around rendering and device limits.',
  ],
  [
    'diagnostics',
    'Diagnostics',
    'Read core statistics to inspect the current graph and renderer.',
  ],
]);
topic(
  'provisional',
  'Feature availability',
  'Check which features are available and find alternatives for unsupported operations.',
);
children('provisional', [
  [
    'membership',
    'Overlapping membership',
    'Use compound parents for single-parent containment.',
  ],
  [
    'annotations',
    'Annotations and editing',
    'Use labels and compound nodes, with application-owned editing controls.',
  ],
  [
    'rendering',
    'Rendering and styles',
    'Find supported styles and edge routes.',
  ],
  [
    'export',
    'Layout assessment and export',
    'Wait for layouts and export images as PNG or JPEG.',
  ],
  [
    'runtime',
    'Runtime scope',
    'Find supported runtimes and package installation instructions.',
  ],
]);
topic(
  'migration',
  'Migration',
  'Port applications from earlier releases and find archived documentation.',
);
children('migration', [
  ['style', 'Styling changes', 'Check styling exclusions.'],
  ['layouts', 'Layout changes', 'Check layout exclusions.'],
  ['animations', 'Animation changes', 'Replace animation queue controls.'],
  [
    'queries',
    'Query changes',
    'Replace selector strings with query objects or predicates.',
  ],
]);

export const topicDefinitions = definitions;

// Complete primary homes for generator groups, followed by deliberate splits.
const groupHomes = {
  'The cytoscape factory/Entry point': 'core/lifecycle',
  'Core/Lifecycle': 'core/lifecycle',
  'Core/Style': 'core/style',
  'Core/Batching': 'core/graph-manipulation/batching',
  'Core/Layout': 'core/layout',
  'Core/Graph manipulation': 'core/graph-manipulation/mutation',
  'Core/Collections': 'core/accessing-elements',
  'Core/Emphasis': 'core/emphasis',
  'Core/Annotations': 'core/annotations',
  'Annotations/General': 'core/annotations',
  'Core/Events': 'core/events',
  'Core/Viewport': 'core/viewport/bounds',
  'Core/Animation (viewport)': 'core/viewport/bounds',
  'Core/Renderer': 'core/viewport/bounds',
  'Core/Image export': 'core/exports/images',
  'Core/Graph-level data & scratch (plain objects, not columns)': 'core/data',
  'Core/Interaction gating': 'core/interaction',
  'Core/Environment': 'core/lifecycle',
  'Collection/Basics': 'collection/metadata',
  'Collection/Core reference & identity': 'collection/metadata',
  'Collection/Iteration': 'collection/iteration',
  'Collection/Identity': 'collection/metadata',
  'Collection/Comparison': 'collection/comparison',
  'Collection/Building and filtering': 'collection/building',
  'Collection/Position and dimensions': 'collection/position',
  'Collection/Animation': 'collection/animation',
  'Collection/Style (read-only)': 'collection/style',
  'Collection/Selection': 'collection/selection',
  'Collection/Grab / lock': 'collection/interaction',
  'Collection/Visibility': 'collection/visibility',
  'Collection/Active / pannable': 'collection/interaction',
  'Collection/Emphasis': 'collection/visibility',
  'Collection/Graph manipulation': 'collection/mutation',
  'Collection/Traversal': 'collection/traversing/incidence',
  'Collection/Compound hierarchy': 'collection/compound',
  'Collection/DAG traversal': 'collection/traversing/directed',
  'Collection/Edge relations': 'collection/traversing/edges',
  'Collection/Connected components': 'collection/traversing/components',
  'Collection/Layouts': 'collection/layout',
  'Collection/Graph algorithms': null,
  'Collection/Degree': 'collection/algorithms/structural',
  'Collection/Events': 'collection/events',
  'Animation/General': 'animations/handle',
  'Layout/Running a layout': 'layouts/handle',
  'Layout context/Scope': 'extensions/context/scope',
  'Layout context/Columnar reads': 'extensions/context/columns',
  'Layout context/Bounds': 'extensions/context/bounds',
  'Layout context/Writing positions': 'extensions/context/writing',
  'Event/What happened': 'events/object/payload',
  'Event/Controlling propagation': 'events/object/propagation',
};
topic(
  'core/annotations',
  'Authored annotations',
  'Keep explanatory graphics separate from graph elements, with live attachments and two paint tiers.',
);
const memberHomes = {};
function assign(prefix, names, home) {
  for (const name of names.split(' ')) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (memberHomes[key])
      throw new Error(`Duplicate explicit topic member: ${key}`);
    memberHomes[key] = home;
  }
}
assign(
  'cytoscape',
  'toColumnarElements serializeElements deserializeElements',
  'core/exports/data',
);
assign('cytoscape', 'CancelledError GpuUnfitError', 'getting-started/errors');
assign('cytoscape', 'annotationsFromCx annotationsToCx', 'core/annotations');
assign('cy', 'load', 'core/graph-manipulation/loading');
assign('cy', 'animate animation animated stop', 'core/animation');
assign('cy', 'pick nodeAt viewportCounts', 'core/viewport/picking');
assign('cy', 'stats', 'performance/diagnostics');
assign(
  'cy',
  'headless styleEnabled hasCompoundNodes hasElementWithId window options',
  'core/metadata',
);
assign('cy', 'serialize json', 'core/exports/data');
assign('cy', 'clone', 'core/views');
assign('cy', 'width height', 'core/viewport/bounds');
assign('eles', 'reduce max min', 'collection/iteration');
assign(
  'eles',
  'shift relativePosition renderedPosition width height padding paddedWidth paddedHeight outerWidth outerHeight boundingBox labelBoundingBox renderedBoundingBox renderedWidth renderedHeight renderedOuterWidth renderedOuterHeight',
  'collection/position',
);
assign('eles', 'data removeData scratch removeScratch', 'collection/data');
assign(
  'eles',
  'midpoint renderedMidpoint sourceEndpoint targetEndpoint renderedSourceEndpoint renderedTargetEndpoint controlPoints renderedControlPoints segmentPoints renderedSegmentPoints',
  'collection/edge-points',
);
assign('eles', 'locked lock unlock', 'collection/interaction');
assign(
  'eles',
  'breadthFirstSearch depthFirstSearch dijkstra aStar bellmanFord floydWarshall',
  'collection/algorithms/search',
);
assign('eles', 'kruskal', 'collection/algorithms/spanning');
assign(
  'eles',
  'tarjanStronglyConnected hopcroftTarjanBiconnected hierholzer',
  'collection/algorithms/connectivity',
);
assign('eles', 'kargerStein', 'collection/algorithms/cut');
assign(
  'eles',
  'pageRank degreeCentrality degreeCentralityNormalized closenessCentrality closenessCentralityNormalized betweennessCentrality katzCentrality',
  'collection/algorithms/centrality',
);
assign(
  'eles',
  'neighborhoodSimilarity simRank randomWalkWithRestart randomWalkWithRestartProximity heatDiffusion heatKernel effectiveResistance',
  'collection/algorithms/similarity',
);
assign('eles', 'triangleCount motifCensus', 'collection/algorithms/structural');
assign(
  'eles',
  'kMeans kMedoids fuzzyCMeans hierarchicalClustering markovClustering affinityPropagation',
  'collection/algorithms/clustering',
);

export function memberTopic(namespace, group, name) {
  const key = `${namespace}/${group}`;
  if (!(key in groupHomes)) throw new Error(`Unmapped API group: ${key}`);
  const home = memberHomes[name] ?? groupHomes[key];
  if (!home) throw new Error(`Unmapped API member: ${name}`);
  return home;
}
export function validateExplicitMembers(names) {
  for (const name of Object.keys(memberHomes))
    if (!names.has(name)) throw new Error(`Unknown topic member: ${name}`);
}

// Every authored heading/lead has exactly one primary destination. Unknown
// fragments fail the build, so new prose cannot silently disappear.
export const proseHomes = {
  migration: 'migration',
  intro: 'introduction',
  'intro/factsheet': 'introduction',
  'intro/who-uses-cytoscapejs': 'introduction',
  'intro/about': 'introduction',
  'intro/packages': 'introduction',
  'intro/releases': 'introduction',
  'intro/citation': 'introduction',
  'intro/publications': 'introduction',
  'intro/funding': 'introduction',
  'intro/cytoscape-consortium': 'introduction',
  'intro/license': 'introduction',

  'getting-started': 'getting-started',
  'getting-started/package-and-runtime': 'getting-started/package',
  'getting-started/first-graph-and-readiness': 'getting-started/first-graph',
  'getting-started/layout-and-size': 'getting-started/layout-size',
  environments: 'getting-started/environments',
  'environments/requirements-and-support': 'getting-started/environments',
  'environments/choosing-a-runtime': 'getting-started/environments',
  notation: 'notation',
  'notation/graph-theory-basics': 'notation/elements',
  'notation/public-type-glossary': 'notation/types-and-schemas',
  'notation/nodes-edges-and-compounds': 'notation/elements',
  'notation/model-and-rendered-coordinates': 'notation/coordinates',
  'notation/three-element-input-forms': 'notation/input-forms',
  'notation/a-session-is-more-than-its-elements': 'notation/snapshots',
  'notation/what-each-form-carries': 'notation/input-forms',
  'notation/where-typing-stops': 'notation/types-and-schemas',
  'notation/json-schemas': 'notation/types-and-schemas',
  'exports/json-schemas': 'notation/types-and-schemas',
  recipes: 'recipes',
  'recipes/example-graph': 'recipes',
  'recipes/add-and-style-a-neighbourhood': 'recipes',
  'recipes/trace-a-weighted-route': 'recipes',
  'recipes/attach-and-remove-a-delegated-listener': 'recipes',
  'recipes/save-graph-data-and-recreate-a-core': 'recipes',
  core: 'core',
  'core/authored-annotations': 'core/annotations',
  'core/construction-and-readiness': 'core/lifecycle',
  'core/loading-mutation-and-batching': 'core/graph-manipulation/mutation',
  'core/progressive-loading': 'core/graph-manipulation/loading',
  'core/batching-and-compaction': 'core/graph-manipulation/batching',
  'core/core-data-viewport-and-events': 'core/data',
  'core/pan-zoom-fit-and-bounds': 'core/viewport/bounds',
  'core/core-event-methods': 'core/events',
  'core/exports-and-independent-views': 'core/exports/data',
  'core/raster-image-export': 'core/exports/images',
  'core/independent-views': 'core/views',
  collection: 'collection',
  'collection/set-operations-and-filtering': 'collection/building',
  'collection/graph-changes-and-lifecycle': 'collection/mutation',
  'collection/selection-and-interaction-state': 'collection/interaction',
  'collection/traversal-layouts-and-algorithms': 'collection/traversing',
  'collection/scoped-layouts': 'collection/layout',
  'collection/graph-algorithms': 'collection/algorithms',
  loading: 'core/graph-manipulation/loading',
  'loading/sizing-a-load': 'core/graph-manipulation/loading',
  selectors: 'queries/objects',
  'selectors/state-structure-and-data-tests': 'queries/tests',
  'selectors/migrating-selector-strings': 'migration/queries',
  style: 'style',
  'style/constants-mappers-and-conditions': 'style/values',
  'style/group-behavior-and-compound-parents': 'style/groups',
  'style/bypasses-and-reads': 'style/reads',
  'style/style-transitions-and-animation': 'style/properties/transitions',
  'style-properties': 'style/properties',
  'style-properties/sheet-shape-and-values': 'style/properties',
  'style-properties/groups-and-defaults': 'style/properties',
  'style-properties/shared-element-channels': 'style/properties/shared',
  'style-properties/node-and-parent-node-properties': 'style/properties/nodes',
  'style-properties/body-geometry-and-paint': 'style/properties/nodes',
  'style-properties/labels-and-typography': 'style/properties/labels',
  'style-properties/ghosts-and-overlays': 'style/properties/overlays',
  'style-properties/background-images': 'style/properties/images',
  'style-properties/node-charts': 'style/properties/charts',
  'style-properties/edge-properties': 'style/properties/edges',
  'style-properties/line-paint-and-arrows': 'style/properties/edges',
  'style-properties/edge-routes-and-endpoints': 'style/properties/routes',
  'style-properties/edge-labels': 'style/properties/edge-labels',
  'style-properties/compound-parent-sizing-and-miniatures':
    'style/properties/compound',
  'style-properties/core-properties': 'style/properties/core',
  'style-properties/transitions': 'style/properties/transitions',
  'style-properties/mapper-support': 'style/limits',
  'style-properties/curved-edge-limits': 'style/limits',
  'style-properties/v3-properties-outside-this-v4-surface': 'migration/style',
  events: 'events/ownership',
  'events/event-vocabulary': 'events/vocabulary',
  'events/event-payload-and-state': 'events/object/payload',
  'events/browser-defaults-and-exact-picking': 'events/object/propagation',
  layouts: 'layouts',
  'layouts/built-in-families': 'layouts/built-in',
  'layouts/stop-cancel-and-scope': 'layouts/handle',
  'layouts/direct-extension-contract': 'extensions/direct-layouts',
  'layout-options': 'layouts/options',
  'layout-options/shared-options': 'layouts/options',
  'layout-options/mappings-for-layout-options': 'layouts/options/mappings',
  'layout-options/score-mapping': 'layouts/options/mappings',
  'layout-options/sort-mapping': 'layouts/options/mappings',
  'layout-options/component-packing-options': 'layouts/options/packing',
  'layout-options/grid': 'layouts/built-in/grid',
  'layout-options/preset': 'layouts/built-in/preset',
  'layout-options/circle': 'layouts/built-in/circle',
  'layout-options/concentric': 'layouts/built-in/concentric',
  'layout-options/breadthfirst': 'layouts/built-in/breadthfirst',
  'layout-options/random': 'layouts/built-in/random',
  'layout-options/radial': 'layouts/built-in/radial',
  'layout-options/pack': 'layouts/built-in/pack',
  'layout-options/force': 'layouts/built-in/force',
  'layout-options/flow': 'layouts/built-in/flow',
  'layout-options/options-not-carried-forward-from-v3': 'migration/layouts',
  animations: 'animations/channels',
  'animations/animation-handles': 'animations/handle',
  'animations/targets-and-easing': 'animations/targets',
  'animations/differences-from-v3': 'migration/animations',
  'animations/stylesheet-transitions': 'animations/transitions',
  exports: 'core/exports/images',
  'exports/svg-options': 'core/exports/images',
  'exports/figure-fidelity': 'core/exports/images',
  'exports/fonts-and-measurements': 'core/exports/images',
  'exports/png-and-jpeg': 'core/exports/images',
  'exports/headless-png-and-pdf-recipes': 'core/exports/images',
  extensions: 'extensions/direct-layouts',
  'extensions/layout-context': 'extensions/context/columns',
  'extensions/writing-positions-and-finishing': 'extensions/context/writing',
  'extensions/direct-layout-example': 'extensions/direct-layouts',
  'extensions/supported-extension-scope': 'extensions/scope',
  performance: 'performance',
  'performance/loading-and-mutation': 'performance/loading',
  'performance/queries-and-collections': 'performance/queries',
  'performance/algorithms-and-layouts': 'performance/algorithms',
  'performance/rendering-costs-and-limits': 'performance/rendering',
  'performance/scale-limits': 'performance/scale',
  provisional: 'provisional',
  'provisional/overlapping-membership': 'provisional/membership',
  'provisional/annotations-and-editing': 'provisional/annotations',
  'provisional/rendering-and-styles': 'provisional/rendering',
  'provisional/layout-assessment-and-export': 'provisional/export',
  'provisional/runtime-scope': 'provisional/runtime',
};

export const relatedTopics = {
  'notation/input-forms': ['core/exports/data'],
  'getting-started/first-graph': ['core/lifecycle'],
  'core/accessing-elements': ['queries'],
  'collection/building': ['queries'],
  queries: ['core/accessing-elements', 'collection/building'],
  'core/events': ['events', 'collection/events'],
  'collection/events': ['events', 'core/events'],
  events: ['core/events', 'collection/events', 'core/interaction'],
  'core/style': ['style', 'collection/style'],
  'collection/style': ['style', 'core/style'],
  style: ['core/style', 'collection/style'],
  'core/layout': ['layouts', 'layouts/handle'],
  'collection/layout': ['layouts', 'extensions/context'],
  layouts: ['core/layout', 'collection/layout', 'extensions/direct-layouts'],
  'core/animation': ['animations'],
  'collection/animation': ['animations'],
  animations: ['core/animation', 'collection/animation'],
  'layouts/events': ['core/events', 'events/vocabulary'],
  'layouts/handle': ['getting-started/errors'],
  'collection/algorithms': ['getting-started/errors', 'performance/algorithms'],
  'animations/transitions': ['style/properties/transitions'],
  'style/properties/transitions': ['animations/transitions'],
  'extensions/context': ['collection/layout'],
};
