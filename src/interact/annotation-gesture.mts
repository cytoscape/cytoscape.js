import type { PointerHandler } from './pointer.mjs';
import { annotationHitAt } from '../annotation-pick.mjs';
import { annotationHandle } from '../annotations.mjs';
import type { AnnotationCollection } from '../annotations.mjs';
import {
  ANNOTATION_POINTS,
  annotationEnd,
  annotationGeometry,
  annotationTarget,
  boxPoint,
  validateAttachments,
} from '../annotation-geometry.mjs';
import type {
  AnnotationAttachment,
  AnnotationDefinition,
} from '../annotation-types.mjs';
import { copyAnnotation } from '../store/annotation-table.mjs';
import { DATA_ID } from '../contract.mjs';
import type { AnnotationRecord } from '../store/annotation-table.mjs';
import type { Collection } from '../collection.mjs';
import type { Position } from '../types.mjs';
import type { Core } from '../core.mjs';

/** Annotation body gesture; snapshots make cancel a rollback, including links. @internal */
export interface AnnotationGesture {
  pointerId: number;
  annotation: AnnotationCollection;
  part: 'body' | 'label';
  rows: AnnotationRecord[];
  nodes: Collection;
  snapshots: Map<AnnotationRecord, AnnotationDefinition>;
  positions: Map<string, Position>;
  ownPoints: Map<AnnotationRecord, AnnotationAttachment['ownPoint']>;
  start: Position;
  last: Position;
  moved: boolean;
  touch: boolean;
  preview?: HTMLDivElement;
}
const movableNodes = (cy: Core): Collection =>
  cy.nodes({ selected: true }).filter((n) => n.grabbable() && !n.locked());
