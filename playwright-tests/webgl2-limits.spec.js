import { test, expect } from '@playwright/test';
import { mountBackend, readWebglFrame } from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (i) => ({
  data: { id: 'n' + i },
  position: { x: 25 + (i % 10) * 21, y: 25 + Math.floor(i / 10) * 27 },
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 });
  await page.goto(PAGE);
});

test('preflights texture-limited growth and degrades optional gradient and chart records', async ({
  page,
}) => {
  await page.evaluate(() => {
    const real = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 8 : real.call(this, name);
    };
  });
  await mountBackend(
    page,
    { elements: Array.from({ length: 39 }, (_, i) => node(i)) },
    'webgl2',
  );
  const tooMany = Array.from({ length: 30 }, (_, i) => node(100 + i));
  const before = await page.evaluate((extra) => {
    const result = {
      nodes: cy.nodes().length,
      texels: cy._gpuFit.limits.maxTextureTexels,
      error: null,
    };
    window.errors = [];
    cy.on('gpuerror', (_, info) => window.errors.push(info));
    try {
      cy.add(extra);
    } catch (error) {
      result.error = {
        unfit: error instanceof cytoscape.GpuUnfitError,
        text: String(error),
      };
    }
    return result;
  }, tooMany);
  expect(before).toMatchObject({
    nodes: 39,
    texels: 64,
    error: { unfit: true, text: expect.stringContaining('64-texel limit') },
  });
  expect(await page.evaluate(() => cy.nodes().length)).toBe(39);
  await page.evaluate(() => {
    cy.$id('n0').style({
      'background-fill': 'linear-gradient',
      'background-gradient-stop-colors': ['#654321', '#abcdef'],
    });
  });
  await readWebglFrame(page);
  await page.evaluate(() => {
    const parts = Array.from({ length: 80 }, () => 1 / 80);
    cy.$id('n1').style({ chart: 'pie', 'chart-values': parts });
  });
  await readWebglFrame(page);
  const after = await page.evaluate(() => ({
    events: window.errors,
    frames: cy.stats().frames,
    failures: cy.stats().gpu.allocationFailures,
  }));
  expect(
    after.events.map((info) => [info.kind, info.label, info.degraded]),
  ).toEqual([
    ['unfit', 'cy-gpu:node.gradient', 'gradients'],
    ['unfit', 'cy-gpu:chart-blob', 'charts'],
  ]);
  expect(after.failures).toBe(0);
  expect(after.frames).toBeGreaterThan(1);
});

test('reports a native glyph allocation refusal once and keeps node frames drawing', async ({
  page,
}) => {
  await mountBackend(
    page,
    {
      elements: [node(0)],
      style: {
        nodes: { width: 32, height: 32, 'background-color': '#2e7ab0' },
      },
    },
    'webgl2',
  );
  await readWebglFrame(page);
  const first = await page.evaluate(() => {
    const renderer = cy.renderer();
    const { gl } = renderer;
    const storage = gl.texStorage2D.bind(gl);
    window.errors = [];
    cy.on('gpuerror', (_, info) => window.errors.push(info));
    gl.texStorage2D = (target, levels, format, width, height) =>
      storage(
        target,
        levels,
        format,
        format === gl.RGBA32UI ? 0 : width,
        height,
      );
    cy.$id('n0').style({ label: 'mandatory texture allocation' });
    return cy.stats().frames;
  });
  await readWebglFrame(page);
  await readWebglFrame(page);
  const out = await page.evaluate(() => {
    const { gpu, frames } = cy.stats();
    return {
      gpu,
      frames,
      errors: window.errors,
      degraded: Array.from(cy.renderer().degraded),
    };
  });
  expect(out.degraded).toEqual(['labels']);
  expect(out.errors).toMatchObject([
    { kind: 'validation', label: 'cy-gpu:glyphs', degraded: 'labels' },
  ]);
  expect(out.gpu.allocationFailures).toBe(1);
  expect(out.gpu.byLabel['cy-gpu:node.position'].bytes).toBeGreaterThan(0);
  expect(out.frames).toBeGreaterThan(first);
});
