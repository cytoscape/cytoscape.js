import {
  IMAGE_READY,
  IMAGE_TIER_SIZES,
  SDF_IMAGE_SIZE,
} from '../../../image-registry.mjs';
import { SDF_RADIUS } from '../../glyph-atlas.mjs';
import { glsl } from '../glsl.mjs';
import { NODE_SURFACE_FRAGMENT, nodeSurfaceVertex } from './node-surface.mjs';

const imageRecords = glsl`
uniform sampler2D imageBlob;
uniform usampler2D imageTable;
const uint IMAGE_STRIDE = 13u;

struct ImageRecord {
  uint entry;
  uint flags;
  float opacity;
  vec4 placement;
  vec2 size;
  uint units;
  vec4 tint;
  float factor;
};

float imageWord(uint at) {
  return texelFetch(imageBlob, address(at), 0).x;
}

ImageRecord imageRecord(uint offset, uint index) {
  uint at = offset + index * IMAGE_STRIDE;
  vec2 packedTint = vec2(imageWord(at + 10u), imageWord(at + 11u));
  vec2 high = floor(packedTint / 256.0);
  vec2 low = packedTint - high * 256.0;
  return ImageRecord(uint(imageWord(at)), uint(imageWord(at + 1u)), imageWord(at + 2u),
    vec4(imageWord(at + 3u), imageWord(at + 4u), imageWord(at + 5u), imageWord(at + 6u)),
    vec2(imageWord(at + 7u), imageWord(at + 8u)), uint(imageWord(at + 9u)),
    vec4(low.x, high.x, low.y, high.y) / 255.0, imageWord(at + 12u));
}

vec2 dimensions(uint word) {
  return vec2(word & 0xffffu, word >> 16u);
}

float axisSize(float value, float nat, float extent, uint mode) {
  if (mode == 0u) return nat;
  return mode == 2u ? value * extent / 100.0 : value;
}

vec4 imageRect(ImageRecord rec, vec2 extent, vec2 natural) {
  float factor = max(rec.factor, 1e-8);
  vec2 base = extent / factor;
  vec2 box = base * 2.0;
  uint fit = rec.flags & 3u;
  vec2 size;
  if (fit == 1u || fit == 2u) {
    vec2 ratio = box / max(natural, vec2(1.0));
    size = natural * (fit == 1u ? min(ratio.x, ratio.y) : max(ratio.x, ratio.y));
  } else {
    size.x = axisSize(rec.size.x, natural.x, box.x, (rec.units >> 4u) & 3u);
    size.y = axisSize(rec.size.y, natural.y, box.y, (rec.units >> 6u) & 3u);
  }
  vec2 origin = -base;
  origin.x += (rec.units & 1u) != 0u ? (box.x - size.x) * rec.placement.x / 100.0 : rec.placement.x;
  origin.y += (rec.units & 2u) != 0u ? (box.y - size.y) * rec.placement.y / 100.0 : rec.placement.y;
  origin.x += (rec.units & 4u) != 0u ? box.x * rec.placement.z / 100.0 : rec.placement.z;
  origin.y += (rec.units & 8u) != 0u ? box.y * rec.placement.w / 100.0 : rec.placement.w;
  return vec4(origin, size) * factor;
}
`;

/** Expand the indexed node quad to include images authored with clip none. */
export const IMAGE_VERTEX = nodeSurfaceVertex(
  'imageRefs',
  imageRecords,
  glsl`
  uint offset = ref & 0xffffffu;
  vec2 nodeHalf = extent;
  for (uint i = 0u; i < (ref >> 24u); i++) {
    ImageRecord rec = imageRecord(offset, i);
    if ((rec.flags & 16u) != 0u) continue;
    uvec4 row = texelFetch(imageTable, address(rec.entry), 0);
    if ((row.x & 3u) != ${IMAGE_READY}u) continue;
    vec4 rect = imageRect(rec, nodeHalf, dimensions(row.y));
    extent = max(extent, max(abs(rect.xy), abs(rect.xy + rect.zw)));
  }
`,
);

