import { glsl } from '../glsl.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';

/** Collapse hidden/offscreen layer quads and pass their packed paint. */
export const LAYER_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
uniform sampler2D positions;
uniform sampler2D sizes;
uniform usampler2D flags;
uniform usampler2D layers;

out vec2 localPx;
flat out vec2 halfPx;
flat out uvec4 paint;

void main() {
  ivec2 at = address(uint(gl_InstanceID));
  uint flag = texelFetch(flags, at, 0).x;
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  if ((flag & SHOWN) != SHOWN) return;

  paint = texelFetch(layers, at, 0);
  if ((paint.x >> 24u) == 0u) return;
  float padding = float(paint.y) / 256.0 * zoomDpr;
  halfPx = texelFetch(sizes, at, 0).xy * 0.5 * zoomDpr + vec2(padding);
  vec2 center = modelToPx(texelFetch(positions, at, 0).xy);
  vec2 ext = halfPx + vec2(1.0);
  if (!withinViewport(center, ext)) return;

  localPx = quadCorner() * ext;
  gl_Position = vec4(pxToClip(center + localPx), NODE_Z, 1.0);
}
`;

/** Rounded-rectangle and elliptical node overlays/underlays. */
export const LAYER_FRAGMENT = glsl`${HEADER}
${PAINT}
uniform float zoomDpr;
in vec2 localPx;
flat in vec2 halfPx;
flat in uvec4 paint;
out vec4 colorOut;

void main() {
  vec4 color = unpackColor(paint.x);
  float axis = min(halfPx.x, halfPx.y);
  float sd;
  if (paint.z == 1u) {
    sd = (length(localPx / max(halfPx, vec2(1e-4))) - 1.0) * axis;
  } else {
    float radius = paint.w == 0xffffffffu
      ? min(axis * 0.5, 8.0 * zoomDpr)
      : float(paint.w) / 256.0 * zoomDpr;
    radius = min(radius, axis);
    vec2 q = abs(localPx) - halfPx + vec2(radius);
    sd = min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - radius;
  }
  float a = (1.0 - smoothstep(-0.75, 0.75, sd)) * color.a;
  colorOut = vec4(color.rgb * a, a);
}
`;
