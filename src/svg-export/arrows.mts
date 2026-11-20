import {
  ARROW_CIRCLE,
  ARROW_CIRCLE_TRIANGLE,
  ARROW_CIRCLE_TRIANGLE_RADIUS,
  ARROW_NONE,
  ARROW_TRIANGLE_TEE,
} from '../contract.mjs';
import {
  ARROW_COMPOUND_POINTS,
  ARROW_POINTS,
  arrowBarBoundsModel,
  arrowSizeModel,
} from '../shape-points.mjs';
import type { Position } from '../types.mjs';
import { num, polygonPath, svgElement as tag } from './xml.mjs';

/** Place a head from the shared arrow geometry in its local frame. */
export function arrow(
  shape: number,
  tip: Position,
  dx: number,
  dy: number,
  width: number,
  scale: number,
  color: string,
  strokeWidth: number = 0,
  role?: string,
): string {
  const length = Math.hypot(dx, dy);
  if (shape === ARROW_NONE || length === 0) return '';
  const ux = dx / length;
  const uy = dy / length;
  const matrix = [-uy, ux, ux, uy, tip.x, tip.y].map(num).join(' ');
  const size = arrowSizeModel(width, scale);
  const parts: string[] = [];
  const simple = ARROW_POINTS.get(shape);
  const compound = ARROW_COMPOUND_POINTS.get(shape);
  for (const pts of simple == null ? (compound ?? []) : [simple]) {
    parts.push(tag('path', { d: polygonPath(pts.map((v) => v * size)) }));
    if (shape === ARROW_TRIANGLE_TEE) break; // the shared width-aware bar below
  }
  const bar = arrowBarBoundsModel(shape, width, scale);
  if (bar != null) {
    const [left, top, right, bottom] = bar;
    parts.push(
      tag('rect', {
        x: left,
        y: bottom,
        width: right - left,
        height: top - bottom,
      }),
    );
  }
  if (shape === ARROW_CIRCLE || shape === ARROW_CIRCLE_TRIANGLE) {
    parts.push(tag('circle', { r: ARROW_CIRCLE_TRIANGLE_RADIUS * size }));
  }

  return tag(
    'g',
    {
      'data-arrow': role,
      transform: `matrix(${matrix})`,
      fill: strokeWidth > 0 ? 'none' : color,
      stroke: strokeWidth > 0 ? color : undefined,
      'stroke-width': strokeWidth > 0 ? strokeWidth : undefined,
    },
    parts.join(''),
  );
}
