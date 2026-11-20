import { glsl } from '../glsl.mjs';
import {
  POLYGON_POINTS,
  ROUND_POLYGON_SOURCE,
} from '../../../shape-points.mjs';
import {
  CUT_RECTANGLE_CORNER,
  BARREL_CTRL_OFFSET_PCT,
  BARREL_CURVE_SEGMENTS,
  BARREL_HEIGHT_OFFSET_MAX,
  BARREL_HEIGHT_OFFSET_PCT,
  BARREL_WIDTH_OFFSET_MAX,
  BARREL_WIDTH_OFFSET_PCT,
  ROUND_POLYGON_RADIUS_DIV,
  ROUND_POLYGON_RADIUS_MAX,
  SHAPE_BARREL,
  SHAPE_BOTTOM_ROUND_RECTANGLE,
  SHAPE_CUT_RECTANGLE,
  SHAPE_CONVEX_HULL,
  SHAPE_ROUND_CONVEX_HULL,
  SHAPE_CONCAVE_HULL,
  SHAPE_POLYGON_CUSTOM,
  SHAPE_ROUND_TAG,
  SHAPE_ROUND_TRIANGLE,
} from '../../../contract.mjs';

// Polygon shape SDFs, generated from the shared unit point tables so the
// GLSL geometry is identical to the CPU pick's.  The unit vertices are
// scaled by the node's half-size and the distance evaluated in device
// space, so it is exact under anisotropy (crisp AA, uniform borders).
const fmtF32 = (x: number): string => x.toFixed(8);

