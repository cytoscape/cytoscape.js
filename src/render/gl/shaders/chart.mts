import {
  CHART_BAR,
  CHART_BAR_DOMAIN_MAX_WORD,
  CHART_BAR_DOMAIN_MIN_WORD,
  CHART_COUNT_WORD,
  CHART_HEADER,
  CHART_HEAT_STRIP,
  CHART_PIE,
  CHART_RADIAL_HEAT,
  CHART_VALUE_WORDS,
} from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';
import { NODE_SURFACE_FRAGMENT, nodeSurfaceVertex } from './node-surface.mjs';

/** Chart quads share node cull and border geometry with background images. */
export const CHART_VERTEX = nodeSurfaceVertex('chartRefs');

/** Resolve signed bars, heat regions and cumulative stops from integer records. */
export const CHART_FRAGMENT = glsl`${NODE_SURFACE_FRAGMENT}
uniform usampler2D chartRefs;
uniform usampler2D chartBlob;
const float TAU = 6.28318530718;

uint word(uint at) {
  return texelFetch(chartBlob, address(at), 0).x;
}

uint valueAt(uint off, uint i) {
  return off + ${CHART_HEADER}u + i * ${CHART_VALUE_WORDS}u;
}

vec4 chartColor(uint off, uint n, uint i) {
  if (i >= n) return vec4(0.0);
  vec4 c = unpackColor(word(valueAt(off, i) + 1u));
  return vec4(c.rgb * c.a, c.a);
}

float chartStop(uint off, uint i) {
  return uintBitsToFloat(word(valueAt(off, i)));
}

bool validValue(uint off, uint n, uint i) {
  return (word(valueAt(off, n) + i / 32u) & (1u << (i % 32u))) != 0u;
}

vec4 barColor(uint off, uint n, vec2 extent, bool horizontal, vec2 aa) {
  float rangeMin = uintBitsToFloat(word(off + ${CHART_BAR_DOMAIN_MIN_WORD}u));
  float rangeMax = uintBitsToFloat(word(off + ${CHART_BAR_DOMAIN_MAX_WORD}u));
  if (!(rangeMax > rangeMin)) return vec4(0.0);
  vec2 p = horizontal ? vLocal.yx : vLocal;
  vec2 box = horizontal ? extent.yx : extent;
  vec2 w = horizontal ? aa.yx : aa;
  float t = (p.x + box.x) / max(2.0 * box.x, 1e-4);
  uint index = min(uint(floor(clamp(t, 0.0, 0.99999994) * float(n))), n - 1u);
  if (!validValue(off, n, index)) return vec4(0.0);

  float value = chartStop(off, index);
  if (isnan(value)) return vec4(0.0);
  float zero = clamp(0.0, rangeMin, rangeMax);
  float span = rangeMax - rangeMin;
  float a = clamp((zero - rangeMin) / span, 0.0, 1.0) * 2.0 * box.y;
  float b = clamp((value - rangeMin) / span, 0.0, 1.0) * 2.0 * box.y;
  float crossHalf = box.x / float(n) * 0.44;
  float center = (float(index) + 0.5) * 2.0 * box.x / float(n);
  float cross = abs(p.x + box.x - center);
  float height = horizontal ? p.y + box.y : box.y - p.y;
  float distance = min(height - min(a, b), max(a, b) - height);
  float mask = (1.0 - smoothstep(crossHalf - w.x, crossHalf, cross)) * smoothstep(-w.y, w.y, distance);
  return chartColor(off, n, index) * mask;
}

vec4 regionColor(uint off, uint n, float t, float scale, bool wrap, bool equalRegions) {
  uint k;
  float lower;
  float upper;
  float total = 1.0;
  if (equalRegions) {
    k = min(uint(floor(clamp(t, 0.0, 0.99999994) * float(n))), n - 1u);
    lower = float(k) / float(n);
    upper = float(k + 1u) / float(n);
  } else {
    uint lo = 0u;
    uint hi = n;
    while (lo < hi) {
      uint mid = lo + (hi - lo) / 2u;
      if (t < chartStop(off, mid)) hi = mid;
      else lo = mid + 1u;
    }
    k = lo;
    total = chartStop(off, n - 1u);
    lower = k == 0u ? 0.0 : chartStop(off, k - 1u);
    upper = k == n ? 1.0 : chartStop(off, k);
  }

  vec4 color = chartColor(off, n, k);
  float dLower = (t - lower) * scale;
  float dUpper = (upper - t) * scale;
  if (dLower < 0.5) {
    if (equalRegions && k == 0u && !wrap) return color;
    uint prev = k > 0u ? k - 1u : (wrap && total >= 0.999 ? n - 1u : n);
    return mix(chartColor(off, n, prev), color, clamp(0.5 + dLower, 0.0, 1.0));
  }
  if (dUpper < 0.5 && k < n) {
    if (equalRegions && k + 1u == n && !wrap) return color;
    uint next = equalRegions && wrap && k + 1u == n ? 0u : k + 1u;
    return mix(color, chartColor(off, n, next), clamp(0.5 - dUpper, 0.0, 1.0));
  }
  return color;
}

void main() {
  ivec2 at = address(vSlot);
  vec2 nodeHalf = texelFetch(sizes, at, 0).xy * 0.5;
  vec2 clip = clipDistances(at, nodeHalf);
  float aaClip = max(fwidth(clip.x), 1e-4);
  float coverage = 1.0 - smoothstep(clip.y - aaClip, clip.y, clip.x);
  float r = length(vLocal);
  float aaRadius = max(fwidth(r), 1e-4);
  vec2 aa = max(fwidth(vLocal), vec2(1e-4));
  if (coverage <= 0.0) discard;

  uint off = texelFetch(chartRefs, at, 0).x - 1u;
  uint count = word(off + ${CHART_COUNT_WORD}u);
  if (count == 0u) discard;
  uint kind = word(off);
  float size = uintBitsToFloat(word(off + 1u));
  bool horizontal = word(off + 4u) == 1u;
  vec2 extent = nodeHalf * size;
  vec4 color;
  if (kind == ${CHART_BAR}u) {
    color = barColor(off, count, extent, horizontal, aa);
  } else {
    float t;
    float scale;
    float mask;
    bool radial = kind == ${CHART_PIE}u || kind == ${CHART_RADIAL_HEAT}u;
    if (radial) {
      float radius = min(extent.x, extent.y);
      float hole = radius * uintBitsToFloat(word(off + 2u));
      mask = 1.0 - smoothstep(radius - aaRadius, radius, r);
      if (hole > 0.0) mask *= smoothstep(hole - aaRadius, hole, r);
      t = fract((atan(vLocal.x, -vLocal.y) - uintBitsToFloat(word(off + 3u))) / TAU);
      scale = max(r, 1e-3) * TAU * zoomDpr;
    } else {
      vec2 masks = 1.0 - smoothstep(extent - aa, extent, abs(vLocal));
      mask = masks.x * masks.y;
      float halfAxis = horizontal ? extent.x : extent.y;
      t = ((horizontal ? vLocal.x : vLocal.y) + halfAxis) / max(halfAxis * 2.0, 1e-4);
      scale = halfAxis * 2.0 * zoomDpr;
    }
    if (mask <= 0.0) discard;
    bool heat = kind == ${CHART_HEAT_STRIP}u || kind == ${CHART_RADIAL_HEAT}u;
    color = regionColor(off, count, t, scale, radial, heat) * mask;
  }
  color *= coverage * texelFetch(opacities, at, 0).x;
  if (color.a <= 0.004) discard;
  colorOut = color;
}
`;
