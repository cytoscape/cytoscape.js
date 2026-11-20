import {
  STROKE_DOTTED,
  STROKE_DOUBLE,
  STROKE_SOLID,
} from '../../../contract.mjs';
import { DEAD_GLYPH, GLYPH_ROTATE, GLYPH_WORDS } from '../../glyph-buffer.mjs';
import { glsl } from '../glsl.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';
import { CURVE_GEOMETRY } from './curve.mjs';
import {
  EDGE_BOUNDARY,
  EDGE_INPUTS,
  STRAIGHT_GEOMETRY,
} from './edge-geometry.mjs';
import { ROUTE_GEOMETRY } from './route.mjs';

const glyphRecord = glsl`
uniform usampler2D glyphRecords;

struct Glyph {
  uint owner;
  uint color;
  vec2 offset;
  vec2 size;
  vec2 uv0;
  vec2 uv1;
  uint outlineColor;
  float outlineWidth;
  float zoomMin;
  float endParam;
  float rotation;
  uvec2 ends;
};

Glyph glyphAt(uint index) {
  uint word = index * ${GLYPH_WORDS}u;
  uint start = word >> 2u;
  uvec4 a = texelFetch(glyphRecords, address(start), 0);
  uvec4 b = texelFetch(glyphRecords, address(start + 1u), 0);
  uvec4 c = texelFetch(glyphRecords, address(start + 2u), 0);
  uvec4 d = texelFetch(glyphRecords, address(start + 3u), 0);
  uvec4 e = texelFetch(glyphRecords, address(start + 4u), 0);
  uvec2 ends = e.xy;
  if ((word & 2u) != 0u) {
    a = uvec4(a.zw, b.xy);
    b = uvec4(b.zw, c.xy);
    c = uvec4(c.zw, d.xy);
    d = uvec4(d.zw, e.xy);
    ends = e.zw;
  }
  return Glyph(a.x, a.y, uintBitsToFloat(a.zw), uintBitsToFloat(b.xy), uintBitsToFloat(b.zw),
    uintBitsToFloat(c.xy), c.z, uintBitsToFloat(c.w), uintBitsToFloat(d.x), uintBitsToFloat(d.y),
    uintBitsToFloat(d.z), ends);
}
`;

const varyings = (io: 'in' | 'out'): string => glsl`
${io} vec2 vUv;
flat ${io} vec4 vColor;
flat ${io} float vFade;
flat ${io} vec4 vOutline;
flat ${io} float vStroke;
flat ${io} uint vSolid;
${io} vec2 vLocal;
flat ${io} vec2 vQuadPx;
flat ${io} uint vBorderStyle;
`;

