import { glsl } from '../glsl.mjs';
import {
  DATA_ADDRESS,
  FRAME,
  GRADIENT_STOPS,
  HEADER,
  PAINT,
} from './common.mjs';
import {
  EDGE_BOUNDARY,
  EDGE_INPUTS,
  STRAIGHT_GEOMETRY,
} from './edge-geometry.mjs';

/** Inputs and outputs shared by the straight and curved stroke programs. */
export const edgeVaryings = (io: 'in' | 'out'): string => glsl`
${io} float vAcrossPx;
${io} float vHalfWidth;
${io} float vAlong;
flat ${io} float vTotalLength;
flat ${io} float vAlphaComp;
flat ${io} uint vInstanceSlot;
flat ${io} uint vTriangleLine;
flat ${io} uint vCasing;
`;

/** Extrude straight, haystack and triangle spans, including paired casing. */
export const EDGE_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${EDGE_INPUTS}
${EDGE_BOUNDARY}
${STRAIGHT_GEOMETRY}
uniform int edgePass; // line, paired, underlay, overlay
uniform usampler2D layerRecord;
${edgeVaryings('out')}

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  uint instance = uint(gl_InstanceID);
  bool paired = edgePass == 1;
  bool casing = paired && (instance & 1u) == 0u;
  bool layer = edgePass >= 2;
  bool underlay = edgePass == 2;
  uint slot = paired ? instance >> 1u : instance;
  EdgeInput edge;
  if (!readEdge(slot, false, edge)) return;

  float widthPx = edge.widthPx;
  if (casing || layer) {
    uvec4 record = texelFetch(layerRecord, address(slot), 0);
    if ((record.x >> 24u) == 0u) return;
    widthPx = float(record.y) / 256.0 * zoomDpr;
  }

  vec4 params = texelFetch(curveParams, address(slot), 0);
  bool triangleLine = params.w == TRIANGLE_LINE;
  vec4 span;
  if (params.w == HAYSTACK) {
    haystackOffsets(edge, params);
    span = vec4(edge.a, edge.b);
  } else {
    vec2 d = edge.b - edge.a;
    span = boundarySpan(edge, d / max(length(d), 1e-6));
    if (!triangleLine) span = trimmedSpan(edge, span, edgePass != 3);
  }

  vec2 a = modelToPx(span.xy);
  vec2 b = modelToPx(span.zw);
  float lengthPx = max(length(b - a), 1e-4);
  vec2 dir = (b - a) / lengthPx;
  vec2 normal = vec2(-dir.y, dir.x);
  vec2 corner = quadCorner();
  float t = (corner.x + 1.0) * 0.5;
  float halfWidth = widthPx * 0.5 * (triangleLine ? 1.0 - t : 1.0);
  float across = corner.y * (halfWidth + 1.0 + pickPadPx);
  float capShift = 0.0;

  if (layer && !triangleLine) {
    uint butt = underlay && params.w != HAYSTACK ? underlayButtEnds(edge.widthBits.y) : 0u;
    bool source = corner.x < 0.0;
    uint mask = source ? 1u : 2u;
    if ((butt & mask) == 0u) capShift = corner.x * (widthPx * 0.5 + 1.0);
  }

  vAcrossPx = across;
  vHalfWidth = halfWidth;
  vAlong = layer ? t * lengthPx + capShift : t * (lengthPx / zoomDpr);
  vTotalLength = layer ? lengthPx : max(lengthPx / zoomDpr, 1e-4);
  vAlphaComp = edge.alphaComp;
  vInstanceSlot = slot;
  vTriangleLine = triangleLine ? 1u : 0u;
  vCasing = casing ? 1u : 0u;
  gl_Position = vec4(pxToClip(mix(a, b, t) + dir * capShift + normal * across), EDGE_Z, 1.0);
}
`;

/** Shade line bodies, solid casing and round-capped edge layers. */
export const edgeFragment = (atomic = false): string => glsl`${HEADER}
${DATA_ADDRESS}
${PAINT}
${GRADIENT_STOPS}
uniform int edgePass;
uniform usampler2D layerRecord;
uniform usampler2D lineColors;
uniform sampler2D edgeOpacities;
uniform usampler2D lineStyles;
uniform sampler2D dashPatterns;
uniform sampler2D dashMetas;
uniform usampler2D edgeGradients;
uniform bool hasGradients;
uniform float zoomDpr;
uniform float edgeDim;

${edgeVaryings('in')}
out vec4 colorOut;

float strokeCoverage(float halfWidth, float distancePx) {
  return 1.0 - smoothstep(halfWidth - 0.75, halfWidth + 0.75, distancePx);
}

float dashCoverage(float u, float v, float halfWidth, vec4 pat, vec2 meta) {
  float insidePx = dashInsideSd(u, pat, meta.x) * zoomDpr;
  if (meta.y == 1.0) return strokeCoverage(halfWidth, length(vec2(max(-insidePx, 0.0), v)));
  float shifted = meta.y == 2.0 ? insidePx + halfWidth : insidePx;
  return smoothstep(-0.75, 0.75, shifted) * strokeCoverage(halfWidth, abs(v));
}

void main() {
  uint slot = vInstanceSlot;
  ivec2 at = address(slot);
  float across = vAcrossPx;
  float halfWidth = vHalfWidth;
  float along = vAlong;
  float total = vTotalLength;
  bool triangleLine = vTriangleLine != 0u;
  vec4 color;
  float alpha;
  if (edgePass >= 2 || vCasing != 0u) {
    color = unpackColor(texelFetch(layerRecord, at, 0).x);
    float past = edgePass >= 2 && !triangleLine ? max(max(-along, along - total), 0.0) : 0.0;
    alpha = color.a * strokeCoverage(halfWidth, length(vec2(past, across)));
  } else {
    color = unpackColor(texelFetch(lineColors, at, 0).x);
    uvec4 first = hasGradients ? texelFetch(edgeGradients, address(slot * 2u), 0) : uvec4(0u);
    uint kind = first.x & 3u;
    if (kind != 0u) {
      float t = along / max(total, 1e-4);
      if (kind == 2u) t = abs(t - 0.5) * 2.0;
      color = gradientColorAt(first, texelFetch(edgeGradients, address(slot * 2u + 1u), 0), clamp(t, 0.0, 1.0));
    }
    uint style = texelFetch(lineStyles, at, 0).x;
    float coverage;
    if (!triangleLine && style != 0u) {
      vec4 pattern = style == 2u ? vec4(1.0) : texelFetch(dashPatterns, at, 0);
      coverage = dashCoverage(along, across, halfWidth, pattern, texelFetch(dashMetas, at, 0).xy);
    } else {
      coverage = strokeCoverage(halfWidth, abs(across));
    }
    alpha = color.a * texelFetch(edgeOpacities, at, 0).x * vAlphaComp * (1.0 - edgeDim) * coverage;
  }
  ${atomic ? 'if (alpha <= 0.0) discard;' : ''}
  colorOut = vec4(color.rgb * alpha, alpha);
}
`;
