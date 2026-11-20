import {
  CHART_BAR,
  CHART_HEAT_STRIP,
  CHART_PIE,
  CHART_RADIAL_HEAT,
  CHART_STRIPES,
} from '../contract.mjs';
import type { GraphStore } from '../store/graph-store.mjs';
import type { SvgShape } from './shapes.mjs';
import { paint, svgElement as tag, xy } from './xml.mjs';
import type { SvgDefs } from './xml.mjs';

const TAU = Math.PI * 2;

function sector(
  r: number,
  inner: number,
  start: number,
  span: number,
  fill: string,
): string {
  const at = (radius: number, angle: number) =>
    xy(Math.sin(angle) * radius, -Math.cos(angle) * radius);
  const angle = start + span;
  if (span >= TAU - 1e-7) {
    if (inner === 0) return tag('circle', { r, fill });
    const outline = (radius: number) =>
      `M0 ${-radius} A${radius} ${radius} 0 1 1 0 ${radius} A${radius} ${radius} 0 1 1 0 ${-radius}Z`;
    return tag('path', {
      d: outline(r) + outline(inner),
      'fill-rule': 'evenodd',
      fill,
    });
  }
  const large = span > Math.PI ? 1 : 0;
  const d =
    `M${at(r, start)} A${r} ${r} 0 ${large} 1 ${at(r, angle)}` +
    (inner === 0
      ? ' L0 0Z'
      : ` L${at(inner, angle)} A${inner} ${inner} 0 ${large} 0 ${at(inner, start)}Z`);
  return tag('path', { d, fill });
}

/** Serialize the resolved chart geometry clipped by the node shape. */
export function charts(
  defs: SvgDefs,
  chart: NonNullable<ReturnType<GraphStore['chartAt']>>,
  shape: SvgShape,
  w: number,
  h: number,
  opacity: number,
): string {
  const { kind, values, colors, size, startAngle, hole, direction, barDomain } =
    chart;
  const width = w * size;
  const height = h * size;
  const count = values.length;
  const horizontal = direction === 1;
  const body: string[] = [];
  const radial = kind === CHART_PIE || kind === CHART_RADIAL_HEAT;
  const radius = Math.min(width, height) / 2;
  let start = 0;
  for (let i = 0; i < count; i++) {
    const value = values[i];
    const color = colors[i];
    const fill = paint(
      color[0],
      color[1],
      color[2],
      (color[3] / 255) * opacity,
    );
    if (kind === CHART_BAR) {
      if (value == null || barDomain == null || !Number.isFinite(value))
        continue;
      const [min, max] = barDomain;
      if (min >= max) continue;
      const unit = (v: number) =>
        Math.max(0, Math.min(1, (v - min) / (max - min)));
      const low = Math.min(unit(0), unit(value));
      const span = Math.abs(unit(0) - unit(value));
      const slots = (horizontal ? height : width) / count;
      const slotStart = (i + 0.28) * slots;
      body.push(
        tag(
          'rect',
          horizontal
            ? {
                x: -width / 2 + low * width,
                y: -height / 2 + slotStart,
                width: span * width,
                height: 0.44 * slots,
                fill,
              }
            : {
                x: -width / 2 + slotStart,
                y: height / 2 - (low + span) * height,
                width: 0.44 * slots,
                height: span * height,
                fill,
              },
        ),
      );
      continue;
    }
    const fraction =
      kind === CHART_HEAT_STRIP || kind === CHART_RADIAL_HEAT
        ? 1 / count
        : Math.min(1 - start, value ?? 0);
    if (fraction <= 0) continue;
    if (radial) {
      body.push(
        sector(
          radius,
          radius * hole,
          startAngle + start * TAU,
          fraction * TAU,
          fill,
        ),
      );
    } else if (kind === CHART_STRIPES || kind === CHART_HEAT_STRIP) {
      body.push(
        tag(
          'rect',
          horizontal
            ? {
                x: -width / 2 + start * width,
                y: -height / 2,
                width: fraction * width,
                height,
                fill,
              }
            : {
                x: -width / 2,
                y: -height / 2 + start * height,
                width,
                height: fraction * height,
                fill,
              },
        ),
      );
    }
    start += fraction;
  }

  return body.length === 0
    ? ''
    : tag(
        'g',
        { 'clip-path': defs.add('clipPath', {}, shape()) },
        body.join(''),
      );
}
