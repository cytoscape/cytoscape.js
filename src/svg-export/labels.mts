import { PROP } from '../style-props.mjs';
import {
  GROUP_EDGES,
  GROUP_NODES,
  STROKE_DASHED,
  STROKE_DOTTED,
} from '../contract.mjs';
import type { LabelEntry } from '../contract.mjs';
import type {
  ExportWarning,
  SvgExportOptions,
  SvgFont,
} from '../public-types.mjs';
import {
  builtinAdvance,
  builtinAscent,
  bundledFace,
  estimateAdvance,
  fontStack,
} from '../fonts/builtin.mjs';
import {
  glyphAdvanceReader,
  glyphAscent,
  MEASURE_PX,
} from '../label-measure.mjs';
import {
  breakLines,
  JUSTIFY_LEFT,
  JUSTIFY_RIGHT,
  labelLayoutKey,
} from '../label-wrap.mjs';
import type {
  BrokenLine,
  LabelLayoutSnapshot,
  WrapOpts,
} from '../label-wrap.mjs';
import type { GraphStore } from '../store/graph-store.mjs';
import type { Position } from '../types.mjs';
import type { SvgResources } from './resources.mjs';
import { colorWord, num, svgElement as tag, xml, xy } from './xml.mjs';

export class SvgLabels {
  private approximations = new Map<
    string,
    { chars: Set<string>; ids: Set<string> }
  >();

  /** Configure the font resolution for this figure. */
  constructor(
    private resources: SvgResources,
    readonly mounted: boolean,
    private supplied: SvgExportOptions['advanceOf'],
    private metricBounds: boolean = false,
  ) {}

  /** Break a label with measured, supplied or estimated advances. */
  break(text: string, font: SvgFont, wrap: WrapOpts, id: string): BrokenLine[] {
    const measured = this.mounted ? glyphAdvanceReader(font) : null;
    return breakLines(
      text,
      (ch) => {
        if (measured != null) return (measured(ch) * font.size) / MEASURE_PX;
        const supplied = this.supplied?.(ch, font);
        if (supplied != null && Number.isFinite(supplied) && supplied >= 0)
          return supplied;
        const builtin = builtinAdvance(ch, font);
        if (builtin != null) return builtin;
        const face = `${font.style} ${font.weight} ${font.family}`;
        let approximated = this.approximations.get(face);
        if (approximated == null) {
          approximated = { chars: new Set(), ids: new Set() };
          this.approximations.set(face, approximated);
        }
        approximated.chars.add(ch);
        approximated.ids.add(id);
        return estimateAdvance(ch, font);
      },
      wrap,
    );
  }

  /** Lay out custom headless labels before full-figure bounds are resolved. */
  measureBounds(store: GraphStore): void {
    const font = {
      family: store.labelFont,
      style: store.labelFontStyle,
      weight: store.labelFontWeight,
    };
    const key = `${font.style} ${font.weight} ${font.family}`;
    for (const stream of [
      GROUP_NODES,
      GROUP_EDGES,
      'edgeSource',
      'edgeTarget',
    ] as const) {
      const group = stream === GROUP_NODES ? GROUP_NODES : GROUP_EDGES;
      store.labels[stream].forEach((entry, slot) => {
        if (entry == null || !store.isDrawn(store.ref(group, slot))) return;
        const described = { ...font, size: entry.fontSize };
        const lines = this.break(
          entry.text,
          described,
          entry,
          store.idAt(group, slot)!,
        );
        const width = lines.reduce((w, line) => Math.max(w, line.width), 0);
        const height =
          entry.fontSize * (1 + (lines.length - 1) * entry.lineHeight);
        store.setLabelDims(slot, stream, width, height, {
          key: labelLayoutKey(entry, key),
          scale: 1,
          ascent: builtinAscent(described),
          lines,
        });
      });
    }
  }

  /** Report the characters whose model advances were estimated. */
  warnings(): ExportWarning[] {
    return [...this.approximations].map(([resource, { chars, ids }]) => {
      const characters = [...chars].sort();
      return {
        code: 'font-estimated',
        resource,
        characters,
        elementIds: [...ids],
        message: `Estimated advances for ${characters.join(' ')} in ${resource}`,
      };
    });
  }

