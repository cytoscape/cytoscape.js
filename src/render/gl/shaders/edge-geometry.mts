import {
  ARROW_SHIFT_SRC_SHOWS_LINE,
  ARROW_SHIFT_TGT_SHOWS_LINE,
  FLAG_CURVED,
  FLAG_CURVED_BOX,
  FLAG_NO_EVENTS,
  SHAPE_CONCAVE_HULL,
  SHAPE_CONVEX_HULL,
  SHAPE_POLYGON_CUSTOM,
  SHAPE_RECTANGLE,
  SHAPE_ROUND_CONVEX_HULL,
  SHAPE_ROUND_RECTANGLE,
} from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';
import { EDGE_DEPTH } from '../../edge-depth.mjs';
import { ARROW_GEOMETRY } from './arrow-geometry.mjs';
import { POLYGON_TEXTURE } from './node-sdf.mjs';

/** Edge-specific frame values and the straight stream's vertex cull. */
export const EDGE_INPUTS = glsl`
uniform float edgeWidthFloor;
uniform float haystackSlack;
uniform float curveSlack;
uniform float pickPadPx;
uniform bool pickMode;
uniform usampler2D edgeEndpoints;
uniform usampler2D edgeWidths;
uniform usampler2D edgeFlags;
uniform usampler2D nodeFlags;
uniform usampler2D nodeOuterGeometry;
uniform sampler2D nodePositions;
uniform sampler2D curveParams;

const float EDGE_Z = ${EDGE_DEPTH * 2 - 1}; // behind the node prepass
const float HAYSTACK = 6.0;
const float TRIANGLE_LINE = 7.0;

float edgeAlphaComp(uint slot, float widthPx) {
  if (widthPx >= edgeWidthFloor) return 1.0;

  float alphaComp = max(widthPx / edgeWidthFloor, 0.0);
  uint n = 1u;
  while (alphaComp * float(n) < 0.5 && n < 64u) n *= 2u;
  if (n > 1u) {
    uint hash = slot * 2654435761u;
    if (((hash >> 16u) & (n - 1u)) != 0u) return -1.0;
    alphaComp *= float(n);
  }
  return alphaComp;
}

bool segmentHitsViewport(vec2 a, vec2 b, float marginPx) {
  vec2 lo = vec2(-marginPx);
  vec2 hi = viewportPx + vec2(marginPx);
  vec2 d = b - a;
  float first = 0.0;
  float last = 1.0;

  for (int axis = 0; axis < 2; axis++) {
    if (abs(d[axis]) < 1e-6) {
      if (a[axis] < lo[axis] || a[axis] > hi[axis]) return false;
    } else {
      float nearT = (lo[axis] - a[axis]) / d[axis];
      float farT = (hi[axis] - a[axis]) / d[axis];
      first = max(first, min(nearT, farT));
      last = min(last, max(nearT, farT));
      if (first > last) return false;
    }
  }
  return true;
}

struct EdgeInput {
  vec2 a;
  vec2 b;
  uvec2 ends;
  uvec2 widthBits;
  float widthModel;
  float widthPx;
  float alphaComp;
};

bool readEdge(uint slot, bool curved, out EdgeInput edge) {
  ivec2 at = address(slot);
  uint flag = texelFetch(edgeFlags, at, 0).x;
  if (!shownInTier(flag) || curved != ((flag & ${FLAG_CURVED}u) != 0u)) return false;

  if (pickMode && (flag & ${FLAG_NO_EVENTS}u) != 0u) return false;

  edge.ends = texelFetch(edgeEndpoints, at, 0).xy;
  ivec2 a = address(edge.ends.x);
  ivec2 b = address(edge.ends.y);
  if ((texelFetch(nodeFlags, a, 0).x & SHOWN) != SHOWN ||
      (texelFetch(nodeFlags, b, 0).x & SHOWN) != SHOWN) return false;

  edge.widthBits = texelFetch(edgeWidths, at, 0).xy;
  edge.widthModel = uintBitsToFloat(edge.widthBits.x);
  float widthPx = edge.widthModel * zoomDpr;
  edge.alphaComp = curved ? min(widthPx / max(edgeWidthFloor, 1e-4), 1.0) : edgeAlphaComp(slot, widthPx);
  if (edge.alphaComp < 0.0) return false;
  edge.widthPx = max(widthPx, edgeWidthFloor);
  edge.a = texelFetch(nodePositions, a, 0).xy;
  edge.b = texelFetch(nodePositions, b, 0).xy;

  vec2 deviceA = modelToPx(edge.a);
  vec2 deviceB = modelToPx(edge.b);
  float chord = length(deviceB - deviceA);
  if (!curved && chord < 1e-4) return false;
  float slack = curved ? curveSlack : haystackSlack;
  float marginPx = edge.widthPx * 0.5 + 1.0 + pickPadPx + slack * zoomDpr;
  if (curved && (flag & ${FLAG_CURVED_BOX}u) != 0u) {
    vec2 margin = vec2(marginPx + chord);
    return all(greaterThanEqual(max(deviceA, deviceB) + margin, vec2(0.0))) &&
      all(lessThanEqual(min(deviceA, deviceB) - margin, viewportPx));
  }
  return segmentHitsViewport(deviceA, deviceB, marginPx);
}
`;