const polygonSdFns = (): {
  fns: string;
  cases: string;
  perimFns: string;
  perimCases: string;
} => {
  let fns = '';
  let cases = '';
  let perimFns = '';
  let perimCases = '';

  for (const [id, pts] of POLYGON_POINTS) {
    const n = pts.length / 2;
    const lits = Array.from(
      { length: n },
      (_, i) => `vec2(${fmtF32(pts[i * 2])}, ${fmtF32(pts[i * 2 + 1])})`,
    ).join(', ');

    // https://iquilezles.org/articles/distfunctions2d/ sdPolygon
    fns += glsl`
float poly${id}SD(vec2 p, vec2 halfSize) {
  vec2 v[${n}] = vec2[${n}](${lits});
  for (int k = 0; k < ${n}; k++) { v[k] = v[k] * halfSize; }
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  int j = ${n - 1};
  for (int i = 0; i < ${n}; i++) {
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bool c1 = p.y >= v[i].y;
    bool c2 = p.y < v[j].y;
    bool c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) { s = -s; }
    j = i;
  }
  return s * sqrt(d);
}
`;
    cases += `    case ${id}u: { return poly${id}SD(p, halfSize); }\n`;

    // round 38: the perimeter twin — the same vertex list walked in
    // v3's path order (drawPolygonPath: moveTo(points[0]), lineTo
    // forward), tracking the argmin edge and its clamped projection
    // against a cumulative arc length.  Scaled per fragment because the
    // half-size scales edges anisotropically.
    perimFns += glsl`
float poly${id}Perim(vec2 p, vec2 halfSize) {
  vec2 v[${n}] = vec2[${n}](${lits});
  for (int k = 0; k < ${n}; k++) { v[k] = v[k] * halfSize; }
  float best = 1e30;
  float u = 0.0;
  float cum = 0.0;
  for (int i = 0; i < ${n}; i++) {
    vec2 a = v[i];
    vec2 b = v[(i + 1) % ${n}];
    vec2 e = b - a;
    float len = length(e);
    float t = clamp(dot(p - a, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    vec2 q = a + e * t - p;
    float d = dot(q, q);
    if (d < best) { best = d; u = cum + t * len; }
    cum = cum + len;
  }
  return u;
}
`;
    perimCases += `    case ${id}u: { return poly${id}Perim(p, halfSize); }\n`;
  }

  // Round-corner shapes (27.4).  A polygon with every corner replaced by
  // a tangent arc of radius r is exactly the Minkowski sum of the
  // *inward-offset* polygon with a disc of radius r — so the distance
  // field is sdPolygon(offset) - r, which stays exact under anisotropic
  // scaling where the naive "offset the sharp polygon's SDF" does not.
  // That anisotropy is precisely why the family was deferred in round 13.
  //
  // The offset vertices are the standard miter form
  //   o = v + r * (n1 + n2) / (1 + dot(n1, n2))
  // with n1/n2 the inward edge normals.  The winding sign is folded in
  // at codegen (signed area), so the shader does no orientation test.
  for (const [id, source] of ROUND_POLYGON_SOURCE) {
    const pts = POLYGON_POINTS.get(source) as readonly number[];
    const n = pts.length / 2;
    const lits = Array.from(
      { length: n },
      (_, i) => `vec2(${fmtF32(pts[i * 2])}, ${fmtF32(pts[i * 2 + 1])})`,
    ).join(', ');

    // signed area in unit space: positive means counter-clockwise, which
    // decides which perpendicular of an edge points into the shape
    let area2 = 0;

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;

      area2 += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
    }

    const wind = area2 > 0 ? '1.0' : '-1.0';

    fns += glsl`
float roundPoly${id}SD(vec2 p, vec2 halfSize, float r) {
  vec2 v[${n}] = vec2[${n}](${lits});
  for (int k = 0; k < ${n}; k++) { v[k] = v[k] * halfSize; }
  // keep the offset polygon non-degenerate; v3's 'auto' radius is well
  // inside this, and an over-large explicit corner-radius clamps here
  float rr = min(r, min(halfSize.x, halfSize.y) * 0.5);
  vec2 o[${n}];
  for (int i = 0; i < ${n}; i++) {
    vec2 prev = v[(i + ${n - 1}) % ${n}];
    vec2 next = v[(i + 1) % ${n}];
    vec2 e1 = normalize(v[i] - prev);
    vec2 e2 = normalize(next - v[i]);
    vec2 n1 = vec2(-e1.y, e1.x) * ${wind};
    vec2 n2 = vec2(-e2.y, e2.x) * ${wind};
    float denom = 1.0 + dot(n1, n2);
    o[i] = v[i] + (denom > 1e-4 ? (n1 + n2) * (rr / denom) : vec2(0.0));
  }
  float d = dot(p - o[0], p - o[0]);
  float s = 1.0;
  int j = ${n - 1};
  for (int i = 0; i < ${n}; i++) {
    vec2 e = o[j] - o[i];
    vec2 w = p - o[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bool c1 = p.y >= o[i].y;
    bool c2 = p.y < o[j].y;
    bool c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) { s = -s; }
    j = i;
  }
  return s * sqrt(d) - rr;
}
`;
    cases += `    case ${id}u: { return roundPoly${id}SD(p, halfSize, radius); }\n`;
    // round 38: the round-* dash coordinate walks the SOURCE polygon's
    // edges — a recorded approximation: the drawn boundary's corner
    // arcs are slightly shorter than the sharp corners, so the dash
    // phase drifts by the arc/miter difference at each corner
    perimCases += `    case ${id}u: { return poly${source}Perim(p, halfSize); }\n`;
  }

  return { fns, cases, perimFns, perimCases };
};

const POLY = polygonSdFns();

/** Decode the outward extent of the two decorations in device pixels. */
export const BORDER_GEOMETRY = glsl`
// border-position (B2): how far the border band extends past the shape
// boundary — 0 for inside, bw/2 for center (v3's default), bw for outside
float borderOutward(uint pos, float bw) {
  if (pos == 1u) { return 0.0; }
  if (pos == 2u) { return bw; }
  return bw * 0.5;
}

// outline extents from the packed word (B5): (width, offset) device px
vec2 outlineWO(uint word, float zoomDpr) {
  return vec2(float(word & 0xffffu), float(word >> 16u)) / 256.0 * zoomDpr;
}
`;

