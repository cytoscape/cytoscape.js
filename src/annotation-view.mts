import { DATA_ID } from './contract.mjs';
import {
  annotationBounds,
  annotationCaption,
  annotationEnd,
  annotationGeometry,
  resolvedAnnotationStyle,
} from './annotation-geometry.mjs';
import { copyAnnotation } from './store/annotation-table.mjs';
import type { AnnotationBounds } from './annotation-geometry.mjs';
import type { AnnotationDefinition } from './annotation-types.mjs';
import type { Position } from './types.mjs';
import type { Core } from './core.mjs';
/** CPU-canonical renderer snapshot, transferable without graph handles. */
export interface AnnotationView {
  /** Coarse authored/geometry generation, shared by one resolved population. */
  version?: string;
  id: string;
  definition: AnnotationDefinition;
  bounds: AnnotationBounds;
  geometry: AnnotationBounds;
  style: Record<string, string | number | boolean>;
  path?: Position[];
  imageId?: number;
  caption?: ReturnType<typeof annotationCaption>;
}
const snapshots = new WeakMap<Core, { key: string; views: AnnotationView[] }>();
/** Resolve authored annotations once at the model/renderer boundary. @internal */
export function annotationViews(cy: Core): AnnotationView[] {
  const store = cy._store;
  store.flushDerived();
  const key = `${store.annotations.epoch}:${store.geoEpoch}:${store.positionEpoch}:${store.labelFont}:${store.labelFontStyle}:${store.labelFontWeight}`;
  const old = snapshots.get(cy);
  if (old?.key === key) return old.views;
  const views = cy._store.annotations
    .list()
    .filter((row) => row.definition.visible !== false)
    .map((row) => {
      const d = row.definition;
      return {
        version: key,
        id: d.data![DATA_ID]!,
        definition: {
          ...copyAnnotation(d),
          data: { [DATA_ID]: d.data![DATA_ID] },
        },
        bounds: annotationBounds(cy, row),
        geometry: annotationGeometry(cy, row),
        style: resolvedAnnotationStyle(cy, row),
        caption: annotationCaption(cy, row),
        imageId: row.imageId,
        ...(d.kind === 'line' || d.kind === 'arrow'
          ? {
              path: [
                annotationEnd(cy, row, 'start'),
                ...(d.bends ?? []),
                annotationEnd(cy, row, 'end'),
              ],
            }
          : {}),
      };
    });
  snapshots.set(cy, { key, views });
  return views;
}
/** Cheap pure CPU frustum predicate in model pixels. @internal */
export function annotationVisible(
  view: AnnotationView,
  frame: ArrayLike<number>,
): boolean {
  const b = view.bounds,
    z = frame[4];
  return (
    b.x2 * z + frame[2] >= 0 &&
    b.y2 * z + frame[3] >= 0 &&
    b.x1 * z + frame[2] <= frame[0] &&
    b.y1 * z + frame[3] <= frame[1]
  );
}
