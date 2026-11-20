import {
  ARROW_NONE,
  ARROW_SHIFT_MID_SOURCE,
  ARROW_SHIFT_MID_TARGET,
  ARROW_SHIFT_SOURCE,
  ARROW_SHIFT_TARGET,
  ARROW_SHIFT_SCALE,
  ARROW_SHIFT_HOLLOW_SOURCE,
  ARROW_SHIFT_HOLLOW_TARGET,
  COL,
  CURVE_BEZIER,
  CURVE_LOOP,
  CURVE_MULTI,
  CURVE_TRIANGLE,
  GROUP_EDGES,
  unpackArrowShape,
} from '../contract.mjs';
import {
  flattenCurve,
  flattenRoute,
  routeMidpoint,
} from '../curve-geometry.mjs';
import type { CurveEval, CurveRoute } from '../curve-geometry.mjs';
import type { Core } from '../core.mjs';
import { PROP } from '../style-props.mjs';
import type { Position } from '../types.mjs';
import { arrow } from './arrows.mjs';
import { cssColor, dashes, gradient } from './style.mjs';
import { num, polygonPath, polyline, svgElement as tag, xy } from './xml.mjs';
import type { SvgDefs } from './xml.mjs';

const pos = (x: number, y: number): Position => ({ x, y });
const midpoint = (s: Position, t: Position): Position =>
  pos((s.x + t.x) / 2, (s.y + t.y) / 2);

function routePath(route: CurveRoute): string {
  if (route.kind === CURVE_MULTI && route.n > 0) {
    let d = `M${xy(route.qx[0], route.qy[0])}`;
    for (let i = 1; i <= route.n; i++) {
      const endX =
        i === route.n ? route.qx[i + 1] : (route.qx[i] + route.qx[i + 1]) / 2;
      const endY =
        i === route.n ? route.qy[i + 1] : (route.qy[i] + route.qy[i + 1]) / 2;
      d += ` Q${xy(route.qx[i], route.qy[i])} ${xy(endX, endY)}`;
    }
    return d;
  }
  return route.round
    ? polygonPath(flattenRoute(route), false)
    : polygonPath(
        Array.from({ length: route.n + 2 }, (_, i) => [
          route.qx[i],
          route.qy[i],
        ]).flat(),
        false,
      );
}

function bezierPath(curve: CurveEval): string {
  const start = `M${xy(curve.sx, curve.sy)} Q${xy(curve.c1x, curve.c1y)}`;
  const end = xy(curve.ex, curve.ey);
  return curve.kind === CURVE_BEZIER
    ? `${start} ${end}`
    : `${start} ${xy(curve.mx, curve.my)} Q${xy(curve.c2x, curve.c2y)} ${end}`;
}