/** Boundary intersection, including the uploaded compound and custom points. */
export const EDGE_BOUNDARY = glsl`
${POLYGON_TEXTURE}

float boundaryOffset(uint shape, vec2 halfSize, vec2 d, uint polyRef) {
  uint count = polyRef >> 24u;
  if ((shape == ${SHAPE_POLYGON_CUSTOM}u || shape == ${SHAPE_CONVEX_HULL}u ||
       shape == ${SHAPE_ROUND_CONVEX_HULL}u || shape == ${SHAPE_CONCAVE_HULL}u) && count >= 3u) {
    uint off = polyRef & 0xffffffu;
    float best = -1.0;
    for (uint i = 0u; i < count; i++) {
      uint j = (i + 1u) % count;
      vec2 a = vec2(polyPointWord(off + i * 2u), polyPointWord(off + i * 2u + 1u)) * halfSize;
      vec2 b = vec2(polyPointWord(off + j * 2u), polyPointWord(off + j * 2u + 1u)) * halfSize;
      vec2 e = b - a;
      float denom = d.x * e.y - d.y * e.x;
      if (abs(denom) < 1e-8) continue;
      float t = (a.x * e.y - a.y * e.x) / denom;
      float u = (a.x * d.y - a.y * d.x) / denom;
      if (t >= 0.0 && u >= 0.0 && u <= 1.0) best = max(best, t);
    }
    if (best >= 0.0) return best;
  }

  if (shape == ${SHAPE_RECTANGLE}u || shape == ${SHAPE_ROUND_RECTANGLE}u) {
    vec2 inv = 1.0 / max(abs(d), vec2(1e-4));
    return min(halfSize.x * inv.x, halfSize.y * inv.y);
  }
  return 1.0 / max(length(d / max(halfSize, vec2(1e-4))), 1e-6);
}

uvec4 outerGeometry(uint slot) {
  return texelFetch(nodeOuterGeometry, address(slot), 0);
}

float boundaryAt(uint slot, vec2 direction, float scale) {
  uvec4 geom = outerGeometry(slot);
  return boundaryOffset(uint(uintBitsToFloat(geom.z)), uintBitsToFloat(geom.xy) * scale, direction, geom.w);
}
`;

/** Straight edges and mid arrows share the haystack offsets and arrow trims. */
export const STRAIGHT_GEOMETRY = glsl`
${ARROW_GEOMETRY}

void haystackOffsets(inout EdgeInput edge, vec4 params) {
  edge.a += vec2(cos(params.x), sin(params.x)) * uintBitsToFloat(outerGeometry(edge.ends.x).xy) * params.z;
  edge.b += vec2(cos(params.y), sin(params.y)) * uintBitsToFloat(outerGeometry(edge.ends.y).xy) * params.z;
}

vec4 boundarySpan(EdgeInput edge, vec2 dir) {
  vec2 a = edge.a + dir * boundaryAt(edge.ends.x, dir, 1.0);
  vec2 b = edge.b - dir * boundaryAt(edge.ends.y, -dir, 1.0);
  return vec4(a, b);
}

vec4 trimmedSpan(EdgeInput edge, vec4 span, bool drawTrim) {
  uint word = arrowWordOf(edge.widthBits);
  float scale = scaleOfWord(word);
  uint src = srcShapeOf(word);
  uint tgt = tgtShapeOf(word);
  bool srcShows = ((word >> ${ARROW_SHIFT_SRC_SHOWS_LINE}u) & 1u) != 0u;
  bool tgtShows = ((word >> ${ARROW_SHIFT_TGT_SHOWS_LINE}u) & 1u) != 0u;
  float a = drawTrim ? arrowDrawTrimW(src, srcShows, edge.widthModel, scale) : arrowGapW(src, edge.widthModel, scale);
  float b = drawTrim ? arrowDrawTrimW(tgt, tgtShows, edge.widthModel, scale) : arrowGapW(tgt, edge.widthModel, scale);

  float available = length(span.zw - span.xy);
  float total = a + b;
  if (total > available) {
    float factor = available / max(total, 1e-6);
    a *= factor;
    b *= factor;
  }
  return vec4(shortenTowardW(span.xy, span.zw, a), shortenTowardW(span.zw, span.xy, b));
}

uint underlayButtEnds(uint word) {
  bool src = ((word >> ${ARROW_SHIFT_SRC_SHOWS_LINE}u) & 1u) != 0u && srcShapeOf(word) != 0u;
  bool tgt = ((word >> ${ARROW_SHIFT_TGT_SHOWS_LINE}u) & 1u) != 0u && tgtShapeOf(word) != 0u;
  return (src ? 1u : 0u) | (tgt ? 2u : 0u);
}
`;
