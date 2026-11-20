import {
  AVOID_IMPOSSIBLE_BEZIER,
  AVOID_IMPOSSIBLE_BEZIER_L,
  CURVE_SEGS,
} from '../../../curve-geometry.mjs';
import { glsl } from '../glsl.mjs';

/** Evaluate the same quadratic bends and compound loops as WebGPU. */
export const CURVE_GEOMETRY = glsl`
const uint CURVE_STEPS = ${CURVE_SEGS}u;
const float CURVE_STEPS_F = ${CURVE_SEGS}.0;
const float AVOID_BEZ = ${AVOID_IMPOSSIBLE_BEZIER};
const float AVOID_BEZ_L = ${AVOID_IMPOSSIBLE_BEZIER_L.toFixed(9)};

struct CurveGeom {
  vec2 s;
  vec2 e;
  vec2 c1;
  vec2 c2;
  vec2 mid;
  vec2 arrowSource;
  vec2 arrowTarget;
  bool loop;
};

bool isAnalyticCurve(vec4 params) {
  return params.w <= 2.0 || params.w == 16.0;
}

vec2 curveBoundaryPoint(vec2 center, uvec4 outer, vec2 toward) {
  vec2 d = toward - center;
  float len = length(d);
  d = len < 1e-6 ? vec2(1.0, 0.0) : d / len;
  return center + d * boundaryOffset(uint(uintBitsToFloat(outer.z)), uintBitsToFloat(outer.xy), d, outer.w);
}

CurveGeom evalCurve(vec4 params, vec2 source, uvec4 outerSource, vec2 target, uvec4 outerTarget, vec4 trim) {
  CurveGeom g;
  g.loop = params.w == 2.0 || params.w == 16.0;
  vec2 sHalf = uintBitsToFloat(outerSource.xy);
  vec2 tHalf = uintBitsToFloat(outerTarget.xy);
  if (params.w == 2.0) {
    g.c1 = source + vec2(cos(params.x), sin(params.x)) * params.z;
    g.c2 = source + vec2(cos(params.y), sin(params.y)) * params.z;
  } else if (params.w == 16.0) {
    vec2 corner = min(source - sHalf, target - tHalf);
    float factor = (1.0 + pow(50.0, 1.12) / 100.0) * params.x * (params.y / 3.0 + 1.0);
    float stretchA = max(0.5, log(2.0 * sHalf.x * 0.01));
    float stretchB = max(0.5, log(2.0 * tHalf.x * 0.01));
    g.c1 = vec2(corner.x, corner.y - factor * stretchA);
    g.c2 = vec2(corner.x - factor * stretchB, corner.y);
  } else {
    vec2 u = target - source;
    u /= max(length(u), 1e-6);
    vec2 si = source + u * boundaryOffset(uint(uintBitsToFloat(outerSource.z)), sHalf, u, outerSource.w);
    vec2 ti = target - u * boundaryOffset(uint(uintBitsToFloat(outerTarget.z)), tHalf, -u, outerTarget.w);
    vec2 d = ti - si;
    float len = length(d);
    if (!(len >= AVOID_BEZ_L)) len = sqrt(max(d.x * d.x, AVOID_BEZ) + max(d.y * d.y, AVOID_BEZ));
    g.c1 = mix(si, ti, params.y) + vec2(-d.y, d.x) / len * params.x;
    g.c2 = g.c1;
  }

  vec2 sourceBoundary = curveBoundaryPoint(source, outerSource, g.c1);
  vec2 targetBoundary = curveBoundaryPoint(target, outerTarget, g.c2);
  g.s = shortenTowardW(sourceBoundary, g.c1, trim.x);
  g.e = shortenTowardW(targetBoundary, g.c2, trim.y);
  g.arrowSource = shortenTowardW(sourceBoundary, g.c1, trim.z);
  g.arrowTarget = shortenTowardW(targetBoundary, g.c2, trim.w);
  g.mid = g.loop ? (g.c1 + g.c2) * 0.5 : 0.25 * g.s + 0.5 * g.c1 + 0.25 * g.e;
  return g;
}

vec2 qbez(vec2 p0, vec2 c, vec2 p1, float t) {
  float s = 1.0 - t;
  return s * s * p0 + 2.0 * s * t * c + t * t * p1;
}

vec2 qbezTangent(vec2 p0, vec2 c, vec2 p1, float t) {
  return 2.0 * ((1.0 - t) * (c - p0) + t * (p1 - c));
}

vec2 curvePoint(CurveGeom g, float t) {
  if (!g.loop) return qbez(g.s, g.c1, g.e, t);
  if (t <= 0.5) return qbez(g.s, g.c1, g.mid, t * 2.0);
  return qbez(g.mid, g.c2, g.e, t * 2.0 - 1.0);
}

vec2 curveTangent(CurveGeom g, float t) {
  if (!g.loop) return qbezTangent(g.s, g.c1, g.e, t);
  if (t <= 0.5) return qbezTangent(g.s, g.c1, g.mid, t * 2.0);
  return qbezTangent(g.mid, g.c2, g.e, t * 2.0 - 1.0);
}
`;
