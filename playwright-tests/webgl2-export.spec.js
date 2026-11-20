import { test, expect } from '@playwright/test';
import {
  compareBackends,
  mountBackend,
  workerWebgl2Reach,
} from './lib/webgl-parity.mjs';
import { decodePng } from './lib/image-diff.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y) => ({ data: { id }, position: { x, y } });
const scene = {
  elements: [
    node('top', 70, 36),
    node('crossing', 125, 66),
    node('bottom', 180, 147),
  ],
  style: {
    nodes: { shape: 'rectangle', width: 42, height: 32, 'border-width': 0 },
    bypasses: {
      top: { 'background-color': '#d82242', opacity: 0.5 },
      crossing: { 'background-color': '#236fa6' },
      bottom: { 'background-color': '#1ca657' },
    },
  },
  annotations: [
    {
      data: { id: 'outside' },
      kind: 'shape',
      position: { x: 420, y: 310 },
      width: 96,
      height: 38,
      text: 'outside',
      style: { backgroundColor: '#e4b430', fontSize: 19 },
    },
  ],
};

const pixel = ({ width, data }, x, y) => {
  const at = (y * width + x) * 4;
  return Array.from(data.subarray(at, at + 4));
};

const png = (page, opts = {}) =>
  page.evaluate((o) => cy.png(o).then(({ output }) => output), opts);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 257, height: 193 });
  await page.goto(PAGE);
});

test('packs top-down straight RGBA across framebuffer tiles and encodes JPEG', async ({
  page,
}, testInfo) => {
  await page.evaluate(() => {
    const original = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_RENDERBUFFER_SIZE
        ? 64
        : original.call(this, name);
    };
    const storage = WebGL2RenderingContext.prototype.renderbufferStorage;
    window.exportTiles = [];
    WebGL2RenderingContext.prototype.renderbufferStorage = function (
      target,
      format,
      width,
      height,
    ) {
      window.exportTiles.push([width, height]);
      return storage.call(this, target, format, width, height);
    };
  });
  await mountBackend(page, scene, 'webgl2');
  const glUri = await png(page);
  const gl = decodePng(glUri);
  expect([gl.width, gl.height]).toEqual([257, 193]);
  const nativeTiles = await page.evaluate(() => window.exportTiles);
  expect(nativeTiles.length).toBeGreaterThan(5);
  expect(nativeTiles.every(([w, h]) => w <= 64 && h <= 64)).toBe(true);
  const top = pixel(gl, 70, 36);
  for (const [i, value] of [215, 34, 66].entries())
    expect(Math.abs(top[i] - value)).toBeLessThanOrEqual(2);
  expect(top[3]).toBe(128);
  expect(pixel(gl, 126, 62)).toEqual([35, 111, 166, 255]);
  expect(pixel(gl, 128, 65)).toEqual([35, 111, 166, 255]);
  expect(pixel(gl, 180, 147)).toEqual([28, 166, 87, 255]);
  expect(pixel(gl, 18, 18)).toEqual([0, 0, 0, 0]);
  const jpeg = await page.evaluate(async () => {
    const blob = (await cy.jpg({ output: 'blob', quality: 0.85 })).output;
    const bitmap = await createImageBitmap(blob);
    const result = [blob.type, bitmap.width, bitmap.height];
    bitmap.close();
    return result;
  });
  expect(jpeg).toEqual(['image/jpeg', 257, 193]);
  const full = decodePng(
    await png(page, { full: true, bg: 'rgba(20,30,40,0.2)' }),
  );
  expect(full.width).toBeGreaterThan(400);
  expect(full.height).toBeGreaterThan(290);

  if (
    await page.evaluate(
      async () => (await navigator.gpu?.requestAdapter()) != null,
    )
  ) {
    await mountBackend(page, scene, 'webgpu');
    const gpu = await png(page);
    const result = await compareBackends(glUri, gpu, testInfo);
    console.log(`[tiled export parity] ${result.mismatched} px`);
  } else
    testInfo.annotations.push({
      type: 'coverage gap',
      description:
        'WebGPU unavailable. WebGL2 tiled export and alpha checks ran.',
    });

  if (process.env.WEBGL2_EXPORT_CONTROL === 'skip-pack') {
    await mountBackend(page, scene, 'webgl2');
    await png(page);
    await page.evaluate(() => {
      const renderer = cy.renderer();
      const { gl, exportTarget } = renderer;
      const draw = gl.drawArrays.bind(gl);
      gl.drawArrays = (mode, first, count) => {
        if (gl.getParameter(gl.CURRENT_PROGRAM) !== exportTarget.program.handle)
          draw(mode, first, count);
      };
    });
    const broken = await png(page);
    await compareBackends(broken, glUri, testInfo);
  }
});

test('uses an actual OffscreenCanvas WebGL2 worker and matches its same-thread output', async ({
  page,
}, testInfo) => {
  const reached = await workerWebgl2Reach(page);
  console.log(
    `[worker WebGL2 reach] ${reached ? 'transferred context created' : 'transferred context unavailable'}`,
  );
  if (!reached) {
    await expect(
      mountBackend(page, { ...scene, renderer: { worker: true } }, 'webgl2'),
    ).rejects.toThrow(
      /Could not get a WebGL2 canvas context|requires Worker and OffscreenCanvas/,
    );
    testInfo.annotations.push({
      type: 'coverage gap',
      description:
        'This worker cannot create a WebGL2 context. The renderer returned a startup error.',
    });
    return;
  }
  await mountBackend(page, scene, 'webgl2');
  const baseline = decodePng(await png(page));
  await page.evaluate(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (type === 'webgl2')
        throw new Error('Unexpected main-thread WebGL2 context');
      return get.call(this, type, ...args);
    };
  });
  await mountBackend(page, { ...scene, renderer: { worker: true } }, 'webgl2');
  const worker = decodePng(await png(page));
  expect(worker.data.equals(baseline.data)).toBe(true);
  expect(
    await page.evaluate(() => ({
      proxy: cy.renderer().gl == null,
      textureLimit: cy._gpuFit.limits.maxTextureTexels > 0,
      frames: cy.stats().frames > 0,
      memory: cy.stats().gpu.liveBytes > 0,
    })),
  ).toEqual({ proxy: true, textureLimit: true, frames: true, memory: true });
  const noMainGPU = await page.evaluate(() => navigator.gpu == null);
  if (noMainGPU) {
    await mountBackend(
      page,
      { ...scene, renderer: { worker: true } },
      'webgl2',
    );
    const backend = await page.evaluate(async () => {
      cy.destroy();
      const automatic = window.makeCy({
        renderer: { worker: true, backend: 'auto' },
      });
      await automatic.ready;
      return automatic.stats().backend;
    });
    expect(backend).toBe('webgl2');
  }
});
