import { ARROW_ENUM } from '../style/tables.mjs';
import { annotationShapeId } from '../annotation-shapes.mjs';
import { arrowSizeModel } from '../shape-points.mjs';
import { PROP } from '../style-props.mjs';
import { color2tuple } from '../util/colors.mjs';
import {
  layoutLabelBlock,
  WRAP_WRAP,
  OFLOW_ANYWHERE,
  JUSTIFY_CENTER,
  JUSTIFY_LEFT,
  JUSTIFY_RIGHT,
} from '../label-wrap.mjs';
import { annotationVisible } from '../annotation-view.mjs';
import type { AnnotationView } from '../annotation-view.mjs';
import type { GlyphAtlasRaster } from './glyph-atlas.mjs';

/** 7 vec4 records per drawn annotation instance. */
export const ANNOTATION_STRIDE = 28;
const rgba = (
  value: string | number | boolean | undefined,
  opacity: number,
): number[] => {
  const c = color2tuple(String(value)) ?? [0, 0, 0, 1];
  return [c[0] / 255, c[1] / 255, c[2] / 255, (c[3] ?? 1) * opacity];
};

/** Shared CPU stream for annotation bodies, captions, paths and images. */
export class AnnotationRecords {
  private words: number[] = [];
  private generation = '';
  private ranges: { view: AnnotationView; first: number; count: number }[] = [];
  /** Build small direct instance streams; geometry remains CPU canonical. @param views — resolved authored objects @param atlas — the instance's existing face */
  prepare(
    views: AnnotationView[],
    atlas: GlyphAtlasRaster<unknown>,
  ): Float32Array | null {
    const generation = `${views[0]?.version ?? ''}:${atlas.generation}:${atlas.layoutGeneration}`;
    if (generation === this.generation) return null;
    this.generation = generation;
    this.words = [];
    this.ranges = [];
    for (const view of views) {
      const first = this.words.length / ANNOTATION_STRIDE;
      const d = view.definition,
        g = view.geometry,
        s = view.style;
      const opacity = Number(s[PROP.OPACITY]);
      const put = (
        box: number[],
        fill: number[],
        stroke: number[],
        info: number[],
        uv = [0, 0, 1, 1],
        extra = [0, 0, 0, 0],
      ) =>
        this.words.push(
          ...box,
          ...fill,
          ...stroke,
          ...info,
          ...uv,
          0,
          0,
          0,
          0,
          ...extra,
        );
      const body = [(g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2, g.w, g.h];
      if (d.kind === 'shape' && d.shape !== 'custom')
        put(
          body,
          rgba(
            s[PROP.BACKGROUND_COLOR],
            opacity * Number(s[PROP.BACKGROUND_OPACITY]),
          ),
          rgba(s[PROP.BORDER_COLOR], opacity * Number(s[PROP.BORDER_OPACITY])),
          [
            0,
            annotationShapeId(String(s[PROP.SHAPE] ?? d.shape ?? 'rectangle')),
            Number(s[PROP.BORDER_WIDTH]),
            0,
          ],
        );
      if (d.kind === 'image' && view.imageId != null)
        put(
          body,
          [1, 1, 1, opacity],
          [0, 0, 0, 0],
          [3, 2, 0, 0],
          [0, 0, 1, 1],
          [view.imageId, 0, 0, 0],
        );
      if (view.path != null) {
        const path = view.path;
        let along = 0;
        const color = rgba(
          s[PROP.LINE_COLOR],
          opacity * Number(s[PROP.LINE_OPACITY]),
        );
        const width = Number(s[PROP.WIDTH]);
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i],
            length = Math.hypot(b.x - a.x, b.y - a.y);
          put(
            [(a.x + b.x) / 2, (a.y + b.y) / 2, length, width],
            color,
            [0, 0, 0, 0],
            [2, 2, 0, Math.atan2(b.y - a.y, b.x - a.x)],
            [0, 0, 1, 1],
            [
              0,
              s[PROP.LINE_STYLE] === 'dashed'
                ? 1
                : s[PROP.LINE_STYLE] === 'dotted'
                  ? 2
                  : 0,
              along,
              0,
            ],
          );
          along += length;
        }
        for (const [name, at, other] of [
          [PROP.SOURCE_ARROW_SHAPE, path[0], path[1]],
          [
            PROP.TARGET_ARROW_SHAPE,
            path[path.length - 1],
            path[path.length - 2],
          ],
        ] as const) {
          if (s[name] == null || s[name] === 'none' || other == null) continue;
          const size = arrowSizeModel(width, Number(s[PROP.ARROW_SCALE]));
          const angle =
            Math.atan2(at.y - other.y, at.x - other.x) - Math.PI / 2;
          const color = rgba(
            s[
              name === PROP.SOURCE_ARROW_SHAPE
                ? PROP.SOURCE_ARROW_COLOR
                : PROP.TARGET_ARROW_COLOR
            ] ?? s[PROP.LINE_COLOR],
            opacity * Number(s[PROP.LINE_OPACITY]),
          );
          put(
            [at.x, at.y, size * 2, size * 2],
            color,
            [0, 0, 0, 0],
            [4, ARROW_ENUM[String(s[name])], 0, angle],
            [0, 0, 1, 1],
            [0, 0, size, width],
          );
        }
      }
      if (view.caption != null && (d.kind === 'shape' || d.kind === 'text')) {
        const size = view.caption.fontSize;
        const scale = size / 32;
        const block = layoutLabelBlock(
          d.text!,
          (ch) => atlas.metrics(ch),
          atlas.ascent,
          32,
          {
            wrap: WRAP_WRAP,
            maxWidth: d.width! / scale,
            overflowWrap: OFLOW_ANYWHERE,
            justification:
              s[PROP.TEXT_HALIGN] === 'left'
                ? JUSTIFY_LEFT
                : s[PROP.TEXT_HALIGN] === 'right'
                  ? JUSTIFY_RIGHT
                  : JUSTIFY_CENTER,
            lineHeight: view.caption.lineHeight,
          },
        );
        const p = {
          x: (view.caption.bounds.x1 + view.caption.bounds.x2) / 2,
          y: (view.caption.bounds.y1 + view.caption.bounds.y2) / 2,
        };
        const color = rgba(s[PROP.COLOR], opacity);
        for (const glyph of block.glyphs)
          put(
            [
              p.x + (glyph.x + glyph.w / 2) * scale,
              p.y + (glyph.y + glyph.h / 2 - block.height / 2) * scale,
              glyph.w * scale,
              glyph.h * scale,
            ],
            color,
            [0, 0, 0, 0],
            [1, 0, 0, 0],
            [glyph.u0, glyph.v0, glyph.u1, glyph.v1],
          );
      }
      this.ranges.push({
        view,
        first,
        count: this.words.length / ANNOTATION_STRIDE - first,
      });
    }
    return new Float32Array(this.words);
  }
  /** Draw ranges for the specified structural tier and viewport. */
  visible(layer: 'background' | 'foreground', frame: ArrayLike<number>) {
    return this.ranges.filter(
      (r) =>
        r.count > 0 &&
        r.view.definition.layer === layer &&
        annotationVisible(r.view, frame),
    );
  }
}
