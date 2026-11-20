import {
  BORDER_STYLE_SHIFT,
  FLAG_PARENT,
  OUTLINE_STYLE_SHIFT,
  SHAPE_CONCAVE_HULL,
  SHAPE_CONVEX_HULL,
  SHAPE_MASK,
  SHAPE_POLYGON_CUSTOM,
  SHAPE_ROUND_CONVEX_HULL,
  SHAPE_SHIFT,
  STROKE_DASHED,
  STROKE_DOTTED,
  STROKE_DOUBLE,
  STROKE_STYLE_MASK,
} from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';
import { BORDER_GEOMETRY, NODE_PERIM, NODE_SDF } from './node-sdf.mjs';

// Shared by the body and depth programs. Ghosts and outlines expand the
// same quad used by the viewport admission test. No visible-list upload.
const BODY_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${BORDER_GEOMETRY}
uniform sampler2D positions;
uniform sampler2D sizes;
uniform usampler2D flags;
uniform sampler2D borderWidths;
uniform usampler2D borderGeometry;
uniform sampler2D ghosts;
uniform sampler2D dashPatterns;
uniform sampler2D dashMeta;
uniform int nodePass; // leaf, parent, ghost, depth
layout(location = 0) in uint parentSlot;

out vec2 localPx;
flat out vec2 halfPx;
flat out float alphaComp;
flat out uint instanceSlot;
flat out vec4 dashPattern;
flat out float dashOffset;

void main() {
  bool parent = nodePass == 1;
  bool ghost = nodePass == 2;
  bool depth = nodePass == 3;
  uint slot = parent ? parentSlot : uint(gl_InstanceID);
  ivec2 at = address(slot);
  uint flag = texelFetch(flags, at, 0).x;
  // Degenerate primitive before fetching any other columns.
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  if ((flag & SHOWN) != SHOWN ||
      (!ghost && ((flag & ${FLAG_PARENT}u) != 0u) != parent)) return;

  vec4 g = ghost ? texelFetch(ghosts, at, 0) : vec4(0.0, 0.0, 1.0, 1.0);
  if (g.w == 0.0 || g.z <= 0.0) return;
  vec3 lod = nodeLod(texelFetch(sizes, at, 0).xy * 0.5 * zoomDpr);
  if (depth && (lod.z < 1.0 || max(lod.x, lod.y) < 2.0)) return;

  vec2 center = modelToPx(texelFetch(positions, at, 0).xy + g.xy);
  float outside = 0.0;
  if (!depth) {
    uvec4 geom = texelFetch(borderGeometry, at, 0);
    outside = borderOutward(geom.y & 0xffu, texelFetch(borderWidths, at, 0).x * zoomDpr);
    if ((geom.z >> 24u) != 0u) {
      vec2 wo = outlineWO(geom.w, zoomDpr);
      outside += wo.y * 0.5 + wo.x;
    }
  }
  vec2 ext = lod.xy + vec2(2.0 + outside);
  if (!withinViewport(center, ext)) return;

  localPx = quadCorner() * ext;
  halfPx = lod.xy;
  alphaComp = lod.z * clamp(g.z, 0.0, 1.0);
  instanceSlot = slot;
  dashPattern = texelFetch(dashPatterns, at, 0);
  dashOffset = texelFetch(dashMeta, at, 0).x;
  gl_Position = vec4(pxToClip(center + localPx), NODE_Z, 1.0);
}
`;

const NODE_FRAGMENT_HEAD = glsl`${HEADER}
${DATA_ADDRESS}
${PAINT}
${BORDER_GEOMETRY}
${NODE_SDF}

uniform usampler2D fillColors;
uniform usampler2D borderColors;
uniform sampler2D borderWidths;
uniform sampler2D opacities;
uniform usampler2D gradients;
uniform usampler2D borderGeometry;
uniform float zoomDpr;
uniform float nodeLodPx;

in vec2 localPx;
flat in vec2 halfPx;
flat in float alphaComp;
flat in uint instanceSlot;
out vec4 colorOut;

bool plainNode() {
  return max(halfPx.x, halfPx.y) * 2.0 < nodeLodPx;
}

uint nodeShape(uint word, bool plain) {
  return plain ? 0u : (word >> ${SHAPE_SHIFT}u) & ${SHAPE_MASK}u;
}

vec2 shapeHalf(bool plain) {
  return plain ? vec2(max(halfPx.x, halfPx.y)) : halfPx;
}
`;

/** Vertex shader for node bodies, ghosts, parents and the depth prepass. */
export const NODE_VERTEX = BODY_VERTEX;

/** Premultiplied fill, border and outline shader shared by nodes and ghosts. */
export const NODE_FRAGMENT = glsl`${NODE_FRAGMENT_HEAD}
${NODE_PERIM}
flat in vec4 dashPattern;
flat in float dashOffset;

