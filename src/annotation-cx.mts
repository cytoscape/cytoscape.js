import { DATA_ID } from './contract.mjs';
import { PROP } from './style-props.mjs';
import { color2tuple } from './util/colors.mjs';
import { persistentAnnotation } from './store/annotation-table.mjs';
import { annotationStyle } from './annotation-geometry.mjs';
import type {
  AnnotationDefinition,
  AnnotationStyle,
} from './annotation-types.mjs';

const PREFIX = 'org.cytoscape.view.presentation.annotations.';
const SHAPES: Record<string, string> = {
  RECTANGLE: 'rectangle',
  ROUNDEDRECTANGLE: 'round-rectangle',
  ELLIPSE: 'ellipse',
  TRIANGLE: 'triangle',
  PENTAGON: 'pentagon',
  HEXAGON: 'hexagon',
  OCTAGON: 'octagon',
  STAR5: 'star',
  STAR6: 'star6',
  PARALLELOGRAM: 'parallelogram',
  CUSTOM: 'custom',
};
const warned = new Set<string>();
const warn = (key: string): void => {
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(
      `Desktop annotation '${key}' is preserved without drawing unsupported geometry`,
    );
  }
};
const numeric = (
  fields: Record<string, string>,
  key: string,
  fallback: number,
): number => {
  const n = fields[key] == null ? fallback : Number(fields[key]);
  if (!Number.isFinite(n))
    throw new Error(`Invalid CX annotation number '${key}': '${fields[key]}'`);
  return n;
};
const color = (n: number): string =>
  '#' + ((n >>> 0) & 0xffffff).toString(16).padStart(6, '0');
const unbox = (text: string): unknown => JSON.parse(decodeURIComponent(text));
const extension = (value: unknown): string =>
  encodeURIComponent(JSON.stringify(value));
const STATE_KEYS = ['selectable', 'grabbable', 'locked', 'visible'] as const;
// Authored values replace these understood fields on export. Keeping an old
// extension in foreign would resurrect a link, metadata or content after edits.
const AUTHORED_FIELDS = [
  'cyjsKind',
  'cyjsData',
  'cyjsState',
  'cyjsAttachment',
  'cyjsAttachments',
  'cyjsBends',
  'cyjsStyle',
  'sourceAnnotation',
  'targetAnnotation',
  'text',
  'URL',
  'shapeType',
];
const BOX_STYLE_FIELDS = [
  'fillColor',
  'edgeColor',
  'edgeOpacity',
  'edgeThickness',
  'color',
  'fontSize',
];
/** Parse Cytoscape Desktop CX __Annotations strings, sorting each canvas by descending z.
 * Unsupported custom geometry and group containers survive in foreign fields;
 * group members remain individual authored objects. Imported fonts retain their
 * Desktop spelling in foreign, while rendering uses the instance's global face.
 * @param records — the __Annotations network attribute's list of key=value strings
 * @returns authored declarations suitable for options.annotations
 * @throws for missing/unknown types, malformed fields, numeric geometry or extension metadata
 * @example
 * console.log(cytoscape.annotationsFromCx([]).length); // 0
 */
