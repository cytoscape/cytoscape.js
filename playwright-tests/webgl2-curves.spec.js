import { test, expect } from '@playwright/test';
import { captureFamily } from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y) => ({ data: { id }, position: { x, y } });
const edge = (id, source, target) => ({ data: { id, source, target } });

const families = [
  ['bezier', { 'control-point-step-size': 95 }],
  [
    'unbundled-bezier',
    {
      'control-point-distances': '40 -60 48',
      'control-point-weights': '0.23 0.5 0.77',
      'line-fill': 'linear-gradient',
      'line-gradient-stop-colors': '#184ca0 #7c3016',
      'line-gradient-stop-positions': '0% 100%',
    },
  ],
  [
    'segments',
    {
      'segment-distances': '38 -32 37',
      'segment-weights': '0.21 0.49 0.78',
      'line-style': 'dashed',
      'line-cap': 'square',
      'line-dash-pattern': '22 13',
    },
  ],
  [
    'round-segments',
    {
      'segment-distances': '34 -32 30',
      'segment-weights': '0.21 0.49 0.75',
      'segment-radii': '14 8 16',
    },
  ],
  [
    'taxi',
    {
      'taxi-direction': 'vertical',
      'taxi-turn': 'auto',
      'taxi-track': 'source',
      'taxi-turn-min-distance': 3,
    },
  ],
  [
    'round-taxi',
    {
      'taxi-direction': 'vertical',
      'taxi-turn': '70%',
      'taxi-turn-min-distance': 3,
      'taxi-radius': 16,
    },
  ],
  [
    'loop',
    {
      'curve-style': 'bezier',
      'loop-direction': '180deg',
      'loop-sweep': '65deg',
      'control-point-step-size': 65,
    },
  ],
  [
    'manual',
    {
      'curve-style': 'straight',
      'source-endpoint': 'inside-to-node',
      'target-endpoint': '12px 0px',
      'source-distance-from-node': 14,
    },
  ],
];

const routes = {
  elements: families.flatMap(([id], i) => {
    const x = 50 + (i % 2) * 383;
    const y = 78 + Math.floor(i / 2) * 136;
    const bY = id.includes('taxi') ? y + 60 : y + 7;
    return [
      node(`src${i}`, id === 'loop' ? x + 120 : x, y),
      node(`tgt${i}`, x + 272, bY),
      edge(id, `src${i}`, id === 'loop' ? `src${i}` : `tgt${i}`),
      ...(i === 0 ? [edge('bezier2', 'src0', 'tgt0')] : []),
    ];
  }),
  style: {
    nodes: { width: 18, height: 16, 'background-color': '#666b6d' },
    edges: {
      width: 9,
      'curve-style': 'bezier',
      'control-point-step-size': 95,
      'line-color': '#184ca0',
      'line-outline-color': '#a0adb3',
      'line-outline-width': 5,
      'source-arrow-shape': 'circle',
      'source-arrow-fill': 'hollow',
      'source-arrow-color': '#c34718',
      'target-arrow-shape': 'vee',
      'target-arrow-color': '#9846bc',
      'mid-target-arrow-shape': 'tee',
      'mid-target-arrow-color': '#168138',
      'arrow-scale': 1.3,
      'underlay-color': '#d2a85b',
      'underlay-opacity': 0.4,
      'underlay-padding': 6,
    },
    bypasses: Object.fromEntries(
      families.map(([id, style]) => [id, { 'curve-style': id, ...style }]),
    ),
  },
};

const folds = {
  elements: [130, 400]
    .flatMap((y, i) => [
      node(`a${i}`, 100, y),
      node(`b${i}`, 600, y),
      edge(`e${i}`, `a${i}`, `b${i}`),
    ])
    .concat([
      node('x', 635, 246),
      node('y', 785, 246),
      edge('horizontal', 'x', 'y'),
      node('top', 710, 159),
      node('bottom', 710, 340),
      edge('vertical', 'top', 'bottom'),
    ]),
  style: {
    nodes: { width: 7, height: 7, 'background-color': '#337ab7' },
    edges: {
      width: 30,
      'curve-style': 'segments',
      'segment-distances': '60 -60 60 -60',
      'segment-weights': '0.39 0.46 0.53 0.60',
      'line-color': '#000',
      'line-opacity': 0.5,
    },
    bypasses: {
      e1: {
        'line-color': '#fff',
        'line-outline-color': '#000',
        'line-outline-width': 26,
      },
      horizontal: { 'segment-distances': [0], 'segment-weights': [0.5] },
      vertical: { 'segment-distances': [0], 'segment-weights': [0.5] },
    },
  },
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(PAGE);
});

test('curved routes draw bodies, end arrows, midpoint arrows and layers', async ({
  page,
}, testInfo) => {
  if (process.env.WEBGL2_CURVE_CONTROL === 'skip-curves') {
    await page.evaluate(() => {
      const makeCy = window.makeCy;
      window.makeCy = (options) => {
        const cy = makeCy(options);
        if (options.renderer.backend === 'webgl2')
          cy._store.hasCurvedEdges = () => false;
        return cy;
      };
    });
  }

  const { width, height, data } = await captureFamily(page, routes, testInfo);
  for (const [i, [family]] of families.entries()) {
    const x0 = 20 + (i % 2) * 383;
    const y0 = 28 + Math.floor(i / 2) * 136;
    let line = 0;
    let arrows = 0;
    let mid = 0;
    let underlay = 0;
    for (let y = y0; y < Math.min(y0 + 136, height); y++) {
      for (let x = x0; x < Math.min(x0 + 365, width); x++) {
        const at = (y * width + x) * 4;
        const [r, g, b] = data.subarray(at, at + 3);
        if (r < 45 && g < 112 && b > 120) line++;
        if ((r > 165 && g < 125 && b < 65) || (r > 120 && g < 115 && b > 158))
          arrows++;
        if (r < 70 && g > 105 && g < 160 && b < 85) mid++;
        if (r > 225 && g > 188 && g < 233 && b > 170 && b < 205) underlay++;
      }
    }
    expect(line, `${family} line`).toBeGreaterThan(110);
    expect(arrows, `${family} end heads`).toBeGreaterThan(38);
    expect(mid, `${family} midpoint head`).toBeGreaterThan(18);
    expect(underlay, `${family} underlay`).toBeGreaterThan(64);
  }
});

test('curved folds blend once and separate edges retain their crossing', async ({
  page,
}, testInfo) => {
  const { width, data } = await captureFamily(page, folds, testInfo);
  const grayAt = (x, y) => data[(y * width + x) * 4];
  for (const [stroke, y0, y1] of [
    ['line', 40, 209],
    ['casing', 310, 479],
  ]) {
    let body = 0;
    let dark = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 200; x < 450; x++) {
        const gray = grayAt(x, y);
        if (gray < 126) dark++;
        if (gray >= 126 && gray <= 130) body++;
      }
    }
    expect(body, `${stroke} ink`).toBeGreaterThan(6000);
    expect(dark, `${stroke} pixels darker than one blend`).toBe(0);
  }
  expect(
    grayAt(710, 246),
    'two independent strokes at the crossing',
  ).toBeLessThan(70);
  expect(grayAt(710, 246)).toBeGreaterThan(60);
});
