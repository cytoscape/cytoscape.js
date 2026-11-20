import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { decodePng } from './lib/image-diff.mjs';

const pageUrl = 'http://127.0.0.1:3333/playwright-page/svg-parity.html';
const node = (id, x, y, label = '') => ({
  data: { id, label },
  position: { x, y },
});
const edge = (id, source, target) => ({ data: { id, source, target } });
const control = process.env.SVG_PARITY_CONTROL;
const artifactDirectory = process.env.SVG_PARITY_ARTIFACTS_DIR;
const browserMode = process.env.SVG_PARITY_BACKEND ?? 'webgpu';

async function compare(page, info, name, scene, threshold) {
  const pngUri = await page.evaluate(
    async ({ scene, mode }) => {
      const container = document.querySelector('#live');
      window.cy = cytoscape({
        ...scene,
        container,
        renderer: { backend: mode },
      });
      await window.cy.ready;
      const { output } = await window.cy.png({ bg: 'white' });
      document.querySelector('#svg').innerHTML = (
        await window.cy.svg({ bg: 'white' })
      ).output;
      const svg = document.querySelector('svg');
      const fonts = new Set(
        [...svg.querySelectorAll('text')].map((label) =>
          label.getAttribute('font-family'),
        ),
      );
      await Promise.all(
        [...fonts].map((font) => document.fonts.load(`normal 16px ${font}`)),
      );
      await document.fonts.ready;
      return output;
    },
    { scene, mode: browserMode },
  );

  if (control != null) {
    await page.evaluate((breakFeature) => {
      const figure = document.querySelector('#svg');
      if (breakFeature === 'line')
        figure.querySelector('[data-label] text:last-child')?.remove();
      if (breakFeature === 'arrow') {
        const head = figure.querySelector('[data-arrow="target"]');
        if (head != null)
          head.setAttribute(
            'transform',
            'translate(20 22) ' + head.getAttribute('transform'),
          );
      }
      if (breakFeature === 'dash')
        figure
          .querySelector('[stroke-dasharray]')
          ?.removeAttribute('stroke-dasharray');
      if (breakFeature === 'transform') {
        const svg = figure.querySelector('svg');
        svg.setAttribute('viewBox', '8 11 420 250');
      }
    }, control);
  }

  const actualImage = await page.locator('#svg svg').screenshot();
  const actual = PNG.sync.read(actualImage);
  const raster = Buffer.from(pngUri.split(',')[1], 'base64');
  const expected = decodePng(pngUri);
  const diff = new PNG({ width: actual.width, height: actual.height });
  const mismatched = pixelmatch(
    expected.data,
    actual.data,
    diff.data,
    actual.width,
    actual.height,
    { threshold: 0.12, includeAA: false },
  );
  await info.attach('raster export', {
    body: raster,
    contentType: 'image/png',
  });
  await info.attach('SVG rendered inline', {
    body: actualImage,
    contentType: 'image/png',
  });
  await info.attach('pixel difference', {
    body: PNG.sync.write(diff),
    contentType: 'image/png',
  });
  console.log(
    `[SVG parity] ${browserMode} ${name}${control == null ? '' : ` (${control} control)`}: ${mismatched} / ${actual.width * actual.height} pixels, bound ${threshold}`,
  );
  if (artifactDirectory != null) {
    const directory = join(
      artifactDirectory,
      browserMode,
      control ?? 'comparison',
      name,
    );
    await mkdir(directory, { recursive: true });
    const markup = await page
      .locator('#svg svg')
      .evaluate((svg) => new XMLSerializer().serializeToString(svg));
    await Promise.all([
      writeFile(join(directory, 'export.svg'), markup),
      writeFile(join(directory, 'svg-rendered.png'), actualImage),
      writeFile(join(directory, 'renderer.png'), raster),
      writeFile(join(directory, 'difference.png'), PNG.sync.write(diff)),
    ]);
  }
  expect(
    mismatched,
    'different pixels at matched viewport',
  ).toBeLessThanOrEqual(threshold);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 270 });
  await page.goto(pageUrl);
  if (browserMode === 'webgpu') {
    test.skip(
      !(await page.evaluate(
        async () => (await navigator.gpu?.requestAdapter()) != null,
      )),
      'WebGPU adapter unavailable',
    );
  }
});

