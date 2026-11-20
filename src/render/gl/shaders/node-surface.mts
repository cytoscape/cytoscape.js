import { FLAG_PARENT, SHAPE_MASK, SHAPE_SHIFT } from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';
import { BORDER_GEOMETRY, NODE_SDF } from './node-sdf.mjs';

/** Admit image or chart quads within the same parent and leaf drawing tiers. */
export const nodeSurfaceVertex = (
  reference: string,
  extras = '',
  expansion = '',
): string => glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${BORDER_GEOMETRY}
uniform sampler2D positions;
uniform sampler2D sizes;
uniform sampler2D borderWidths;
uniform usampler2D borderGeometry;
uniform usampler2D flags;
uniform usampler2D ${reference};
uniform bool parentPass;
uniform float imageMinPx;
layout(location = 0) in uint parentSlot;
out vec2 vLocal;
flat out uint vSlot;
${extras}

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  uint slot = parentPass ? parentSlot : uint(gl_InstanceID);
  ivec2 at = address(slot);
  uint flag = texelFetch(flags, at, 0).x;
  if ((flag & SHOWN) != SHOWN || (((flag & ${FLAG_PARENT}u) != 0u) != parentPass)) return;
  uint ref = texelFetch(${reference}, at, 0).x;
  if (ref == 0u) return;
  vec2 extent = texelFetch(sizes, at, 0).xy * 0.5;
  if (max(extent.x, extent.y) * 2.0 * zoomDpr < imageMinPx) return;
  vec2 center = texelFetch(positions, at, 0).xy;
  uvec4 geom = texelFetch(borderGeometry, at, 0);
  float outside = borderOutward(geom.y & 0xffu, texelFetch(borderWidths, at, 0).x * zoomDpr);
  if ((geom.z >> 24u) != 0u) {
    vec2 wo = outlineWO(geom.w, zoomDpr);
    outside += wo.y * 0.5 + wo.x;
  }
  if (!withinViewport(modelToPx(center), nodeLod(extent * zoomDpr).xy + 2.0 + outside)) return;
  ${expansion}
  vLocal = quadCorner() * (extent + 2.0 / zoomDpr);
  vSlot = slot;
  gl_Position = vec4(pxToClip(modelToPx(center + vLocal)), NODE_Z, 1.0);
}
`;

/** Node-local positions and the shared shape/border clip for surface passes. */
export const NODE_SURFACE_FRAGMENT = glsl`${HEADER}
${DATA_ADDRESS}
${PAINT}
${NODE_SDF}
uniform sampler2D sizes;
uniform sampler2D opacities;
uniform usampler2D borderGeometry;
uniform sampler2D borderWidths;
uniform float zoomDpr;
in vec2 vLocal;
flat in uint vSlot;
out vec4 colorOut;

vec2 clipDistances(ivec2 at, vec2 extent) {
  uvec4 geom = texelFetch(borderGeometry, at, 0);
  uint shape = (geom.y >> ${SHAPE_SHIFT}u) & ${SHAPE_MASK}u;
  float radius = cornerLengthPx(shape, geom.x, extent, 1.0);
  float sd = nodeSD(shape, vLocal, extent, radius, geom.x, 1.0);
  float borderWidth = texelFetch(borderWidths, at, 0).x;
  uint position = geom.y & 0xffu;
  float inner = position == 1u ? -borderWidth : (position == 2u ? 0.0 : -borderWidth * 0.5);
  return vec2(sd, inner);
}
`;