float gradientStopPos(uvec4 stops, uint i) {
  if (i == 4u) return float(stops.w & 0xffu) / 255.0;
  return float((stops.z >> (i * 8u)) & 0xffu) / 255.0;
}

vec4 gradientColorAt(uvec4 first, uvec4 last, float t) {
  uint count = (first.x >> 5u) & 7u;
  if (count == 0u) return vec4(0.0);
  float prevPos = gradientStopPos(last, 0u);
  vec4 prevColor = unpackColor(first.y);
  if (count == 1u || t <= prevPos) return prevColor;

  for (uint i = 1u; i < count; i++) {
    float pos = gradientStopPos(last, i);
    uint word = i < 3u ? first[1u + i] : last[i - 3u];
    vec4 color = unpackColor(word);
    if (t <= pos) {
      return mix(prevColor, color, (t - prevPos) / max(pos - prevPos, 1e-5));
    }
    prevPos = pos;
    prevColor = color;
  }
  return prevColor;
}

vec2 gradientDir(uint id) {
  switch (id) {
    case 1u: return vec2(0.0, -1.0);
    case 2u: return vec2(-1.0, 0.0);
    case 3u: return vec2(1.0, 0.0);
    case 4u: return normalize(vec2(1.0, 1.0));
    case 5u: return normalize(vec2(-1.0, 1.0));
    case 6u: return normalize(vec2(1.0, -1.0));
    case 7u: return normalize(vec2(-1.0, -1.0));
    default: return vec2(0.0, 1.0);
  }
}

void main() {
  ivec2 at = address(instanceSlot);
  uvec4 geom = texelFetch(borderGeometry, at, 0);
  bool plain = plainNode();
  uint shape = nodeShape(geom.y, plain);
  vec2 halfSize = shapeHalf(plain);
  float radius = cornerLengthPx(shape, geom.x, halfSize, zoomDpr);
  float sd = nodeSD(shape, localPx, halfSize, radius, geom.x, zoomDpr);
  vec4 color = unpackColor(texelFetch(fillColors, at, 0).x);

  if (!plain) {
    uvec4 first = texelFetch(gradients, address(instanceSlot * 2u), 0);
    uint kind = first.x & 3u;
    if (kind != 0u) {
      float t;
      if (kind == 2u) {
        t = length(localPx) / max(halfSize.x, halfSize.y);
      } else {
        vec2 dir = gradientDir((first.x >> 2u) & 7u);
        t = (dot(localPx, dir) / max(dot(halfSize, abs(dir)), 1e-4) + 1.0) * 0.5;
      }
      uvec4 last = texelFetch(gradients, address(instanceSlot * 2u + 1u), 0);
      color = gradientColorAt(first, last, clamp(t, 0.0, 1.0));
    }
  }

  float boundary = 0.0;
  float stripeKeep = 1.0;
  float borderWidth = plain ? 0.0 : texelFetch(borderWidths, at, 0).x * zoomDpr;
  float bOut = borderOutward(geom.y & 0xffu, borderWidth);
  vec4 dashed = vec4(0.0);
  bool useDash = false;

  if (borderWidth > 0.0 && sd > bOut - borderWidth) {
    uint style = (geom.y >> ${BORDER_STYLE_SHIFT}u) & ${STROKE_STYLE_MASK}u;
    vec4 border = unpackColor(texelFetch(borderColors, at, 0).x);

    if (style == ${STROKE_DASHED}u || style == ${STROKE_DOTTED}u) {
      bool dotted = style == ${STROKE_DOTTED}u;
      vec4 pattern = dotted ? vec4(1.0) : dashPattern;
      float offset = dotted ? 0.0 : dashOffset;
      float u = perimeterCoord(shape, localPx, halfSize, radius, geom.x, zoomDpr) / zoomDpr;
      float mask = smoothstep(-0.75, 0.75, dashInsideSd(u, pattern, offset) * zoomDpr);
      float aBorder = (1.0 - smoothstep(bOut - 0.75, bOut + 0.75, sd)) * border.a;
      float aFill = (1.0 - smoothstep(-0.75, 0.75, sd)) * color.a;
      dashed = mix(vec4(color.rgb * aFill, aFill), vec4(border.rgb * aBorder, aBorder), mask);
      useDash = true;
    } else {
      color = border;
      boundary = bOut;
      if (style == ${STROKE_DOUBLE}u) {
        float s1 = bOut - borderWidth * (2.0 / 3.0);
        float s2 = bOut - borderWidth * (1.0 / 3.0);
        stripeKeep = 1.0 - smoothstep(s1 - 0.75, s1 + 0.75, sd) *
          (1.0 - smoothstep(s2 - 0.75, s2 + 0.75, sd));
      }
    }
  }

  float mul = texelFetch(opacities, at, 0).x * alphaComp;
  float alpha = (1.0 - smoothstep(boundary - 0.75, boundary + 0.75, sd)) * color.a;
  vec4 paint = (useDash ? dashed : vec4(color.rgb * alpha, alpha)) * mul * stripeKeep;

  if (!plain && (geom.z >> 24u) != 0u) {
    vec2 wo = outlineWO(geom.w, zoomDpr);
    float inner = bOut + wo.y * 0.5;
    vec4 outline = unpackColor(geom.z);
    float ring = smoothstep(inner - 0.75, inner + 0.75, sd) *
      (1.0 - smoothstep(inner + wo.x - 0.75, inner + wo.x + 0.75, sd));
    uint style = (geom.y >> ${OUTLINE_STYLE_SHIFT}u) & ${STROKE_STYLE_MASK}u;

    if (style == ${STROKE_DASHED}u || style == ${STROKE_DOTTED}u) {
      vec4 pattern = style == ${STROKE_DOTTED}u ? vec4(1.0) : vec4(4.0, 2.0, 4.0, 2.0);
      float outset = inner + wo.x * 0.5;
      vec2 oHalf = halfSize + vec2(outset);
      float oRadius = radius;
      if (shape == 2u || (shape >= 4u && shape <= 16u) || shape == ${SHAPE_POLYGON_CUSTOM}u ||
          shape == ${SHAPE_CONVEX_HULL}u || shape == ${SHAPE_ROUND_CONVEX_HULL}u || shape == ${SHAPE_CONCAVE_HULL}u) {
        oHalf = halfSize + vec2(outset, outset * halfSize.y / max(halfSize.x, 1e-6));
      } else if (shape == 3u || shape == 25u) {
        oRadius += outset;
      } else if (shape == 17u) {
        oRadius += outset * 0.5;
      }
      float u = perimeterCoord(shape, localPx, oHalf, oRadius, geom.x, zoomDpr) / zoomDpr;
      ring *= smoothstep(-0.75, 0.75, dashInsideSd(u, pattern, 0.0) * zoomDpr);
    }
    float a = ring * mul * outline.a;
    paint += vec4(outline.rgb * a, a);
  }

  colorOut = paint;
}
`;

/** Depth-only interior of fully opaque leaf nodes. */
export const NODE_DEPTH_FRAGMENT = glsl`${NODE_FRAGMENT_HEAD}