const edgeAnchor = glsl`
vec4 segmentWalk(vec2 a, vec2 b, bool source, float distance) {
  vec2 d = b - a;
  float t = clamp(distance / max(length(d), 1e-6), 0.0, 1.0);
  return vec4(source ? a + d * t : b - d * t, d);
}

vec4 curveEndWalk(CurveGeom curve, bool source, float distance) {
  vec2 a = curvePoint(curve, source ? 0.0 : 1.0);
  vec2 d = vec2(1.0, 0.0);
  for (uint i = 1u; i <= CURVE_STEPS; i++) {
    float t = float(i) / CURVE_STEPS_F;
    vec2 b = curvePoint(curve, source ? t : 1.0 - t);
    d = b - a;
    float len = length(d);
    if (distance <= len) return vec4(a + d * (distance / max(len, 1e-6)), d);
    distance -= len;
    a = b;
  }
  return vec4(a, d);
}

vec4 routeEndWalk(Route route, bool source, float distance) {
  uint n = route.n;
  vec2 p = route.points[source ? 0u : n + 1u];
  vec2 d = vec2(1.0, 0.0);
  if (route.kind == MULTI_BEZIER && n > 0u) {
    for (uint j = 0u; j < n; j++) {
      uint piece = source ? j : n - 1u - j;
      vec2 a;
      vec2 c;
      vec2 b;
      bezierPiece(route, piece, a, c, b);
      for (uint i = 0u; i < 8u; i++) {
        float t0 = float(i) * 0.125;
        float t1 = t0 + 0.125;
        p = qbez(a, c, b, source ? t0 : 1.0 - t0);
        vec2 q = qbez(a, c, b, source ? t1 : 1.0 - t1);
        d = q - p;
        float len = length(d);
        if (distance <= len) return vec4(p + d * (distance / max(len, 1e-6)), d);
        distance -= len;
        p = q;
      }
    }
  } else {
    for (uint i = 0u; i <= n; i++) {
      p = route.points[source ? i : n + 1u - i];
      vec2 q = route.points[source ? i + 1u : n - i];
      d = q - p;
      float len = length(d);
      if (distance <= len) return vec4(p + d * (distance / max(len, 1e-6)), d);
      distance -= len;
      p = q;
    }
  }
  return vec4(p, d);
}

vec4 edgeLabelAnchor(Glyph glyph, uint owner) {
  vec2 a = texelFetch(nodePositions, address(glyph.ends.x), 0).xy;
  vec2 b = texelFetch(nodePositions, address(glyph.ends.y), 0).xy;
  uvec4 ga = outerGeometry(glyph.ends.x);
  uvec4 gb = outerGeometry(glyph.ends.y);
  vec4 params = texelFetch(curveParams, address(owner), 0);
  uvec2 widths = texelFetch(edgeWidths, address(owner), 0).xy;
  vec4 trim = arrowGapTrimOf(widths);
  bool endLabel = glyph.endParam != 0.0;
  bool source = glyph.endParam > 0.0;
  float distance = abs(glyph.endParam) - 1.0;

  if (params.w != 0.0 && isAnalyticCurve(params)) {
    CurveGeom curve = evalCurve(params, a, ga, b, gb, trim);
    if (endLabel) return curveEndWalk(curve, source, distance);
    return vec4(curve.mid, params.w == 2.0 ? curve.c2 - curve.c1 : b - a);
  }
  if (params.w == HAYSTACK) {
    a += vec2(cos(params.x), sin(params.x)) * uintBitsToFloat(ga.xy) * params.z;
    b += vec2(cos(params.y), sin(params.y)) * uintBitsToFloat(gb.xy) * params.z;
    return endLabel ? segmentWalk(a, b, source, distance) : vec4((a + b) * 0.5, b - a);
  }
  if (params.w > 2.0 && params.w != TRIANGLE_LINE) {
    Route route;
    evalRoute(route, params, a, ga, b, gb, trim);
    return endLabel ? routeEndWalk(route, source, distance) : routeMidpoint(route);
  }

  vec2 chord = b - a;
  float len = length(chord);
  vec2 dir = len < 1e-6 ? vec2(1.0, 0.0) : chord / len;
  vec2 start = a + dir * boundaryAt(glyph.ends.x, dir, 1.0);
  vec2 stop = b - dir * boundaryAt(glyph.ends.y, -dir, 1.0);
  if (endLabel) return segmentWalk(shortenTowardW(start, b, trim.x), shortenTowardW(stop, a, trim.y), source, distance);
  return vec4(straightMidW(start, stop, a, b, widths), chord);
}
`;

const NODE_LABEL_INPUTS = glsl`
uniform usampler2D nodeFlags;
uniform sampler2D nodePositions;
uniform sampler2D nodeOpacities;
uniform sampler2D labelGate;
`;

const EDGE_LABEL_INPUTS = glsl`${EDGE_INPUTS}
${EDGE_BOUNDARY}
${STRAIGHT_GEOMETRY}
${CURVE_GEOMETRY}
${ROUTE_GEOMETRY}
${edgeAnchor}
`;

