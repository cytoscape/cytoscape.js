import {
  COL,
  FLAG_ALIVE,
  FLAG_CURVED,
  FLAG_CURVED_BOX,
  FLAG_DRAWN,
  FLAG_PARENT,
  GROUP_EDGES,
  GROUP_NODES,
} from '../../contract.mjs';
import type { ViewportCounts } from '../../public-types.mjs';
import type { RenderStoreView } from '../host.mjs';
import type { FrameView } from './frame-view.mjs';

const SHOWN = FLAG_ALIVE | FLAG_DRAWN;

function segmentVisible(
  aX: number,
  aY: number,
  bX: number,
  bY: number,
  width: number,
  height: number,
  margin: number,
): boolean {
  let start = 0;
  let end = 1;
  for (const [a, b, extent] of [
    [aX, bX, width],
    [aY, bY, height],
  ]) {
    const delta = b - a;
    if (Math.abs(delta) < 1e-6) {
      if (a < -margin || a > extent + margin) return false;
    } else {
      const near = (-margin - a) / delta;
      const far = (extent + margin - a) / delta;
      start = Math.max(start, Math.min(near, far));
      end = Math.min(end, Math.max(near, far));
      if (start > end) return false;
    }
  }
  return true;
}

function keepHairline(slot: number, width: number, floor: number): boolean {
  if (width >= floor) return true;
  let interval = 1;
  const alpha = Math.max(0, width / floor);
  while (alpha * interval < 0.5 && interval < 64) interval *= 2;
  return ((Math.imul(slot, 2654435761) >>> 16) & (interval - 1)) === 0;
}

/** Scan the canonical cull inputs for the same four element streams as WebGPU. */
export function countGlViewport(
  store: RenderStoreView,
  view: FrameView,
  hidePx: number,
  edgeFloor: number,
  curves = true,
): ViewportCounts {
  const { width, height, panX, panY, zoomDpr: zoom } = view;
  const flags = store.column(COL.NODE_FLAGS);
  const pos = store.column(COL.NODE_POSITION);
  const sizes = store.column(COL.NODE_SIZE);
  const borders = store.column(COL.NODE_BORDER_WIDTH);
  const geometry = store.column(COL.NODE_BORDER_GEOM);
  const edgeFlags = store.column(COL.EDGE_FLAGS);
  const endpoints = store.column(COL.EDGE_ENDPOINTS);
  const widths = store.column(COL.EDGE_WIDTH);
  const outlineSlack = store.outlineSlack();
  const curveSlack = store.curveSlack() * zoom;
  const haystackSlack = store.haystackSlack() * zoom;
  const shown = (flag: number) => (flag & SHOWN) === SHOWN;
  let nodes = 0;
  let edges = 0;
  for (let slot = 0; slot < store.highWater(GROUP_NODES); slot++) {
    const flag = flags[slot];
    if (!shown(flag)) continue;
    const xy = slot * 2;
    const geom = slot * 4;
    const border = borders[slot] * zoom;
    let outside: number;
    if (flag & FLAG_PARENT) {
      outside = border + outlineSlack * zoom;
    } else {
      const position = geometry[geom + 1] & 255;
      outside = position === 1 ? 0 : position === 2 ? border : border * 0.5;
      if (geometry[geom + 2] >>> 24 !== 0) {
        const packed = geometry[geom + 3];
        outside += (((packed >>> 16) * 0.5 + (packed & 65535)) / 256) * zoom;
      }
    }
    let hx = sizes[xy] * zoom * 0.5;
    let hy = sizes[xy + 1] * zoom * 0.5;
    if (Math.max(hx, hy) * 2 < hidePx) hx = hy = hidePx * 0.5;
    hx += 2 + outside;
    hy += 2 + outside;
    const x = pos[xy] * zoom + panX;
    const y = pos[xy + 1] * zoom + panY;
    if (x + hx >= 0 && x - hx <= width && y + hy >= 0 && y - hy <= height)
      nodes++;
  }
  for (let slot = 0; slot < store.highWater(GROUP_EDGES); slot++) {
    const flag = edgeFlags[slot];
    if (!shown(flag)) continue;
    const curved = (flag & FLAG_CURVED) !== 0;
    if (curved && !curves) continue;
    const pair = slot * 2;
    const a = endpoints[pair];
    const b = endpoints[pair + 1];
    if (!shown(flags[a]) || !shown(flags[b])) continue;
    const lineWidth = widths[pair] * zoom;
    if (!curved && !keepHairline(slot, lineWidth, edgeFloor)) continue;
    const ax = pos[a * 2] * zoom + panX;
    const ay = pos[a * 2 + 1] * zoom + panY;
    const bx = pos[b * 2] * zoom + panX;
    const by = pos[b * 2 + 1] * zoom + panY;
    const chord = Math.hypot(bx - ax, by - ay);
    if (!curved && chord < 1e-4) continue;
    const margin =
      Math.max(lineWidth, edgeFloor) * 0.5 +
      1 +
      (curved ? curveSlack : haystackSlack);
    if (curved && flag & FLAG_CURVED_BOX) {
      const grow = margin + chord;
      if (
        Math.max(ax, bx) + grow >= 0 &&
        Math.min(ax, bx) - grow <= width &&
        Math.max(ay, by) + grow >= 0 &&
        Math.min(ay, by) - grow <= height
      )
        edges++;
    } else if (segmentVisible(ax, ay, bx, by, width, height, margin)) {
      edges++;
    }
  }
  return { nodes, edges };
}
