import { builtinAdvance, estimateAdvance } from './fonts/builtin.mjs';
import { color2tuple } from './util/colors.mjs';
import { ARROW_ENUM } from './style/tables.mjs';
import {
  arrowSizeModel,
  ARROW_MAX_BACK,
  ARROW_MAX_FRONT,
} from './shape-points.mjs';
import { DATA_ID, DATA_SOURCE, DATA_TARGET } from './contract.mjs';
import { PROP } from './style-props.mjs';
import {
  breakLines,
  WRAP_WRAP,
  OFLOW_ANYWHERE,
  JUSTIFY_CENTER,
} from './label-wrap.mjs';
import { glyphAdvanceReader } from './label-measure.mjs';
import type {
  AnnotationAttachment,
  AnnotationDefinition,
  AnnotationPoint,
  AnnotationStyle,
  AnnotationTargetPoint,
} from './annotation-types.mjs';
import type { AnnotationRecord } from './store/annotation-table.mjs';
import type { Core } from './core.mjs';
import type { Position } from './types.mjs';

/** An axis-aligned model-space box. */
export interface AnnotationBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
}
/** The nine authored-box anchor names. @internal */
export const ANNOTATION_POINTS: AnnotationPoint[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];
/** Supported constant/state-style properties. @internal */
export const ANNOTATION_STYLE_KEYS = new Set<string>([
  PROP.BACKGROUND_COLOR,
  PROP.BACKGROUND_OPACITY,
  PROP.BORDER_COLOR,
  PROP.BORDER_WIDTH,
  PROP.BORDER_OPACITY,
  PROP.COLOR,
  PROP.FONT_SIZE,
  PROP.LINE_HEIGHT,
  PROP.TEXT_HALIGN,
  PROP.TEXT_VALIGN,
  PROP.OPACITY,
  PROP.LINE_COLOR,
  PROP.WIDTH,
  PROP.LINE_STYLE,
  PROP.LINE_OPACITY,
  PROP.TARGET_ARROW_SHAPE,
  PROP.SOURCE_ARROW_SHAPE,
  PROP.TARGET_ARROW_COLOR,
  PROP.SOURCE_ARROW_COLOR,
  PROP.ARROW_SCALE,
  PROP.SHAPE,
]);
const numericStyles = new Set<string>([
  PROP.FONT_SIZE,
  PROP.LINE_HEIGHT,
  PROP.OPACITY,
  PROP.BACKGROUND_OPACITY,
  PROP.BORDER_WIDTH,
  PROP.BORDER_OPACITY,
  PROP.WIDTH,
  PROP.LINE_OPACITY,
  PROP.ARROW_SCALE,
]);
const colorStyles = new Set<string>([
  PROP.BACKGROUND_COLOR,
  PROP.BORDER_COLOR,
  PROP.COLOR,
  PROP.LINE_COLOR,
  PROP.SOURCE_ARROW_COLOR,
  PROP.TARGET_ARROW_COLOR,
]);
const validStyle = (key: string, value: unknown): boolean => {
  if (numericStyles.has(key))
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      (!key.endsWith('opacity') || value <= 1) &&
      (!(key === PROP.FONT_SIZE || key === PROP.LINE_HEIGHT) || value > 0)
    );
  if (colorStyles.has(key))
    return typeof value === 'string' && color2tuple(value) != null;
  if (key === PROP.TARGET_ARROW_SHAPE || key === PROP.SOURCE_ARROW_SHAPE)
    return typeof value === 'string' && value in ARROW_ENUM;
  if (key === PROP.TEXT_HALIGN)
    return ['left', 'center', 'right'].includes(String(value));
  if (key === PROP.TEXT_VALIGN)
    return ['top', 'center', 'bottom'].includes(String(value));
  if (key === PROP.LINE_STYLE)
    return ['solid', 'dashed', 'dotted'].includes(String(value));
  if (key === PROP.SHAPE)
    return [
      'rectangle',
      'round-rectangle',
      'ellipse',
      'triangle',
      'pentagon',
      'hexagon',
      'heptagon',
      'octagon',
      'star',
      'star5',
      'star6',
      'diamond',
      'parallelogram',
      'custom',
    ].includes(String(value));
  return false;
};
/** Normalize property spellings and reject unsupported/mapped style values. @internal */
export function annotationStyle(style: AnnotationStyle = {}): AnnotationStyle {
  const out: AnnotationStyle = {};
  for (const [name, value] of Object.entries(style)) {
    const key = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    if (!ANNOTATION_STYLE_KEYS.has(key))
      throw new Error(`Unknown annotation style property '${name}'`);
    if (value != null && typeof value === 'object') {
      if (
        !Array.isArray(value.case) ||
        !('else' in value) ||
        Object.keys(value).some((k) => k !== 'case' && k !== 'else') ||
        value.case.some(
          (c) =>
            c == null ||
            c.when == null ||
            Object.keys(c.when).some(
              (k) => !['selected', 'locked', 'active'].includes(k),
            ),
        )
      )
        throw new Error(
          `Annotation style '${name}' accepts constants or state conditionals only`,
        );
    }
    const outputs =
      value != null && typeof value === 'object'
        ? [value.else, ...value.case.map((c) => c.then)]
        : [value];
    if (outputs.some((v) => !validStyle(key, v)))
      throw new Error(`Invalid annotation style value for '${name}'`);
    out[key] = value;
  }
  return out;
}
/** Resolve common defaults, kind rules, then per-object bypasses. @internal */
export function resolvedAnnotationStyle(
  cy: Core,
  row: AnnotationRecord,
): Record<string, string | number | boolean> {
  const d = row.definition;
  const sheet = cy._options.annotationStyle;
  const values: AnnotationStyle = {
    [PROP.BACKGROUND_COLOR]: '#ffffff',
    [PROP.BACKGROUND_OPACITY]: 1,
    [PROP.BORDER_COLOR]: '#444444',
    [PROP.BORDER_WIDTH]: 1,
    [PROP.BORDER_OPACITY]: 1,
    [PROP.COLOR]: '#222222',
    [PROP.FONT_SIZE]: 16,
    [PROP.FONT_FAMILY]: 'sans-serif',
    [PROP.FONT_STYLE]: 'normal',
    [PROP.FONT_WEIGHT]: 'normal',
    [PROP.LINE_HEIGHT]: 1.2,
    [PROP.TEXT_HALIGN]: 'center',
    [PROP.TEXT_VALIGN]: 'center',
    [PROP.OPACITY]: 1,
    [PROP.LINE_COLOR]: '#444444',
    [PROP.WIDTH]: 2,
    [PROP.LINE_STYLE]: 'solid',
    [PROP.LINE_OPACITY]: 1,
    [PROP.TARGET_ARROW_SHAPE]: d.kind === 'arrow' ? 'triangle' : 'none',
    [PROP.ARROW_SCALE]: 1,
    ...annotationStyle(sheet?.defaults),
    ...annotationStyle(sheet?.[d.kind]),
    ...d.style,
  };
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === 'object') {
      const state: Record<string, boolean> = {
        selected: row.selected,
        locked: d.locked === true,
        active: row.active,
      };
      out[k] =
        v.case.find((c) =>
          Object.entries(c.when).every(([name, want]) => state[name] === want),
        )?.then ?? v.else;
    } else out[k] = v;
  }
  out[PROP.FONT_FAMILY] = cy._store.labelFont;
  out[PROP.FONT_STYLE] = cy._store.labelFontStyle;
  out[PROP.FONT_WEIGHT] = cy._store.labelFontWeight;
  return out;
}
/** Box point without label overflow. @internal */
export function boxPoint(
  box: AnnotationBounds,
  point: AnnotationPoint,
): Position {
  const i = ANNOTATION_POINTS.indexOf(point);
  return {
    x: box.x1 + ((i % 3) * box.w) / 2,
    y: box.y1 + (Math.floor(i / 3) * box.h) / 2,
  };
}
/** Construct a box from corners. @internal */
export function annotationBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): AnnotationBounds {
  return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
}
/** Resolve a target's authored geometry or the existing edge geometry. @internal */
export function annotationTarget(
  cy: Core,
  id: string,
  point: AnnotationTargetPoint,
): Position | undefined {
  const other = cy._store.annotations.records.get(id);
  if (other != null) {
    if (!ANNOTATION_POINTS.includes(point as AnnotationPoint)) return undefined;
    return boxPoint(annotationGeometry(cy, other), point as AnnotationPoint);
  }
  const ele = cy.getElementById(id);
  if (ele.empty()) return undefined;
  if (ele.isEdge())
    return point === DATA_SOURCE
      ? ele.sourceEndpoint()
      : point === DATA_TARGET
        ? ele.targetEndpoint()
        : point === 'midpoint'
          ? ele.midpoint()
          : undefined;
  if (!ANNOTATION_POINTS.includes(point as AnnotationPoint)) return undefined;
  return boxPoint(
    ele.boundingBox({ includeLabels: false }),
    point as AnnotationPoint,
  );
}
/** Resolve an attachment target plus its offset. @internal */
export function resolvedAttachment(
  cy: Core,
  a: AnnotationAttachment,
): Position | undefined {
  const p = annotationTarget(cy, a.targetId, a.targetPoint);
  return p == null
    ? undefined
    : { x: p.x + (a.offset?.x ?? 0), y: p.y + (a.offset?.y ?? 0) };
}
/** Resolve caption center while retaining its authored size. @internal */
export function annotationPosition(cy: Core, row: AnnotationRecord): Position {
  const d = row.definition;
  if (d.kind === 'line' || d.kind === 'arrow') {
    const b = annotationGeometry(cy, row);
    return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
  }
  if ('attachment' in d && d.attachment != null) {
    const at = resolvedAttachment(cy, d.attachment);
    if (at != null) {
      const own = boxPoint(
        annotationBox(
          -d.width! / 2,
          -d.height! / 2,
          d.width! / 2,
          d.height! / 2,
        ),
        d.attachment.ownPoint,
      );
      return { x: at.x - own.x, y: at.y - own.y };
    }
  }
  return { ...d.position! };
}
/** Resolve line ends independently. @internal */
export function annotationEnd(
  cy: Core,
  row: AnnotationRecord,
  end: 'start' | 'end',
): Position {
  const d = row.definition;
  if (d.kind !== 'line' && d.kind !== 'arrow')
    return annotationPosition(cy, row);
  const a = d.attachments?.[end];
  return (a == null ? undefined : resolvedAttachment(cy, a)) ?? { ...d[end]! };
}
/** Authored geometry box, excluding borders and caption overflow. @internal */
export function annotationGeometry(
  cy: Core,
  row: AnnotationRecord,
): AnnotationBounds {
  const d = row.definition;
  if (d.kind === 'line' || d.kind === 'arrow') {
    const p = [
      annotationEnd(cy, row, 'start'),
      ...(d.bends ?? []),
      annotationEnd(cy, row, 'end'),
    ];
    return annotationBox(
      Math.min(...p.map((p) => p.x)),
      Math.min(...p.map((p) => p.y)),
      Math.max(...p.map((p) => p.x)),
      Math.max(...p.map((p) => p.y)),
    );
  }
  const p = annotationPosition(cy, row);
  return annotationBox(
    p.x - d.width! / 2,
    p.y - d.height! / 2,
    p.x + d.width! / 2,
    p.y + d.height! / 2,
  );
}
/** Wrapped caption lines and visible bounds share the renderer's advances. @internal */
export function annotationCaption(
  cy: Core,
  row: AnnotationRecord,
):
  | {
      lines: { text: string; width: number }[];
      bounds: AnnotationBounds;
      fontSize: number;
      lineHeight: number;
    }
  | undefined {
  const d = row.definition;
  if ((d.kind !== 'shape' && d.kind !== 'text') || !d.text) return undefined;
  const style = resolvedAnnotationStyle(cy, row);
  const fontSize = Number(style[PROP.FONT_SIZE]);
  const lineHeight = Number(style[PROP.LINE_HEIGHT]);
  const font = {
    family: String(style[PROP.FONT_FAMILY]),
    style: String(style[PROP.FONT_STYLE]),
    weight: String(style[PROP.FONT_WEIGHT]),
    size: fontSize,
  };
  const reader = glyphAdvanceReader(font);
  const lines = breakLines(
    d.text,
    (ch) =>
      builtinAdvance(ch, font) ??
      (reader == null
        ? estimateAdvance(ch, font)
        : (reader(ch) * fontSize) / 32),
    {
      wrap: WRAP_WRAP,
      maxWidth: d.width!,
      overflowWrap: OFLOW_ANYWHERE,
      justification: JUSTIFY_CENTER,
      lineHeight,
    },
  );
  const width = Math.max(0, ...lines.map((l) => l.width));
  const height = fontSize + (lines.length - 1) * fontSize * lineHeight;
  const p = annotationPosition(cy, row);
  const left =
    style[PROP.TEXT_HALIGN] === 'left'
      ? p.x - d.width! / 2
      : style[PROP.TEXT_HALIGN] === 'right'
        ? p.x + d.width! / 2 - width
        : p.x - width / 2;
  const top =
    style[PROP.TEXT_VALIGN] === 'top'
      ? p.y - d.height! / 2
      : style[PROP.TEXT_VALIGN] === 'bottom'
        ? p.y + d.height! / 2 - height
        : p.y - height / 2;
  return {
    lines,
    fontSize,
    lineHeight,
    bounds: annotationBox(left, top, left + width, top + height),
  };
}
/** Visible body plus caption bounds, including strokes and arrow heads. @internal */
export function annotationBounds(
  cy: Core,
  row: AnnotationRecord,
): AnnotationBounds {
  let b = annotationGeometry(cy, row);
  const style = resolvedAnnotationStyle(cy, row);
  const d = row.definition;
  const margin =
    d.kind === 'arrow'
      ? Math.max(
          Number(style[PROP.WIDTH]) / 2,
          arrowSizeModel(
            Number(style[PROP.WIDTH]),
            Number(style[PROP.ARROW_SCALE]),
          ) * Math.max(ARROW_MAX_BACK, ARROW_MAX_FRONT),
        )
      : d.kind === 'line'
        ? Number(style[PROP.WIDTH]) / 2
        : Number(style[PROP.BORDER_WIDTH]) / 2;
  b = annotationBox(b.x1 - margin, b.y1 - margin, b.x2 + margin, b.y2 + margin);
  const caption = annotationCaption(cy, row)?.bounds;
  if (caption != null)
    b = annotationBox(
      Math.min(b.x1, caption.x1),
      Math.min(b.y1, caption.y1),
      Math.max(b.x2, caption.x2),
      Math.max(b.y2, caption.y2),
    );
  return b;
}
/** Check one replacement's target types and all remaining links for cycles. @internal */
export function validateAttachments(
  cy: Core,
  row: AnnotationRecord,
  definition: AnnotationDefinition,
  replacements = new Map<AnnotationRecord, AnnotationDefinition>(),
): void {
  const links = (d: AnnotationDefinition): AnnotationAttachment[] =>
    d.kind === 'line' || d.kind === 'arrow'
      ? Object.values(d.attachments ?? {}).filter(
          (a): a is AnnotationAttachment => a != null,
        )
      : 'attachment' in d && d.attachment != null
        ? [d.attachment]
        : [];
  const visit = (id: string, seen: Set<string>): boolean => {
    if (seen.has(id)) return true;
    const next = cy._store.annotations.records.get(id);
    if (next == null) return false;
    const branch = new Set(seen);
    branch.add(id);
    const d =
      next === row ? definition : (replacements.get(next) ?? next.definition);
    return links(d).some((a) => visit(a.targetId, branch));
  };
  for (const a of links(definition)) {
    if (
      !ANNOTATION_POINTS.includes(a.ownPoint) ||
      (a.offset != null &&
        (!Number.isFinite(a.offset.x) || !Number.isFinite(a.offset.y))) ||
      annotationTarget(cy, a.targetId, a.targetPoint) == null
    )
      throw new Error(
        `Invalid attachment for annotation '${definition.data![DATA_ID]}'`,
      );
  }
  if (visit(definition.data![DATA_ID]!, new Set()))
    throw new Error(
      `Annotation attachment cycle involving '${definition.data![DATA_ID]}'`,
    );
}
