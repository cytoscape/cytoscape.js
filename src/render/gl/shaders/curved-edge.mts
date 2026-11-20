import {
  CURVED_LAYER_DEPTH_FRINGE,
  CURVED_LAYER_DEPTH_SPAN,
  CURVED_LAYER_DEPTH_STEP,
  CURVED_OVERLAY_DEPTH,
  CURVED_STROKE_DEPTH,
  CURVED_STROKE_DEPTH_SPAN,
  CURVED_STROKE_DEPTH_STEP,
  CURVED_UNDERLAY_DEPTH,
} from '../../edge-depth.mjs';
import { glsl } from '../glsl.mjs';
import { DATA_ADDRESS, FRAME, HEADER, PAINT } from './common.mjs';
import { CURVE_GEOMETRY } from './curve.mjs';
import {
  EDGE_BOUNDARY,
  EDGE_INPUTS,
  STRAIGHT_GEOMETRY,
} from './edge-geometry.mjs';
import { edgeVaryings } from './edge.mjs';
import { ROUTE_GEOMETRY } from './route.mjs';

/** Resolve the 32 subdivision points on either curved edge family. */
const CURVED_PATH = glsl`
struct CurvedPath {
  bool analytic;
  CurveGeom curve;
  Route route;
};

void readCurvedPath(out CurvedPath path, EdgeInput edge, vec4 params, vec4 trim) {
  uvec4 a = outerGeometry(edge.ends.x);
  uvec4 b = outerGeometry(edge.ends.y);
  path.analytic = isAnalyticCurve(params);
  if (path.analytic) {
    path.curve = evalCurve(params, edge.a, a, edge.b, b, trim);
  } else {
    evalRoute(path.route, params, edge.a, a, edge.b, b, trim);
    allocRouteQuads(path.route);
  }
}

vec2 pathPoint(CurvedPath path, uint index) {
  if (path.analytic) return curvePoint(path.curve, float(index) / CURVE_STEPS_F);
  return routeVertex(path.route, index);
}
`;

