import { test, expect } from '@playwright/test';
import { captureFamily } from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y) => ({ data: { id }, position: { x, y } });
const edge = (id, source, target) => ({ data: { id, source, target } });

function pixel(png, x, y) {
  const start = (x + y * png.width) * 4;
  return [...png.data.subarray(start, start + 3)];
}

const strokes = {
  elements: [
    ...[55, 120, 185, 260, 355].flatMap((y, i) => [
      node(`a${i}`, 62, y),
      node(`b${i}`, 600, y),
      edge(`s${i}`, `a${i}`, `b${i}`),
    ]),
    node('t', 326, 295),
    node('b', 326, 416),
    edge('cross', 't', 'b'),
  ],
  style: {
    nodes: { width: 26, height: 23, 'background-color': '#546e7a', label: '' },
    edges: { width: 8, 'curve-style': 'straight', 'line-color': '#cd2940' },
    bypasses: {
      s0: {
        'line-style': 'dashed',
        'line-dash-pattern': '24 24 11 18',
        'line-dash-offset': 3,
        'line-cap': 'round',
      },
      s1: {
        width: 16,
        'line-fill': 'linear-gradient',
        'line-gradient-stop-colors': '#c10b23 #1bc770 #1051cf',
        'line-gradient-stop-positions': '0% 45% 100%',
      },
      s2: { 'curve-style': 'straight-triangle', width: 34 },
      s3: {
        'curve-style': 'haystack',
        'haystack-radius': 0.8,
        'underlay-color': '#d0ab21',
        'underlay-opacity': 1,
        'underlay-padding': 10,
        'overlay-color': '#23814e',
        'overlay-opacity': 0.5,
        'overlay-padding': 4,
      },
      s4: { width: 12 },
      cross: {
        width: 10,
        'line-color': '#1d55b7',
        'line-outline-width': 9,
        'line-outline-color': '#f0b533',
      },
    },
  },
};

const arrowShapes = [
  'triangle',
  'triangle-tee',
  'circle-triangle',
  'square',
  'vee',
  'diamond',
  'chevron',
  'tee',
  'circle',
  'triangle-backcurve',
];

function arrowScene(ends) {
  return {
    elements: arrowShapes.flatMap((shape, i) => {
      const x = 30 + (i % 2) * 324;
      const y = 55 + Math.floor(i / 2) * 74;
      return [
        node(`src${i}`, x, y),
        node(`tgt${i}`, x + 265, y),
        edge(shape, `src${i}`, `tgt${i}`),
      ];
    }),
    style: {
      nodes: {
        width: 22,
        height: 24,
        'background-color': '#789482',
        label: '',
      },
      edges: {
        width: 12,
        'curve-style': 'straight',
        'line-color': '#444444',
        'arrow-scale': 1.45,
        ...(ends === 'endpoint'
          ? {
              'source-arrow-shape': 'triangle',
              'target-arrow-shape': 'triangle',
            }
          : {
              'mid-source-arrow-shape': 'triangle',
              'mid-target-arrow-shape': 'triangle',
            }),
      },
      bypasses: Object.fromEntries(
        arrowShapes.map((shape, i) => [
          shape,
          ends === 'endpoint'
            ? {
                'source-arrow-shape': shape,
                'source-arrow-fill': 'hollow',
                'source-arrow-width': 4,
                'source-arrow-color': '#c13d19',
                'target-arrow-shape': shape,
                'target-arrow-color':
                  i % 2 === 0 ? '#2257bf' : 'rgba(34, 87, 191, 0.78)',
              }
            : {
                'mid-target-arrow-shape': shape,
                'mid-target-arrow-color': '#2257bf',
                'mid-source-arrow-shape': 'triangle',
                'mid-source-arrow-color': '#c13d19',
              },
        ]),
      ),
    },
  };
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 450 });
  await page.goto(PAGE);
});

test('straight strokes include caps, dashes, gradients, casing, triangle and haystack', async ({
  page,
}, testInfo) => {
  const png = await captureFamily(page, strokes, testInfo);
  let dashInk = 0;
  let dashGaps = 0;
  for (let x = 92; x < 555; x++) {
    const [, g, b] = pixel(png, x, 55);
    if (g < 100 && b < 110) dashInk++;
    if (g === 255 && b === 255) dashGaps++;
  }
  expect(dashInk).toBeGreaterThan(160);
  expect(dashGaps).toBeGreaterThan(105);
  expect(pixel(png, 100, 120)[0], 'linear gradient source').toBeGreaterThan(
    160,
  );
  expect(pixel(png, 550, 120)[2], 'linear gradient target').toBeGreaterThan(
    150,
  );
  expect(pixel(png, 170, 196), 'wide triangle base').toEqual([205, 41, 64]);
  expect(pixel(png, 510, 196), 'thin triangle tip').toEqual([255, 255, 255]);
  expect(pixel(png, 326, 355), 'line remains above its own casing').toEqual([
    29, 85, 183,
  ]);
  expect(pixel(png, 318, 355), 'later casing covers the earlier line').toEqual([
    240, 181, 51,
  ]);
  let layerPixels = 0;
  for (let y = 236; y < 285; y++) {
    for (let x = 100; x < 560; x++) {
      if (pixel(png, x, y)[2] < 75) layerPixels++;
    }
  }
  expect(layerPixels, 'shifted haystack underlay and cap').toBeGreaterThan(
    2500,
  );
});

for (const ends of ['endpoint', 'midpoint']) {
  test(`every straight ${ends} arrow shape reaches the framebuffer`, async ({
    page,
  }, testInfo) => {
    if (
      process.env.WEBGL2_STRAIGHT_CONTROL === 'skip-mid' &&
      ends === 'midpoint'
    ) {
      await page.evaluate(() => {
        const makeCy = window.makeCy;
        window.makeCy = (options) => {
          const cy = makeCy(options);
          if (options.renderer.backend === 'webgl2') {
            cy.ready.then(() => {
              cy.renderer().host.midArrowEnds = () => ({
                source: false,
                target: false,
              });
            });
          }
          return cy;
        };
      });
    }
    const png = await captureFamily(page, arrowScene(ends), testInfo);
    for (const [i, shape] of arrowShapes.entries()) {
      const start = 30 + (i % 2) * 324;
      const y0 = 55 + Math.floor(i / 2) * 74;
      let blue = 0;
      let orange = 0;
      for (let y = y0 - 35; y < y0 + 35; y++) {
        for (let x = start; x < start + 265; x++) {
          const [r, g, b] = pixel(png, x, y);
          if (b > 155 && r < 110 && g < 150) blue++;
          if (r > 145 && g < 123 && b < 115) orange++;
        }
      }
      expect(blue, `${shape} target`).toBeGreaterThan(60);
      expect(orange, `${shape} source`).toBeGreaterThan(60);
    }
  });
}
