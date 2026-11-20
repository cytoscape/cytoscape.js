import {
  COL,
  FLAG_PARENT,
  GROUP_NODES,
  SHAPE_ELLIPSE,
  SHAPE_ROUND_RECTANGLE,
} from '../contract.mjs';
import type { GraphStore } from '../store/graph-store.mjs';
import type { StyleEngine } from '../style.mjs';
import { PROP } from '../style-props.mjs';
import { shapeAt } from './shapes.mjs';
import { cssColor, dashes, gradient } from './style.mjs';
import { colorWord, paint, svgElement as tag, xy } from './xml.mjs';
import type { SvgDefs } from './xml.mjs';
import type { SvgResources } from './resources.mjs';
import { charts } from './charts.mjs';

/** Serialize a node body and decorations at its effective position and size. */
export function svgNode(
  store: GraphStore,
  engine: StyleEngine,
  defs: SvgDefs,
  resources: SvgResources,
  slot: number,
) {
  const id = store.idAt(GROUP_NODES, slot)!;
  const ref = store.ref(GROUP_NODES, slot);
  const read = (prop: string) => engine.readProp(ref, prop);
  const size = store.column(COL.NODE_SIZE) as Float32Array;
  const w = size[slot * 2];
  const h = size[slot * 2 + 1];
  const factor = store.sizeFactorOf(slot);
  const corner = read(PROP.CORNER_RADIUS);
  const radius =
    corner === 'auto'
      ? Math.min(w / 4, h / 4, 8)
      : Number(corner) * factor || 0;
  const shapeId = (store.column(COL.NODE_SHAPE) as Uint32Array)[slot];
  const shape = shapeAt(shapeId, w, h, radius, store.polygonPointsAt(slot));
  const shared = {
    'data-element-id': id,
    transform: `translate(${xy(store.getX(slot), store.getY(slot))})`,
  };
  const opacity = (store.column(COL.NODE_OPACITY) as Float32Array)[slot];

  const border = (store.column(COL.NODE_BORDER_WIDTH) as Float32Array)[slot];
  const outline = Number(read(PROP.OUTLINE_WIDTH) ?? 0) * factor;
  const fill =
    gradient(
      defs,
      read(PROP.BACKGROUND_FILL),
      read(PROP.BACKGROUND_GRADIENT_STOP_COLORS),
      read(PROP.BACKGROUND_GRADIENT_STOP_POSITIONS),
      opacity,
      read(PROP.BACKGROUND_GRADIENT_DIRECTION),
      [-w / 2, -h / 2, w, h],
    ) ?? cssColor(read(PROP.BACKGROUND_COLOR), opacity);

  const borderPosition = read(PROP.BORDER_POSITION);
  const borderStyle = read(PROP.BORDER_STYLE);
  const borderIn =
    borderPosition === 'inside'
      ? border
      : borderPosition === 'outside'
        ? 0
        : border / 2;
  const offsetShape = (pad: number) =>
    shapeAt(
      shapeId,
      Math.max(0, w + 2 * pad),
      Math.max(0, h + 2 * pad),
      Math.max(0, radius + pad),
      store.polygonPointsAt(slot),
    );
  const innerShape = borderIn > 0 ? offsetShape(-borderIn) : shape;
  const solid = borderStyle !== 'dashed' && borderStyle !== 'dotted';
  const bodyPaint = [(solid ? innerShape : shape)({ fill })];
  const borderPaint = {
    fill: 'none',
    stroke: cssColor(read(PROP.BORDER_COLOR), opacity),
    'stroke-width': border,
    'stroke-dasharray': dashes(
      read(PROP.BORDER_STYLE),
      border,
      read(PROP.BORDER_DASH_PATTERN),
    ),
    'stroke-dashoffset': Number(read(PROP.BORDER_DASH_OFFSET) ?? 0),
  };
  if (border > 0) {
    if (borderStyle === 'double') {
      const centre = border / 2 - borderIn;
      const stroke = { ...borderPaint, 'stroke-width': border / 3 };
      bodyPaint.push(
        offsetShape(centre - border / 3)(stroke),
        offsetShape(centre + border / 3)(stroke),
      );
    } else if (borderPosition === 'inside') {
      const clip = defs.add('clipPath', {}, shape());
      bodyPaint.push(
        shape({
          ...borderPaint,
          'stroke-width': border * 2,
          'clip-path': clip,
        }),
      );
    } else if (borderPosition === 'outside') {
      const mask = defs.add(
        'mask',
        {},
        tag('rect', {
          x: -w,
          y: -h,
          width: 2 * w,
          height: 2 * h,
          fill: 'white',
        }) + shape({ fill: 'black' }),
      );
      bodyPaint.push(
        shape({ ...borderPaint, 'stroke-width': border * 2, mask }),
      );
    } else {
      bodyPaint.push(shape(borderPaint));
    }
  }

  if (outline > 0) {
    const pad =
      (Number(read(PROP.OUTLINE_OFFSET) ?? 0) * factor) / 2 +
      outline / 2 +
      (borderPosition === 'inside'
        ? 0
        : borderPosition === 'outside'
          ? border
          : border / 2);
    bodyPaint.unshift(
      shapeAt(
        shapeId,
        w + pad * 2,
        h + pad * 2,
        radius + pad,
        store.polygonPointsAt(slot),
      )({
        fill: 'none',
        stroke: cssColor(read(PROP.OUTLINE_COLOR), opacity),
        'stroke-width': outline,
        'stroke-dasharray': dashes(read(PROP.OUTLINE_STYLE), outline),
      }),
    );
  }

  const layer = (
    column: typeof COL.NODE_OVERLAY | typeof COL.NODE_UNDERLAY,
  ) => {
    const data = store.column(column) as Uint32Array;
    const offset = slot * 4;
    if (data[offset] >>> 24 === 0) return '';
    const pad = (data[offset + 1] / 256) * factor;
    const corner =
      data[offset + 3] === 0xffffffff
        ? Math.min(w / 4, h / 4, 8)
        : (data[offset + 3] / 256) * factor;
    return tag(
      'g',
      shared,
      shapeAt(
        data[offset + 2] === 1 ? SHAPE_ELLIPSE : SHAPE_ROUND_RECTANGLE,
        w + 2 * pad,
        h + 2 * pad,
        corner,
      )({ fill: colorWord(data[offset], opacity) }),
    );
  };
  const [gx, gy, ga, ge] = (
    store.column(COL.NODE_GHOST) as Float32Array
  ).subarray(slot * 4, slot * 4 + 4);
  const ghost =
    ge === 0
      ? ''
      : tag(
          'g',
          shared,
          tag(
            'g',
            { transform: `translate(${xy(gx, gy)})`, opacity: ga },
            bodyPaint.join(''),
          ),
        );
  const body = tag('g', shared, bodyPaint.join(''));

  const images = (store.nodeImagesAt(slot) ?? [])
    .map((image) => {
      const entry = store.images.get(image.entryId);
      if (entry == null || image.opacity === 0) return '';
      const href = resources.image(entry, id);
      if (href == null) return '';
      // Match the image shader's rectangle: explicit dimensions apply
      // with fit none, while contain and cover use the natural ratio.
      const nat = resources.imageSize(entry, href);
      const naturalW = nat?.width ?? w / factor;
      const naturalH = nat?.height ?? h / factor;
      const extent = (value: typeof image.w, span: number, native: number) =>
        value.mode === 2
          ? (value.v * span) / 100
          : value.mode === 1
            ? value.v * factor
            : native * factor;
      const fitScale =
        image.fit === 1
          ? Math.min(w / naturalW, h / naturalH)
          : Math.max(w / naturalW, h / naturalH);
      const width =
        image.fit === 0 ? extent(image.w, w, naturalW) : naturalW * fitScale;
      const height =
        image.fit === 0 ? extent(image.h, h, naturalH) : naturalH * fitScale;
      if (!(width > 0 && height > 0)) return '';
      const x =
        -w / 2 +
        (image.posX.pct
          ? (image.posX.v * (w - width)) / 100
          : image.posX.v * factor) +
        (image.offX.pct ? (image.offX.v * w) / 100 : image.offX.v * factor);
      const y =
        -h / 2 +
        (image.posY.pct
          ? (image.posY.v * (h - height)) / 100
          : image.posY.v * factor) +
        (image.offY.pct ? (image.offY.v * h) / 100 : image.offY.v * factor);
      const clip =
        image.clip === 1
          ? defs.add(
              'clipPath',
              {},
              (image.containment === 0 ? innerShape : shape)(),
            )
          : undefined;
      const tint = image.sdf
        ? defs.add(
            'filter',
            { x: '0%', y: '0%', width: '100%', height: '100%' },
            tag('feFlood', {
              'flood-color': paint(
                image.tint[0],
                image.tint[1],
                image.tint[2],
                image.tint[3] / 255,
              ),
            }) + tag('feComposite', { in2: 'SourceGraphic', operator: 'in' }),
          )
        : undefined;
      const attrs = {
        href,
        width,
        height,
        opacity: image.opacity * opacity,
        filter: tint,
        preserveAspectRatio: 'none',
        'image-rendering': image.smoothing ? undefined : 'pixelated',
      };
      if (image.repeat === 0)
        return tag('image', { ...attrs, x, y, 'clip-path': clip });
      const repeat = defs.add(
        'pattern',
        {
          patternUnits: 'userSpaceOnUse',
          x,
          y,
          width: image.repeat === 2 ? w + width : width,
          height: image.repeat === 1 ? h + height : height,
        },
        tag('image', attrs),
      );
      return tag('rect', {
        x: -w / 2,
        y: -h / 2,
        width: w,
        height: h,
        fill: repeat,
        'clip-path': clip,
      });
    })
    .join('');
  const chart = store.chartAt(slot);
  const chartMarkup =
    chart == null ? '' : charts(defs, chart, innerShape, w, h, opacity);
  return {
    parent: store.hasFlag(GROUP_NODES, slot, FLAG_PARENT),
    body,
    ghost,
    images: images ? tag('g', shared, images) : '',
    chart: chartMarkup ? tag('g', shared, chartMarkup) : '',
    underlay: layer(COL.NODE_UNDERLAY),
    overlay: layer(COL.NODE_OVERLAY),
  };
}
