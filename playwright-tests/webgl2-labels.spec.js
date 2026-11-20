import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import {
  captureFamily,
  compareBackends,
  mountBackend,
} from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const FONT = "'Open Sans', sans-serif";
const node = (id, x, y, extra = {}) => ({
  data: { id, ...extra },
  position: { x, y },
});

function countPixels(image, [x0, y0, x1, y1], wanted) {
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * image.width + x) * 4;
      if (wanted(image.data[at], image.data[at + 1], image.data[at + 2]))
        count++;
    }
  }
  return count;
}

const decorated = {
  elements: [
    node('wrapped', 158, 98),
    node('outlined', 471, 99),
    node('s', 64, 313),
    node('t', 576, 314),
    { data: { id: 'bend', source: 's', target: 't' } },
  ],
  style: {
    nodes: {
      width: 20,
      height: 20,
      label: '',
      'background-color': '#dce6ed',
      'font-family': FONT,
      'font-size': 28,
      'text-halign': 'center',
      'text-valign': 'center',
    },
    edges: {
      'curve-style': 'unbundled-bezier',
      'control-point-distances': 100,
      width: 4,
      'line-color': '#a9b1b6',
      label: 'curve centre',
      'source-label': 'source',
      'target-label': 'target',
      'font-size': 23,
      color: '#1c6b3d',
      'text-margin-y': -23,
      'text-rotation': 'autorotate',
      'source-text-offset': 52,
      'target-text-offset': 62,
      'source-text-margin-y': -22,
      'target-text-margin-y': -24,
      'source-text-rotation': 'autorotate',
      'target-text-rotation': 'autorotate',
    },
    bypasses: {
      wrapped: {
        label: 'wrapped words over two lines',
        color: '#bd2034',
        'text-wrap': 'wrap',
        'text-max-width': 175,
        'text-background-color': '#f2d46a',
        'text-background-opacity': 1,
        'text-background-padding': 8,
        'text-background-shape': 'round-rectangle',
        'text-border-color': '#1d548e',
        'text-border-opacity': 1,
        'text-border-width': 5,
        'text-border-style': 'double',
      },
      outlined: {
        label: 'outlined words',
        color: '#ffffff',
        'text-outline-color': '#472679',
        'text-outline-width': 3,
        'text-rotation': 0.16,
      },
    },
  },
};

const priority = {
  elements: [
    node('keep', 290, 138, { priority: 9 }),
    node('lower', 306, 139, { priority: 0 }),
    node('threshold', 442, 223, { priority: 8 }),
  ],
  style: {
    core: { 'label-declutter': 'cull' },
    nodes: {
      width: 6,
      height: 6,
      'background-opacity': 0,
      'font-family': FONT,
      'font-size': 24,
      'text-halign': 'center',
      'text-valign': 'center',
      'label-priority': { data: 'priority' },
    },
    bypasses: {
      keep: { label: 'keep', color: '#18753b' },
      lower: { label: 'lower priority', color: '#c32438' },
      threshold: {
        label: 'below minimum',
        color: '#243ab0',
        'min-zoomed-font-size': 28,
      },
    },
  },
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 440 });
  await page.goto(PAGE);
});

test('draws wrapped text, outlined text and all edge label roles', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 641, height: 441 });
  if (process.env.WEBGL2_LABEL_CONTROL === 'skip-outline') {
    await page.evaluate(() => {
      const makeCy = window.makeCy;
      window.makeCy = (options) => {
        const cy = makeCy(options);
        if (options.renderer.backend === 'webgl2') {
          cy.ready.then(() => {
            cy.renderer().labelLayer.glyphs.hasOutline = () => false;
          });
        }
        return cy;
      };
    });
  }
  const image = await captureFamily(page, decorated, testInfo);
  const yellow = (r, g, b) => r > 220 && g > 180 && b < 140;
  const red = (r, g, b) => r > 145 && g < 80 && b < 100;
  const purple = (r, g, b) => r < 120 && g < 70 && b > 90;
  const green = (r, g, b) => r < 72 && g > 70 && g < 150 && b < 100;
  expect(countPixels(image, [44, 27, 280, 160], yellow)).toBeGreaterThan(4000);
  expect(countPixels(image, [44, 48, 280, 98], red)).toBeGreaterThan(100);
  expect(countPixels(image, [44, 98, 280, 158], red)).toBeGreaterThan(100);
  expect(countPixels(image, [350, 56, 608, 140], purple)).toBeGreaterThan(800);
  for (const region of [
    [64, 270, 235, 370],
    [235, 285, 415, 385],
    [415, 270, 590, 370],
  ]) {
    expect(countPixels(image, region, green)).toBeGreaterThan(85);
  }
});

