import {
  ANNOTATION_STAR6,
  ANNOTATION_STAR6_POINTS,
} from '../../../annotation-shapes.mjs';
import { ANNOTATION_STRIDE } from '../../annotation-records.mjs';
import { glsl } from '../glsl.mjs';
import { ARROW_SDF } from './arrow-sdf.mjs';
import { DATA_ADDRESS, FRAME, HEADER } from './common.mjs';
import { NODE_SDF } from './node-sdf.mjs';

const records = glsl`
uniform sampler2D annotationRecords;

vec4 annotationWord(uint instance, uint slot) {
  return texelFetch(annotationRecords, address(instance * ${ANNOTATION_STRIDE / 4}u + slot), 0);
}
`;

const star6 = Array.from(
  { length: ANNOTATION_STAR6_POINTS.length / 2 },
  (_, i) =>
    `vec2(${ANNOTATION_STAR6_POINTS[i * 2].toFixed(8)}, ${ANNOTATION_STAR6_POINTS[i * 2 + 1].toFixed(8)})`,
).join(', ');

/** Expand the packed CPU instances through a single indexed corner quad. */
export const ANNOTATION_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${records}
uniform uint firstInstance;
out vec2 vUv;
out vec2 vLocal;
flat out uint vInstance;

void main() {
  vInstance = firstInstance + uint(gl_InstanceID);
  vec4 box = annotationWord(vInstance, 0u);
  vec4 info = annotationWord(vInstance, 3u);
  vec4 uv = annotationWord(vInstance, 4u);
  vec2 corner = quadCorner();
  float margin = info.x == 1.0 || info.x == 3.0 ? 0.0 : 1.0 / zoomDpr + info.z * 0.5;
  vec2 local = corner * (box.zw * 0.5 + margin);
  float cs = cos(info.w);
  float sn = sin(info.w);
  vec2 model = box.xy + vec2(local.x * cs - local.y * sn, local.x * sn + local.y * cs);
  gl_Position = vec4(pxToClip(modelToPx(model)), 0.9, 1.0);
  vLocal = local * zoomDpr;
  vUv = mix(uv.xy, uv.zw, (corner + 1.0) * 0.5);
}
`;

/** Draw the selected body, path segment, arrowhead, caption glyph or image. */
export const ANNOTATION_FRAGMENT = glsl`${HEADER}
${DATA_ADDRESS}
uniform vec2 viewportPx;
uniform float zoomDpr;
${records}
${NODE_SDF}
${ARROW_SDF}
uniform sampler2D glyphAtlas;
uniform usampler2D imageTable;
uniform bool imagePaint;
uniform highp sampler2DArray tier0;
uniform highp sampler2DArray tier1;
uniform highp sampler2DArray tier2;
in vec2 vUv;
in vec2 vLocal;
flat in uint vInstance;
out vec4 colorOut;

float star6SD(vec2 p, vec2 extent) {
  vec2 points[12] = vec2[12](${star6});
  float distance = 1e12;
  float signOf = 1.0;
  int prev = 11;
  for (int i = 0; i < 12; i++) {
    vec2 a = points[i] * extent;
    vec2 b = points[prev] * extent;
    vec2 edge = b - a;
    vec2 w = p - a;
    vec2 v = w - edge * clamp(dot(w, edge) / dot(edge, edge), 0.0, 1.0);
    distance = min(distance, dot(v, v));
    bool c1 = p.y >= a.y;
    bool c2 = p.y < b.y;
    bool c3 = edge.x * w.y > edge.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) signOf = -signOf;
    prev = i;
  }
  return signOf * sqrt(distance);
}

float glyphCoverage() {
  vec2 lane = mod(floor(vec2(gl_FragCoord.x, viewportPx.y - gl_FragCoord.y)), 2.0);
  vec2 dx = dFdx(vUv);
  vec2 dy = -dFdy(vUv);
  vec2 first = vUv - lane.x * dx - lane.y * dy;
  float sampleAt = textureLod(glyphAtlas, vUv, 0.0).r;
  float base = textureLod(glyphAtlas, first, 0.0).r;
  float across = textureLod(glyphAtlas, first + dx, 0.0).r;
  float down = textureLod(glyphAtlas, first + dy, 0.0).r;
  float aa = max(abs(across - base) + abs(down - base), 1e-4);
  return smoothstep(0.5 - aa, 0.5 + aa, sampleAt);
}

vec4 imageColor(uint id, float opacity) {
  uvec4 row = texelFetch(imageTable, address(id), 0);
  if ((row.x & 3u) != 1u) return vec4(0.0);
  uint tier = (row.x >> 2u) & 3u;
  float layer = float(row.x >> 4u);
  vec2 p = vUv * vec2(row.z & 65535u, row.z >> 16u);
  vec4 rgba;
  if (tier == 0u) rgba = textureLod(tier0, vec3(p / vec2(textureSize(tier0, 0).xy), layer), 0.0);
  else if (tier == 1u) rgba = textureLod(tier1, vec3(p / vec2(textureSize(tier1, 0).xy), layer), 0.0);
  else rgba = textureLod(tier2, vec3(p / vec2(textureSize(tier2, 0).xy), layer), 0.0);
  return rgba * opacity;
}

void main() {
  vec4 fill = annotationWord(vInstance, 1u);
  vec4 info = annotationWord(vInstance, 3u);
  vec4 extra = annotationWord(vInstance, 6u);
  float mode = info.x;
  if (mode == 1.0) {
    float alpha = glyphCoverage() * fill.a;
    colorOut = vec4(fill.rgb * alpha, alpha);
  } else if (mode == 3.0) {
    colorOut = imagePaint ? imageColor(uint(extra.x), fill.a) : vec4(0.0);
  } else if (mode == 4.0) {
    float sd = arrowSD(uint(info.y), vLocal, extra.z * zoomDpr, extra.w);
    float alpha = (1.0 - smoothstep(-0.5, 0.5, sd)) * fill.a;
    colorOut = vec4(fill.rgb * alpha, alpha);
  } else {
    vec2 extent = annotationWord(vInstance, 0u).zw * zoomDpr * 0.5;
    if (mode == 2.0 && extra.y > 0.0) {
      float period = (extra.y == 2.0 ? 4.0 : 12.0) * zoomDpr;
      if (fract((vLocal.x + extent.x + extra.z * zoomDpr) / period) > 0.5) discard;
    }
    uint shape = uint(info.y);
    float radius = min(min(extent.x, extent.y) * 0.5, 8.0 * zoomDpr);
    float distance = shape == ${ANNOTATION_STAR6}u ? star6SD(vLocal, extent) :
      nodeSD(shape, vLocal, max(extent, vec2(1e-4)), radius, 0u, zoomDpr);
    float border = info.z * zoomDpr;
    float outer = 1.0 - smoothstep(-0.5, 0.5, distance - border * 0.5);
    float inner = 1.0 - smoothstep(-0.5, 0.5, distance + border * 0.5);
    vec4 stroke = annotationWord(vInstance, 2u);
    float fillA = fill.a * inner;
    float strokeA = stroke.a * max(0.0, outer - inner);
    colorOut = vec4(fill.rgb * fillA + stroke.rgb * strokeA, fillA + strokeA);
  }
}
`;
