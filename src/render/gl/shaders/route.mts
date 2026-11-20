import {
  CURVE_HAS_ENDPT,
  CURVE_MULTI,
  CURVE_SEGMENTS,
} from '../../../contract.mjs';
import {
  EDGE_DIST_ENDPOINTS,
  EDGE_DIST_NODE_POSITION,
  ENDPT_ANGLE,
  ENDPT_BLOCK_FLOATS,
  ENDPT_INSIDE,
  ENDPT_LINE,
  ENDPT_POINT,
  MAX_CURVE_PTS,
  MAX_ROUTE_PIECES,
  TAXI_AUTO,
  TAXI_DOWNWARD,
  TAXI_LEFTWARD,
  TAXI_RIGHTWARD,
  TAXI_UPWARD,
  TAXI_VERTICAL,
} from '../../../curve-geometry.mjs';
import { glsl } from '../glsl.mjs';

/** Evaluate the store's unbundled, segmented and taxi route records. */
export const ROUTE_GEOMETRY = glsl`
uniform sampler2D curveBlob;

const uint MULTI_BEZIER = ${CURVE_MULTI}u;
const uint SEGMENTS = ${CURVE_SEGMENTS}u;
const uint ROUTE_POINTS = ${MAX_CURVE_PTS}u;
const float ROUTE_PI = 3.14159265358979;

struct Route {
  uint kind;
  uint n;
  bool rounded;
  vec2 points[${MAX_CURVE_PTS + 2}];
  float radius[${MAX_CURVE_PTS}];
  bool arcMode[${MAX_CURVE_PTS}];
  vec2 arrowSource;
  vec2 arrowTarget;
  uint pieces;
  uint pieceEnd[${MAX_ROUTE_PIECES}];
};

float routeWord(uint i) {
  return texelFetch(curveBlob, address(i), 0).x;
}

vec2 routeBoundary(vec2 center, uvec4 outer, vec2 dir) {
  return center + dir * boundaryOffset(uint(uintBitsToFloat(outer.z)), uintBitsToFloat(outer.xy), dir, outer.w);
}

vec2 rawEndpoint(uint off, vec2 center, uvec4 outer) {
  uint mode = uint(routeWord(off));
  if (mode == ${ENDPT_POINT}u) {
    uint bits = uint(routeWord(off + 3u));
    vec2 size = uintBitsToFloat(outer.xy) * 2.0;
    float sx = (bits & 1u) != 0u ? size.x : 1.0;
    float sy = (bits & 2u) != 0u ? size.y : 1.0;
    return center + vec2(routeWord(off + 1u) * sx, routeWord(off + 2u) * sy);
  }
  if (mode == ${ENDPT_ANGLE}u) {
    float angle = routeWord(off + 1u);
    return routeBoundary(center, outer, vec2(cos(angle), sin(angle)));
  }
  return center;
}

vec2 resolveEndpoint(uint off, vec2 center, uvec4 outer, vec2 aim, vec2 framePoint) {
  uint mode = uint(routeWord(off));
  float dist = routeWord(off + 4u);
  vec2 p;
  if (mode == ${ENDPT_INSIDE}u) p = center;
  else if (mode == ${ENDPT_LINE}u) p = framePoint;
  else if (mode == ${ENDPT_POINT}u || mode == ${ENDPT_ANGLE}u) p = rawEndpoint(off, center, outer);
  else p = curveBoundaryPoint(center, outer, aim);

  vec2 d = p - aim;
  float len = length(d);
  if (dist != 0.0 && len > 0.0) p = aim + max((len - dist) / len, 1e-5) * d;
  return p;
}

float subtractBody(float delta, float extent) {
  return delta > 0.0 ? max(delta - extent, 0.0) : min(delta + extent, 0.0);
}

void taxiPoints(inout Route r, uint off, float turnTrack, vec2 source, vec2 sourceHalf, vec2 target, vec2 targetHalf) {
  uint rawDir = uint(routeWord(off));
  float turnMode = routeWord(off + 2u);
  bool turnAuto = turnMode == 2.0;
  bool turnPercent = turnMode == 1.0;
  float turnValue = turnAuto ? turnTrack : routeWord(off + 1u);
  float minTurn = routeWord(off + 3u);
  bool includesBody = routeWord(off + 4u) != 1.0;
  bool turnNegative = turnValue < 0.0;
  vec2 delta = target - source;
  vec2 trim = includesBody ? sourceHalf + targetHalf : vec2(0.0);
  vec2 d = vec2(subtractBody(delta.x, trim.x), subtractBody(delta.y, trim.y));
  bool explicitDirection = rawDir >= ${TAXI_UPWARD}u;
  bool vertical = rawDir == ${TAXI_AUTO}u ? abs(d.x) <= abs(d.y) :
    rawDir == ${TAXI_VERTICAL}u || rawDir == ${TAXI_UPWARD}u || rawDir == ${TAXI_DOWNWARD}u;

  float len = vertical ? d.y : d.x;
  float centerLen = vertical ? delta.y : delta.x;
  float direction = sign(centerLen);
  bool forced = false;
  if (!(explicitDirection && (turnPercent || turnNegative || turnAuto)) &&
      ((rawDir == ${TAXI_DOWNWARD}u && centerLen < 0.0) || (rawDir == ${TAXI_UPWARD}u && centerLen > 0.0) ||
       (rawDir == ${TAXI_LEFTWARD}u && centerLen > 0.0) || (rawDir == ${TAXI_RIGHTWARD}u && centerLen < 0.0))) {
    direction = -direction;
    len = direction * abs(len);
    forced = true;
  }

  float turn = turnPercent ? (turnNegative ? 1.0 + turnValue : turnValue) * len :
    (turnNegative ? len : 0.0) + turnValue * direction;
  bool closeToSource = abs(turn) < minTurn || abs(turn) >= abs(len);
  float rest = abs(len) - abs(turn);
  bool closeToTarget = abs(rest) < minTurn || abs(rest) >= abs(len);
  r.n = 2u;
  if ((closeToSource || closeToTarget) && !forced) {
    vec2 mid = (source + target) * 0.5;
    bool horizontalZ = vertical ? abs(centerLen) <= sourceHalf.y :
      abs(centerLen) > sourceHalf.x && abs(delta.y) <= targetHalf.y;
    bool verticalZ = vertical ? abs(delta.x) <= targetHalf.x : abs(centerLen) <= sourceHalf.x;
    if (horizontalZ) {
      r.points[1] = vec2(mid.x, source.y);
      r.points[2] = vec2(mid.x, target.y);
    } else if (verticalZ) {
      r.points[1] = vec2(source.x, mid.y);
      r.points[2] = vec2(target.x, mid.y);
    } else {
      r.n = 1u;
      r.points[1] = vertical ? vec2(source.x, target.y) : vec2(target.x, source.y);
    }
  } else if (vertical) {
    float y = source.y + turn + (includesBody ? sourceHalf.y * direction : 0.0);
    r.points[1] = vec2(source.x, y);
    r.points[2] = vec2(target.x, y);
  } else {
    float x = source.x + turn + (includesBody ? sourceHalf.x * direction : 0.0);
    r.points[1] = vec2(x, source.y);
    r.points[2] = vec2(x, target.y);
  }

  r.rounded = routeWord(off + 5u) != 0.0;
  if (r.rounded) {
    float radius = routeWord(off + 6u);
    bool isArc = routeWord(off + 7u) != 0.0;
    for (uint i = 0u; i < 2u; i++) {
      r.radius[i] = radius;
      r.arcMode[i] = isArc;
    }
  }
}

void evalRoute(out Route r, vec4 header, vec2 source, uvec4 outerSource, vec2 target, uvec4 outerTarget, vec4 trim) {
  uint kind = uint(header.w);
  bool manual = (kind & ${CURVE_HAS_ENDPT}u) != 0u;
  r.kind = kind & ~${CURVE_HAS_ENDPT}u;
  r.n = 0u;
  r.rounded = false;
  uint block = uint(header.x);
  uint off = manual ? block + ${ENDPT_BLOCK_FLOATS}u : block;
  vec2 frameSource = source;
  vec2 frameTarget = target;

  if (r.kind == MULTI_BEZIER || r.kind == SEGMENTS) {
    uint mode = uint(routeWord(off));
    vec2 u = target - source;
    u /= max(length(u), 1e-6);
    frameSource = routeBoundary(source, outerSource, u);
    frameTarget = routeBoundary(target, outerTarget, -u);
    vec2 baseA = mode == ${EDGE_DIST_NODE_POSITION}u ? source : frameSource;
    vec2 baseB = mode == ${EDGE_DIST_NODE_POSITION}u ? target : frameTarget;
    vec2 span = frameTarget - frameSource;
    float len = length(span);
    if (!(len >= AVOID_BEZ_L)) len = sqrt(max(span.x * span.x, AVOID_BEZ) + max(span.y * span.y, AVOID_BEZ));
    if (manual && mode == ${EDGE_DIST_ENDPOINTS}u) {
      baseA = rawEndpoint(block, source, outerSource);
      baseB = rawEndpoint(block + 5u, target, outerTarget);
      span = baseB - baseA;
      len = max(length(span), 1e-6);
    }
    vec2 normal = vec2(-span.y, span.x) / len;
    r.n = min(uint(header.z), ROUTE_POINTS);
    if (r.kind == MULTI_BEZIER) {
      for (uint i = 0u; i < r.n; i++) {
        uint at = off + 1u + i * 2u;
        r.points[i + 1u] = mix(baseA, baseB, routeWord(at + 1u)) + normal * routeWord(at);
      }
    } else {
      r.rounded = routeWord(off + 1u) != 0.0;
      for (uint i = 0u; i < r.n; i++) {
        uint at = off + 2u + i * 4u;
        r.points[i + 1u] = mix(baseA, baseB, routeWord(at + 1u)) + normal * routeWord(at);
        r.radius[i] = routeWord(at + 2u);
        r.arcMode[i] = routeWord(at + 3u) != 0.0;
      }
    }
  } else {
    taxiPoints(r, off, header.z, source, uintBitsToFloat(outerSource.xy), target, uintBitsToFloat(outerTarget.xy));
  }

  uint last = r.n + 1u;
  vec2 aimA;
  vec2 aimB;
  if (r.n == 0u) {
    aimA = manual ? rawEndpoint(block + 5u, target, outerTarget) : vec2(0.0);
    aimB = manual ? rawEndpoint(block, source, outerSource) : vec2(0.0);
  } else {
    aimA = r.points[1];
    aimB = r.points[r.n];
  }
  vec2 endA = manual ? resolveEndpoint(block, source, outerSource, aimA, frameSource) :
    curveBoundaryPoint(source, outerSource, aimA);
  vec2 endB = manual ? resolveEndpoint(block + 5u, target, outerTarget, aimB, frameTarget) :
    curveBoundaryPoint(target, outerTarget, aimB);
  r.arrowSource = shortenTowardW(endA, aimA, trim.z);
  r.arrowTarget = shortenTowardW(endB, aimB, trim.w);
  r.points[0] = shortenTowardW(endA, aimA, trim.x);
  r.points[last] = shortenTowardW(endB, aimB, trim.y);
}

struct RouteCorner {
  vec2 center;
  float radius;
  vec2 start;
  vec2 stop;
  float startAngle;
  float endAngle;
  bool ccw;
};

float cross2(vec2 a, vec2 b) {
  return a.x * b.y - a.y * b.x;
}

RouteCorner routeCorner(Route r, uint j) {
  vec2 p = r.points[j + 1u];
  RouteCorner c = RouteCorner(p, 0.0, p, p, 0.0, 0.0, false);
  float maxRadius = r.radius[j];
  if (maxRadius == 0.0) return c;

  vec2 a = r.points[j] - p;
  vec2 b = r.points[j + 2u] - p;
  float la = length(a);
  float lb = length(b);
  if (la == 0.0 || lb == 0.0) return c;

  a /= la;
  b /= lb;
  float angle = asin(clamp(cross2(a, b), -1.0, 1.0));
  if (abs(angle) < 1e-6) return c;

  c.ccw = angle > 0.0;
  float direction = c.ccw ? -1.0 : 1.0;
  if (dot(a, b) < 0.0) angle = c.ccw ? ROUTE_PI - angle : ROUTE_PI + angle;

  float halfAngle = angle * 0.5;
  float limit = min(la, lb) * 0.5;
  float len = min(limit, maxRadius);
  if (r.arcMode[j]) {
    len = abs(cos(halfAngle) * maxRadius / sin(halfAngle));
    c.radius = len <= limit ? maxRadius : abs(limit * sin(halfAngle) / cos(halfAngle));
    len = min(len, limit);
  } else {
    c.radius = abs(len * sin(halfAngle) / cos(halfAngle));
  }

  c.stop = p + b * len;
  c.center = c.stop + vec2(-b.y, b.x) * c.radius * direction;
  c.start = p + a * len;
  c.startAngle = atan(a.y, a.x) + ROUTE_PI * 0.5 * direction;
  c.endAngle = atan(b.y, b.x) - ROUTE_PI * 0.5 * direction;
  return c;
}

float arcSweep(RouteCorner c) {
  float d = c.endAngle - c.startAngle;
  if (c.ccw) {
    while (d > 0.0) d -= 2.0 * ROUTE_PI;
  } else {
    while (d < 0.0) d += 2.0 * ROUTE_PI;
  }
  return d;
}

void bezierPiece(Route r, uint p, out vec2 a, out vec2 c, out vec2 b) {
  c = r.points[p + 1u];
  a = p == 0u ? r.points[0] : (r.points[p] + c) * 0.5;
  b = p == r.n - 1u ? r.points[r.n + 1u] : (c + r.points[p + 2u]) * 0.5;
}

float pieceBend(Route r, uint p) {
  vec2 a;
  vec2 b;
  if (r.kind == MULTI_BEZIER) {
    if (r.n == 0u) return 0.0;
    vec2 c;
    bezierPiece(r, p, a, c, b);
    a = c - a;
    b -= c;
  } else {
    if (!r.rounded || (p & 1u) == 0u) return 0.0;
    uint j = (p - 1u) / 2u;
    if (r.radius[j] <= 0.0) return 0.0;
    a = r.points[j] - r.points[j + 1u];
    b = r.points[j + 1u] - r.points[j + 2u];
  }
  if (dot(a, a) < 1e-12 || dot(b, b) < 1e-12) return 0.0;
  return atan(abs(cross2(a, b)), dot(a, b));
}

void allocRouteQuads(inout Route r) {
  uint pieces = r.kind == MULTI_BEZIER ? max(r.n, 1u) : (r.rounded ? 2u * r.n + 1u : r.n + 1u);
  float bend[${MAX_ROUTE_PIECES}];
  float total = 0.0;
  for (uint p = 0u; p < pieces; p++) {
    bend[p] = pieceBend(r, p);
    total += bend[p];
  }

  bool uniformSplit = !(total > 1e-4);
  float denom = uniformSplit ? float(pieces) : total;
  float spare = float(CURVE_STEPS - pieces);
  float cumulative = 0.0;
  for (uint p = 0u; p < pieces; p++) {
    cumulative += uniformSplit ? 1.0 : bend[p];
    r.pieceEnd[p] = p + 1u + uint(floor(spare * cumulative / denom + 1e-4));
  }
  r.pieceEnd[pieces - 1u] = CURVE_STEPS;
  r.pieces = pieces;
}

vec2 routeVertex(Route r, uint index) {
  uint p = r.pieces - 1u;
  float t = 1.0;
  if (index < CURVE_STEPS) {
    uint start = 0u;
    for (p = 0u; p < r.pieces; p++) {
      uint end = r.pieceEnd[p];
      if (index < end) {
        t = float(index - start) / float(end - start);
        break;
      }
      start = end;
    }
  }

  if (r.kind == MULTI_BEZIER) {
    if (r.n == 0u) return mix(r.points[0], r.points[1], t);
    vec2 a;
    vec2 c;
    vec2 b;
    bezierPiece(r, p, a, c, b);
    return qbez(a, c, b, t);
  }
  if (!r.rounded) return mix(r.points[p], r.points[p + 1u], t);

  uint corner = p / 2u;
  if ((p & 1u) != 0u) {
    RouteCorner c = routeCorner(r, corner);
    if (c.radius == 0.0) return c.center;
    float angle = c.startAngle + arcSweep(c) * t;
    return c.center + vec2(cos(angle), sin(angle)) * c.radius;
  }

  vec2 a = corner == 0u ? r.points[0] : routeCorner(r, corner - 1u).stop;
  vec2 b = corner == r.n ? r.points[r.n + 1u] : routeCorner(r, corner).start;
  return mix(a, b, t);
}

vec4 routeMidpoint(Route r) {
  uint n = r.n;
  if ((n & 1u) == 0u) {
    uint mid = n / 2u;
    vec2 a = r.points[mid];
    vec2 b = r.points[mid + 1u];
    return vec4((a + b) * 0.5, b - a);
  }

  uint mid = (n - 1u) / 2u;
  if (r.kind == MULTI_BEZIER) {
    vec2 a;
    vec2 c;
    vec2 b;
    bezierPiece(r, mid, a, c, b);
    return vec4(qbez(a, c, b, 0.5), b - a);
  }

  vec2 p = r.points[mid + 1u];
  if (!r.rounded) return vec4(p, p - r.points[mid]);
  RouteCorner c = routeCorner(r, mid);
  if (c.radius == 0.0) return vec4(p, r.points[mid + 2u] - p);
  vec2 v = normalize(p - c.center) * c.radius;
  return vec4(c.center + v, vec2(v.y, -v.x));
}
`;