export function annotationsFromCx(
  records: readonly string[],
): AnnotationDefinition[] {
  const parsed = records.map((record, index) => {
    const fields: Record<string, string> = Object.create(null);
    for (const pair of record.split('|')) {
      const at = pair.indexOf('=');
      if (at <= 0) throw new Error(`Malformed CX annotation field '${pair}'`);
      fields[pair.slice(0, at)] = pair.slice(at + 1);
    }
    const type = fields.type?.slice(fields.type.lastIndexOf('.') + 1);
    if (
      ![
        'ShapeAnnotation',
        'BoundedTextAnnotation',
        'TextAnnotation',
        'ArrowAnnotation',
        'ImageAnnotation',
        'GroupAnnotation',
      ].includes(type)
    )
      throw new Error(`Unknown or missing CX annotation type '${fields.type}'`);
    const zoom = numeric(fields, 'zoom', 1);
    if (zoom <= 0) throw new Error('CX annotation zoom must be positive');
    const fontSize = numeric(fields, 'fontSize', 16) / zoom;
    const width =
      numeric(
        fields,
        'width',
        (fields.text?.length ?? 10) * fontSize * zoom * 0.6,
      ) / zoom;
    const height = numeric(fields, 'height', fontSize * zoom) / zoom;
    const x = numeric(fields, 'x', 0),
      y = numeric(fields, 'y', 0);
    const style: AnnotationStyle = {};
    if (fields.fillColor != null)
      style[PROP.BACKGROUND_COLOR] = color(numeric(fields, 'fillColor', 0));
    style[PROP.BACKGROUND_OPACITY] =
      fields.fillColor == null ? 0 : numeric(fields, 'fillOpacity', 100) / 100;
    if (fields.edgeColor != null)
      style[PROP.BORDER_COLOR] = color(numeric(fields, 'edgeColor', 0));
    style[PROP.BORDER_OPACITY] = numeric(fields, 'edgeOpacity', 100) / 100;
    style[PROP.BORDER_WIDTH] = numeric(fields, 'edgeThickness', 0);
    style[PROP.FONT_SIZE] = fontSize;
    if (fields.color != null)
      style[PROP.COLOR] = color(numeric(fields, 'color', 0));
    const data =
      fields.cyjsData == null
        ? {}
        : (unbox(fields.cyjsData) as Record<string, unknown>);
    const base = {
      data: { ...data, [DATA_ID]: fields.uuid ?? `cx-annotation-${index}` },
      position: { x: x + width / 2, y: y + height / 2 },
      width,
      height,
      layer:
        fields.canvas === 'background'
          ? ('background' as const)
          : ('foreground' as const),
      style,
      foreign: { ...fields },
    };
    let d: AnnotationDefinition;
    if (type === 'ImageAnnotation')
      d = {
        ...base,
        kind: 'image',
        image: fields.URL,
        style: { ...style, [PROP.OPACITY]: numeric(fields, 'opacity', 1) },
      };
    else if (type === 'ArrowAnnotation') {
      const start = {
          x: numeric(fields, 'sourceX', x),
          y: numeric(fields, 'sourceY', y),
        },
        end = {
          x: numeric(fields, 'targetX', x + width),
          y: numeric(fields, 'targetY', y + height),
        };
      d = {
        ...base,
        kind: fields.cyjsKind === 'line' ? 'line' : 'arrow',
        start,
        end,
        style: {
          [PROP.LINE_COLOR]: color(numeric(fields, 'lineColor', 0)),
          [PROP.WIDTH]: numeric(fields, 'lineThickness', 1),
          [PROP.ARROW_SCALE]: numeric(fields, 'targetSize', 1),
        },
      };
      if (fields.sourceAnnotation != null || fields.targetAnnotation != null)
        d.attachments = {
          ...(fields.sourceAnnotation == null
            ? {}
            : {
                start: {
                  targetId: fields.sourceAnnotation,
                  targetPoint: 'center',
                  ownPoint: 'center',
                },
              }),
          ...(fields.targetAnnotation == null
            ? {}
            : {
                end: {
                  targetId: fields.targetAnnotation,
                  targetPoint: 'center',
                  ownPoint: 'center',
                },
              }),
        };
    } else if (type === 'TextAnnotation')
      d = { ...base, kind: 'text', text: fields.text ?? '' };
    else {
      const shape = SHAPES[fields.shapeType ?? 'RECTANGLE'];
      if (shape == null)
        throw new Error(`Unknown CX annotation shape '${fields.shapeType}'`);
      if (shape === 'custom' || type === 'GroupAnnotation')
        warn(type === 'GroupAnnotation' ? type : 'CUSTOM');
      d = {
        ...base,
        kind: 'shape',
        shape: type === 'GroupAnnotation' ? 'custom' : shape,
        ...(type === 'GroupAnnotation' ? { visible: false } : {}),
        ...(fields.text == null ? {} : { text: fields.text }),
      };
    }
    if (
      fields.cyjsAttachment != null &&
      d.kind !== 'line' &&
      d.kind !== 'arrow'
    )
      Object.assign(d, { attachment: unbox(fields.cyjsAttachment) });
    if (
      (d.kind === 'line' || d.kind === 'arrow') &&
      fields.cyjsAttachments != null
    )
      d.attachments = unbox(fields.cyjsAttachments) as typeof d.attachments;
    if ((d.kind === 'line' || d.kind === 'arrow') && fields.cyjsBends != null)
      d.bends = unbox(fields.cyjsBends) as typeof d.bends;
    if (fields.cyjsStyle != null)
      d.style = unbox(fields.cyjsStyle) as AnnotationStyle;
    if (fields.cyjsState != null) {
      const state = unbox(fields.cyjsState) as Record<string, unknown>;
      if (state == null || typeof state !== 'object' || Array.isArray(state))
        throw new Error('CX annotation state must be an object');
      for (const key of STATE_KEYS) {
        if (state[key] == null) continue;
        if (typeof state[key] !== 'boolean')
          throw new Error(`CX annotation state '${key}' must be boolean`);
        d[key] = state[key];
      }
    }
    return { d, z: numeric(fields, 'z', 0), index };
  });
  parsed.sort((a, b) =>
    a.d.layer === b.d.layer
      ? b.z - a.z || a.index - b.index
      : a.d.layer === 'background'
        ? -1
        : 1,
  );
  // Desktop arrow references may precede their targets; retain a static fallback
  // as well as the live link that options.annotations resolves after ingestion.
  const byId = new Map(parsed.map(({ d }) => [d.data![DATA_ID], d]));
  for (const { d } of parsed)
    if (d.kind === 'line' || d.kind === 'arrow')
      for (const end of ['start', 'end'] as const) {
        const a = d.attachments?.[end];
        const target = a == null ? undefined : byId.get(a.targetId);
        if (target?.position == null) continue;
        const prefix = end === 'start' ? 'source' : 'target';
        const point = d[end]!;
        d[end] = {
          x: d.foreign?.[prefix + 'X'] == null ? target.position.x : point.x,
          y: d.foreign?.[prefix + 'Y'] == null ? target.position.y : point.y,
        };
      }
  return parsed.map(({ d }) => d);
}
/** Serialize authored declarations into Desktop's two canvases and synthesized z order.
 * Foreign keys and authored metadata/live links are preserved; cyjs-prefixed
 * extension values are percent-encoded JSON that Desktop treats as foreign.
 * @param annotations — saved declarations (use cy.annotations().jsons())
 * @returns the __Annotations network attribute's list of strings
 * @throws for metadata that cannot round-trip or raw fields containing CX's pipe separator
 * @example
 * console.log(cytoscape.annotationsToCx([]).length); // 0
 */
