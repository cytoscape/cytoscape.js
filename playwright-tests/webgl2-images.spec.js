import { test, expect } from '@playwright/test';
import { decodePng } from './lib/image-diff.mjs';
import {
  captureFamily,
  mountBackend,
  readWebglFrame,
} from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y, values) => ({
  data: { id, values },
  position: { x, y },
});
const svg = (body, w = 32, h = 32) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`,
  );
const green = svg('<rect width="32" height="32" fill="#178545"/>');
const bands = svg(
  '<path fill="#a42c59" d="M0 0h32v12H0z"/><path fill="#f2c342" d="M32 0h32v12H32z"/>',
  64,
  12,
);
const diamond = svg('<path d="M16 2l14 14-14 14L2 16z"/>');
const background = [221, 228, 235];
function pixel({ width, data }, x, y) {
  const offset = (y * width + x) * 4;
  return Array.from(data.subarray(offset, offset + 3));
}
const common = { width: 100, height: 80, 'background-color': '#dde4eb' };

async function omitPass(page, control, pass) {
  if (process.env.WEBGL2_IMAGE_CONTROL !== control) return;
  await page.evaluate((pass) => {
    const makeCy = window.makeCy;
    window.makeCy = (options) => {
      const cy = makeCy(options);
      if (options.renderer.backend === 'webgl2') {
        cy.ready.then(() => {
          cy.renderer().nodes[pass] = () => {};
        });
      }
      return cy;
    };
  }, pass);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 440 });
  await page.goto(PAGE);
});

test('paints layered and repeating images, shape clips and tinted icons', async ({
  page,
}, testInfo) => {
  await omitPass(page, 'skip-images', 'drawImages');
  const image = await captureFamily(
    page,
    {
      elements: [
        node('layered', 115, 108),
        node('clip', 305, 108),
        node('spill', 488, 108),
        node('icon', 115, 275),
        node('repeat', 305, 275),
      ],
      style: {
        nodes: { ...common, shape: 'rectangle' },
        bypasses: {
          layered: {
            'background-image': [green, bands],
            'background-fit': ['cover', 'contain'],
            'background-image-opacity': [1, 0.7],
          },
          clip: {
            shape: 'ellipse',
            'background-image': green,
            'background-fit': 'cover',
            'border-position': 'inside',
            'border-color': '#20364f',
            'border-width': 6,
          },
          spill: {
            'background-image': green,
            'background-clip': 'none',
            'background-width': 134,
            'background-height': 34,
          },
          icon: {
            'background-image': diamond,
            'background-image-type': 'sdf-icon',
            'background-image-color': '#246592',
            'background-fit': 'contain',
          },
          repeat: {
            'background-image': bands,
            'background-repeat': 'repeat',
            'background-width': 30,
            'background-height': 12,
          },
        },
      },
    },
    testInfo,
  );
  expect(pixel(image, 115, 81)).toEqual([23, 133, 69]);
  expect(pixel(image, 88, 108)[0]).toBeGreaterThan(100);
  expect(pixel(image, 141, 108)[0]).toBeGreaterThan(160);
  expect(pixel(image, 305, 108)).toEqual([23, 133, 69]);
  expect(pixel(image, 305, 70)).toEqual([32, 54, 79]);
  expect(pixel(image, 548, 108)).toEqual([23, 133, 69]);
  expect(pixel(image, 115, 275)).toEqual([36, 101, 146]);
  expect(pixel(image, 85, 245)).toEqual(background);
  expect(pixel(image, 280, 275)).toEqual(pixel(image, 310, 275));
  expect(pixel(image, 280, 275)).not.toEqual(pixel(image, 295, 275));
});

test('draws pie holes, stripes, missing radial heat and signed bars', async ({
  page,
}, testInfo) => {
  await omitPass(page, 'skip-charts', 'drawCharts');
  const image = await captureFamily(
    page,
    {
      elements: [
        node('pie', 110, 120, [0.5, 0.5]),
        node('stripes', 280, 120, [0.5, 0.5]),
        node('heat', 445, 120, [-2, 2, null]),
        node('bars', 110, 285, [-2, 2]),
      ],
      style: {
        nodes: {
          ...common,
          'chart-values': { data: 'values' },
          'chart-colors': ['#246592', '#a42c59'],
        },
        bypasses: {
          pie: { chart: 'pie', 'chart-hole': 0.45 },
          stripes: {
            chart: 'stripes',
            shape: 'rectangle',
            'chart-direction': 'horizontal',
          },
          heat: { chart: 'radial-heat', 'chart-missing-color': '#f2c342' },
          bars: { chart: 'bar', shape: 'rectangle', 'chart-domain': [-2, 2] },
        },
      },
    },
    testInfo,
  );
  expect(pixel(image, 110, 120)).toEqual(background);
  expect(pixel(image, 140, 120)).not.toEqual(background);
  expect(pixel(image, 260, 120)).toEqual([36, 101, 146]);
  expect(pixel(image, 302, 120)).toEqual([164, 44, 89]);
  expect(pixel(image, 418, 97)).toEqual([242, 195, 66]);
  expect(pixel(image, 85, 311)).not.toEqual(background);
  expect(pixel(image, 135, 251)).not.toEqual(background);
  expect(pixel(image, 85, 251)).toEqual(background);
  expect(pixel(image, 135, 311)).toEqual(background);
});

test('retains earlier layers across growth, vector promotion and context restoration', async ({
  page,
}) => {
  const rasters = [
    green,
    ...Array.from({ length: 8 }, (_, i) =>
      svg(`<rect width="32" height="32" fill="rgb(${60 + 16 * i},89,185)"/>`),
    ),
  ];
  const elements = rasters.map((_, i) => node(`n${i}`, 55 + 62 * i, 72));
  const style = {
    nodes: {
      width: 38,
      height: 38,
      'background-image': { data: 'image' },
      'background-fit': 'contain',
    },
  };
  await mountBackend(
    page,
    {
      elements: [{ ...elements[0], data: { id: 'n0', image: rasters[0] } }],
      style,
    },
    'webgl2',
  );
  const pending = () =>
    page.waitForFunction(() => window.cy._store.images.pendingCount() === 0);
  await pending();
  const first = decodePng(await readWebglFrame(page));
  expect(pixel(first, 55, 72)).toEqual([23, 133, 69]);

  await page.evaluate(
    ({ nodes, sources }) => {
      window.cy.add(
        nodes.slice(1).map((element, i) => ({
          ...element,
          data: { ...element.data, image: sources[i + 1] },
        })),
      );
    },
    { nodes: elements, sources: rasters },
  );
  await pending();
  const grown = decodePng(await readWebglFrame(page));
  expect(pixel(grown, 55, 72)).toEqual(pixel(first, 55, 72));
  expect(pixel(grown, 551, 72)).toEqual([172, 89, 185]);

  await page.evaluate(() => {
    const { canvas, gl } = window.cy.renderer();
    const extension = gl.getExtension('WEBGL_lose_context');
    if (extension == null)
      throw new Error('context loss extension unavailable');
    window.imageContextRestored = false;
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        window.imageContextRestored = true;
      },
      { once: true },
    );
    canvas.addEventListener(
      'webglcontextlost',
      () => setTimeout(() => extension.restoreContext(), 30),
      { once: true },
    );
    extension.loseContext();
  });
  await page.waitForFunction(() => window.imageContextRestored);
  const restored = decodePng(await readWebglFrame(page));
  expect(restored.data.equals(grown.data)).toBe(true);

  await page.evaluate(() =>
    window.cy.viewport({ zoom: 6, pan: { x: -180, y: -230 } }),
  );
  await page.waitForFunction(() => {
    const [entry] = window.cy._store.images.readyEntries();
    return entry?.rasterPx >= 512;
  });
  const promoted = decodePng(await readWebglFrame(page));
  expect(pixel(promoted, 150, 202)).toEqual([23, 133, 69]);
});