/** The analytic or routed 32-segment strip with interleaved casing. */
export const CURVED_STROKE_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${EDGE_INPUTS}
${EDGE_BOUNDARY}
${STRAIGHT_GEOMETRY}
${CURVE_GEOMETRY}
${ROUTE_GEOMETRY}
${CURVED_PATH}
${edgeVaryings('out')}
uniform usampler2D layerRecord;
uniform int edgePass;

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  uint instance = uint(gl_InstanceID);
  bool paired = edgePass == 1;
  bool casing = paired && (instance & 1u) == 0u;
  uint slot = paired ? instance >> 1u : instance;
  EdgeInput edge;
  if (!readEdge(slot, true, edge)) return;

  float width = edge.widthPx;
  if (casing) {
    uvec4 record = texelFetch(layerRecord, address(slot), 0);
    if ((record.x >> 24u) == 0u) return;
    width = float(record.y) / 256.0 * zoomDpr;
  }
  vec4 params = texelFetch(curveParams, address(slot), 0);
  CurvedPath path;
  readCurvedPath(path, edge, params, arrowTrimOf(edge.widthBits));

  vec2 corner = quadCorner();
  uint index = (uint(gl_VertexID) >> 2u) + uint((corner.x + 1.0) * 0.5);
  vec2 p = pathPoint(path, index);
  vec2 normal;
  float miter = 1.0;
  if (path.analytic) {
    vec2 tangent = curveTangent(path.curve, float(index) / CURVE_STEPS_F);
    float len = length(tangent);
    tangent = len < 1e-6 ? vec2(1.0, 0.0) : tangent / len;
    normal = vec2(-tangent.y, tangent.x);
  } else {
    vec2 before = index > 0u ? p - pathPoint(path, index - 1u) : vec2(0.0);
    vec2 after = index < CURVE_STEPS ? pathPoint(path, index + 1u) - p : vec2(0.0);
    if (length(before) < 1e-6) before = after;
    if (length(after) < 1e-6) after = before;
    vec2 nIn = vec2(-before.y, before.x) / max(length(before), 1e-6);
    vec2 nOut = vec2(-after.y, after.x) / max(length(after), 1e-6);
    vec2 sum = nIn + nOut;
    if (length(sum) < 1e-4) sum = nIn;
    normal = sum / max(length(sum), 1e-6);
    miter = 1.0 / clamp(dot(normal, nIn), 0.1666, 1.0);
  }

  float along = 0.0;
  float total = 0.0;
  if (!casing && !pickMode) {
    vec2 previous = pathPoint(path, 0u);
    for (uint i = 1u; i <= CURVE_STEPS; i++) {
      vec2 q = pathPoint(path, i);
      float len = length(q - previous);
      if (i <= index) along += len;
      total += len;
      previous = q;
    }
  }

  float halfWidth = width * 0.5;
  float across = corner.y * (halfWidth + 1.0 + pickPadPx);
  float depth = ${CURVED_STROKE_DEPTH} - float(instance % ${CURVED_STROKE_DEPTH_SPAN}u) * ${CURVED_STROKE_DEPTH_STEP};
  gl_Position = vec4(pxToClip(modelToPx(p) + normal * across * miter), depth * 2.0 - 1.0, 1.0);
  vAlong = along;
  vTotalLength = max(total, 1e-4);
  vAcrossPx = across;
  vHalfWidth = halfWidth;
  vAlphaComp = edge.alphaComp;
  vInstanceSlot = slot;
  vTriangleLine = 0u;
  vCasing = casing ? 1u : 0u;
}
`;

const curvedLayerVaryings = (io: 'in' | 'out'): string => glsl`
${io} vec2 vPx;
flat ${io} vec4 vQ01;
flat ${io} vec4 vQ23;
flat ${io} vec4 vQ45;
flat ${io} vec4 vQ67;
flat ${io} float vHalfWidth;
flat ${io} uint vSlot;
flat ${io} float vLayerDepth;
`;

/** Rounded curved edge layers use partly overlapping capsule bounds. */
export const CURVED_LAYER_VERTEX = glsl`${HEADER}
${DATA_ADDRESS}
${FRAME}
${EDGE_INPUTS}
${EDGE_BOUNDARY}
${STRAIGHT_GEOMETRY}
${CURVE_GEOMETRY}
${ROUTE_GEOMETRY}
${CURVED_PATH}
${curvedLayerVaryings('out')}
uniform usampler2D layerRecord;
uniform int edgePass;

const float LAYER_Z_UNDERLAY = ${CURVED_UNDERLAY_DEPTH};
const float LAYER_Z_OVERLAY = ${CURVED_OVERLAY_DEPTH};
const float LAYER_Z_STEP = ${CURVED_LAYER_DEPTH_STEP};
const uint LAYER_Z_SPAN = ${CURVED_LAYER_DEPTH_SPAN}u;