/** Serialize an edge path and its decorations from the evaluated route. */
export function svgEdge(cy: Core, defs: SvgDefs, slot: number, zoom: number) {
  const store = cy._store;
  const ref = store.ref(GROUP_EDGES, slot);
  const id = store.idAt(GROUP_EDGES, slot)!;
  const read = (prop: string) => cy._styleEngine.readProp(ref, prop);
  const lineWidth = (store.column(COL.EDGE_WIDTH) as Float32Array)[slot * 2];
  const floor = (cy._options.renderer?.edgeWidthFloor ?? 1) / zoom;
  const width = Math.max(lineWidth, floor);
  const widthComp = Math.min(1, lineWidth / Math.max(floor, 1e-4));
  const opacity = Number(read(PROP.OPACITY) ?? 1);
  const alpha = opacity * widthComp;
  const endpoints = store.edgeEndpoints();
  const s = pos(
    store.getX(endpoints[slot * 2]),
    store.getY(endpoints[slot * 2]),
  );
  const t = pos(
    store.getX(endpoints[slot * 2 + 1]),
    store.getY(endpoints[slot * 2 + 1]),
  );
  const curve = store.curveEvalAt(slot);
  const route = store.curveRouteAt(slot);
  const haystack = store.haystackPointsAt(slot);
  const as =
    curve != null
      ? pos(curve.asx, curve.asy)
      : route != null
        ? pos(route.asx, route.asy)
        : haystack != null
          ? pos(haystack.sx, haystack.sy)
          : store.straightEndpointAt(slot, 0);
  const at =
    curve != null
      ? pos(curve.aex, curve.aey)
      : route != null
        ? pos(route.aex, route.aey)
        : haystack != null
          ? pos(haystack.tx, haystack.ty)
          : store.straightEndpointAt(slot, 1);
  const start =
    curve != null
      ? pos(curve.sx, curve.sy)
      : route != null
        ? pos(route.qx[0], route.qy[0])
        : haystack != null
          ? as
          : store.straightLineEndAt(slot, 0);
  const end =
    curve != null
      ? pos(curve.ex, curve.ey)
      : route != null
        ? pos(route.qx[route.n + 1], route.qy[route.n + 1])
        : haystack != null
          ? at
          : store.straightLineEndAt(slot, 1);

  const nearSource =
    curve != null
      ? pos(curve.c1x, curve.c1y)
      : route != null && route.n > 0
        ? pos(route.qx[1], route.qy[1])
        : route == null
          ? t
          : end;
  const nearTarget =
    curve != null
      ? pos(curve.c2x, curve.c2y)
      : route != null && route.n > 0
        ? pos(route.qx[route.n], route.qy[route.n])
        : route == null
          ? s
          : start;
  const middle =
    curve != null
      ? pos(curve.mx, curve.my)
      : midpoint(midpoint(start, end), midpoint(as, at));
  const tangent =
    curve != null && curve.kind === CURVE_LOOP
      ? pos(curve.c2x - curve.c1x, curve.c2y - curve.c1y)
      : haystack != null
        ? pos(at.x - as.x, at.y - as.y)
        : pos(t.x - s.x, t.y - s.y);
  if (route != null) {
    const m = { x: 0, y: 0, tx: 0, ty: 0 };
    routeMidpoint(route, m);
    middle.x = m.x;
    middle.y = m.y;
    tangent.x = m.tx;
    tangent.y = m.ty;
  }

  const headTangent =
    curve != null && curve.kind !== CURVE_LOOP
      ? pos(end.x - start.x, end.y - start.y)
      : tangent;
  const hasEndText =
    store.labelAt(slot, 'edgeSource') != null ||
    store.labelAt(slot, 'edgeTarget') != null;
  const points = !hasEndText
    ? undefined
    : curve != null
      ? flattenCurve(curve)
      : route != null
        ? flattenRoute(route)
        : new Float64Array([start.x, start.y, end.x, end.y]);
  const drawStart =
    curve == null && route == null && haystack == null
      ? store.straightEndpointAt(slot, 0, false, true)
      : start;
  const drawEnd =
    curve == null && route == null && haystack == null
      ? store.straightEndpointAt(slot, 1, false, true)
      : end;
  const d =
    curve != null
      ? bezierPath(store.curveEvalAt(slot, undefined, true)!)
      : route != null
        ? routePath(store.curveRouteAt(slot, undefined, true)!)
        : polyline([drawStart, drawEnd]);
  const attrs = { d, 'data-element-id': id, fill: 'none' };
  const lineColor =
    gradient(
      defs,
      read(PROP.LINE_FILL),
      read(PROP.LINE_GRADIENT_STOP_COLORS),
      read(PROP.LINE_GRADIENT_STOP_POSITIONS),
      alpha,
      'to-bottom-right',
      [start.x, start.y, end.x - start.x, end.y - start.y],
    ) ?? cssColor(read(PROP.LINE_COLOR), alpha);
  const cap = read(PROP.LINE_CAP);
  const factor = store.edgeSizeFactorOf(slot);
  const lineJoin = curve != null || route != null ? 'round' : undefined;
  const outline = Number(read(PROP.LINE_OUTLINE_WIDTH) ?? 0) * factor;
  const casing =
    outline > 0
      ? tag('path', {
          ...attrs,
          stroke: cssColor(read(PROP.LINE_OUTLINE_COLOR)),
          'stroke-width': width + outline,
          'stroke-linecap': cap,
          'stroke-linejoin': lineJoin,
        })
      : '';
  const triangle = store.curveParamsAt(slot)[3] === CURVE_TRIANGLE;
  const len = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  const dx = (end.x - start.x) / len;
  const dy = (end.y - start.y) / len;
  const body = triangle
    ? tag('path', {
        ...attrs,
        d: polygonPath([
          start.x - (dy * width) / 2,
          start.y + (dx * width) / 2,
          start.x + (dy * width) / 2,
          start.y - (dx * width) / 2,
          end.x,
          end.y,
        ]),
        fill: lineColor,
      })
    : casing +
      tag('path', {
        ...attrs,
        stroke: lineColor,
        'stroke-width': width,
        'stroke-linecap': cap,
        'stroke-linejoin': lineJoin,
        'stroke-dasharray': dashes(
          read(PROP.LINE_STYLE),
          width,
          String(read(PROP.LINE_DASH_PATTERN))
            .split(' ')
            .map((v) => Number(v) * factor)
            .join(' '),
        ),
        'stroke-dashoffset': Number(read(PROP.LINE_DASH_OFFSET) ?? 0) * factor,
      });

  const bits = (store.column(COL.EDGE_ARROW_SHAPES) as Uint32Array)[slot];
  const scale = (bits >>> ARROW_SHIFT_SCALE) / 16 || 1;
  const widths = store.column(COL.EDGE_ARROW_WIDTHS) as Float32Array;
  const heads = [
    [
      'source',
      ARROW_SHIFT_SOURCE,
      PROP.SOURCE_ARROW_COLOR,
      as,
      as.x - nearSource.x,
      as.y - nearSource.y,
      (bits >>> ARROW_SHIFT_HOLLOW_SOURCE) & 1 ? widths[slot * 2] : 0,
    ],
    [
      'target',
      ARROW_SHIFT_TARGET,
      PROP.TARGET_ARROW_COLOR,
      at,
      at.x - nearTarget.x,
      at.y - nearTarget.y,
      (bits >>> ARROW_SHIFT_HOLLOW_TARGET) & 1 ? widths[slot * 2 + 1] : 0,
    ],
    [
      'mid-source',
      ARROW_SHIFT_MID_SOURCE,
      PROP.MID_SOURCE_ARROW_COLOR,
      middle,
      -headTangent.x,
      -headTangent.y,
      0,
    ],
    [
      'mid-target',
      ARROW_SHIFT_MID_TARGET,
      PROP.MID_TARGET_ARROW_COLOR,
      middle,
      headTangent.x,
      headTangent.y,
      0,
    ],
  ]
    .map(([role, shift, prop, tip, dx, dy, stroke]) => {
      const color = cssColor(read(String(prop)), widthComp);
      return arrow(
        unpackArrowShape(bits, Number(shift)),
        tip as Position,
        Number(dx),
        Number(dy),
        width,
        scale,
        color,
        Number(stroke),
        String(role),
      );
    })
    .join('');

  function layer(under: boolean): string {
    const color = read(under ? PROP.UNDERLAY_COLOR : PROP.OVERLAY_COLOR);
    const strength = Number(
      read(under ? PROP.UNDERLAY_OPACITY : PROP.OVERLAY_OPACITY) ?? 0,
    );
    if (strength <= 0) return '';
    const padding = Number(
      read(under ? PROP.UNDERLAY_PADDING : PROP.OVERLAY_PADDING) ?? 0,
    );
    return tag('path', {
      ...attrs,
      stroke: cssColor(color, alpha * strength),
      'stroke-width': num(width + 2 * padding),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
  }

  return {
    curved: curve != null || route != null,
    body,
    heads: heads ? tag('g', { 'data-element-id': id }, heads) : '',
    underlay: layer(true),
    overlay: layer(false),
    middle,
    tangent,
    points,
  };
}
