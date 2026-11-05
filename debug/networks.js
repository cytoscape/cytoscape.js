/* eslint-disable no-unused-vars */

// Networks for the v4 harness.
//
// The fixture JSON is shared with v3's WebGL harness and lives under
// `v3/debug/webgl/` — round 42 moved the v3 tree there, and these paths did not
// go with it (they read `../webgl/` until round 43 fixed them, which is why
// four of these silently 404'd).  Reading a v3 asset from a v4 harness is the
// direction `benchmark/graph.mjs` and `playwright-page/parity.html` already
// take; the files are 69 MB, so a copy would double the repo's weight for
// nothing.
//
// Each entry may declare:
//   url        the elements JSON (a v3 `{ elements: { nodes, edges } }` export)
//   derive     an in-page transform applied after load (see init.js)
//   generated  build it in-page instead ('fixture' | true | 'compound')
//   labelKey   the data key `debug/styles.js` maps the label from
//   layout     the layout run at load for a network with no positions
//              (default `{ name: 'grid' }`)
//   note       a one-line "what is this fixture for", shown under the dropdown

var networks = {
  'em-web': {
    desc: 'EnrichmentMap web',
    nodes: 569,
    edges: 6899,
    url: '../v3/debug/webgl/network-em-web.json',
    labelKey: 'label',
    // the signed field the EM combo layout packs by (120): red one side,
    // blue the other, each side's components largest first
    signKey: 'NES',
    note: 'The enrichmentmap.org style ported to v4: a diverging NES colour mapper, wrapped labels in a matching text outline, haystack edges.',
  },
  'em-web-chart': {
    desc: 'EnrichmentMap web with chart scale',
    nodes: 569,
    edges: 6899,
    url: '../v3/debug/webgl/network-em-web.json',
    derive: 'em-chart-values',
    labelKey: 'label',
    chartDemo: true,
    signKey: 'NES',
    note: 'A one-value radial heat chart per gene set shares the NES domain. One node keeps an explicit local scale; use the chart control to add an extreme and watch the shared legend update.',
  },
  'em-web-clustered': {
    desc: 'EnrichmentMap web, clustered',
    nodes: 610,
    edges: 6899,
    url: '../v3/debug/webgl/network-em-web.json',
    derive: 'mcode-parents',
    labelKey: 'label',
    signKey: 'NES',
    note: 'The same network with its 41 MCODE clusters materialised as compound parents — a real compound graph from real data.',
  },
  'em-desktop': {
    desc: 'EnrichmentMap desktop',
    nodes: 1260,
    edges: 16030,
    url: '../v3/debug/webgl/network-em-desktop.json',
    labelKey: 'EM1_GS_DESCR',
    signKey: 'EM1_NES_Data_Set_1_',
    note: 'The Cytoscape desktop export: gene-set size drives node size, the two-tailed enrichment colouring drives fill.',
  },
  'white-matter': {
    desc: 'White Matter',
    nodes: 1499,
    edges: 18288,
    url: '../v3/debug/webgl/network-white-matter.json',
    labelKey: 'alias',
    note: 'A `case` mapper over the Classification column — what v3 spells as three [attr = value] selector blocks.',
  },
  'ndex-large': {
    desc: 'NDEx large',
    nodes: 3238,
    edges: 68641,
    url: '../v3/debug/webgl/network-ndex-large.json',
    labelKey: 'name',
    note: 'MCL cluster ids (1..30) through an ordinal colour scheme; edge correlation drives width and opacity.',
  },
  'ndex-x-large': {
    // Re-slimmed in round 43 from the full-fat original at
    // https://pub-835fc16db602427ba8b9a874e4754257.r2.dev/network-ndex-x-large.json
    // by `debug/slim-ndex.mjs`.  The previous slim kept id/source/target/
    // position only, which left the biggest fixture unlabellable and unstylable.
    desc: 'NDEx x-large',
    nodes: 19607,
    edges: 464657,
    url: 'network-ndex-x-large.json',
    labelKey: 'name',
    note: 'The scale fixture, and now the mapper-at-scale one: a diverging colour mapper evaluated on the GPU across 465k edges.',
  },
  // Round 105: GeneMANIA's signature shape — one edge per interaction per
  // network, so gene pairs carry bundles up to ~30 wide.  Two real
  // genemania.org results, committed with the GeneMANIA authors' approval
  // (2026-10-05); `node debug/genemania.mjs` regenerates them (the query
  // definitions and the converter live there).
  'genemania-default': {
    desc: 'GeneMANIA example query',
    nodes: 32,
    edges: 712,
    url: 'network-genemania-default.json',
    labelKey: 'name',
    // GeneMANIA runs cose with an ideal edge length of 100 / weight, capped
    // at 150 (so nearly every edge sits between the two); the v4 spelling
    // is force with a score mapping over the same range
    layout: {
      name: 'force',
      seed: 105,
      edgeLength: {
        data: 'weight',
        scale: 'log',
        range: [100, 150],
        invert: true,
      },
    },
    note: "genemania.org's own example query (twelve human DNA-repair genes, 20 related genes) against its 2021 database: 712 interactions over 203 gene pairs, bundles up to 21 wide, coloured by network type through an ordinal mapper over a dictionary column. Open genemania.org beside it.",
  },
  'genemania-tp53': {
    desc: 'GeneMANIA TP53 query',
    nodes: 21,
    edges: 266,
    url: 'network-genemania-tp53.json',
    labelKey: 'name',
    layout: {
      name: 'force',
      seed: 105,
      edgeLength: {
        data: 'weight',
        scale: 'log',
        range: [100, 150],
        invert: true,
      },
    },
    note: 'A one-gene human query for p53: 266 interactions over 65 gene pairs, and the widest bundle in either fixture — 28 parallel edges on MDM2–TP53, 19 of them physical-interaction studies.',
  },
  'v3-default': {
    desc: 'v3 default debug graph',
    nodes: 10,
    edges: 23,
    generated: 'v3-default',
    labelKey: 'label',
    // v3's own page runs grid at cols 3, and the order in fixtures.js is v3's
    // declaration order, so this reproduces its arrangement
    layout: { name: 'grid', cols: 3 },
    note: "The graph v3's debug page opens on: three self-loops, two multi-edge fans, a compound parent, and a different curve-style on almost every edge. The one to open for arrows and edge routing.",
  },
  'compound-fixture': {
    desc: 'Compound fixture (v3 debug graph)',
    nodes: 10,
    edges: 11,
    generated: 'fixture',
    labelKey: 'id',
    // v3's page runs `cy.layout({ name: 'grid', cols: 3 })` on this graph, and
    // the 3 is not decoration: six leaves over three columns is the one
    // arrangement in which each parent's children stay adjacent, so the four
    // auto-sized parent boxes come out disjoint.  At the default column count
    // grid picks 2, which interleaves the families and nests every box inside
    // n1's — the graph the maintainer could not read.
    layout: { name: 'grid', cols: 3 },
    note: 'Ported from v3/debug/compound.js: three levels of nesting, a self-loop on a parent, parent-to-descendant edges, one very long label. Awkward on purpose.',
  },
  'node-types': {
    desc: 'Node types (v3 demo)',
    nodes: 26,
    edges: 0,
    generated: 'node-types',
    labelKey: 'label',
    note: "v3's node-types demo: every shape keyword v4 draws, side by side, plus the custom polygon. Round 27 completed the vocabulary — this is where you see that each keyword renders as itself.",
  },
  'edge-types': {
    desc: 'Edge types (v3 demo)',
    nodes: 20,
    edges: 16,
    generated: 'edge-types',
    labelKey: 'label',
    note: "v3's edge-types demo: one cell per curve-style, two columns, with the multi-edge fans that make bezier and haystack do anything at all. The routing fixture.",
  },
  'edge-arrows': {
    desc: 'Edge arrow types (v3 demo)',
    nodes: 24,
    edges: 12,
    generated: 'edge-arrows',
    labelKey: 'label',
    note: "v3's edge-arrows demo: every arrowhead v4 draws, filled on one row and hollow on the next — the pairing that shows round 56's line trim doing its job.",
  },
  labels: {
    desc: 'Labels (v3 demo)',
    nodes: 17,
    edges: 1,
    generated: 'labels',
    labelKey: 'label',
    note: "v3's labels demo: the 3x3 anchor grid (v4 has no -inside variants), wrapping, ellipsis, outlines and boxes, a numeric rotation v3's page has no cell for, and an autorotated edge label.",
  },
  'npm-deps': {
    // round 112: a real dependency DAG for the flow layout — this
    // repo's own package-lock, npm scopes as compound parents
    // (regenerate: node benchmark/fixtures/dag/derive.mjs)
    desc: 'npm dependencies (flow layout)',
    nodes: 439,
    edges: 510,
    url: 'network-npm-deps.json',
    derive: 'source-band',
    labelKey: 'name',
    layout: { name: 'flow' },
    note: "This repo's own package-lock as a dependency DAG — heavy fan-in on the popular utilities, long toolchain chains, and a shelf of tiny components. The 11 npm scopes (@esbuild, @types, ...) are compound parents: real grouping from real data. Taxi edges; also the quality harness's real fixture.",
  },
  reactome: {
    // round 112: a real biological DAG — Reactome's human Immune
    // System pathway hierarchy (CC0; regenerate:
    // node benchmark/fixtures/dag/derive-reactome.mjs)
    desc: 'Reactome Immune System (flow layout)',
    nodes: 227,
    edges: 245,
    url: 'network-reactome.json',
    derive: 'source-band',
    labelKey: 'name',
    layout: { name: 'flow' },
    note: "Reactome's human Immune System pathway hierarchy (R-HSA-168256, CC0): 227 pathways over 245 hasEvent relations — a true DAG with 10 multi-parent joins. Band colour is hierarchy depth, so colour rows restate what the ranks claim. Taxi edges.",
  },
  'plan-deps': {
    // a frozen fixture: the development record's dependency graph as it
    // stood at a579fafe, one node per round (sub-rounds folded in) or
    // unnumbered note, an edge per `**Depends on:**` line
    desc: 'Plan dependencies (flow, taxi tracks)',
    nodes: 176,
    edges: 443,
    url: 'network-plan.json',
    labelKey: 'label',
    layout: { name: 'flow', nodeDimensionsIncludeLabels: true },
    note: "A frozen snapshot of this repo's development record as a dependency DAG: a node per round (sub-rounds folded in) or unnumbered note, an edge from each prerequisite to the section that built on it, read off every section's `**Depends on:**` line. Greek-gods styling turned downward — `taxi-track: family` gives each dependent one trunk from its prerequisite set, dark2 colours the trunks. Dark nodes landed, hollow ones are planned, diamonds are notes.",
  },
  'workflow-dag': {
    // round 112: the flow layout's manual verification scene
    desc: 'Workflow DAG (flow layout)',
    nodes: '~120',
    edges: '~230',
    generated: 'workflow-dag',
    derive: 'source-band',
    labelKey: 'id',
    layout: { name: 'flow' },
    note: 'A seeded staged pipeline DAG — the flow layout runs at load. Stage drives colour, so ranks should read as colour rows; ~6% of edges skip 2–4 stages (the dummy-corridor case). Edges are round-taxi, downward, 20px turn — the routing contract the layout is designed for; drag a node and the routes follow.',
  },
  'greek-gods': {
    // round 124.6: the taxi-track reference picture — Abrate's
    // tangled-tree genealogy, drawn rightward with one trunk per family
    desc: 'Greek gods genealogy (flow, taxi tracks)',
    nodes: 67,
    edges: 92,
    generated: 'greek-gods',
    labelKey: 'id',
    layout: { name: 'flow', direction: 'rightward' },
    note: "Abrate's tangled-tree data (GeneaQuilts with curved links): 67 gods over 7 generations, 20 with two parents.  `taxi-turn: auto` with `taxi-track: family` gives each parent pair one trunk in the gap, the dark2 scheme colours the families, and a background-coloured casing gaps the crossings — the reference picture, reproduced.  Drag a parent and the trunks re-assign.",
  },
  'workflow-dag-clustered': {
    desc: 'Workflow DAG, clustered (flow layout)',
    nodes: '~128',
    edges: '~230',
    generated: 'workflow-dag-clustered',
    derive: 'source-band',
    labelKey: 'id',
    layout: { name: 'flow' },
    note: "The same DAG with stage runs grouped under compound parents, every third nested — flow's global compound mode: members contiguous per rank, sibling boxes disjoint, outsiders clear of the walls.",
  },
  features: {
    desc: 'Visual feature scenes',
    category: 'feature',
    featureScenes: true,
    note: 'Small deterministic comparisons for implemented style, rendering, chart, image and compound features. Choose a family and view below; each keeps a visible baseline beside the changed value.',
  },
  workflows: {
    desc: 'API and interaction workflows',
    category: 'feature',
    generated: 'workflow-demo',
    workflowDemo: true,
    nodes: 8,
    edges: 8,
    labelKey: 'label',
    layout: { name: 'preset' },
    note: 'A fixed directed weighted graph with a cycle, branch, compound parent and a separate x/y component. Workflow panels exercise algorithms, queries, updates, animation, gestures, export and renderer lifecycle against the same IDs.',
  },
  gen: {
    desc: 'Random generated (?gen=NxM)',
    nodes: '?',
    edges: '?',
    generated: true,
    labelKey: 'id',
    note: 'A uniform random scatter at whatever size you ask for. The scale knob.',
  },
  compound: {
    // round 14: clustered compound scene — leaves grouped under parents
    // (1 per ~20 leaves, every 4th parent nested), intra-cluster edges
    // plus a sprinkle of child->parent edges (compound loops)
    desc: 'Generated compound clusters (?gen=NxM)',
    nodes: '?',
    edges: '?',
    generated: 'compound',
    labelKey: 'id',
    note: 'Compound nodes at scale: auto-sized parents, nested parents, and compound loop edges.',
  },
};

// see debug/fixtures.js — the module suite loads these as scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = networks;
}
