/*
Round 55: the routing-parity scene matrix.

Shared by the numeric specs (`routing.spec.js`) and available to the
pixel scenes, so the two tiers cannot drift into testing different
graphs.

Conventions every scene follows, and the reason for each:

  - **Integer node positions and integer sizes.**  v4 stores positions,
    sizes and curve params as f32; integers keep the *inputs* exact so
    the tolerance measures derived quantization and nothing else.
  - **Disjoint node pairs per edge**, except where a scene is explicitly
    about interaction (bundles, compounds).  v3 buckets edges by node
    pair, so unrelated edges sharing a pair would silently become bundle
    members and every number would move.
  - **No arrowheads unless the scene is about arrows.**  v3 shortens its
    line by `arrowShapes[shape].gap(edge)` and pulls its arrow point back
    by `spacing(edge)`; with no head both are 0, which is the one
    configuration where a gapless v4 agreed with v3.  Scenes that want to
    *see* either say so.

    This is the **default** on both sides, and saying it out loud is a
    trap: `arrow-shape` is not a property in either library.  v3 registers
    only the four prefixed spellings (`source-`, `target-`, `mid-source-`,
    `mid-target-`), so the bare name these sheets used to carry was a
    no-op v3 warned about on every scene — invisible here because
    routing.spec.js does not listen to the console, and harmless only
    because it happened to name the value that was already in force.
    Round 56 found it when a close-up *pixel* scene copied the idiom into
    a suite that does listen.
  - **No labels.**  Glyph metrics differ by design between canvas and
    SDF, and the label-aware endpoint modes would drag that difference
    into a geometry comparison.
  - **No haystack above radius 0.**  v3 seeds haystack angles from
    `Math.random()` per edge, so there is nothing to compare.

Node sizes are 30x30 unless a scene needs otherwise, matching the
existing parity scenes.
*/

const NODE = {
  width: 30,
  height: 30,
  shape: 'ellipse',
  'background-color': '#c0392b',
};

/** v3 wants a selector list; v4 wants one object with a `data` mapper. */
const sheets = (shared, families) => ({
  v3Style: [
    { selector: 'node', style: { ...NODE } },
    { selector: 'edge', style: { 'curve-style': 'straight', ...shared } },
    ...families.map((fam) => ({
      selector: `edge[fam = '${fam}']`,
      style: { 'curve-style': fam },
    })),
  ],
  v4Style: {
    nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
    edges: { 'curve-style': { data: 'fam' }, ...shared },
  },
});

const node = (id, x, y, extra = {}) => ({
  data: { id, ...extra },
  position: { x, y },
});
const edge = (id, source, target, fam, extra = {}) => ({
  data: { id, source, target, fam, ...extra },
});

/** R0 — the wiring control.  One straight edge, no arrows, generic slope.
 * If this diverges, nothing else in the matrix means anything. */
const base = () => {
  const { v3Style, v4Style } = sheets({}, ['straight']);

  return {
    name: 'base',
    tolClass: 'exact',
    note: 'the control: a single straight edge on a generic slope',
    elements: [
      node('a', -137, -61),
      node('b', 123, 79),
      edge('e', 'a', 'b', 'straight'),
    ],
    edges: ['e'],
    v3Style,
    v4Style,
  };
};

/** R1 — one edge per curve family, at one generic orientation. */
const families = () => {
  const fams = [
    'straight',
    'unbundled-bezier',
    'segments',
    'round-segments',
    'taxi',
    'round-taxi',
    'straight-triangle',
  ];
  const shared = {
    'control-point-distances': [40, -30],
    'control-point-weights': [0.25, 0.75],
    'segment-distances': [40, -40],
    'segment-weights': [0.3, 0.7],
    'segment-radii': 18,
    'taxi-turn': 30,
    'taxi-radius': 12,
  };
  const { v3Style, v4Style } = sheets(shared, fams);
  const elements = [];
  const edges = [];

  fams.forEach((fam, i) => {
    const y = i * 120;

    elements.push(node(`s${i}`, 0, y), node(`t${i}`, 220, y + 70));
    elements.push(edge(fam, `s${i}`, `t${i}`, fam));
    edges.push(fam);
  });

  return {
    name: 'families',
    tolClass: 'derived',
    note: 'one edge per curve family at a generic orientation',
    elements,
    edges,
    v3Style,
    v4Style,
  };
};

