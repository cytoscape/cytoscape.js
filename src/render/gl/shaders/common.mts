import { FLAG_ALIVE, FLAG_DRAWN, FLAG_EMPHASIZED } from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';

/** GLSL ES 3.00 header with precision matching the storage columns. */
export const HEADER = glsl`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`;

/** Data texture address, shared by the vertex and fragment shaders. */
export const DATA_ADDRESS = glsl`
uniform uint rowMask;
uniform uint rowShift;

ivec2 address(uint texel) {
  return ivec2(texel & rowMask, texel >> rowShift);
}
`;

/** Geometry, flags, and native window depth for opaque node interiors. */
export const FRAME = glsl`
uniform vec2 viewportPx;
uniform vec2 panPx;
uniform float zoomDpr;
uniform float hidePx;
uniform float nodeLodPx;
uniform int emphasisPass;

const uint SHOWN = ${FLAG_ALIVE | FLAG_DRAWN}u;
const float NODE_Z = 0.0; // window depth 0.5 in WebGL's [-1, 1] clip interval
bool shownInTier(uint flags) {
  return (flags & SHOWN) == SHOWN && (emphasisPass == 0 ||
    ((flags & ${FLAG_EMPHASIZED}u) != 0u) == (emphasisPass == 2));
}


vec2 modelToPx(vec2 p) {
  return p * zoomDpr + panPx;
}

vec2 pxToClip(vec2 p) {
  return vec2(p.x / viewportPx.x * 2.0 - 1.0, 1.0 - p.y / viewportPx.y * 2.0);
}

bool withinViewport(vec2 center, vec2 extent) {
  return all(greaterThanEqual(center + extent, vec2(0.0))) &&
    all(lessThanEqual(center - extent, viewportPx));
}

vec2 quadCorner() {
  return vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
}

vec3 nodeLod(vec2 halfSize) {
  float maxDim = max(halfSize.x, halfSize.y) * 2.0;
  if (maxDim < hidePx) {
    return vec3(hidePx * 0.5, hidePx * 0.5, max(maxDim / hidePx, 0.05));
  }
  return vec3(halfSize, 1.0);
}
`;

/** Unpack the model's little-endian RGBA bytes and resolve dash phase. */
export const PAINT = glsl`
vec4 unpackColor(uint packedColor) {
  uvec4 rgba = (uvec4(packedColor) >> uvec4(0, 8, 16, 24)) & uvec4(255);
  return vec4(rgba) / 255.0;
}

float dashInsideSd(float u, vec4 pattern, float offset) {
  float period = max(pattern.x + pattern.y + pattern.z + pattern.w, 1e-4);
  float x = fract((u + offset) / period) * period;
  float sd = min(x, pattern.x - x);
  float x2 = x - (pattern.x + pattern.y);
  sd = max(sd, min(x2, pattern.z - x2));
  float wrapped = x - period;
  return max(sd, min(wrapped, pattern.x - wrapped));
}
`;

/** sRGB interpolation over an eight-word packed gradient record. */
export const GRADIENT_STOPS = glsl`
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
`;
