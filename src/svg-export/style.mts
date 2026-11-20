import { color2tuple } from '../util/colors.mjs';
import { svgElement as tag, paint } from './xml.mjs';
import type { SvgDefs } from './xml.mjs';

export type ReadStyle = (prop: string) => string | number | undefined;

/** Convert a resolved style color and its alpha factor to SVG paint. */
export function cssColor(value: unknown, opacity: number = 1): string {
  const color = typeof value === 'string' ? color2tuple(value) : null;
  return color == null
    ? 'none'
    : paint(color[0], color[1], color[2], (color[3] ?? 1) * opacity);
}

/** Return the SVG dash sequence for a stroke style. */
export function dashes(
  style: unknown,
  width: number,
  pattern?: unknown,
): string | undefined {
  if (style === 'dashed') return String(pattern ?? '4 2');
  if (style === 'dotted') return `1 ${Math.max(1, width)}`;
  return undefined;
}

const directions: Record<string, [number, number, number, number]> = {
  'to-bottom': [0.5, 0, 0.5, 1],
  'to-top': [0.5, 1, 0.5, 0],
  'to-left': [1, 0.5, 0, 0.5],
  'to-right': [0, 0.5, 1, 0.5],
  'to-bottom-right': [0, 0, 1, 1],
  'to-bottom-left': [1, 0, 0, 1],
  'to-top-right': [0, 1, 1, 0],
  'to-top-left': [1, 1, 0, 0],
};

/** Write a gradient definition from a resolved style. */
export function gradient(
  defs: SvgDefs,
  kind: unknown,
  colors: unknown,
  positions: unknown,
  opacity: number,
  direction: unknown,
  box: [number, number, number, number] = [0, 0, 1, 1],
): string | undefined {
  if (kind !== 'linear-gradient' && kind !== 'radial-gradient')
    return undefined;
  const stops =
    String(colors ?? '').match(/(?:rgba?\([^)]*\)|#[0-9a-f]+|[^\s,]+)/gi) ?? [];
  if (stops.length === 0) return undefined;
  const offsets = String(positions ?? '')
    .split(/\s+/)
    .map(parseFloat);
  const body = stops
    .map((color, i) =>
      tag('stop', {
        offset: `${Number.isFinite(offsets[i]) ? offsets[i] : (100 * i) / Math.max(1, stops.length - 1)}%`,
        'stop-color': cssColor(color, opacity),
      }),
    )
    .join('');
  const [x, y, w, h] = box;
  if (kind === 'radial-gradient') {
    return defs.add(
      'radialGradient',
      {
        gradientUnits: 'userSpaceOnUse',
        cx: x + w / 2,
        cy: y + h / 2,
        r: Math.max(Math.abs(w), Math.abs(h)) / 2 || 1,
      },
      body,
    );
  }
  const [x1, y1, x2, y2] =
    directions[String(direction)] ?? directions['to-bottom'];
  return defs.add(
    'linearGradient',
    {
      gradientUnits: 'userSpaceOnUse',
      x1: x + x1 * w,
      y1: y + y1 * h,
      x2: x + x2 * w,
      y2: y + y2 * h,
    },
    body,
  );
}