/**
 * R2 — taxi and round-taxi across orientations, including the two
 * axis-aligned degenerates.
 *
 * The degenerate cases are the point: `evalTaxi` emits two *coincident*
 * interior points when the endpoints share an axis (v3 does too — that
 * part is a faithful port), and v4's `computeCorner` then divides by a
 * zero leg length, so `round-taxi` comes back NaN.  v3's `round.mts` has
 * the identical division, which is why those rows are ledger entries
 * rather than expected matches.
 */
const taxiOrientations = () => {
  const fams = ['taxi', 'round-taxi'];
  const shared = {
    'taxi-turn': '50%',
    'taxi-turn-min-distance': 10,
    'taxi-radius': 15,
  };
  const { v3Style, v4Style } = sheets(shared, fams);
  const elements = [];
  const edges = [];

  // ( label, dx, dy ) — vertical and horizontal are the degenerates
  const dirs = [
    ['vert', 0, 160],
    ['horiz', 200, 0],
    ['diag', 160, 160],
    ['back', -160, 120],
  ];

  fams.forEach((fam, f) => {
    dirs.forEach(([label, dx, dy], d) => {
      const x = d * 320;
      const y = f * 400;
      const id = `${fam}-${label}`;

      elements.push(node(`${id}-s`, x, y), node(`${id}-t`, x + dx, y + dy));
      elements.push(edge(id, `${id}-s`, `${id}-t`, fam));
      edges.push(id);
    });
  });

  return {
    name: 'taxi',
    tolClass: 'derived',
    note: 'taxi + round-taxi across four orientations, two of them axis-aligned',
    elements,
    edges,
    v3Style,
    v4Style,
  };
};

/** R3 — segments with explicit distances/weights, aligned and diagonal.
 * Separate from taxi because segments *declare* their points where taxi
 * derives them, so a divergence here is a weight/distance frame bug. */
const segments = () => {
  const fams = ['segments', 'round-segments'];
  const shared = {
    'segment-distances': [30, -50],
    'segment-weights': [0.25, 0.75],
    'segment-radii': 14,
  };
  const { v3Style, v4Style } = sheets(shared, fams);
  const elements = [];
  const edges = [];

  fams.forEach((fam, f) => {
    [
      ['aligned', 220, 0],
      ['diag', 180, 140],
    ].forEach(([label, dx, dy], d) => {
      const x = d * 320;
      const y = f * 260;
      const id = `${fam}-${label}`;

      elements.push(node(`${id}-s`, x, y), node(`${id}-t`, x + dx, y + dy));
      elements.push(edge(id, `${id}-s`, `${id}-t`, fam));
      edges.push(id);
    });
  });

  return {
    name: 'segments',
    tolClass: 'derived',
    note: 'declared segment points, axis-aligned and diagonal chords',
    elements,
    edges,
    v3Style,
    v4Style,
  };
};

/**
 * R4 — the boundary-approximation tier, measured.
 *
 * v4 treats round-rectangles as their box and every polygon as its
 * inscribed ellipse (`src/curve-geometry.mts`).  `test/curve-geometry.test.mjs`
 * now measures that at the leaf; this scene measures what it costs at the
 * end of a real edge, which is the number an application sees.
 */
const shapes = () => {
  const shapes_ = [
    'ellipse',
    'rectangle',
    'round-rectangle',
    'diamond',
    'triangle',
  ];
  const elements = [];
  const edges = [];

  shapes_.forEach((shape, i) => {
    const y = i * 120;

    elements.push(
      { data: { id: `${shape}-s`, shp: shape }, position: { x: 0, y } },
      {
        data: { id: `${shape}-t`, shp: shape },
        position: { x: 200, y: y + 60 },
      },
    );
    elements.push(edge(shape, `${shape}-s`, `${shape}-t`, 'unbundled-bezier'));
    edges.push(shape);
  });

  return {
    name: 'shapes',
    tolClass: 'derived',
    // `unbundled-bezier`, not `bezier`, and the distinction is the whole
    // scene: a *lone* `bezier` edge renders straight (v3's odd-bundle rule,
    // ported), and a straight edge resolves no boundary point at all — so
    // the obvious spelling would have produced five edges that never touch
    // the code this scene is named for.  Verified before shipping: with
    // `bezier` every edge here reported signature `none`.
    note: 'unbundled-bezier endpoints against each node shape — the approximation tier',
    elements,
    edges,
    v3Style: [
      { selector: 'node', style: { ...NODE, width: 40, height: 24 } },
      ...shapes_.map((shape) => ({
        selector: `node[shp = '${shape}']`,
        style: { shape },
      })),
      {
        selector: 'edge',
        style: {
          'curve-style': 'unbundled-bezier',
          'control-point-distances': [45],
          'control-point-weights': [0.5],
        },
      },
    ],
    v4Style: {
      nodes: {
        width: 40,
        height: 24,
        'background-color': '#c0392b',
        shape: { data: 'shp' },
      },
      edges: {
        'curve-style': 'unbundled-bezier',
        'control-point-distances': [45],
        'control-point-weights': [0.5],
      },
    },
  };
};

