import {
  SHAPE_BARREL,
  SHAPE_BOTTOM_ROUND_RECTANGLE,
  SHAPE_CIRCLE,
  SHAPE_CUT_RECTANGLE,
  SHAPE_ELLIPSE,
  SHAPE_ROUND_RECTANGLE,
} from '../contract.mjs';
import { sampleNodeOutline } from '../compound-hulls.mjs';
import { POLYGON_POINTS, ROUND_POLYGON_SOURCE } from '../shape-points.mjs';
import { svgElement as tag, xy, polygonPath } from './xml.mjs';

type Attributes = Parameters<typeof tag>[1];
export type SvgShape = (attrs?: Attributes) => string;

/** Return reusable markup for a shape centred at the origin. */
export function shapeAt(
  shape: number,
  w: number,
  h: number,
  radius: number,
  polygon?: ArrayLike<number> | null,
): SvgShape {
  const x = -w / 2;
  const y = -h / 2;
  const r = Math.min(w / 2, h / 2, radius);

  if (shape === SHAPE_CIRCLE || shape === SHAPE_ELLIPSE) {
    return (attrs) =>
      tag('ellipse', {
        rx: w / 2,
        ry: shape === SHAPE_CIRCLE ? w / 2 : h / 2,
        ...attrs,
      });
  }

  if (shape === SHAPE_ROUND_RECTANGLE) {
    return (attrs) =>
      tag('rect', { x, y, width: w, height: h, rx: r, ...attrs });
  }

  let d: string;
  if (shape === SHAPE_BOTTOM_ROUND_RECTANGLE && r > 0) {
    d = `M${xy(x, y)} H${-x} V${-y - r} A${r} ${r} 0 0 1 ${xy(-x - r, -y)} H${x + r} A${r} ${r} 0 0 1 ${xy(x, -y - r)} Z`;
  } else if (
    shape === SHAPE_BARREL ||
    shape === SHAPE_CUT_RECTANGLE ||
    ROUND_POLYGON_SOURCE.has(shape)
  ) {
    d = polygonPath(
      sampleNodeOutline(shape, w / 2, h / 2, r, null, 96).flatMap((p) => [
        p.x,
        p.y,
      ]),
    );
  } else {
    const points = polygon ?? POLYGON_POINTS.get(shape);
    if (points == null || points.length < 6) {
      return (attrs) => tag('rect', { x, y, width: w, height: h, ...attrs });
    }
    d = polygonPath(
      Array.from(points, (v, i) => (v * (i % 2 === 0 ? w : h)) / 2),
    );
  }

  return (attrs) => tag('path', { d, ...attrs });
}