/** Composite all image records in their authored order using native arrays. */
export const IMAGE_FRAGMENT = glsl`${NODE_SURFACE_FRAGMENT}
${imageRecords}
uniform usampler2D imageRefs;
uniform highp sampler2DArray tier0;
uniform highp sampler2DArray tier1;
uniform highp sampler2DArray tier2;
uniform highp sampler2DArray iconAtlas;

float tierExtent(uint tier) {
  if (tier == 3u) return ${SDF_IMAGE_SIZE}.0;
  if (tier == 2u) return ${IMAGE_TIER_SIZES[2]}.0;
  return tier == 1u ? ${IMAGE_TIER_SIZES[1]}.0 : ${IMAGE_TIER_SIZES[0]}.0;
}

vec4 imageSample(uint tier, vec3 uv, vec2 dx, vec2 dy) {
  if (tier == 0u) return textureGrad(tier0, uv, dx, dy);
  if (tier == 1u) return textureGrad(tier1, uv, dx, dy);
  return textureGrad(tier2, uv, dx, dy);
}

void main() {
  ivec2 at = address(vSlot);
  uint ref = texelFetch(imageRefs, at, 0).x;
  uint offset = ref & 0xffffffu;
  vec2 nodeHalf = texelFetch(sizes, at, 0).xy * 0.5;
  vec2 dx = dFdx(vLocal);
  vec2 dy = dFdy(vLocal);
  vec2 clip = clipDistances(at, nodeHalf);
  float aa = max(fwidth(clip.x), 1e-4);
  vec4 composite = vec4(0.0);

  for (uint i = 0u; i < (ref >> 24u); i++) {
    ImageRecord rec = imageRecord(offset, i);
    uvec4 row = texelFetch(imageTable, address(rec.entry), 0);
    if ((row.x & 3u) != ${IMAGE_READY}u) continue;
    uint tier = (row.x >> 2u) & 3u;
    float layer = float(row.x >> 4u);
    vec2 raster = dimensions(row.z);
    vec4 rect = imageRect(rec, nodeHalf, dimensions(row.y));
    vec2 extent = max(rect.zw, vec2(1e-4));
    vec2 local = (vLocal - rect.xy) / extent;
    uint wrapMode = (rec.flags >> 2u) & 3u;
    if ((wrapMode & 1u) != 0u) local.x = fract(local.x);
    if ((wrapMode & 2u) != 0u) local.y = fract(local.y);
    if (any(lessThan(local, vec2(0.0))) || any(greaterThan(local, vec2(1.0)))) continue;
    if (wrapMode != 0u && any(greaterThan(abs(vLocal), nodeHalf))) continue;

    float mask = 1.0;
    if ((rec.flags & 16u) != 0u) {
      float edge = (rec.flags & 32u) == 0u ? clip.y : 0.0;
      mask = clamp((edge - clip.x) / aa + 0.5, 0.0, 1.0);
    }
    if (mask <= 0.0) continue;

    float tierPx = tierExtent(tier);
    vec2 scale = raster / tierPx;
    vec2 uv = (rec.flags & 64u) != 0u ? local * scale : (floor(local * raster) + 0.5) / tierPx;
    vec2 gx = dx / extent * scale;
    vec2 gy = dy / extent * scale;
    vec4 color;
    if ((rec.flags & 128u) != 0u) {
      float sdf = textureGrad(iconAtlas, vec3(uv, layer), gx, gy).r;
      float texels = max(length(vec2(gx.x, gy.x)), length(vec2(gx.y, gy.y))) * tierPx;
      float width = max(texels / ${SDF_RADIUS}.0, 1e-4);
      color = vec4(rec.tint.rgb, clamp((sdf - 0.5) / width + 0.5, 0.0, 1.0) * rec.tint.a);
    } else {
      color = imageSample(tier, vec3(uv, layer), gx, gy);
    }
    float alpha = color.a * rec.opacity * mask;
    composite = vec4(color.rgb * alpha, alpha) + composite * (1.0 - alpha);
  }
  colorOut = composite * texelFetch(opacities, at, 0).x;
}
`;