/**
 * R5 — one edge per arrow shape.
 *
 * This is where the missing gap becomes seven exact numbers rather than
 * an impression.  v3 shortens the line by `gap(edge)` and places the tip
 * at `spacing(edge)`; `sourceEndpoint()`/`targetEndpoint()` report the
 * *tip*, so the divergence this scene shows is the `spacing` half (only
 * `tee` is non-zero) — the `gap` half is invisible to an accessor and is
 * what the pixel scenes carry.
 *
 * Widths are deliberately above 3.16: v3's `getArrowWidth` floors at 29
 * before applying `arrow-scale`, so at width 3 the floor binds and the
 * power law never runs.
 */
const arrows = () => {
  const heads = [
    'none',
    'triangle',
    'vee',
    'diamond',
    'chevron',
    'tee',
    'circle',
  ];
  const elements = [];
  const edges = [];

  heads.forEach((head, i) => {
    const y = i * 110;

    elements.push(
      { data: { id: `${head}-s` }, position: { x: 0, y } },
      { data: { id: `${head}-t` }, position: { x: 240, y } },
    );
    elements.push({
      data: { id: head, source: `${head}-s`, target: `${head}-t`, head },
    });
    edges.push(head);
  });

  return {
    name: 'arrows',
    tolClass: 'derived',
    // 14 diverged -> 4 (round 55's boundary endpoint) -> **0** (round
    // 56's spacing).  The last two were circle by 9.880383, which is
    // getArrowWidth(5, 1.5) x 0.15, and tee by its constant 1.0; both
    // are now exact.  `arrow-scale: 1.5` is 24/16, so this scene is
    // clean of the quantization the asymmetric scene pins.
    note: "one edge per arrow shape — the spacing half of v3's gap/spacing pair",
    elements,
    edges,
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      {
        selector: 'edge',
        style: {
          'curve-style': 'straight',
          width: 5,
          'arrow-scale': 1.5,
          'line-color': '#2c3e50',
        },
      },
      ...heads.map((head) => ({
        selector: `edge[head = '${head}']`,
        style: { 'source-arrow-shape': head, 'target-arrow-shape': head },
      })),
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: {
        'curve-style': 'straight',
        width: 5,
        'arrow-scale': 1.5,
        'line-color': '#2c3e50',
        'source-arrow-shape': { data: 'head' },
        'target-arrow-shape': { data: 'head' },
      },
    },
  };
};

/**
 * R6 — the compound tier, which is the maintainer's stated suspicion.
 *
 * v3's compound dispatch (`edge-control-points.mts:981`) fires only when
 * one endpoint is an **ancestor** of the other, or a parent self-loops.
 * That partition is sharper than people expect, and half these rows are
 * controls that must match exactly:
 *
 *   p->c, p->gc, c->p, p->p (self)   route as `compound`
 *   sibling<->sibling                 routes normally  (control)
 *   child-of-A <-> child-of-B         routes normally  (control)
 *   parentA <-> parentB               routes normally, but both ends clip
 *                                     against a derived box that v3 forces
 *                                     into the rectangle family
 *
 * If the two control rows diverge, the compound rows' divergences are not
 * about compounds at all.
 */