export function annotationsToCx(
  annotations: readonly AnnotationDefinition[],
): string[] {
  const counts = {
    background: annotations.filter((d) => d.layer === 'background').length,
    foreground: annotations.filter((d) => d.layer !== 'background').length,
  };
  const used = { background: 0, foreground: 0 };
  const rgb = (v: unknown): string => {
    const c = color2tuple(String(v)) ?? [0, 0, 0];
    return String((c[0] << 16) | (c[1] << 8) | c[2] | 0xff000000);
  };
  return annotations.map((original) => {
    const d = persistentAnnotation(original),
      s = annotationStyle(d.style),
      layer = d.layer ?? 'foreground';
    const fields: Record<string, string> = { ...d.foreign };
    const hasFill = s[PROP.BACKGROUND_COLOR] != null;
    for (const key of AUTHORED_FIELDS) delete fields[key];
    // Desktop may also store irrelevant fields (e.g. fill on an arrow).
    // Preserve those as foreign, while replacing the fields this kind reads.
    for (const key of d.kind === 'line' || d.kind === 'arrow'
      ? ['lineColor', 'lineThickness', 'targetSize']
      : BOX_STYLE_FIELDS)
      delete fields[key];
    if (d.kind === 'image') delete fields.opacity;
    if (hasFill) delete fields.fillOpacity;
    const zoom = numeric(fields, 'zoom', 1);
    const width = d.width ?? 100,
      height = d.height ?? 50,
      p = d.position ?? { x: 0, y: 0 };
    Object.assign(fields, {
      uuid: d.data?.[DATA_ID] ?? '',
      canvas: layer,
      z: String(counts[layer] - 1 - used[layer]++),
      zoom: String(zoom),
      x: String(p.x - width / 2),
      y: String(p.y - height / 2),
      width: String(width * zoom),
      height: String(height * zoom),
    });
    const type =
      d.kind === 'shape'
        ? d.foreign?.type?.endsWith('GroupAnnotation')
          ? 'GroupAnnotation'
          : d.text == null
            ? 'ShapeAnnotation'
            : 'BoundedTextAnnotation'
        : d.kind === 'text'
          ? 'TextAnnotation'
          : d.kind === 'image'
            ? 'ImageAnnotation'
            : 'ArrowAnnotation';
    fields.type = PREFIX + type;
    if (d.kind === 'line') fields.cyjsKind = 'line';
    if (d.style != null) fields.cyjsStyle = extension(d.style);
    fields.cyjsState = extension({
      selectable: d.selectable,
      grabbable: d.grabbable,
      locked: d.locked,
      visible: d.visible,
    });
    if (d.kind === 'shape')
      fields.shapeType =
        Object.entries(SHAPES).find(
          ([, name]) => name === (d.shape ?? 'rectangle'),
        )?.[0] ?? 'RECTANGLE';
    const props: [string, string, ((v: unknown) => string)?][] = [
      [PROP.BACKGROUND_COLOR, 'fillColor', rgb],
      [PROP.BACKGROUND_OPACITY, 'fillOpacity', (v) => String(Number(v) * 100)],
      [PROP.BORDER_COLOR, 'edgeColor', rgb],
      [PROP.BORDER_OPACITY, 'edgeOpacity', (v) => String(Number(v) * 100)],
      [PROP.BORDER_WIDTH, 'edgeThickness'],
      [PROP.COLOR, 'color', rgb],
      [PROP.FONT_SIZE, 'fontSize', (v) => String(Number(v) * zoom)],
      [PROP.LINE_COLOR, 'lineColor', rgb],
      [PROP.WIDTH, 'lineThickness'],
      [PROP.ARROW_SCALE, 'targetSize'],
      [PROP.OPACITY, 'opacity'],
    ];
    for (const [prop, key, convert] of props)
      if (
        s[prop] != null &&
        typeof s[prop] !== 'object' &&
        (key !== 'fillOpacity' ||
          s[PROP.BACKGROUND_COLOR] != null ||
          fields.fillColor != null)
      )
        fields[key] = convert ? convert(s[prop]) : String(s[prop]);
    if ((d.kind === 'shape' || d.kind === 'text') && d.text != null)
      fields.text = d.text;
    if (d.kind === 'image' && d.image != null) fields.URL = d.image;
    if (d.kind === 'line' || d.kind === 'arrow') {
      if (d.foreign?.x != null) fields.x = d.foreign.x;
      if (d.foreign?.y != null) fields.y = d.foreign.y;
      Object.assign(fields, {
        sourceX: String(d.start?.x ?? 0),
        sourceY: String(d.start?.y ?? 0),
        targetX: String(d.end?.x ?? 0),
        targetY: String(d.end?.y ?? 0),
      });
      if (d.attachments != null)
        fields.cyjsAttachments = extension(d.attachments);
      if (d.attachments?.start != null)
        fields.sourceAnnotation = d.attachments.start.targetId;
      if (d.attachments?.end != null)
        fields.targetAnnotation = d.attachments.end.targetId;
      if (d.bends != null) fields.cyjsBends = extension(d.bends);
    } else if ('attachment' in d && d.attachment != null)
      fields.cyjsAttachment = extension(d.attachment);
    if (d.data != null && Object.keys(d.data).some((k) => k !== DATA_ID))
      fields.cyjsData = extension(d.data);
    return Object.entries(fields)
      .map(([key, value]) => {
        if (key.includes('|') || key.includes('=') || value.includes('|'))
          throw new Error(
            `Annotation '${d.data?.[DATA_ID]}' CX field '${key}' contains an unencodable separator`,
          );
        return `${key}=${value}`;
      })
      .join('|');
  });
}
