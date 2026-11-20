// Renderer-independent dimensions and transform for figure exports.

import { color2tuple } from './util/colors.mjs';
import type { ExportViewOptions } from './public-types.mjs';

export interface ExportView {
  wPx: number;
  hPx: number;
  panX: number;
  panY: number;
  zoom: number;
  bg: [number, number, number, number] | null;
  resourceTimeout?: number;
}

/** v3 semantics: maxWidth/maxHeight override scale; else scale (default 1). */
const exportScale = (w: number, h: number, opts: ExportViewOptions): number => {
  const { maxWidth, maxHeight } = opts;
  const scale =
    maxWidth != null || maxHeight != null
      ? Math.min(
          maxWidth != null ? maxWidth / w : Infinity,
          maxHeight != null ? maxHeight / h : Infinity,
        )
      : (opts.scale ?? 1);

  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`Invalid image export scale ${String(scale)}`);
  }

  return scale;
};

/** Resolve an export transform from the model bounds or viewport. */
export const resolveExportView = (
  opts: ExportViewOptions & { resourceTimeout?: number },
  viewportW: number,
  viewportH: number,
  boundingBox: () => { x1: number; y1: number; w: number; h: number } | null,
  viewport: { pan(): { x: number; y: number }; zoom(): number },
  blank: boolean = false,
): ExportView => {
  let bg: ExportView['bg'] = null;

  if (opts.bg != null) {
    const tuple = color2tuple(opts.bg);

    if (tuple == null) {
      throw new Error(
        `The value '${String(opts.bg)}' is not a valid colour for 'bg'`,
      );
    }

    bg = [tuple[0], tuple[1], tuple[2], tuple[3] ?? 1];
  }

  const bb = opts.full === true ? boundingBox() : null;

  if (!blank && opts.full === true && bb == null) {
    throw new Error('Cannot export a full-graph image of an empty graph');
  }

  if (!blank && bb == null && (viewportW === 0 || viewportH === 0)) {
    throw new Error('Cannot export the viewport of a zero-sized container');
  }

  const w = bb?.w || viewportW || 1;
  const h = bb?.h || viewportH || 1;
  const scale = exportScale(w, h, opts);
  const pan = bb == null ? viewport.pan() : { x: -bb.x1, y: -bb.y1 };

  return {
    wPx: Math.max(1, Math.round(w * scale)),
    hPx: Math.max(1, Math.round(h * scale)),
    panX: pan.x * scale,
    panY: pan.y * scale,
    zoom: bb == null ? viewport.zoom() * scale : scale,
    bg,
    resourceTimeout: opts.resourceTimeout,
  };
};