const compounds = () => {
  const elements = [
    { data: { id: 'A' } },
    { data: { id: 'B' } },
    node('a1', 0, 0, { parent: 'A' }),
    node('a2', 90, 0, { parent: 'A' }),
    { data: { id: 'G', parent: 'A' } },
    node('g1', 45, 90, { parent: 'G' }),
    node('b1', 400, 0, { parent: 'B' }),
    node('b2', 490, 0, { parent: 'B' }),
    node('lone', 250, 300),

    // The four ancestry edges keep `bezier`: v3 preempts them to its
    // `compound` routing regardless of the declared style, so the style
    // is not what they test.  The three control edges are
    // `unbundled-bezier` instead, because a lone `bezier` renders
    // straight and a straight edge resolves no boundary point — the
    // controls would have compared node centres and proved nothing.
    // They deliberately avoid v3's own unbundled-plus-compound defect,
    // which only fires on ancestry edges.
    edge('p-child', 'A', 'a1', 'bezier'),
    edge('p-grandchild', 'A', 'g1', 'bezier'),
    edge('child-p', 'a2', 'A', 'bezier'),
    edge('sibling', 'a1', 'a2', 'unbundled-bezier'),
    edge('cross', 'a1', 'b1', 'unbundled-bezier'),
    edge('parent-parent', 'A', 'B', 'unbundled-bezier'),
    edge('leaf-parent', 'lone', 'B', 'unbundled-bezier'),
  ];

  const shared = {
    'control-point-distances': [45],
    'control-point-weights': [0.5],
  };

  return {
    name: 'compound',
    tolClass: 'compound',
    expectFail:
      "round 55 finding, open call — v3's derived parent box is 1.0 model px larger per side than the children's union, independent of border width; every divergence here traces to that",
    note: 'the seven compound arrangements, three of them controls that must match',
    elements,
    edges: [
      'p-child',
      'p-grandchild',
      'child-p',
      'sibling',
      'cross',
      'parent-parent',
      'leaf-parent',
    ],
    // `border-width: 0` on both sides is not decoration.  A known deviation
    // attributes v4's smaller parent boxes to v3's node bb picking up the
    // border's miter-corner overshoot, so the obvious reading of any gap
    // here is "that known deviation".  Pinning the border to zero removes
    // that explanation from the scene: whatever remains cannot be about
    // borders.  Measured — the gap is 1.0 model px per side at
    // border-width 0, 1 and 4 alike.
    v3Style: [
      { selector: 'node', style: { ...NODE, 'border-width': 0 } },
      {
        selector: ':parent',
        style: { padding: 10, shape: 'rectangle', 'border-width': 0 },
      },
      { selector: 'edge', style: { 'curve-style': 'bezier', ...shared } },
      {
        selector: "edge[fam = 'unbundled-bezier']",
        style: { 'curve-style': 'unbundled-bezier' },
      },
    ],
    v4Style: {
      nodes: {
        width: 30,
        height: 30,
        'background-color': '#c0392b',
        'border-width': 0,
      },
      parents: { padding: 10, shape: 'rectangle', 'border-width': 0 },
      edges: { 'curve-style': { data: 'fam' }, ...shared },
    },
  };
};

/** R7 — bundles: stagger index and the pair-orientation sign. */
const bundles = () => {
  const elements = [
    node('u1', 0, 0),
    node('u2', 200, 0),
    node('v1', 0, 160),
    node('v2', 200, 160),
    edge('two-a', 'u1', 'u2', 'bezier'),
    edge('two-b', 'u1', 'u2', 'bezier'),
    edge('three-a', 'v1', 'v2', 'bezier'),
    edge('three-b', 'v1', 'v2', 'bezier'),
    // reversed: v3 normalizes the pair and mirrors the frame, so this
    // member's stagger sign is the thing being checked
    edge('three-rev', 'v2', 'v1', 'bezier'),
  ];

  return {
    name: 'bundles',
    tolClass: 'derived',
    note: 'a 2-bundle and a 3-bundle with one reversed member',
    elements,
    edges: ['two-a', 'two-b', 'three-a', 'three-b', 'three-rev'],
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      { selector: 'edge', style: { 'curve-style': 'bezier' } },
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: { 'curve-style': 'bezier' },
    },
  };
};

/** R8 — self-loops: the per-node stagger index. */
const loops = () => {
  const elements = [
    node('n', 0, 0),
    edge('loop1', 'n', 'n', 'bezier'),
    edge('loop2', 'n', 'n', 'bezier'),
    edge('loop3', 'n', 'n', 'bezier'),
  ];

  return {
    name: 'loops',
    tolClass: 'derived',
    note: 'three self-loops on one node — the stagger index',
    elements,
    edges: ['loop1', 'loop2', 'loop3'],
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      { selector: 'edge', style: { 'curve-style': 'bezier' } },
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: { 'curve-style': 'bezier' },
    },
  };
};