/** Selected draggable annotations that accompany a graph/body drag. @internal */
export function annotationDragRows(cy: Core): AnnotationRecord[] {
  return cy.annotations({ selected: true }).filter((a) => a.grabbable())._rows;
}
/** Detach only links whose targets are outside the moving set, at the threshold. @internal */
export function beginAnnotationMovement(
  cy: Core,
  rows: AnnotationRecord[],
  nodes: Collection,
): void {
  const ids = new Set([
    ...rows.map((r) => r.definition.data![DATA_ID]!),
    ...nodes.map((n) => n.id()!),
  ]);
  for (const edge of cy.edges())
    if (ids.has(edge.source().id()!) && ids.has(edge.target().id()!))
      ids.add(edge.id()!);
  for (const row of rows) {
    const d = row.definition,
      handle = annotationHandle(cy, row);
    if (d.kind === 'line' || d.kind === 'arrow') {
      for (const end of ['start', 'end'] as const)
        if (
          d.attachments?.[end] != null &&
          !ids.has(d.attachments[end]!.targetId)
        )
          handle.detach(end);
    } else if (
      'attachment' in d &&
      d.attachment != null &&
      !ids.has(d.attachment.targetId)
    )
      handle.detach();
  }
}
/** Move each free object once; attached followers derive their movement from targets. @internal */
export function moveAnnotationRows(
  cy: Core,
  rows: AnnotationRecord[],
  delta: Position,
): void {
  for (const row of rows) {
    if (!row.alive) continue;
    const d = row.definition;
    if (d.kind === 'line' || d.kind === 'arrow') {
      for (const end of ['start', 'end'] as const)
        if (d.attachments?.[end] == null)
          d[end] = { x: d[end]!.x + delta.x, y: d[end]!.y + delta.y };
      d.bends = d.bends?.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y }));
    } else if (!('attachment' in d) || d.attachment == null)
      d.position = { x: d.position!.x + delta.x, y: d.position!.y + delta.y };
  }
  if (rows.length) cy._store.annotations.touch();
}
/** Nearest valid anchor, measured from the dragged own point in CSS pixels. @internal */
export function nearestAnnotationAttachment(
  cy: Core,
  row: AnnotationRecord,
  ownPoint: AnnotationAttachment['ownPoint'],
  radiusCss: number,
  end?: 'start' | 'end',
): AnnotationAttachment | undefined {
  const d = row.definition;
  const source =
    end == null
      ? boxPoint(annotationGeometry(cy, row), ownPoint)
      : annotationEnd(cy, row, end);
  const zoom = cy.zoom() as number;
  let best = radiusCss * radiusCss,
    found: AnnotationAttachment | undefined;
  const targets: {
    id: string;
    points: AnnotationAttachment['targetPoint'][];
  }[] = [];
  for (const n of cy.nodes())
    if (n.visible()) targets.push({ id: n.id()!, points: ANNOTATION_POINTS });
  for (const edge of cy.edges())
    if (edge.visible())
      targets.push({
        id: edge.id()!,
        points: ['source', 'midpoint', 'target'],
      });
  for (const other of cy._store.annotations.records.values())
    if (other !== row && other.definition.visible !== false)
      targets.push({
        id: other.definition.data![DATA_ID]!,
        points: ANNOTATION_POINTS,
      });
  for (const target of targets)
    for (const targetPoint of target.points) {
      const point = annotationTarget(cy, target.id, targetPoint)!;
      const distance =
        ((point.x - source.x) ** 2 + (point.y - source.y) ** 2) * zoom * zoom;
      if (distance > best) continue;
      const a: AnnotationAttachment = {
        targetId: target.id,
        targetPoint,
        ownPoint,
      };
      const next = copyAnnotation(d);
      if (end != null && (next.kind === 'line' || next.kind === 'arrow'))
        next.attachments = { ...next.attachments, [end]: a };
      else if (next.kind !== 'line' && next.kind !== 'arrow')
        (
          next as AnnotationDefinition & { attachment?: AnnotationAttachment }
        ).attachment = a;
      try {
        validateAttachments(cy, row, next);
      } catch {
        continue;
      }
      best = distance;
      found = a;
    }
  return found;
}
/** CSS snapping radius, with the same per-device default as tap thresholds. @internal */
export function annotationSnapRadius(cy: Core, touch: boolean): number {
  const option = cy._options.annotationSnapDistance;
  return typeof option === 'number'
    ? option
    : (option?.[touch ? 'touch' : 'desktop'] ?? (touch ? 8 : 4));
}
const emit = (
  ph: PointerHandler,
  type: string,
  gesture: AnnotationGesture,
  pos: Position,
): void => {
  ph.cy._emitter.emit({
    type,
    target: gesture.annotation,
    position: ph.cy._viewport.renderedToModel(pos),
    originalEvent: ph.domEvent ?? undefined,
    annotationPart: gesture.part,
  });
};
/** Intercept a foreground hit, or a background hit only when graph paint misses. @internal */
export function annotationPointerDown(
  ph: PointerHandler,
  e: PointerEvent,
  pos: Position,
): boolean {
  const model = ph.cy._viewport.renderedToModel(pos);
  const hit = annotationHitAt(ph.cy, model);
  if (hit == null) return false;
  const a = hit.annotation;
  const rows = a.selected()
    ? annotationDragRows(ph.cy)
    : a.grabbable()
      ? a._rows
      : [];
  const nodes = a.selected() ? movableNodes(ph.cy) : ph.cy.collection();
  const ownPoints = new Map<
    AnnotationRecord,
    AnnotationAttachment['ownPoint']
  >();
  for (const row of rows) {
    const d = row.definition;
    ownPoints.set(
      row,
      'attachment' in d ? (d.attachment?.ownPoint ?? 'center') : 'center',
    );
    row.active = true;
  }
  ph.annotationDown = {
    pointerId: e.pointerId,
    annotation: a,
    part: hit.part,
    rows,
    nodes,
    snapshots: new Map(rows.map((r) => [r, copyAnnotation(r.definition)])),
    positions: new Map(nodes.map((n) => [n.id()!, { ...n.position()! }])),
    ownPoints,
    start: pos,
    last: pos,
    moved: false,
    touch: e.pointerType === 'touch',
  };
  ph.cy._store.annotations.touch();
  emit(ph, 'pointerdown', ph.annotationDown, pos);
  emit(ph, 'annotationgrab', ph.annotationDown, pos);
  return true;
}
/** Move after threshold, previewing a valid live attachment without committing it. @internal */
export function annotationPointerMove(
  ph: PointerHandler,
  e: PointerEvent,
  pos: Position,
): boolean {
  const g = ph.annotationDown;
  if (g == null || g.pointerId !== e.pointerId) return false;
  if (g.annotation.removed()) {
    annotationPointerUp(ph, e, true);
    return true;
  }
  if (!g.moved) {
    if (
      Math.hypot(pos.x - g.start.x, pos.y - g.start.y) < ph.tapThreshold(e) ||
      !g.rows.length
    )
      return true;
    g.moved = true;
    beginAnnotationMovement(ph.cy, g.rows, g.nodes);
  }
  const zoom = ph.cy.zoom() as number;
  const delta = { x: (pos.x - g.last.x) / zoom, y: (pos.y - g.last.y) / zoom };
  g.last = pos;
  g.nodes.shift(delta);
  moveAnnotationRows(ph.cy, g.rows, delta);
  emit(ph, 'annotationdrag', g, pos);
  const row = g.annotation._rows[0],
    d = row.definition;
  const end = d.kind === 'line' || d.kind === 'arrow' ? 'end' : undefined;
  const linked =
    end != null && (d.kind === 'line' || d.kind === 'arrow')
      ? d.attachments?.[end]
      : 'attachment' in d
        ? d.attachment
        : undefined;
  const next =
    linked == null
      ? nearestAnnotationAttachment(
          ph.cy,
          row,
          g.ownPoints.get(row) ?? 'center',
          annotationSnapRadius(ph.cy, g.touch),
          end,
        )
      : undefined;
  if (next == null) {
    g.preview?.remove();
    g.preview = undefined;
  } else {
    g.preview ??= document.createElement('div');
    const at = ph.cy._viewport.modelToRendered(
      annotationTarget(ph.cy, next.targetId, next.targetPoint)!,
    );
    g.preview.style.cssText = `position:absolute;pointer-events:none;width:10px;height:10px;border:2px solid #1683ff;border-radius:50%;transform:translate(-50%,-50%);left:${at.x}px;top:${at.y}px;z-index:10`;
    ph.canvas.parentElement?.appendChild(g.preview);
  }
  return true;
}
/** Release rechecks snapping; cancellation restores every snapshot including detached links. @internal */
export function annotationPointerUp(
  ph: PointerHandler,
  e: PointerEvent,
  cancel = false,
): boolean {
  const g = ph.annotationDown;
  if (g == null || g.pointerId !== e.pointerId) return false;
  cancel ||= g.annotation.removed();
  ph.annotationDown = null;
  ph.touches.delete(e.pointerId);
  g.preview?.remove();
  if (cancel) {
    for (const [row, definition] of g.snapshots) {
      if (!row.alive) continue;
      const current = row.definition;
      if (definition.kind === 'line' || definition.kind === 'arrow') {
        for (const end of ['start', 'end'] as const) {
          const link = definition.attachments?.[end];
          if (
            link != null &&
            annotationTarget(ph.cy, link.targetId, link.targetPoint) == null
          ) {
            delete definition.attachments![end];
            if (current.kind === 'line' || current.kind === 'arrow')
              definition[end] = current[end];
          }
        }
      } else if (
        'attachment' in definition &&
        definition.attachment != null &&
        annotationTarget(
          ph.cy,
          definition.attachment.targetId,
          definition.attachment.targetPoint,
        ) == null
      ) {
        delete definition.attachment;
        definition.position = current.position;
      }
      row.definition = definition;
    }
    for (const [id, p] of g.positions) ph.cy.$id(id).position(p);
  } else if (g.moved) {
    for (const row of g.rows) {
      const d = row.definition;
      if (d.kind === 'line' || d.kind === 'arrow') {
        for (const end of ['start', 'end'] as const)
          if (d.attachments?.[end] == null) {
            const a = nearestAnnotationAttachment(
              ph.cy,
              row,
              'center',
              annotationSnapRadius(ph.cy, g.touch),
              end,
            );
            if (a != null) annotationHandle(ph.cy, row).attachment(end, a);
          }
      } else if (!('attachment' in d) || d.attachment == null) {
        const a = nearestAnnotationAttachment(
          ph.cy,
          row,
          g.ownPoints.get(row) ?? 'center',
          annotationSnapRadius(ph.cy, g.touch),
        );
        if (a != null) annotationHandle(ph.cy, row).attachment(a);
      }
    }
  } else {
    const additive =
      e.shiftKey ||
      e.metaKey ||
      e.ctrlKey ||
      ph.cy.selectionType() === 'additive';
    if (!additive) {
      ph.cy.elements({ selected: true }).unselect();
      ph.cy
        .annotations({ selected: true })
        .filter((a) => a.id() !== g.annotation.id())
        .unselect();
    }
    if (g.annotation.selected()) g.annotation.unselect();
    else g.annotation.select();
    emit(ph, 'annotationtap', g, ph.eventPos(e));
  }
  for (const row of g.rows) row.active = false;
  ph.cy._store.annotations.touch();
  emit(ph, cancel ? 'annotationcancel' : 'annotationfree', g, ph.eventPos(e));
  return true;
}