bool nodeInterior(uint shape, vec2 p, vec2 halfSize, float margin, float radius, uint polyRef) {
  float axis = min(halfSize.x, halfSize.y);
  if (axis <= margin) return false;
  if (shape == 2u) {
    vec2 d = abs(p) - (halfSize - vec2(margin));
    return max(d.x, d.y) <= 0.0;
  }
  if (shape == 3u) return roundRectangleSD(p, halfSize, min(radius, axis)) <= -margin;
  if (shape == 0u || shape == 1u) {
    vec2 q = p / halfSize;
    float limit = 1.0 - margin / axis;
    return dot(q, q) <= limit * limit;
  }
  return nodeSD(shape, p, halfSize, radius, polyRef, zoomDpr) <= -margin;
}

void main() {
  ivec2 at = address(instanceSlot);
  uint fill = texelFetch(fillColors, at, 0).x;
  uint border = texelFetch(borderColors, at, 0).x;
  float bw = texelFetch(borderWidths, at, 0).x * zoomDpr;
  uvec4 geom = texelFetch(borderGeometry, at, 0);
  uint style = (geom.y >> ${BORDER_STYLE_SHIFT}u) & ${STROKE_STYLE_MASK}u;
  uint gradient = texelFetch(gradients, address(instanceSlot * 2u), 0).x;

  if (texelFetch(opacities, at, 0).x * alphaComp < 1.0 ||
      (fill >> 24u) < 255u ||
      (bw > 0.0 && ((border >> 24u) < 255u || style == ${STROKE_DOUBLE}u)) ||
      (gradient & 3u) != 0u) discard;

  bool plain = plainNode();
  uint shape = nodeShape(geom.y, plain);
  vec2 halfSize = shapeHalf(plain);
  float radius = cornerLengthPx(shape, geom.x, halfSize, zoomDpr);
  if (!nodeInterior(shape, localPx, halfSize, 1.5, radius, geom.x)) discard;
  colorOut = vec4(0.0); // masked by the prepass
}
`;