/** Transform native label and text-box quads from the shared glyph records. */
export const labelVertex = (edge: boolean): string => glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${PAINT}
${glyphRecord}
${edge ? EDGE_LABEL_INPUTS : NODE_LABEL_INPUTS}
${varyings('out')}
uniform float labelFadePx;
uniform float labelMinPx;

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  Glyph g = glyphAt(uint(gl_InstanceID));
  if (g.owner == ${DEAD_GLYPH}u || zoomDpr < g.zoomMin) return;
  float heightPx = (g.uv0.x < 0.0 ? g.uv0.y : g.size.y) * zoomDpr;
  if (heightPx < labelMinPx) return;

  vec2 anchor;
  vec2 rotation = vec2(cos(g.rotation), sin(g.rotation));
  float fadeBand = labelFadePx;
  float opacity = 1.0;
  ${
    edge
      ? `
    uint owner = g.owner & 0x7fffffffu;
    if ((texelFetch(edgeFlags, address(owner), 0).x & SHOWN) != SHOWN ||
        (texelFetch(nodeFlags, address(g.ends.x), 0).x & SHOWN) != SHOWN ||
        (texelFetch(nodeFlags, address(g.ends.y), 0).x & SHOWN) != SHOWN) return;
    vec4 frame = edgeLabelAnchor(g, owner);
    anchor = frame.xy;
    if ((g.owner & ${GLYPH_ROTATE}u) != 0u) {
      vec2 dir = frame.zw;
      if (dir.x < 0.0 || (dir.x == 0.0 && dir.y < 0.0)) dir = -dir;
      float len = length(dir);
      rotation = len < 1e-6 ? vec2(1.0, 0.0) : dir / len;
    }
  `
      : `
    ivec2 at = address(g.owner);
    if ((texelFetch(nodeFlags, at, 0).x & SHOWN) != SHOWN) return;
    float gate = texelFetch(labelGate, at, 0).x;
    if (gate <= 0.0) return;
    fadeBand *= gate;
    opacity = texelFetch(nodeOpacities, at, 0).x;
    anchor = texelFetch(nodePositions, at, 0).xy;
  `
  }

  float fade = fadeBand > 0.0 ? smoothstep(fadeBand * 0.5, fadeBand, heightPx) : 1.0;
  if (fade <= 0.001) return;
  vec2 t = (quadCorner() + 1.0) * 0.5;
  vec2 local = g.offset + g.size * t;
  vec2 rotated = vec2(rotation.x * local.x - rotation.y * local.y, rotation.y * local.x + rotation.x * local.y);
  gl_Position = vec4(pxToClip(modelToPx(anchor) + rotated * zoomDpr), 0.0, 1.0);
  vUv = mix(max(g.uv0, vec2(0.0)), max(g.uv1, vec2(0.0)), t);
  vColor = unpackColor(g.color);
  vFade = fade * opacity;
  vOutline = unpackColor(g.outlineColor);
  vStroke = g.outlineWidth;
  vSolid = g.uv0.x < 0.0 ? (g.uv1.x == 1.0 ? 2u : 1u) : 0u;
  vLocal = t;
  vQuadPx = g.size * zoomDpr;
  vBorderStyle = uint(max(g.uv1.y, 0.0));
}
`;

/** Shade the R8 glyph SDF or the shared solid text-background records. */
export const labelFragment = (outline: boolean): string => glsl`${HEADER}
${PAINT}
${varyings('in')}
uniform float zoomDpr;
uniform vec2 viewportPx;
uniform sampler2D glyphAtlas;
out vec4 colorOut;
const bool OUTLINE = ${outline ? 'true' : 'false'};

float boxPerimeter(vec2 p, vec2 extent, float radius) {
  const float PI_OVER_2 = 1.57079632679;
  vec2 inner = extent - vec2(radius);
  float c2 = 2.0 * inner.x + PI_OVER_2 * radius;
  float c4 = c2 + 2.0 * inner.y + PI_OVER_2 * radius;
  float c6 = c4 + 2.0 * inner.x + PI_OVER_2 * radius;
  vec2 q = abs(p) - inner;
  if (q.x > 0.0 && q.y > 0.0) {
    float phi = atan(q.y, q.x);
    if (p.x >= 0.0 && p.y < 0.0) return 2.0 * inner.x + (PI_OVER_2 - phi) * radius;
    if (p.x >= 0.0) return c2 + 2.0 * inner.y + phi * radius;
    if (p.y >= 0.0) return c4 + 2.0 * inner.x + (PI_OVER_2 - phi) * radius;
    return c6 + 2.0 * inner.y + phi * radius;
  }
  bool vertical = q.x > 0.0;
  if (q.x <= 0.0 && q.y <= 0.0) vertical = extent.x - abs(p.x) < extent.y - abs(p.y);
  if (vertical) {
    if (p.x >= 0.0) return c2 + clamp(p.y, -inner.y, inner.y) + inner.y;
    return c6 + inner.y - clamp(p.y, -inner.y, inner.y);
  }
  if (p.y < 0.0) return clamp(p.x, -inner.x, inner.x) + inner.x;
  return c4 + inner.x - clamp(p.x, -inner.x, inner.x);
}