float joinReach(vec2 before, vec2 after, float reach) {
  float la = length(before);
  float lb = length(after);
  if (la < 1e-6 || lb < 1e-6) return reach;
  float c = dot(before / la, after / lb);
  return reach * sqrt(max((1.0 - c) * 0.5, 0.0));
}

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  uint slot = uint(gl_InstanceID);
  EdgeInput edge;
  if (!readEdge(slot, true, edge)) return;
  uvec4 record = texelFetch(layerRecord, address(slot), 0);
  if ((record.x >> 24u) == 0u) return;

  bool underlay = edgePass == 2;
  vec4 trim = underlay ? arrowTrimOf(edge.widthBits) : arrowGapTrimOf(edge.widthBits);
  vec4 params = texelFetch(curveParams, address(slot), 0);
  CurvedPath path;
  readCurvedPath(path, edge, params, trim);

  uint segment = uint(gl_VertexID) >> 2u;
  vec2 corner = quadCorner();
  vec2 a = modelToPx(pathPoint(path, segment));
  vec2 b = modelToPx(pathPoint(path, segment + 1u));
  vec2 ab = b - a;
  float len = length(ab);
  vec2 q[8];
  q[3] = a;
  q[4] = b;

  // Skip zero-length legs so each quad measures against three distinct
  // points either side of its segment, even across a collapsed taxi leg.
  vec2 last = a;
  int k = 2;
  for (int i = int(segment) - 1; i >= 0 && k >= 0; i--) {
    vec2 p = modelToPx(pathPoint(path, uint(i)));
    if (length(p - last) < 1e-3) continue;
    q[k--] = p;
    last = p;
  }
  for (; k >= 0; k--) q[k] = last;

  last = b;
  k = 5;
  for (uint i = segment + 2u; i <= CURVE_STEPS && k <= 7; i++) {
    vec2 p = modelToPx(pathPoint(path, i));
    if (length(p - last) < 1e-3) continue;
    q[k++] = p;
    last = p;
  }
  for (; k <= 7; k++) q[k] = last;

  if (len < 1e-3 && (length(q[2] - a) >= 1e-3 || length(q[5] - b) >= 1e-3)) return;

  float halfWidth = float(record.y) / 256.0 * zoomDpr * 0.5;
  float reach = halfWidth + 1.0;
  vec2 direction = len >= 1e-3 ? ab / len : vec2(1.0, 0.0);
  vec2 normal = vec2(-direction.y, direction.x);
  float back = joinReach(q[3] - q[2], ab, reach);
  float forward = joinReach(ab, q[5] - q[4], reach);
  if (underlay) {
    uint butt = underlayButtEnds(edge.widthBits.y);
    if ((butt & 1u) != 0u && length(q[3] - q[2]) < 1e-3) back = 0.0;
    if ((butt & 2u) != 0u && length(q[5] - q[4]) < 1e-3) forward = 0.0;
  }

  float along = corner.x < 0.0 ? -back : forward;
  vPx = mix(a, b, (corner.x + 1.0) * 0.5) + direction * along + normal * (corner.y * reach);
  vQ01 = vec4(q[0], q[1]);
  vQ23 = vec4(q[2], q[3]);
  vQ45 = vec4(q[4], q[5]);
  vQ67 = vec4(q[6], q[7]);
  vHalfWidth = halfWidth;
  vSlot = slot;
  vLayerDepth = (underlay ? LAYER_Z_UNDERLAY : LAYER_Z_OVERLAY) - float(slot % LAYER_Z_SPAN) * LAYER_Z_STEP;
  gl_Position = vec4(pxToClip(vPx), vLayerDepth * 2.0 - 1.0, 1.0);
}
`;

/** Shade the layer union once per edge, separating body and fringe depths. */
export const CURVED_LAYER_FRAGMENT = glsl`${HEADER}
${DATA_ADDRESS}
${PAINT}
${curvedLayerVaryings('in')}
uniform usampler2D layerRecord;
out vec4 colorOut;

float segmentDistance(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  return length(p - a - ab * t);
}

void main() {
  float d = min(
    min(min(segmentDistance(vPx, vQ01.xy, vQ01.zw), segmentDistance(vPx, vQ01.zw, vQ23.xy)),
        min(segmentDistance(vPx, vQ23.xy, vQ23.zw), segmentDistance(vPx, vQ23.zw, vQ45.xy))),
    min(min(segmentDistance(vPx, vQ45.xy, vQ45.zw), segmentDistance(vPx, vQ45.zw, vQ67.xy)),
        segmentDistance(vPx, vQ67.xy, vQ67.zw))
  );
  vec4 color = unpackColor(texelFetch(layerRecord, address(vSlot), 0).x);
  float alpha = color.a * (1.0 - smoothstep(vHalfWidth - 0.75, vHalfWidth + 0.75, d));
  if (alpha <= 0.0) discard;
  gl_FragDepth = vLayerDepth + (d <= vHalfWidth - 0.75 ? 0.0 : ${CURVED_LAYER_DEPTH_FRINGE});
  colorOut = vec4(color.rgb * alpha, alpha);
}
`;