test('straight and curved arrows and dashed stroke match the rendered scene', async ({
  page,
}, info) => {
  await compare(
    page,
    info,
    'arrows-and-dashes',
    {
      elements: [
        node('a', 52, 57),
        node('b', 360, 68),
        node('c', 325, 203),
        node('d', 70, 180),
        edge('straight', 'a', 'b'),
        edge('curve', 'd', 'c'),
      ],
      style: {
        nodes: {
          shape: 'rectangle',
          width: 28,
          height: 25,
          'background-color': '#2b627e',
        },
        edges: {
          width: 5,
          'target-arrow-shape': 'triangle',
          'arrow-scale': 1.5,
          'line-color': '#292929',
          'target-arrow-color': '#292929',
          'line-style': 'dashed',
          'line-dash-pattern': [12, 6],
        },
        bypasses: {
          curve: {
            'curve-style': 'unbundled-bezier',
            'control-point-distances': [42],
            'control-point-weights': [0.5],
          },
        },
      },
    },
    250,
  );
});

// Match the PNG glyph atlas's grayscale antialiasing. Chromium can otherwise
// paint colored subpixel fringes around the inline SVG text on Linux.
const grayscaleTextTest = test.extend({
  launchOptions: async ({ launchOptions }, use) => {
    await use({
      ...launchOptions,
      args: [...(launchOptions.args ?? []), '--disable-lcd-text'],
    });
  },
});

grayscaleTextTest(
  'bundled sans labels remain editable with pinned scientific text and fallback',
  async ({ page }, info) => {
    await compare(
      page,
      info,
      'scientific-labels',
      {
        elements: [
          node('a', 108, 100, 'TNF-α\nMüller'),
          node('b', 310, 100, 'β₂\nIII WWW'),
        ],
        style: {
          nodes: {
            label: 'data(label)',
            width: 38,
            height: 30,
            'font-size': 25,
            'text-wrap': 'wrap',
            'text-valign': 'bottom',
            'text-margin-y': 8,
            'line-height': 1.15,
            'text-max-width': 170,
          },
        },
      },
      300,
    );
    const labels = page.locator('#svg [data-label] text');
    await expect(labels).toHaveText(['TNF-α', 'Müller', 'β₂', 'III WWW']);
    const mounted = await page.evaluate(async () => {
      const svg = await window.cy.svg({
        advanceOf: () => {
          throw Error('headless advance used in browser');
        },
      });
      const headless = cytoscape({
        elements: [{ data: { id: 'test' }, position: { x: 120, y: 100 } }],
        style: {
          nodes: { label: 'AAA A', 'text-wrap': 'wrap', 'text-max-width': 40 },
        },
      });
      const own = await headless.svg({ advanceOf: () => 20 });
      headless.destroy();
      return {
        warnings: svg.warnings,
        headlessLines: own.output.match(/<text /g).length,
        laid: window.cy._store
          .labelDimsAt(0)
          .layout.lines.map(({ text }) => text),
      };
    });
    expect(mounted.warnings).toEqual([]);
    expect(mounted.headlessLines).toBeGreaterThan(1);
    expect(mounted.laid).toEqual(['TNF-α', 'Müller']);
  },
);

test('loads the bundled monospace face when first selected', async ({
  page,
}) => {
  const result = await page.evaluate(async (backend) => {
    const core = cytoscape({
      container: document.querySelector('#live'),
      renderer: { backend },
      elements: [{ data: { id: 'sample' }, position: { x: 120, y: 100 } }],
    });
    const monoFaces = () =>
      Array.from(document.fonts).filter(
        (face) => face.family.replace(/["']/g, '') === 'cy-monospace',
      );
    await core.ready;
    const before = monoFaces().length;
    core.style({
      nodes: { label: 'TNF-α Müller β₂', 'font-family': 'cy-monospace' },
    });
    const svg = await core.svg();
    const after = monoFaces().map((face) => face.status);
    core.destroy();
    return { before, after, output: svg.output, warnings: svg.warnings };
  }, browserMode);
  expect(result.before).toBe(0);
  expect(result.after).toEqual(['loaded']);
  expect(result.output).toContain('@font-face{font-family:cy-monospace');
  expect(result.output).toContain('>TNF-α Müller β₂</text>');
  expect(result.warnings).toEqual([]);
});
