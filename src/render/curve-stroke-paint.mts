import { COL, FLAG_ALIVE, FLAG_CURVED, GROUP_EDGES } from '../contract.mjs';
import type { ColumnId, ModelView, StoreDelta } from '../contract.mjs';

export const CURVE_STROKE_PAINT_COLUMNS: readonly ColumnId[] = [
  COL.EDGE_LINE_COLOR,
  COL.EDGE_OPACITY,
  COL.EDGE_GRADIENT,
  COL.EDGE_CASING,
];
const inputs = new Set([COL.EDGE_FLAGS, ...CURVE_STROKE_PAINT_COLUMNS]);
const present = FLAG_ALIVE | FLAG_CURVED;

/** Summarizes authored alpha over the curved stream's dirty paint spans. */
export class CurveStrokePaint {
  private slots: Uint8Array | null = null;
  private count = 0;

  /** Read packed alpha from the renderer's current model view. */
  constructor(private readonly view: ModelView) {}

  /** Whether at least one curved stroke uses translucent authored paint. */
  translucent(): boolean {
    if (this.slots == null) {
      this.slots = new Uint8Array(
        Math.ceil(this.view.capacity(GROUP_EDGES) / 8),
      );
      this.scan(0, this.view.highWater(GROUP_EDGES));
    }
    return this.count > 0;
  }

  /** Update the paint summary after a store frame. */
  update(delta: StoreDelta, resized: boolean): void {
    if (this.slots == null) return;
    if (resized) {
      this.slots = null;
      this.count = 0;
      return;
    }

    let first = this.view.highWater(GROUP_EDGES);
    let last = 0;
    for (const span of delta.spans) {
      if (inputs.has(span.column)) {
        first = Math.min(first, span.start);
        last = Math.max(last, span.end);
      }
    }
    this.scan(first, last);
  }

  private scan(first: number, last: number): void {
    const slots = this.slots;
    if (slots == null || first >= last) return;

    const flags = this.view.column(COL.EDGE_FLAGS) as Uint32Array;
    const colors = this.view.column(COL.EDGE_LINE_COLOR) as Uint8Array;
    const opacities = this.view.column(COL.EDGE_OPACITY) as Float32Array;
    const gradients = this.view.column(COL.EDGE_GRADIENT) as Uint32Array;
    const casing = this.view.column(COL.EDGE_CASING) as Uint32Array;

    for (let slot = first; slot < last; slot++) {
      const bit = 1 << (slot & 7);
      const at = slot >> 3;
      const before = (slots[at] & bit) !== 0;
      const caseAlpha = casing[slot * 4] >>> 24;
      const after =
        (flags[slot] & present) === present &&
        ((caseAlpha > 0 && caseAlpha < 255) ||
          lineMayBlend(
            colors[slot * 4 + 3],
            opacities[slot],
            gradients,
            slot * 8,
          ));
      if (before === after) continue;
      slots[at] ^= bit;
      this.count += after ? 1 : -1;
    }
  }
}

function lineMayBlend(
  colorAlpha: number,
  opacity: number,
  gradient: Uint32Array,
  offset: number,
): boolean {
  if (opacity <= 0) return false;
  const meta = gradient[offset];
  if ((meta & 3) === 0)
    return colorAlpha > 0 && (colorAlpha < 255 || opacity < 1);

  const count = (meta >> 5) & 7;
  let lowest = 255;
  let highest = 0;
  for (let i = 1; i <= count; i++) {
    const alpha = gradient[offset + i] >>> 24;
    lowest = Math.min(lowest, alpha);
    highest = Math.max(highest, alpha);
  }
  return highest > 0 && (lowest < 255 || opacity < 1);
}