/** Read the shared custom-polygon blob from the model's texture mirror. */
export const POLYGON_TEXTURE = glsl`
uniform sampler2D polyBlob;

float polyPointWord(uint word) {
  return texelFetch(polyBlob, address(word), 0).x;
}
`;

/** Node body distance fields, including streamed custom and compound polygons. */
export const NODE_SDF = glsl`
${POLYGON_TEXTURE}

float circleSD(vec2 p, float r) {
  return length(p) - r;
}

float rectangleSD(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0);
}

float roundRectangleSD(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - r;
}

// ellipse: https://www.shadertoy.com/view/4lsXDN (Newton solver)
float ellipseSD(vec2 p0, vec2 ab) {
  vec2 p = abs(p0); // symmetry

  float w = 0.0;
  vec2 q = ab * (p - ab);
  if (q.x < q.y) { w = 1.570796327; }

  for (int i = 0; i < 5; i++) {
    vec2 cs = vec2(cos(w), sin(w));
    vec2 u = ab * cs;
    vec2 v = ab * vec2(-cs.y, cs.x);
    w = w + dot(p - u, v) / (dot(p - u, u) + dot(v, v));
  }

  float d = length(p - ab * vec2(cos(w), sin(w)));

  if (dot(p / ab, p / ab) > 1.0) { return d; }
  return -d;
}

${POLY.fns}
// custom polygon (C3): iq's sdPolygon over unit points from the poly
// blob, scaled to device space (exact distance, like the generated
// shapes); ref packs offset | count << 24
float customPolySD(vec2 p, vec2 halfSize, uint polyRef) {
  uint off = polyRef & 0xffffffu;
  uint count = polyRef >> 24u;

  if (count < 3u) { return 1e6; }

  vec2 v0 = vec2(polyPointWord(off), polyPointWord(off + 1u)) * halfSize;
  float d = dot(p - v0, p - v0);
  float sgn = 1.0;
  uint j = count - 1u;

  for (uint i = 0u; i < count; i = i + 1u) {
    vec2 vi = vec2(polyPointWord(off + i * 2u), polyPointWord(off + i * 2u + 1u)) * halfSize;
    vec2 vj = vec2(polyPointWord(off + j * 2u), polyPointWord(off + j * 2u + 1u)) * halfSize;
    vec2 e = vj - vi;
    vec2 w = p - vi;
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);

    d = min(d, dot(b, b));

    bool c1 = p.y >= vi.y;
    bool c2 = p.y < vj.y;
    bool c3 = e.x * w.y > e.y * w.x;

    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) { sgn = -sgn; }

    j = i;
  }

  return sgn * sqrt(d);
}

// A rectangle with its four corners chamfered by 'cut' (v3's
// cut-rectangle, round 27.2).  The chamfered box is the box intersected
// with the diagonal half-plane |x| + |y| <= hw + hh - cut, and the max
// of two exact convex distance fields is itself exact — the same
// standard the generated polygons meet.
float cutRectangleSD(vec2 p, vec2 halfSize, float cut) {
  float c = min(cut, min(halfSize.x, halfSize.y));
  float diag = (abs(p.x) + abs(p.y) - (halfSize.x + halfSize.y - c)) * 0.70710678;

  return max(rectangleSD(p, halfSize), diag);
}

// v3's barrel (27.5): a rectangle whose four corners are quadratic
// beziers.  The corner offsets are size-relative until they hit absolute
// caps, so the outline is rebuilt per fragment rather than baked into a
// unit table.  Each corner is sampled into BARREL_CURVE_SEGMENTS
// segments — the same fidelity v3's own hit test uses — and the
// resulting closed polygon runs through the standard exact-polygon
// distance loop, so sign and distance are exact for that outline.
float barrelSD(vec2 p, vec2 halfSize, float zoomDpr) {
  float hOff = min(${BARREL_HEIGHT_OFFSET_MAX}.0 * zoomDpr, ${BARREL_HEIGHT_OFFSET_PCT} * halfSize.y * 2.0);
  float wOff = min(${BARREL_WIDTH_OFFSET_MAX}.0 * zoomDpr, ${BARREL_WIDTH_OFFSET_PCT} * halfSize.x * 2.0);
  float ctrl = ${BARREL_CTRL_OFFSET_PCT} * halfSize.x * 2.0;
  float x0 = -halfSize.x;
  float x1 = halfSize.x;
  float y0 = -halfSize.y;
  float y1 = halfSize.y;

  // the four corners, clockwise from the top-left, as (start, control, end)
  vec2 a[4] = vec2[4](
    vec2(x0, y0 + hOff), vec2(x1 - wOff, y0), vec2(x1, y1 - hOff), vec2(x0 + wOff, y1));
  vec2 c[4] = vec2[4](
    vec2(x0 + ctrl, y0), vec2(x1 - ctrl, y0), vec2(x1 - ctrl, y1), vec2(x0 + ctrl, y1));
  vec2 b[4] = vec2[4](
    vec2(x0 + wOff, y0), vec2(x1, y0 + hOff), vec2(x1 - wOff, y1), vec2(x0, y1 - hOff));

  const int N = 4 * (${BARREL_CURVE_SEGMENTS} + 1);
  vec2 v[N];
  int k = 0;

  for (int i = 0; i < 4; i++) {
    for (int j = 0; j <= ${BARREL_CURVE_SEGMENTS}; j++) {
      float t = float(j) / ${BARREL_CURVE_SEGMENTS}.0;
      float u = 1.0 - t;

      v[k] = a[i] * (u * u) + c[i] * (2.0 * u * t) + b[i] * (t * t);
      k = k + 1;
    }
  }

  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  int jj = N - 1;

  for (int i = 0; i < N; i++) {
    vec2 e = v[jj] - v[i];
    vec2 w = p - v[i];
    vec2 bb = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(bb, bb));
    bool c1 = p.y >= v[i].y;
    bool c2 = p.y < v[jj].y;
    bool c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) { s = -s; }
    jj = i;
  }

  return s * sqrt(d);
}

// v3's bottom-round-rectangle (27.4): only the two bottom corners are
// rounded.  Built from the round-rectangle field with the top corners'
// radius set to zero, which is a per-corner radius selected by the sign
// of p.y — exact, since the box SDF is separable that way.
float bottomRoundRectangleSD(vec2 p, vec2 halfSize, float r) {
  float rr = p.y > 0.0 ? min(r, min(halfSize.x, halfSize.y)) : 0.0;
  vec2 q = abs(p) - halfSize + vec2(rr, rr);

  return min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - rr;
}

// shape ids match contract.mts: 0 circle, 1 ellipse, 2 rectangle,
// 3 round-rectangle, 4+ generated polygon shapes, 14 custom polygon
// (C3 — polyRef packs its blob record), 17 cut-rectangle (27.2).
// radius is the round-rectangle corner radius in device px, pre-resolved
// (B2); cut-rectangle reads the same word as its chamfer length.
float nodeSD(uint shape, vec2 p, vec2 halfSize, float radius, uint polyRef, float zoomDpr) {
  switch (shape) {
    case 0u: { return circleSD(p, halfSize.x); }
    case 1u: { return ellipseSD(p, halfSize); }
    case 2u: { return rectangleSD(p, halfSize); }
${POLY.cases}
    case ${SHAPE_POLYGON_CUSTOM}u: case ${SHAPE_CONVEX_HULL}u: case ${SHAPE_ROUND_CONVEX_HULL}u: case ${SHAPE_CONCAVE_HULL}u: { return customPolySD(p, halfSize, polyRef); }
    case ${SHAPE_CUT_RECTANGLE}u: { return cutRectangleSD(p, halfSize, radius); }
    case ${SHAPE_BOTTOM_ROUND_RECTANGLE}u: { return bottomRoundRectangleSD(p, halfSize, radius); }
    case ${SHAPE_BARREL}u: { return barrelSD(p, halfSize, zoomDpr); }
    default: { return roundRectangleSD(p, halfSize, min(radius, min(halfSize.x, halfSize.y))); }
  }
}

// corner-radius 'auto' (B2): v3's min(w/4, h/4, 8) in model px.
// The stored value is u16.8 fixed-point; 0xffffffff means auto.
float cornerRadiusPx(uint stored, vec2 halfSize, float zoomDpr) {
  if (stored == 0xffffffffu) { return min(min(halfSize.x, halfSize.y) * 0.5, 8.0 * zoomDpr); }
  return float(stored) / 256.0 * zoomDpr;
}

// The same word, resolved for cut-rectangle (27.2): v3's 'auto' chamfer
// is a flat CUT_RECTANGLE_CORNER model px, *not* round-rectangle's
// size-relative rule — the two shapes read one prop with two defaults,
// as they do in v3.  (The constant's name is spelled out rather than
// interpolated: an interpolation inside a GLSL comment is a build error
// under the round-52 comment-strip transform.)
float cornerLengthPx(uint shape, uint stored, vec2 halfSize, float zoomDpr) {
  if (stored == 0xffffffffu) {
    if (shape == ${SHAPE_CUT_RECTANGLE}u) {
      return ${CUT_RECTANGLE_CORNER}.0 * zoomDpr;
    }
    // 27.4: the round-* family's 'auto' is v3's getRoundPolygonRadius —
    // a third meaning for the one prop, as in v3
    if (shape >= ${SHAPE_ROUND_TRIANGLE}u && shape <= ${SHAPE_ROUND_TAG}u) {
      return min(
        min(halfSize.x, halfSize.y) * 2.0 / ${ROUND_POLYGON_RADIUS_DIV}.0,
        ${ROUND_POLYGON_RADIUS_MAX}.0 * zoomDpr);
    }
  }
  return cornerRadiusPx(stored, halfSize, zoomDpr);
}

`;

