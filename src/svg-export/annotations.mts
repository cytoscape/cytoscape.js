import {
  ANNOTATION_STAR6,
  ANNOTATION_STAR6_POINTS,
  annotationShapeId,
} from '../annotation-shapes.mjs';
import type { AnnotationView } from '../annotation-view.mjs';
import type { GraphStore } from '../store/graph-store.mjs';
import { PROP } from '../style-props.mjs';
import { ARROW_ENUM } from '../style/tables.mjs';
import { JUSTIFY_CENTER, OFLOW_ANYWHERE, WRAP_WRAP } from '../label-wrap.mjs';
import { arrow } from './arrows.mjs';
import type { SvgLabels } from './labels.mjs';
import type { SvgResources } from './resources.mjs';
import { shapeAt } from './shapes.mjs';
import { cssColor } from './style.mjs';
import { polyline, svgElement as tag, xy } from './xml.mjs';

/** Serialize an authored annotation at its resolved model anchors. */
export function svgAnnotation(
  view: AnnotationView,
  store: GraphStore,
  labels: SvgLabels,
  resources: SvgResources,
): string {
  const { definition, id, geometry: box, style, path } = view;
  const opacity = Number(style[PROP.OPACITY]);
  const body: string[] = [];
  if (opacity === 0) return '';

  if (path != null && path.length >= 2) {
    const width = Number(style[PROP.WIDTH]);
    const alpha = opacity * Number(style[PROP.LINE_OPACITY]);
    const line = style[PROP.LINE_STYLE];
    body.push(
      tag('path', {
        d: polyline(path),
        fill: 'none',
        stroke: cssColor(style[PROP.LINE_COLOR], alpha),
        'stroke-width': width,
        'stroke-dasharray':
          line === 'dashed' ? '6 6' : line === 'dotted' ? '2 2' : undefined,
      }),
    );

    for (const [role, shape, color, tip, near] of [
      [
        'source',
        PROP.SOURCE_ARROW_SHAPE,
        PROP.SOURCE_ARROW_COLOR,
        path[0],
        path[1],
      ],
      [
        'target',
        PROP.TARGET_ARROW_SHAPE,
        PROP.TARGET_ARROW_COLOR,
        path[path.length - 1],
        path[path.length - 2],
      ],
    ] as const) {
      body.push(
        arrow(
          ARROW_ENUM[String(style[shape])] ?? 0,
          tip,
          tip.x - near.x,
          tip.y - near.y,
          width,
          Number(style[PROP.ARROW_SCALE]),
          cssColor(style[color] ?? style[PROP.LINE_COLOR], alpha),
          0,
          role,
        ),
      );
    }
  }

  if (definition.kind === 'shape' && definition.shape !== 'custom') {
    const shape = annotationShapeId(
      String(style[PROP.SHAPE] ?? definition.shape ?? 'rectangle'),
    );
    const polygon =
      shape === ANNOTATION_STAR6 ? ANNOTATION_STAR6_POINTS : undefined;
    body.push(
      shapeAt(
        shape,
        box.w,
        box.h,
        Math.min(box.w / 4, box.h / 4, 8),
        polygon,
      )({
        transform: `translate(${xy(box.x1 + box.w / 2, box.y1 + box.h / 2)})`,
        fill: cssColor(
          style[PROP.BACKGROUND_COLOR],
          opacity * Number(style[PROP.BACKGROUND_OPACITY]),
        ),
        stroke: cssColor(
          style[PROP.BORDER_COLOR],
          opacity * Number(style[PROP.BORDER_OPACITY]),
        ),
        'stroke-width': Number(style[PROP.BORDER_WIDTH]),
      }),
    );
  }

  if (definition.kind === 'image' && view.imageId != null) {
    const entry = store.images.get(view.imageId);
    const href = entry == null ? undefined : resources.image(entry, id);
    if (href != null)
      body.push(
        tag('image', {
          href,
          x: box.x1,
          y: box.y1,
          width: box.w,
          height: box.h,
          opacity,
          preserveAspectRatio: 'none',
        }),
      );
  }

  if (
    (definition.kind === 'shape' || definition.kind === 'text') &&
    definition.text
  ) {
    const font = {
      family: String(style[PROP.FONT_FAMILY]),
      style: String(style[PROP.FONT_STYLE]),
      weight: String(style[PROP.FONT_WEIGHT]),
      size: Number(style[PROP.FONT_SIZE]),
    };
    const lineHeight = Number(style[PROP.LINE_HEIGHT]);
    const lines =
      labels.mounted && view.caption != null
        ? view.caption.lines
        : labels.break(
            definition.text,
            font,
            {
              wrap: WRAP_WRAP,
              maxWidth: box.w,
              overflowWrap: OFLOW_ANYWHERE,
              justification: JUSTIFY_CENTER,
              lineHeight,
            },
            id,
          );
    const width = lines.reduce((w, l) => Math.max(w, l.width), 0);
    const height = font.size * (1 + (lines.length - 1) * lineHeight);
    const align = style[PROP.TEXT_HALIGN];
    const valign = style[PROP.TEXT_VALIGN];
    const x =
      align === 'left'
        ? box.x1
        : align === 'right'
          ? box.x2 - width
          : box.x1 + (box.w - width) / 2;
    const y =
      valign === 'top'
        ? box.y1
        : valign === 'bottom'
          ? box.y2 - height
          : box.y1 + (box.h - height) / 2;
    body.push(
      labels.text(
        lines,
        font,
        x,
        y,
        width,
        lineHeight,
        JUSTIFY_CENTER,
        cssColor(style[PROP.COLOR], opacity),
      ),
    );
  }

  return body.length
    ? tag('g', { 'data-annotation-id': id }, body.join(''))
    : '';
}
