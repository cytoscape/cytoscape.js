import {
  ARROW_BAR_HALF_WIDTH,
  ARROW_BAR_MIN_SIZE_RATIO,
  ARROW_COMPOUND_POINTS,
  ARROW_POINTS,
  ARROW_TRIANGLE_TEE_BAR_FRONT,
} from '../../../shape-points.mjs';
import {
  ARROW_CIRCLE,
  ARROW_CIRCLE_TRIANGLE,
  ARROW_CIRCLE_TRIANGLE_RADIUS,
  ARROW_TEE,
  ARROW_TRIANGLE_TEE,
} from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';

function polygon(name: string, points: readonly number[]): string {
  const count = points.length / 2;
  const literals = Array.from(
    { length: count },
    (_, i) =>
      `vec2(${points[2 * i].toFixed(8)}, ${points[2 * i + 1].toFixed(8)})`,
  ).join(', ');
  return glsl`
float ${name}(vec2 p, float size) {
  vec2 points[${count}] = vec2[${count}](${literals});
  for (int i = 0; i < ${count}; i++) points[i] *= size;
  float d = dot(p - points[0], p - points[0]);
  float signOf = 1.0;
  int prev = ${count - 1};
  for (int i = 0; i < ${count}; i++) {
    vec2 e = points[prev] - points[i];
    vec2 w = p - points[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bool c1 = p.y >= points[i].y;
    bool c2 = p.y < points[prev].y;
    bool c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) signOf = -signOf;
    prev = i;
  }
  return signOf * sqrt(d);
}
`;
}

const simple = [...ARROW_POINTS].filter(([id]) => id !== ARROW_TEE);
const polygons = simple
  .map(([id, points]) => polygon(`arrow${id}SD`, points))
  .join('');
const cases = simple
  .map(([id]) => `case ${id}u: return arrow${id}SD(p, size);\n`)
  .join('');
const triangleTee = polygon(
  'triangleTeeSD',
  ARROW_COMPOUND_POINTS.get(ARROW_TRIANGLE_TEE)![0],
);
const circleTriangle = polygon(
  'circleTriangleSD',
  ARROW_COMPOUND_POINTS.get(ARROW_CIRCLE_TRIANGLE)![0],
);

/** Distances and hollow coverage over the shared arrow point tables. */
export const ARROW_SDF = glsl`
${polygons}
${triangleTee}
${circleTriangle}

float teeSD(vec2 p, float size, float widthPx, float frontY) {
  float thickness = max(${ARROW_BAR_MIN_SIZE_RATIO} * size, widthPx);
  vec2 halfSize = vec2(${ARROW_BAR_HALF_WIDTH} * size, thickness * 0.5);
  vec2 q = abs(p - vec2(0.0, frontY - thickness * 0.5)) - halfSize;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0)));
}

float arrowCircleSD(vec2 p, float size) {
  return length(p) - ${ARROW_CIRCLE_TRIANGLE_RADIUS} * size;
}

float arrowSD(uint shape, vec2 p, float size, float widthPx) {
  switch (shape) {
  ${cases}
    case ${ARROW_TEE}u: return teeSD(p, size, widthPx, 0.0);
    case ${ARROW_TRIANGLE_TEE}u:
      return min(triangleTeeSD(p, size), teeSD(p, size, widthPx, -${ARROW_TRIANGLE_TEE_BAR_FRONT} * size));
    case ${ARROW_CIRCLE_TRIANGLE}u: return min(circleTriangleSD(p, size), arrowCircleSD(p, size));
    case ${ARROW_CIRCLE}u: return arrowCircleSD(p, size);
    default: return 1e6;
  }
}

float arrowCoverage(float sd, bool hollow, float strokePx) {
  float edge = hollow ? strokePx * 0.5 : 0.0;
  return 1.0 - smoothstep(edge - 0.75, edge + 0.75, hollow ? abs(sd) : sd);
}

float shadeArrow(uint shape, vec2 p, float size, float widthPx, bool hollow, float strokePx) {
  if (hollow && shape == ${ARROW_TRIANGLE_TEE}u) {
    return max(arrowCoverage(triangleTeeSD(p, size), true, strokePx),
      arrowCoverage(teeSD(p, size, widthPx, -${ARROW_TRIANGLE_TEE_BAR_FRONT} * size), true, strokePx));
  }
  if (hollow && shape == ${ARROW_CIRCLE_TRIANGLE}u) {
    return max(arrowCoverage(circleTriangleSD(p, size), true, strokePx),
      arrowCoverage(arrowCircleSD(p, size), true, strokePx));
  }
  return arrowCoverage(arrowSD(shape, p, size, widthPx), hollow, strokePx);
}
`;