  /** Write editable text at the computed line starts. */
  text(
    lines: BrokenLine[],
    font: SvgFont,
    x: number,
    y: number,
    blockWidth: number,
    lineHeight: number,
    justification: number,
    fill: string,
    outline?: { color: string; width: number },
    snapshotAscent?: number,
  ): string {
    this.resources.useFont(font.family);
    const ascent = this.mounted ? glyphAscent(font) : undefined;
    const baseline =
      snapshotAscent ??
      (ascent == null
        ? builtinAscent(font)
        : (ascent * font.size) / MEASURE_PX);
    const bundled = bundledFace(font.family) != null;
    return lines
      .map((line, i) => {
        const left =
          justification === JUSTIFY_LEFT
            ? x
            : justification === JUSTIFY_RIGHT
              ? x + blockWidth - line.width
              : x + (blockWidth - line.width) / 2;
        const latinOrGreek =
          /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]*$/u.test(
            line.text,
          );
        return tag(
          'text',
          {
            x: num(left),
            y: num(y + baseline + i * font.size * lineHeight),
            fill,
            [PROP.FONT_FAMILY]: fontStack(font.family),
            [PROP.FONT_STYLE]: font.style,
            [PROP.FONT_WEIGHT]: font.weight,
            [PROP.FONT_SIZE]: font.size,
            'xml:space': 'preserve',
            'font-kerning': bundled && latinOrGreek ? 'none' : undefined,
            'font-variant-ligatures':
              bundled && latinOrGreek
                ? 'no-common-ligatures no-discretionary-ligatures no-contextual'
                : undefined,
            stroke: outline?.color,
            'stroke-width': outline?.width,
            'stroke-linejoin': outline == null ? undefined : 'round',
            'paint-order': outline == null ? undefined : 'stroke fill',
          },
          xml(line.text),
        );
      })
      .join('');
  }

  /** Write the paint and editable text for one node or edge label. */
  element(
    id: string,
    role: string,
    entry: LabelEntry,
    font: Omit<SvgFont, 'size'>,
    anchor: Position,
    tangent: Position,
    opacity: number,
    zoom: number,
    minPx: number,
    snapshot?: LabelLayoutSnapshot,
  ): string {
    if (
      entry.fontSize * zoom < Math.max(minPx, entry.minZoomedFontSize) ||
      entry.fontSize <= 0 ||
      opacity === 0
    )
      return '';
    const sized = { ...font, size: entry.fontSize };
    const key = labelLayoutKey(
      entry,
      `${font.style} ${font.weight} ${font.family}`,
    );
    const laid =
      (this.mounted || this.metricBounds) && snapshot?.key === key
        ? snapshot
        : undefined;
    const lines =
      laid == null
        ? this.break(entry.text, sized, entry, id)
        : laid.lines.map((line) => ({
            text: line.text,
            width: line.width * laid.scale,
          }));
    const width = lines.reduce((max, line) => Math.max(max, line.width), 0);
    if (width <= 0) return '';
    const height =
      (lines.length - 1) * entry.fontSize * entry.lineHeight + entry.fontSize;
    const x =
      entry.anchorX + entry.halignShift * width + entry.marginX - width / 2;
    const y = entry.anchorY + entry.valignShift * height;
    const angle = entry.rotate
      ? Math.atan(tangent.y / (tangent.x || 1e-16))
      : entry.rotation;
    const transform =
      `translate(${xy(anchor.x, anchor.y)})` +
      (angle ? ` rotate(${num((angle * 180) / Math.PI)})` : '');
    const paint: string[] = [];
    const pad = entry.bgPadding;
    const stroke = entry.bgBorderWidth;
    const bounds = {
      x: x - pad,
      y: y - pad,
      width: width + 2 * pad,
      height: height + 2 * pad,
      rx: entry.bgShape === 1 ? 4 : undefined,
    };
    if (
      entry.bgColor >>> 24 > 0 ||
      (stroke > 0 && entry.bgBorderColor >>> 24 > 0)
    ) {
      paint.push(
        tag('rect', {
          ...bounds,
          fill: colorWord(entry.bgColor),
          stroke: stroke > 0 ? colorWord(entry.bgBorderColor) : undefined,
          'stroke-width': stroke > 0 ? stroke : undefined,
          'stroke-dasharray':
            entry.bgBorderStyle === STROKE_DASHED
              ? '4 2'
              : entry.bgBorderStyle === STROKE_DOTTED
                ? '1 1'
                : undefined,
        }),
      );
    }
    paint.push(
      this.text(
        lines,
        sized,
        x,
        y,
        width,
        entry.lineHeight,
        entry.justification,
        colorWord(entry.color),
        entry.outlineWidth > 0
          ? {
              color: colorWord(entry.outlineColor),
              width: entry.outlineWidth * 2,
            }
          : undefined,
        laid?.ascent,
      ),
    );
    return tag(
      'g',
      { 'data-element-id': id, 'data-label': role, transform, opacity },
      paint.join(''),
    );
  }
}

/** Walk the sampled centreline from either end, returning its directed tangent. */
export function along(
  points: Float64Array,
  fromSource: boolean,
  offset: number,
): { anchor: Position; tangent: Position } {
  const dir = fromSource ? 2 : -2;
  const first = fromSource ? 0 : points.length - 2;
  const end = fromSource ? points.length - 2 : 0;
  let anchor = { x: points[first], y: points[first + 1] };
  let tangent = { x: 1, y: 0 };
  let remaining = Math.max(offset, 0);
  for (let i = first; i !== end; i += dir) {
    const x = points[i + dir];
    const y = points[i + dir + 1];
    const dx = x - anchor.x;
    const dy = y - anchor.y;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      tangent = { x: dx, y: dy };
      if (remaining <= len) {
        anchor = {
          x: anchor.x + (dx * remaining) / len,
          y: anchor.y + (dy * remaining) / len,
        };
        break;
      }
    }
    remaining -= len;
    anchor = { x, y };
  }
  return { anchor, tangent };
}
