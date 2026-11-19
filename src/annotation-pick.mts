import { annotationViews } from './annotation-view.mjs';
import { annotationHandle } from './annotations.mjs';
import { PROP } from './style-props.mjs';
import { curvePointAt, routeVertex, CURVE_SEGS } from './curve-geometry.mjs';
import {
  annotationShapeContains,
  annotationArrowContains,
} from './annotation-shapes.mjs';
import type { Core } from './core.mjs';
import type { AnnotationCollection } from './annotations.mjs';
import type { Position } from './types.mjs';
/** An annotation's visible hit, with caption overflow reported on its owner. */
export interface AnnotationHit {
  annotation: AnnotationCollection;
  part: 'body' | 'label';
}
/** Squared point-to-segment distance; shared by graph and annotation picking. @internal */
export function annotationSegmentDistance(
  p: Position,
  a: Position,
  b: Position,
): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2;
}
/** CPU check for graph paint above the background annotation tier. @internal */
export function graphPaintAt(cy: Core, p: Position, pad = 0): boolean {
  const at = cy._viewport.modelToRendered(p);
  if (cy.nodeAt(at.x, at.y) != null) return true;
  const store = cy._store;
  for (const edge of cy.edges()) {
    if (!edge.visible()) continue;
    const slot = edge._first()!.slot;
    const ev = store.curveEvalAt(slot),
      route = store.curveRouteAt(slot);
    const radius = Number(edge.style(PROP.WIDTH)) / 2 + pad;
    if (ev == null && route == null) {
      const a = edge.sourceEndpoint()!,
        b = edge.targetEndpoint()!;
      if (annotationSegmentDistance(p, a, b) <= radius * radius) return true;
      continue;
    }
    let prev: Position | undefined;
    for (let i = 0; i <= CURVE_SEGS; i++) {
      const point = { x: 0, y: 0 };
      if (ev != null) curvePointAt(ev, i / CURVE_SEGS, point);
      else routeVertex(route!, i, point);
      if (
        prev != null &&
        annotationSegmentDistance(p, prev, point) <= radius * radius
      )
        return true;
      prev = point;
    }
  }
  return false;
}
/** Reverse paint walk, using the same fixed geometry and visible captions as drawing. @internal */
export function annotationHitAt(
  cy: Core,
  p: Position,
  layer?: 'background' | 'foreground',
  includeGraph = true,
): AnnotationHit | null {
  const views = annotationViews(cy);
  const inside = (b: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }): boolean => p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2;
  for (let i = views.length - 1; i >= 0; i--) {
    const v = views[i],
      d = v.definition,
      g = v.geometry;
    if (
      (layer != null && d.layer !== layer) ||
      (d.selectable === false && d.grabbable === false) ||
      Number(v.style[PROP.OPACITY]) <= 0 ||
      (d.kind === 'shape' && d.shape === 'custom')
    )
      continue;
    const row = cy._store.annotations.records.get(v.id)!;
    let part: 'label' | 'body' | undefined;
    if (v.caption != null && inside(v.caption.bounds)) part = 'label';
    else if (v.path != null) {
      const radius =
        Number(v.style[PROP.WIDTH]) / 2 + 2 / (cy.zoom() as number);
      if (
        v.path.some(
          (a, j) =>
            j > 0 &&
            annotationSegmentDistance(p, v.path![j - 1], a) <= radius * radius,
        )
      )
        part = 'body';
      if (part == null && d.kind === 'arrow') {
        const path = v.path;
        for (const [key, tip, other] of [
          [PROP.SOURCE_ARROW_SHAPE, path[0], path[1]],
          [
            PROP.TARGET_ARROW_SHAPE,
            path[path.length - 1],
            path[path.length - 2],
          ],
        ] as const)
          if (
            other != null &&
            annotationArrowContains(
              String(v.style[key] ?? 'none'),
              p,
              tip,
              other,
              Number(v.style[PROP.WIDTH]),
              Number(v.style[PROP.ARROW_SCALE]),
            )
          )
            part = 'body';
      }
    } else if (inside(v.bounds)) {
      const hit =
        d.kind === 'shape'
          ? annotationShapeContains(
              String(v.style[PROP.SHAPE] ?? d.shape ?? 'rectangle'),
              p.x - (g.x1 + g.x2) / 2,
              p.y - (g.y1 + g.y2) / 2,
              g.w,
              g.h,
              Number(v.style[PROP.BORDER_WIDTH]),
            )
          : inside(g);
      if (hit) part = 'body';
    }
    if (part != null) {
      if (d.layer === 'background' && includeGraph && graphPaintAt(cy, p))
        return null;
      return { annotation: annotationHandle(cy, row), part };
    }
  }
  return null;
}