test('shares the node label priority and minimum-size gates', async ({
  page,
}, testInfo) => {
  const image = await captureFamily(page, priority, testInfo);
  const red = (r, g, b) => r > 145 && g < 75 && b < 110;
  const green = (r, g, b) => r < 75 && g > 80 && g < 155 && b < 100;
  const blue = (r, g, b) => r < 80 && g < 110 && b > 140;
  const pixels = [120, 95, 580, 270];
  expect(countPixels(image, pixels, green)).toBeGreaterThan(110);
  expect(countPixels(image, pixels, red)).toBe(0);
  expect(countPixels(image, pixels, blue)).toBe(0);
});

// The coverage enumerator lists these four paintable properties without
// a non-default golden. Render the changed and default versions through
// both backends, then require the property itself to affect the image.
const labelGapScene = {
  elements: [
    node('label', 320, 124),
    node('start', 70, 295),
    node('end', 570, 295),
    { data: { id: 'edge', source: 'start', target: 'end' } },
  ],
  style: {
    nodes: {
      width: 10,
      height: 10,
      'background-opacity': 0,
      'font-family': FONT,
      'font-size': 43,
      'text-halign': 'center',
      'text-valign': 'center',
    },
    edges: {
      width: 4,
      'line-opacity': 0,
      'font-size': 43,
    },
  },
};

for (const [name, id, label, props] of [
  [
    'node text-transform',
    'label',
    { label: 'Distinct Mixed Case Text', color: '#1a5f3b' },
    { 'text-transform': 'uppercase' },
  ],
  [
    'edge text-transform',
    'edge',
    { label: 'Distinct Mixed Case Text', color: '#1a5f3b' },
    { 'text-transform': 'lowercase' },
  ],
  [
    'edge text-justification',
    'edge',
    {
      label: 'A much longer first line\nshort',
      color: '#1a5f3b',
      'text-wrap': 'wrap',
      'text-max-width': 520,
    },
    { 'text-justification': 'right' },
  ],
  [
    'edge min-zoomed-font-size',
    'edge',
    { label: 'Above the default floor', color: '#1a5f3b' },
    { 'min-zoomed-font-size': 55 },
  ],
]) {
  test(`compares the painted golden-coverage gap for ${name}`, async ({
    page,
  }, testInfo) => {
    const capture = (bypass) =>
      captureFamily(
        page,
        {
          ...labelGapScene,
          style: {
            ...labelGapScene.style,
            bypasses: { [id]: bypass },
          },
        },
        testInfo,
      );
    const plain = await capture(label);
    const changed = await capture({ ...label, ...props });
    const control = await compareBackends(
      PNG.sync.write(changed),
      PNG.sync.write(plain),
      testInfo,
      { expectMismatch: true },
    );
    console.log(`[property control] ${name}: ${control.mismatched} px`);
  });
}

test('promotes a newly mounted atlas and rebuilds it after context loss', async ({
  page,
}) => {
  await mountBackend(
    page,
    {
      elements: [node('word', 100, 82)],
      style: {
        nodes: {
          label: 'promoted atlas',
          'font-family': FONT,
          'font-size': 24,
        },
      },
      zoom: 2.5,
    },
    'webgl2',
  );
  await page.waitForFunction(() => window.cy.stats().glyphAtlasTier === 2);
  const before = await page.evaluate(() => window.cy.stats().glyphs);
  expect(before).toBeGreaterThan(10);
  await page.evaluate(() => {
    const renderer = window.cy.renderer();
    const extension = renderer.gl.getExtension('WEBGL_lose_context');
    if (extension == null)
      throw new Error('WebGL2 context loss is unavailable');
    window.labelContextRestored = false;
    renderer.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        window.labelContextRestored = true;
      },
      { once: true },
    );
    renderer.canvas.addEventListener(
      'webglcontextlost',
      () => setTimeout(() => extension.restoreContext(), 30),
      { once: true },
    );
    extension.loseContext();
  });
  await page.waitForFunction(
    () =>
      window.labelContextRestored &&
      window.cy.stats().glyphAtlasTier === 2 &&
      window.cy.stats().glyphs > 10,
  );
  expect(await page.evaluate(() => window.cy.stats().glyphs)).toBe(before);
});
