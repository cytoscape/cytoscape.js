import { annotationViews } from './annotation-view.mjs';
import { annotationHandle } from './annotations.mjs';
import { PROP } from './style-props.mjs';
import { curvePointAt, routeVertex, CURVE_SEGS } from './curve-geometry.mjs';
import { POLYGON_POINTS } from './shape-points.mjs';
import { SHAPES } from './style/tables.mjs';
import type { Core } from './core.mjs';
import type { AnnotationCollection } from './annotations.mjs';
import type { Position } from './types.mjs';
/** An annotation's visible hit, with caption overflow reported on its owner. */
export interface AnnotationHit { annotation: AnnotationCollection; part: 'body' | 'label' }
/** Squared point-to-segment distance; shared by graph and annotation picking. @internal */
export function annotationSegmentDistance(p: Position, a: Position, b: Position): number {
  const dx = b.x-a.x, dy = b.y-a.y;
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy || 1)));
  return (p.x-a.x-t*dx)**2 + (p.y-a.y-t*dy)**2;
}
/** CPU check for graph paint above the background annotation tier. @internal */
export function graphPaintAt(cy: Core, p: Position, pad = 0): boolean {
  const at = cy._viewport.modelToRendered(p);
  if (cy.nodeAt(at.x,at.y) != null) return true;
  const store = cy._store;
  for (const edge of cy.edges()) {
    if (!edge.visible()) continue;
    const slot = edge._first()!.slot;
    const ev = store.curveEvalAt(slot), route = store.curveRouteAt(slot);
    const radius = Number(edge.style(PROP.WIDTH)) / 2 + pad;
    if (ev == null && route == null) {
      const a = edge.sourceEndpoint()!, b = edge.targetEndpoint()!;
      if (annotationSegmentDistance(p,a,b) <= radius*radius) return true;
      continue;
    }
    let prev: Position | undefined;
    for (let i=0; i<=CURVE_SEGS; i++) {
      const point = { x:0,y:0 };
      if (ev != null) curvePointAt(ev,i/CURVE_SEGS,point); else routeVertex(route!,i,point);
      if (prev != null && annotationSegmentDistance(p,prev,point) <= radius*radius) return true;
      prev = point;
    }
  }
  return false;
}
/** Reverse paint walk, using the same fixed geometry and visible captions as drawing. @internal */
export function annotationHitAt(cy: Core, p: Position, layer?: 'background' | 'foreground', includeGraph = true): AnnotationHit | null {
  const views = annotationViews(cy);
  const inside = (b: { x1: number; y1: number; x2: number; y2: number }): boolean => p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2;
  for (let i=views.length-1; i>=0; i--) {
    const v = views[i], d = v.definition, g = v.geometry;
    if (layer != null && d.layer !== layer || d.selectable === false && d.grabbable === false || Number(v.style[PROP.OPACITY]) <= 0 || d.kind === 'shape' && d.shape === 'custom') continue;
    const row = cy._store.annotations.records.get(v.id)!;
    let part: 'label' | 'body' | undefined;
    if (v.caption != null && inside(v.caption.bounds)) part = 'label';
    else if (v.path != null) {
      const radius = Number(v.style[PROP.WIDTH])/2 + 2/(cy.zoom() as number);
      if (v.path.some((a,j) => j > 0 && annotationSegmentDistance(p,v.path![j-1],a) <= radius*radius)) part = 'body';
    } else if (inside(g)) {
      let hit = true;
      if (d.kind === 'shape') {
        const shape = d.shape ?? String(v.style[PROP.SHAPE] ?? 'rectangle');
        const x = (p.x-(g.x1+g.x2)/2)/(g.w/2 || 1), y = (p.y-(g.y1+g.y2)/2)/(g.h/2 || 1);
        if (shape === 'ellipse') hit = x*x+y*y <= 1;
        const polygon = POLYGON_POINTS.get(SHAPES[shape]);
        if (polygon != null) {
          hit = false;
          for (let j=0,k=polygon.length-2; j<polygon.length; k=j,j+=2) {
            if ((polygon[j+1]>y) !== (polygon[k+1]>y) && x < (polygon[k]-polygon[j])*(y-polygon[j+1])/(polygon[k+1]-polygon[j+1])+polygon[j]) hit = !hit;
          }
        }
      }
      if (hit) part = 'body';
    }
    if (part != null) {
      if (d.layer === 'background' && includeGraph && graphPaintAt(cy,p)) return null;
      return { annotation: annotationHandle(cy,row), part };
    }
  }
  return null;
}
