import type { Position } from '../types.mjs';

const escapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
/** Escape text for XML and replace invalid XML control characters. */
export const xml = (value: string | number): string =>
  String(value)
    .replace(/[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, (ch) =>
      ch === '\n' || ch === '\r' || ch === '\t' ? ch : '\ufffd',
    )
    .replace(/[&<>"']/g, (ch) => escapeMap[ch]);

type Attributes = Record<string, string | number | undefined>;

/** Write an SVG element with escaped attributes and optional markup. */
export function svgElement(
  name: string,
  attributes: Attributes = {},
  body?: string,
): string {
  const attrs = Object.entries(attributes)
    .filter((entry): entry is [string, string | number] => entry[1] != null)
    .map(([key, value]) => ` ${key}="${xml(value)}"`)
    .join('');

  return body == null
    ? `<${name}${attrs}/>`
    : `<${name}${attrs}>${body}</${name}>`;
}

/** Round model coordinates to subpixel precision for serialized output. */
export const num = (value: number): number =>
  Math.round(value * 1000000) / 1000000;
/** Format a pair of model coordinates for SVG path or transform syntax. */
export const xy = (x: number, y: number): string => `${num(x)} ${num(y)}`;
/** Format a model point for SVG path syntax. */
export const point = ({ x, y }: Position): string => xy(x, y);

/** Write a path through interleaved model coordinates. */
export const polygonPath = (pts: ArrayLike<number>, close = true): string => {
  const result: string[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2)
    result.push(xy(pts[i], pts[i + 1]));
  return `M${result.join(' L')}${close ? ' Z' : ''}`;
};

/** Write an open path through model points. */
export const polyline = (pts: Position[]): string =>
  `M${pts.map(point).join(' L')}`;

/** Format an SVG color from byte RGB and unit alpha. */
export function paint(r: number, g: number, b: number, a = 1): string {
  return `rgba(${r},${g},${b},${num(a)})`;
}

/** Read an SVG color from packed graph-store RGBA. */
export function colorWord(word: number, alpha = 1): string {
  return paint(
    word & 255,
    (word >>> 8) & 255,
    (word >>> 16) & 255,
    (alpha * (word >>> 24)) / 255,
  );
}

export class SvgDefs {
  private items: string[] = [];

  /** Append a definition and return its paint-server reference. */
  add(name: string, attrs: Attributes, body: string): string {
    const id = `cy-svg-${this.items.length + 1}`;
    this.items.push(svgElement(name, { id, ...attrs }, body));
    return `url(#${id})`;
  }

  /** Emit the definitions used by the SVG, including stylesheet rules. */
  build(css: string): string {
    if (this.items.length === 0 && css === '') return '';
    return svgElement(
      'defs',
      {},
      (css === '' ? '' : svgElement('style', {}, xml(css))) +
        this.items.join(''),
    );
  }
}
