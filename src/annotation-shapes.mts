import { insideShape } from './cpu-pick.mjs';
import { SHAPES, ARROW_ENUM } from './style/tables.mjs';
import { ARROW_CIRCLE, ARROW_CIRCLE_TRIANGLE } from './contract.mjs';
import {
  ARROW_POINTS,
  ARROW_COMPOUND_POINTS,
  arrowSizeModel,
  arrowBarBoundsModel,
  insideUnitPolygon,
} from './shape-points.mjs';
import type { Position } from './types.mjs';
/** Annotation-only shape ID, outside the packed graph-node vocabulary. @internal */
export const ANNOTATION_STAR6 = 100;
/** Six-point star polygon, shared by CPU picking and its generated SDF. @internal */
export const ANNOTATION_STAR6_POINTS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6 - Math.PI / 2,
    radius = i % 2 ? 1 / Math.sqrt(3) : 1;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}).flat();
/** Map Desktop spellings onto existing node SDFs without silently drawing rectangles. @internal */
export function annotationShapeId(shape: string): number {
  return shape === 'star6'
    ? ANNOTATION_STAR6
    : (SHAPES[
        shape === 'star5'
          ? 'star'
          : shape === 'parallelogram'
            ? 'rhomboid'
            : shape
      ] ?? SHAPES.rectangle);
}
/** The authored shape's CPU inside-test, shared with graph geometry. @internal */
export function annotationShapeContains(
  shape: string,
  dx: number,
  dy: number,
  width: number,
  height: number,
  border: number,
): boolean {
  const hw = width / 2 + border / 2,
    hh = height / 2 + border / 2;
  if (shape === 'star6')
    return insideUnitPolygon(
      ANNOTATION_STAR6_POINTS,
      dx / (hw || 1),
      dy / (hh || 1),
    );
  return insideShape(
    annotationShapeId(shape),
    dx,
    dy,
    hw,
    hh,
    Math.min(width / 4, height / 4, 8) + border / 2,
    1,
  );
}
/** Shared arrow-frame transform, with the tip at the chosen end. @internal */
export function annotationArrowPoint(
  point: Position,
  tip: Position,
  other: Position,
): Position {
  const angle = Math.atan2(tip.y - other.y, tip.x - other.x) - Math.PI / 2;
  const dx = point.x - tip.x,
    dy = point.y - tip.y;
  return {
    x: dx * Math.cos(angle) + dy * Math.sin(angle),
    y: -dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}
/** Pick all existing arrow heads from the same unit point tables as their SDFs. @internal */
export function annotationArrowContains(
  shape: string,
  point: Position,
  tip: Position,
  other: Position,
  width: number,
  scale: number,
): boolean {
  const id = ARROW_ENUM[shape],
    size = arrowSizeModel(width, scale),
    p = annotationArrowPoint(point, tip, other);
  if (size <= 0) return false;
  const x = p.x / size,
    y = p.y / size;
  if (
    (id === ARROW_CIRCLE || id === ARROW_CIRCLE_TRIANGLE) &&
    x * x + y * y <= 0.15 * 0.15
  )
    return true;
  const bar = arrowBarBoundsModel(id, width, scale);
  if (
    bar != null &&
    p.x >= bar[0] &&
    p.x <= bar[2] &&
    p.y >= bar[1] &&
    p.y <= bar[3]
  )
    return true;
  const points = ARROW_POINTS.get(id);
  if (points != null && insideUnitPolygon(points, x, y)) return true;
  return (ARROW_COMPOUND_POINTS.get(id) ?? []).some((part) =>
    insideUnitPolygon(part, x, y),
  );
}