/**
 * R10 — curved families **carrying arrowheads** (round 56).
 *
 * The combination the harness did not have.  Every curve scene above
 * draws no head, and the one arrow scene is straight — so nothing here
 * could see that v3's gap is not a paint-time trim at all: `storeAllpts`
 * builds the drawn path from `rs.startX/Y` and `rs.endX/Y`, the
 * *gap-shortened* points, so the head shortens the **curve itself** and
 * with it `midpoint()` and the whole flattened bound.
 *
 * A trim implemented as "stop drawing early" instead of "move the end
 * anchor" passes every pixel scene at zoom 1 and diverges here.
 */
const curvedArrows = () => {
  const fams = ['unbundled-bezier', 'segments', 'taxi', 'bezier'];
  const elements = [];
  const edges = [];

  fams.forEach((fam, i) => {
    const y = i * 130;

    elements.push(
      { data: { id: `${fam}-s` }, position: { x: 0, y } },
      { data: { id: `${fam}-t` }, position: { x: 260, y } },
      { data: { id: fam, source: `${fam}-s`, target: `${fam}-t`, fam } },
    );
    edges.push(fam);
  });

  const shared = {
    width: 6,
    'arrow-scale': 1.2,
    'line-color': '#2c3e50',
    'source-arrow-shape': 'triangle',
    'target-arrow-shape': 'triangle',
    'control-point-distances': [50],
    'control-point-weights': [0.5],
    'segment-distances': [30, -30],
    'segment-weights': [0.3, 0.7],
    'taxi-direction': 'horizontal',
    'taxi-turn': '50%',
  };

  return {
    name: 'curved-arrows',
    tolClass: 'derived',
    // Before round 56 the unbundled bezier's mid.y diverged by 2.585 px:
    // the head shortens the *curve*, not just the paint.  It is now 0.027,
    // which is the arrow-scale quantization alone (ledger).
    note: 'four curve families with heads on both ends — the gap as routing, not paint',
    elements,
    edges,
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      { selector: 'edge', style: { 'curve-style': 'straight', ...shared } },
      ...fams.map((fam) => ({
        selector: `edge[fam = '${fam}']`,
        style: { 'curve-style': fam },
      })),
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: { ...shared, 'curve-style': { data: 'fam' } },
    },
  };
};

/**
 * R11 — **asymmetric** heads on a straight edge (round 56).
 *
 * v3's straight midpoint is not the chord's:
 *
 *     rs.midX = ( rs.startX + rs.endX + rs.arrowStartX + rs.arrowEndX ) / 4
 *
 * — the mean of the two gap-shortened line ends and the two
 * spacing-shortened arrow points.  With the *same* head at both ends the
 * two shortenings cancel and it lands back on the chord midpoint, which
 * is why R5 reports `mid` clean while getting the endpoints wrong.  Give
 * the ends different heads and it stops cancelling.
 *
 * That matters beyond the accessor: the midpoint is where mid-arrows sit
 * and where an edge label anchors.
 */
const asymmetricArrows = () => {
  const pairs = [
    ['none', 'triangle'],
    ['triangle', 'none'],
    ['vee', 'circle'],
    ['tee', 'triangle-tee'],
    ['diamond', 'chevron'],
  ];
  const elements = [];
  const edges = [];

  pairs.forEach(([src, tgt], i) => {
    const id = `${src}-${tgt}`;
    const y = i * 110;

    elements.push(
      { data: { id: `${id}-s` }, position: { x: 0, y } },
      { data: { id: `${id}-t` }, position: { x: 250, y } },
      { data: { id, source: `${id}-s`, target: `${id}-t`, src, tgt } },
    );
    edges.push(id);
  });

  return {
    name: 'asym-arrows',
    tolClass: 'derived',
    // Before round 56 this diverged by up to 12.48 px and every mid.x by
    // ~4.9; v4 answered the chord midpoint where v3 averages four
    // shortened points.  The residual is the arrow-scale quantization
    // alone, pinned entry by entry in the ledger.
    note: 'different heads per end — the midpoint term that a symmetric scene cancels',
    elements,
    edges,
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      {
        selector: 'edge',
        style: {
          'curve-style': 'straight',
          width: 7,
          'arrow-scale': 1.4,
          'line-color': '#2c3e50',
        },
      },
      ...pairs.map(([src, tgt]) => ({
        selector: `edge[src = '${src}'][tgt = '${tgt}']`,
        style: { 'source-arrow-shape': src, 'target-arrow-shape': tgt },
      })),
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: {
        'curve-style': 'straight',
        width: 7,
        'arrow-scale': 1.4,
        'line-color': '#2c3e50',
        'source-arrow-shape': { data: 'src' },
        'target-arrow-shape': { data: 'tgt' },
      },
    },
  };
};