/** Arc-length coordinates for dashed node borders and outlines. */
export const NODE_PERIM = glsl`
// v3's ellipse path starts at parameter 0 (the rightmost point),
// sweeping y-down positive, and the canvas dashes it by TRUE arc
// length — so this integrates the elliptic arc numerically (composite
// Simpson, 20 intervals) rather than approximating by angle.  The
// round-38 plan budgeted an angle-parameterized approximation with a
// recorded deviation; measured, that deviation was LARGER than the
// difference dashing makes at all (5.0% vs 3.6% on the parity scene —
// the scene could not discriminate), so the exact integral is what
// shipped.  Cost is dash-gated: solid borders never run this.
// Two conversions matter: the fragment's RADIAL angle is not the
// path parameter (P = (a cos t, b sin t) sits at radial angle
// atan(b sin t, a cos t)), so t recovers via atan(y/b, x/a).
float ellipsePerimCoord(vec2 p, vec2 halfSize) {
  float a = halfSize.x;
  float b = halfSize.y;
  float t = atan(p.y / max(b, 1e-6), p.x / max(a, 1e-6));

  // the radial estimate SHEARS across the border band (measured: +-2 px
  // of phase over a +-2.5 px band — two whole dot periods), because a
  // fragment off the boundary is not radially aligned with its nearest
  // path point.  Two Newton steps to the nearest-point parameter bring
  // the worst error to 0.003 px.
  for (int k = 0; k < 2; k++) {
    float st = sin(t);
    float ct = cos(t);
    float fx = a * ct - p.x;
    float fy = b * st - p.y;
    float f = fx * (-a * st) + fy * (b * ct);
    float fp = (a * st) * (a * st) + fx * (-a * ct) + (b * ct) * (b * ct) + fy * (-b * st);

    if (abs(fp) > 1e-9) { t = t - f / fp; }
  }

  if (t < 0.0) { t = t + 6.28318530718; }

  // 48 intervals: v3's dotted borders are [1, 1] — a 2-model-px period
  // — so the phase needs sub-half-pixel accuracy over the whole arc
  float h = t / 48.0;
  float sum = 0.0;

  for (int i = 0; i <= 48; i++) {
    float ti = h * float(i);
    float sn = sin(ti);
    float cs = cos(ti);
    float f = sqrt(a * a * sn * sn + b * b * cs * cs);
    float w = 2.0;

    if (i == 0 || i == 48) { w = 1.0; }
    else if ((i % 2) == 1) { w = 4.0; }

    sum = sum + w * f;
  }

  return sum * h / 3.0;
}

// v3's rectangle is the 4-gon (-1,-1) (-1,1) (1,1) (1,-1): the path
// starts at the top-left corner and runs DOWN the left side first
float rectanglePerim(vec2 p, vec2 halfSize) {
  float dl = abs(p.x + halfSize.x);
  float dr = abs(p.x - halfSize.x);
  float dt = abs(p.y + halfSize.y);
  float db = abs(p.y - halfSize.y);
  float cx = clamp(p.x, -halfSize.x, halfSize.x);
  float cy = clamp(p.y, -halfSize.y, halfSize.y);
  float m = min(min(dl, dr), min(dt, db));

  if (m == dl) { return cy + halfSize.y; }
  if (m == db) { return 2.0 * halfSize.y + (cx + halfSize.x); }
  if (m == dr) { return 2.0 * halfSize.y + 2.0 * halfSize.x + (halfSize.y - cy); }
  return 4.0 * halfSize.y + 2.0 * halfSize.x + (halfSize.x - cx);
}

// v3's round-rectangle path starts at the TOP MIDDLE and runs clockwise
// (arcTo corners); u accumulates run - arc - side - arc - ... exactly
float roundRectanglePerim(vec2 p, vec2 halfSize, float rIn) {
  float r = min(rIn, min(halfSize.x, halfSize.y));
  float cx = halfSize.x - r;
  float cy = halfSize.y - r;
  float arc = 1.57079632679 * r;
  float cum1 = cx + arc;                    // right side start
  float cum2 = cum1 + 2.0 * cy + arc;       // bottom start
  float cum3 = cum2 + 2.0 * cx + arc;       // left side start
  float cum4 = cum3 + 2.0 * cy + arc;       // top-left run start

  float qx = abs(p.x) - cx;
  float qy = abs(p.y) - cy;

  if (qx > 0.0 && qy > 0.0) {
    float phi = atan(qy, qx); // [0, pi/2] out from the corner centre
    if (p.x >= 0.0 && p.y < 0.0) { return cx + (1.57079632679 - phi) * r; }
    if (p.x >= 0.0) { return cum1 + 2.0 * cy + phi * r; }
    if (p.y >= 0.0) { return cum2 + 2.0 * cx + (1.57079632679 - phi) * r; }
    return cum3 + 2.0 * cy + phi * r;
  }

  bool vertical = qy <= 0.0;
  if (qx <= 0.0 && qy <= 0.0) { // interior: nearest side line decides
    vertical = (halfSize.x - abs(p.x)) < (halfSize.y - abs(p.y));
  } else if (qx <= 0.0) {
    vertical = false;
  }

  if (vertical) {
    if (p.x >= 0.0) { return cum1 + (clamp(p.y, -cy, cy) + cy); }
    return cum3 + (cy - clamp(p.y, -cy, cy));
  }
  if (p.y >= 0.0) { return cum2 + (cx - clamp(p.x, -cx, cx)); }
  // top edge: +x from the top middle; x < 0 is the closing run
  if (p.x >= 0.0) { return clamp(p.x, 0.0, cx); }
  return cum4 + (clamp(p.x, -cx, 0.0) + cx);
}

// v3's bottom-round-rectangle path: top middle, clockwise, sharp top
// corners, arcTo bottom corners
float bottomRoundRectanglePerim(vec2 p, vec2 halfSize, float rIn) {
  float r = min(rIn, min(halfSize.x, halfSize.y));
  float cx = halfSize.x - r;
  float cy = halfSize.y - r;
  float arc = 1.57079632679 * r;
  float cum1 = halfSize.x;                       // right side start (top-right corner)
  float cum2 = cum1 + (halfSize.y + cy) + arc;   // bottom start
  float cum3 = cum2 + 2.0 * cx + arc;        // left side start
  float cum4 = cum3 + (halfSize.y + cy);         // top-left run start

  float qx = abs(p.x) - cx;

  if (p.y > cy && qx > 0.0) { // bottom corner arcs
    float phi = atan(p.y - cy, qx);
    if (p.x >= 0.0) { return cum1 + (halfSize.y + cy) + phi * r; }
    return cum2 + 2.0 * cx + (1.57079632679 - phi) * r;
  }

  float dl = abs(p.x + halfSize.x);
  float dr = abs(p.x - halfSize.x);
  float dt = abs(p.y + halfSize.y);
  float db = abs(p.y - halfSize.y);
  float m = min(min(dl, dr), min(dt, db));

  if (m == dr) { return cum1 + (clamp(p.y, -halfSize.y, cy) + halfSize.y); }
  if (m == db) { return cum2 + (cx - clamp(p.x, -cx, cx)); }
  if (m == dl) { return cum3 + (cy - clamp(p.y, -halfSize.y, cy)); }
  // top edge: +x from the top middle
  if (p.x >= 0.0) { return clamp(p.x, 0.0, halfSize.x); }
  return cum4 + (clamp(p.x, -halfSize.x, 0.0) + halfSize.x);
}

// v3's cut-rectangle path: an octagon from (-hx+c, -hy), clockwise
float cutRectanglePerim(vec2 p, vec2 halfSize, float c) {
  vec2 v[8] = vec2[8](
    vec2(-halfSize.x + c, -halfSize.y), vec2(halfSize.x - c, -halfSize.y),
    vec2(halfSize.x, -halfSize.y + c), vec2(halfSize.x, halfSize.y - c),
    vec2(halfSize.x - c, halfSize.y), vec2(-halfSize.x + c, halfSize.y),
    vec2(-halfSize.x, halfSize.y - c), vec2(-halfSize.x, -halfSize.y + c));
  float best = 1e30;
  float u = 0.0;
  float cum = 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 a = v[i];
    vec2 b = v[(i + 1) % 8];
    vec2 e = b - a;
    float len = length(e);
    float t = clamp(dot(p - a, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    vec2 q = a + e * t - p;
    float d = dot(q, q);
    if (d < best) { best = d; u = cum + t * len; }
    cum = cum + len;
  }
  return u;
}

// v3's barrel path: from (x0, y0 + hOff) DOWN the left side, then the
// bottom-left curve, bottom, bottom-right, right side up, top-right,
// top (right to left), top-left curve closing.  Sampled at the same
// subdivision as barrelSD so the dash follows the drawn boundary.
float barrelPerim(vec2 p, vec2 halfSize, float zoomDpr) {
  float hOff = min(${BARREL_HEIGHT_OFFSET_MAX}.0 * zoomDpr, ${BARREL_HEIGHT_OFFSET_PCT} * halfSize.y * 2.0);
  float wOff = min(${BARREL_WIDTH_OFFSET_MAX}.0 * zoomDpr, ${BARREL_WIDTH_OFFSET_PCT} * halfSize.x * 2.0);
  float ctrl = ${BARREL_CTRL_OFFSET_PCT} * halfSize.x * 2.0;
  float x0 = -halfSize.x;
  float x1 = halfSize.x;
  float y0 = -halfSize.y;
  float y1 = halfSize.y;

  // the four corner curves, in v3's path order and direction
  vec2 a[4] = vec2[4](
    vec2(x0, y1 - hOff), vec2(x1 - wOff, y1), vec2(x1, y0 + hOff), vec2(x0 + wOff, y0));
  vec2 c[4] = vec2[4](
    vec2(x0 + ctrl, y1), vec2(x1 - ctrl, y1), vec2(x1 - ctrl, y0), vec2(x0 + ctrl, y0));
  vec2 b[4] = vec2[4](
    vec2(x0 + wOff, y1), vec2(x1, y1 - hOff), vec2(x1 - wOff, y0), vec2(x0, y0 + hOff));

  const int N = 4 * (${BARREL_CURVE_SEGMENTS} + 1);
  vec2 v[N];
  int k = 0;

  for (int i = 0; i < 4; i++) {
    for (int j = 0; j <= ${BARREL_CURVE_SEGMENTS}; j++) {
      float t = float(j) / ${BARREL_CURVE_SEGMENTS}.0;
      float u2 = 1.0 - t;

      v[k] = a[i] * (u2 * u2) + c[i] * (2.0 * u2 * t) + b[i] * (t * t);
      k = k + 1;
    }
  }

  float best = 1e30;
  float u = 0.0;
  float cum = 0.0;

  for (int i = 0; i < N; i++) {
    vec2 va = v[i];
    vec2 vb = v[(i + 1) % N];
    vec2 e = vb - va;
    float len = length(e);
    float t = clamp(dot(p - va, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    vec2 q = va + e * t - p;
    float d = dot(q, q);
    if (d < best) { best = d; u = cum + t * len; }
    cum = cum + len;
  }

  return u;
}

// custom polygon (C3): the blob walk, forward in the declared point
// order (v3's drawPolygonPath direction)
float customPolyPerim(vec2 p, vec2 halfSize, uint polyRef) {
  uint off = polyRef & 0xffffffu;
  uint count = polyRef >> 24u;

  if (count < 3u) { return 0.0; }

  float best = 1e30;
  float u = 0.0;
  float cum = 0.0;

  for (uint i = 0u; i < count; i = i + 1u) {
    uint j = (i + 1u) % count;
    vec2 a = vec2(polyPointWord(off + i * 2u), polyPointWord(off + i * 2u + 1u)) * halfSize;
    vec2 b = vec2(polyPointWord(off + j * 2u), polyPointWord(off + j * 2u + 1u)) * halfSize;
    vec2 e = b - a;
    float len = length(e);
    float t = clamp(dot(p - a, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
    vec2 q = a + e * t - p;
    float d = dot(q, q);
    if (d < best) { best = d; u = cum + t * len; }
    cum = cum + len;
  }

  return u;
}
${POLY.perimFns}
float perimeterCoord(uint shape, vec2 p, vec2 halfSize, float radius, uint polyRef, float zoomDpr) {
  switch (shape) {
    case 0u: case 1u: { return ellipsePerimCoord(p, halfSize); }
    case 2u: { return rectanglePerim(p, halfSize); }
${POLY.perimCases}
    case ${SHAPE_POLYGON_CUSTOM}u: case ${SHAPE_CONVEX_HULL}u: case ${SHAPE_ROUND_CONVEX_HULL}u: case ${SHAPE_CONCAVE_HULL}u: { return customPolyPerim(p, halfSize, polyRef); }
    case ${SHAPE_CUT_RECTANGLE}u: { return cutRectanglePerim(p, halfSize, radius); }
    case ${SHAPE_BOTTOM_ROUND_RECTANGLE}u: { return bottomRoundRectanglePerim(p, halfSize, radius); }
    case ${SHAPE_BARREL}u: { return barrelPerim(p, halfSize, zoomDpr); }
    default: { return roundRectanglePerim(p, halfSize, radius); }
  }
}
`;
