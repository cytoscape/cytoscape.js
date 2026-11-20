import {
  ARROW_SHIFT_HOLLOW_SOURCE,
  ARROW_SHIFT_HOLLOW_TARGET,
  ARROW_SHIFT_MID_SOURCE,
  ARROW_SHIFT_MID_TARGET,
  ARROW_SHAPE_MASK,
} from '../../../contract.mjs';
import {
  ARROW_BAR_HALF_WIDTH,
  ARROW_MAX_BACK,
  ARROW_MAX_FRONT,
} from '../../../shape-points.mjs';
import { glsl } from '../glsl.mjs';
import { ARROW_GEOMETRY } from './arrow-geometry.mjs';
import { ARROW_SDF } from './arrow-sdf.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';
import {
  EDGE_BOUNDARY,
  EDGE_INPUTS,
  STRAIGHT_GEOMETRY,
} from './edge-geometry.mjs';

const ARROW_ENDS = glsl`
uniform uint arrowEnd; // target, source, mid-target, mid-source

uint arrowShape(uint word) {
  if (arrowEnd == 1u) return srcShapeOf(word);
  if (arrowEnd == 2u) return (word >> ${ARROW_SHIFT_MID_TARGET}u) & ${ARROW_SHAPE_MASK}u;
  if (arrowEnd == 3u) return (word >> ${ARROW_SHIFT_MID_SOURCE}u) & ${ARROW_SHAPE_MASK}u;
  return tgtShapeOf(word);
}
`;

const arrowVaryings = (io: 'in' | 'out'): string => glsl`
${io} vec2 vLocal;
flat ${io} uint vSlot;
flat ${io} float vWidthModel;
flat ${io} float vAlphaComp;
`;

/** Arrow quads at the node boundary or the shared four-point midpoint. */
export const ARROW_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${EDGE_INPUTS}
${EDGE_BOUNDARY}
${STRAIGHT_GEOMETRY}
${ARROW_ENDS}
${arrowVaryings('out')}
uniform float arrowScaleMax;
uniform float arrowWidthMax;

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  uint slot = uint(gl_InstanceID);
  EdgeInput edge;
  if (!readStraightEdge(slot, edge)) return;
  uint word = arrowWordOf(edge.widthBits);
  uint shape = arrowShape(word);
  if (shape == 0u) return;

  vec2 tip;
  vec2 dir;
  if (arrowEnd < 2u) {
    bool source = arrowEnd == 1u;
    uint tipSlot = source ? edge.ends.x : edge.ends.y;
    vec2 tipCenter = modelToPx(source ? edge.a : edge.b);
    vec2 fromCenter = modelToPx(source ? edge.b : edge.a);
    vec2 d = tipCenter - fromCenter;
    dir = d / max(length(d), 1e-4);
    float spacing = arrowSpacingW(shape, edge.widthModel, scaleOfWord(word)) * zoomDpr;
    tip = tipCenter - dir * (boundaryAt(tipSlot, dir, zoomDpr) + spacing);
  } else {
    vec4 params = texelFetch(curveParams, address(slot), 0);
    vec2 anchor;
    if (params.w == HAYSTACK) {
      haystackOffsets(edge, params);
      anchor = (edge.a + edge.b) * 0.5;
    } else {
      vec2 d = edge.b - edge.a;
      float len = length(d);
      vec4 span = boundarySpan(edge, len < 1e-6 ? vec2(1.0, 0.0) : d / len);
      anchor = straightMidW(span.xy, span.zw, edge.a, edge.b, edge.widthBits);
    }
    vec2 d = modelToPx(edge.b) - modelToPx(edge.a);
    dir = d / max(length(d), 1e-4);
    if (arrowEnd == 3u) dir = -dir;
    tip = modelToPx(anchor);
  }

  float scaleMax = max(arrowScaleMax, 1.0);
  float size = arrowSizeW(edge.widthModel, scaleMax) * zoomDpr;
  float reach = arrowWidthMax * zoomDpr * 0.5;
  float back = max(size * ${ARROW_MAX_BACK}, arrowBackW(shape, edge.widthModel, scaleMax) * zoomDpr) + reach;
  vec2 corner = quadCorner();
  float lateral = corner.x * (size * ${ARROW_BAR_HALF_WIDTH} + reach + 1.0);
  float axis = mix(-back - 1.0, size * ${ARROW_MAX_FRONT} + reach + 1.0, (corner.y + 1.0) * 0.5);

  vLocal = vec2(lateral, axis);
  vSlot = slot;
  vWidthModel = edge.widthModel;
  vAlphaComp = edge.alphaComp;
  gl_Position = vec4(pxToClip(tip + dir * axis + vec2(-dir.y, dir.x) * lateral), EDGE_Z, 1.0);
}
`;

/** Filled and hollow arrowheads, including the compound SDF parts. */
export const ARROW_FRAGMENT = glsl`${HEADER}
${DATA_ADDRESS}
${PAINT}
${ARROW_GEOMETRY}
${ARROW_ENDS}
${ARROW_SDF}
${arrowVaryings('in')}
uniform float zoomDpr;
uniform float edgeDim;
uniform usampler2D arrowColors;
uniform usampler2D arrowShapes;
uniform sampler2D arrowWidths;
out vec4 colorOut;

void main() {
  ivec2 at = address(vSlot);
  uint word = texelFetch(arrowShapes, at, 0).x;
  uint shape = arrowShape(word);
  bool hollow = (arrowEnd == 0u && ((word >> ${ARROW_SHIFT_HOLLOW_TARGET}u) & 1u) != 0u) ||
                (arrowEnd == 1u && ((word >> ${ARROW_SHIFT_HOLLOW_SOURCE}u) & 1u) != 0u);
  vec2 strokes = texelFetch(arrowWidths, at, 0).xy * zoomDpr;
  float stroke = arrowEnd == 1u ? strokes.x : strokes.y;
  float size = arrowSizeW(vWidthModel, scaleOfWord(word)) * zoomDpr;
  float coverage = shadeArrow(shape, vLocal, size, vWidthModel * zoomDpr, hollow, stroke);
  vec4 rgba = unpackColor(texelFetch(arrowColors, at, 0).x);
  float alpha = rgba.a * vAlphaComp * (1.0 - edgeDim) * coverage;
  colorOut = vec4(rgba.rgb * alpha, alpha);
}
`;