/**
 * R12 — per-edge segment arrays, carried as bypasses (round 96).
 *
 * Until this scene the suite had **zero** numeric coverage of a
 * `segmentPoints()` route with declared arrays richer than R3's shared
 * two-entry lists — which is why nothing was watching the configuration
 * the maintainer reported on `?network=v3-default` (`eh` drew a
 * different curve entirely, for a sheet reason, and no spec could have
 * said so).  The first two edges are v3's `eh` and `ed`
 * parameterisations **verbatim** (`v3/debug/init.js`), at the fixture's
 * own orientations (a downward vertical and a leftward horizontal —
 * legal for *declared* points, unlike taxi's derived degenerates); then
 * v3-default's round-taxi parameterisation, a mixed-sign-distance case
 * and an extrapolated-weight case (weights outside [0,1] extrapolate
 * along the chord in both libraries).
 *
 * The v4 side carries the per-edge arrays in the sheet's `bypasses`
 * section — for the constants-only list props the bypass is the *only*
 * per-edge spelling, and it is the mechanism the debug sheet now uses —
 * so this scene is also the bypass path measured against v3's id
 * selectors.
 *
 * Control (round 27's rule, run once): perturb one array on one side
 * only — e.g. `-50.5` in the *bypass* copy of `eh`'s distances — and
 * the probe names `eh`'s interior fields.  Both sides here derive from
 * the one `rows` table, so the perturbation has to be applied to one
 * side's built style, not to the table.
 */
const segmentArrays = () => {
  const rows = [
    {
      id: 'eh',
      fam: 'round-segments',
      dx: 0,
      dy: 200,
      props: {
        'segment-distances': [-50, -50, -50],
        'segment-weights': [0.25, 0.5, 0.75],
        'segment-radii': [50, 50, 50],
      },
    },
    {
      id: 'ed',
      fam: 'segments',
      dx: -360,
      dy: 0,
      props: {
        'segment-distances': [-100],
        'segment-weights': [0.5],
      },
    },
    {
      id: 'rt',
      fam: 'round-taxi',
      dx: 220,
      dy: 160,
      props: {
        'taxi-direction': 'downward',
        'taxi-turn-min-distance': 50,
        'taxi-radius': 50,
      },
    },
    {
      id: 'neg',
      fam: 'round-segments',
      dx: 240,
      dy: 140,
      props: {
        'segment-distances': [-40, 30],
        'segment-weights': [0.3, 0.7],
        'segment-radii': [20, 20],
      },
    },
    {
      id: 'xw',
      fam: 'segments',
      dx: 260,
      dy: 0,
      props: {
        'segment-distances': [40, 40],
        'segment-weights': [-0.25, 1.25],
      },
    },
  ];
  const elements = [];
  const edges = [];
  const bypasses = {};

  rows.forEach((row, i) => {
    // keep leftward/negative chords on-canvas: offset the source instead
    const x = Math.max(0, -row.dx);
    const y = i * 300;

    elements.push(
      node(`${row.id}-s`, x, y),
      node(`${row.id}-t`, x + row.dx, y + row.dy),
    );
    elements.push(edge(row.id, `${row.id}-s`, `${row.id}-t`, row.fam));
    edges.push(row.id);
    bypasses[row.id] = row.props;
  });

  return {
    name: 'segment-arrays',
    tolClass: 'derived',
    note: "v3-default's per-edge arrays (eh, ed, round-taxi) plus mixed-sign and extrapolated weights, as bypasses",
    elements,
    edges,
    v3Style: [
      { selector: 'node', style: { ...NODE } },
      { selector: 'edge', style: { 'curve-style': 'straight' } },
      ...rows.map((row) => ({
        selector: `#${row.id}`,
        style: { 'curve-style': row.fam, ...row.props },
      })),
    ],
    v4Style: {
      nodes: { width: 30, height: 30, 'background-color': '#c0392b' },
      edges: { 'curve-style': { data: 'fam' } },
      bypasses,
    },
  };
};

export const SCENES = [
  base(),
  families(),
  taxiOrientations(),
  segments(),
  shapes(),
  arrows(),
  compounds(),
  bundles(),
  loops(),
  curvedArrows(),
  asymmetricArrows(),
  segmentArrays(),
];

export const sceneByName = (name) => SCENES.find((s) => s.name === name);