float coverAt(float edge, float dist) {
  return 1.0 - smoothstep(edge - 0.75, edge + 0.75, dist);
}

vec4 boxPaint() {
  if (OUTLINE) return vec4(0.0);
  float borderWidth = vStroke * zoomDpr;
  bool bordered = borderWidth > 0.0 && vOutline.a > 0.0;
  float borderHalf = bordered ? borderWidth * 0.5 : 0.0;
  vec2 extent = vQuadPx * 0.5 - vec2(borderHalf);
  vec2 p = (vLocal - 0.5) * vQuadPx;
  float radius = vSolid == 2u ? min(min(extent.x, extent.y) * 0.5, 8.0 * zoomDpr) : 0.0;
  vec2 q = abs(p) - extent + vec2(radius);
  float dist = min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - radius;

  float reach = vBorderStyle == ${STROKE_DOUBLE}u ? borderWidth * 0.625 + 0.75 : borderHalf;
  if (bordered && dist > -reach) {
    if (vBorderStyle == ${STROKE_SOLID}u) {
      float alpha = coverAt(borderHalf, dist) * vOutline.a * vFade;
      return vec4(vOutline.rgb * alpha, alpha);
    }
    float mask;
    float borderEdge = borderHalf;
    if (vBorderStyle == ${STROKE_DOUBLE}u) {
      float e = borderWidth * 0.125;
      float outer = smoothstep(-e - 0.75, -e + 0.75, dist);
      float inner = smoothstep(-5.0 * e - 0.75, -5.0 * e + 0.75, dist) * coverAt(-3.0 * e, dist);
      mask = max(outer, inner);
      borderEdge = e;
    } else {
      vec4 pattern = vBorderStyle == ${STROKE_DOTTED}u ? vec4(1.0) : vec4(4.0, 2.0, 4.0, 2.0);
      float along = boxPerimeter(p, extent, radius) / zoomDpr;
      mask = smoothstep(-0.75, 0.75, dashInsideSd(along, pattern, 0.0) * zoomDpr);
    }
    float aB = coverAt(borderEdge, dist) * vOutline.a;
    float aF = coverAt(0.0, dist) * vColor.a;
    return mix(vec4(vColor.rgb * aF, aF), vec4(vOutline.rgb * aB, aB), mask) * vFade;
  }
  float alpha = coverAt(0.0, dist) * vColor.a * vFade;
  return vec4(vColor.rgb * alpha, alpha);
}

void main() {
  float sdf = texture(glyphAtlas, vUv).r;
  // Match the scene's top-left 2x2 derivative group. GL's window-space
  // derivatives start at the lower row, which changes small glyph edges.
  vec2 pixel = floor(vec2(gl_FragCoord.x, viewportPx.y - gl_FragCoord.y));
  vec2 lane = mod(pixel, 2.0);
  vec2 dx = dFdx(vUv);
  vec2 dy = -dFdy(vUv);
  vec2 first = vUv - lane.x * dx - lane.y * dy;
  float base = textureLod(glyphAtlas, first, 0.0).r;
  float across = textureLod(glyphAtlas, first + dx, 0.0).r;
  float down = textureLod(glyphAtlas, first + dy, 0.0).r;
  float w = max(abs(across - base) + abs(down - base), 1e-4);
  if (vSolid != 0u) {
    colorOut = boxPaint();
    return;
  }
  bool outlined = vStroke > 0.0 && vOutline.a > 0.0;
  if (OUTLINE) {
    float a = outlined ? clamp((sdf - (0.5 - vStroke)) / w + 0.5, 0.0, 1.0) * vOutline.a * vFade : 0.0;
    colorOut = vec4(vOutline.rgb * a, a);
  } else {
    float fill = clamp((sdf - 0.5) / w + 0.5, 0.0, 1.0);
    vec3 color = outlined ? mix(vOutline.rgb, vColor.rgb, fill) : vColor.rgb;
    float a = fill * vColor.a * vFade;
    colorOut = vec4(color * a, a);
  }
}
`;
