import { test, expect } from '@playwright/test';
import { rolldown } from 'rolldown';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
let mirrorProbe;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 });
  await page.goto(PAGE);
});

test('reports browser and graphics context actually reached', async ({
  page,
  browser,
}, testInfo) => {
  const contexts = await page.evaluate(async () => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    const glInfo =
      gl == null
        ? null
        : {
            version: gl.getParameter(gl.VERSION),
            renderer: gl.getParameter(
              debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
            ),
            maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
            canLoseContext: gl.getExtension('WEBGL_lose_context') != null,
          };
    const gpu = navigator.gpu;
    let gpuInfo = { api: gpu != null, adapter: null, device: false };
    try {
      const adapter = await gpu?.requestAdapter();
      if (adapter != null) {
        gpuInfo.adapter = {
          vendor: adapter.info?.vendor,
          architecture: adapter.info?.architecture,
          description: adapter.info?.description,
          fallback: adapter.info?.isFallbackAdapter,
        };
        const device = await adapter.requestDevice();
        gpuInfo.device = true;
        device.destroy();
      }
    } catch (error) {
      gpuInfo.error = String(error);
    }
    return { webgl2: glInfo, webgpu: gpuInfo };
  });
  const reach = {
    browser: browser.browserType().name(),
    version: browser.version(),
    ...contexts,
  };
  await testInfo.attach('graphics-reach', {
    body: JSON.stringify(reach, null, 2),
    contentType: 'application/json',
  });
  console.log(JSON.stringify(reach));
  expect(contexts.webgl2, 'required WebGL2 context unavailable').not.toBeNull();
  if (
    process.env.WEBGL2_SCENES &&
    testInfo.project.name === 'webgl2-chromium'
  ) {
    expect(
      contexts.webgpu.device,
      'required WebGPU comparison device unavailable',
    ).toBe(true);
  }
});

for (const [mode, expectedBackend, expectedRequests, error] of [
  ['missing', 'webgl2', 0],
  ['null', 'webgl2', 0],
  ['fallback', 'webgl2', 0],
  ['device-failure', 'webgl2', 1],
  ['explicit-webgpu-failure', null, 1, 'mock device rejected'],
  ['explicit-webgpu-missing', null, 0, 'WebGPU is required'],
  ['explicit-webgl2', 'webgl2', 0],
  ['explicit-webgl2-failure', null, 0, 'Could not get a WebGL2 canvas context'],
  ['both-fail', null, 0, 'Neither WebGPU nor WebGL2'],
]) {
  test(`backend selection when ${mode}`, async ({ page }) => {
    const result = await page.evaluate(async (mode) => {
      let adapterRequests = 0;
      let deviceRequests = 0;
      const mock = {
        async requestAdapter() {
          adapterRequests++;
          if (mode === 'null' || mode === 'both-fail') return null;
          return {
            info: { isFallbackAdapter: mode === 'fallback' },
            features: new Set(),
            limits: {},
            async requestDevice() {
              deviceRequests++;
              throw new Error('mock device rejected');
            },
          };
        },
      };
      Object.defineProperty(navigator, 'gpu', {
        value: mode.endsWith('missing') ? undefined : mock,
      });
      const realGetContext = HTMLCanvasElement.prototype.getContext;
      if (mode === 'both-fail' || mode.endsWith('webgl2-failure')) {
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type === 'webgl2'
            ? null
            : realGetContext.call(this, type, ...args);
        };
      }
      const requested = mode.startsWith('explicit-webgpu')
        ? 'webgpu'
        : mode.startsWith('explicit-webgl2')
          ? 'webgl2'
          : 'auto';
      const cy = window.makeCy({ renderer: { backend: requested } });
      let backend = null;
      let message = null;
      try {
        await cy.ready;
        backend = cy.stats().backend;
      } catch (error) {
        message = error.message;
      } finally {
        cy.destroy();
      }
      return { backend, message, adapterRequests, deviceRequests };
    }, mode);
    expect(result.backend).toBe(expectedBackend);
    expect(result.deviceRequests).toBe(expectedRequests);
    if (mode.startsWith('explicit-webgl2'))
      expect(result.adapterRequests).toBe(0);
    if (error == null) expect(result.message).toBeNull();
    else expect(result.message).toContain(error);
  });
}

test('automatic selection follows the real adapter, including successful WebGPU', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    let available = false;
    if (adapter != null && !adapter.info?.isFallbackAdapter) {
      try {
        const device = await adapter.requestDevice();
        available = true;
        device.destroy();
      } catch {
        // Auto cannot use an adapter that refuses a device.
      }
    }
    const cy = window.makeCy({ renderer: { backend: 'auto' } });
    await cy.ready;
    const backend = cy.stats().backend;
    cy.destroy();
    return { available, backend };
  });
  expect(result.backend).toBe(result.available ? 'webgpu' : 'webgl2');
});

test('a late adapter result cannot reattach an unmounted instance', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    let resolve;
    const adapter = new Promise((done) => {
      resolve = done;
    });
    Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: () => adapter },
    });
    const cy = window.makeCy({ renderer: { backend: 'auto' } });
    const first = cy.ready;
    const container = cy.container();
    cy.unmount().mount(container);
    const second = cy.ready;
    resolve(null);
    await Promise.all([first, second]);
    const count = container.querySelectorAll('canvas').length;
    cy.destroy();
    return { count, detached: container.childElementCount === 0 };
  });
  expect(result).toEqual({ count: 1, detached: true });
});

test('WebGL2 resizes, rebuilds from mutations received during loss and draws again', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    Object.defineProperty(navigator, 'gpu', { value: undefined });
    const cy = window.makeCy({
      renderer: { backend: 'auto', pixelRatio: 2 },
      elements: [{ data: { id: 'a' }, position: { x: 7, y: 9 } }],
    });
    await cy.ready;
    const renderer = cy.renderer();
    const { canvas, gl } = renderer;
    await new Promise((resolve) => cy.one('render', resolve));
    const firstMirror = renderer.mirror;
    const firstFrames = cy.stats().frames;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose == null)
      throw new Error('WEBGL_lose_context is required for recovery coverage');
    const events = [];
    cy.on('devicelost devicerestored', (event) => events.push(event.type));
    const lost = new Promise((resolve) => cy.one('devicelost', resolve));
    lose.loseContext();
    await lost;
    const readyDuringLoss = cy.isReady();
    cy.$id('a').position({ x: 41, y: 51 });
    cy.add({ data: { id: 'b' } });
    cy.container().style.width = '160px';
    cy.container().style.height = '90px';
    cy.resize();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const framesDuringLoss = cy.stats().frames;
    const restored = cy.ready;
    lose.restoreContext();
    await restored;
    const result = {
      events,
      readyDuringLoss,
      ready: cy.isReady(),
      firstFrames,
      framesDuringLoss,
      frames: cy.stats().frames,
      backend: cy.stats().backend,
      mirrorReplaced:
        renderer.mirror != null && renderer.mirror !== firstMirror,
      size: [
        canvas.width,
        canvas.height,
        gl.drawingBufferWidth,
        gl.drawingBufferHeight,
      ],
      nodes: cy.stats().nodes,
      position: cy.$id('a').position(),
    };
    cy.destroy();
    return result;
  });
  expect(result.events).toEqual(['devicelost', 'devicerestored']);
  expect(result.readyDuringLoss).toBe(false);
  expect(result.ready).toBe(true);
  expect(result.framesDuringLoss).toBe(result.firstFrames);
  expect(result.frames).toBeGreaterThan(result.framesDuringLoss);
  expect(result.backend).toBe('webgl2');
  expect(result.mirrorReplaced).toBe(true);
  expect(result.size).toEqual([320, 180, 320, 180]);
  expect(result.nodes).toBe(2);
  expect(result.position).toEqual({ x: 41, y: 51 });
});

test('syncs columns and packed records bit for bit through spans, growth and compaction', async ({
  page,
}) => {
  if (mirrorProbe == null) {
    const bundle = await rolldown({
      input: 'playwright-tests/lib/webgl-mirror-probe.mts',
      transform: { define: { 'import.meta': '{}' } },
    });
    const { output } = await bundle.generate({
      format: 'iife',
      name: 'mirrorProbe',
    });
    mirrorProbe = output[0].code;
    await bundle.close();
  }
  await page.addScriptTag({ content: mirrorProbe });
  const result = await page.evaluate((control) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl == null) throw new Error('WebGL2 required for texture readback');
    return window.mirrorProbe.verifyMirror(gl, control);
  }, process.env.WEBGL2_CONTROL === 'skip-span');
  expect(result).toEqual({ checked: 168, recordStreams: 3 });
});

test('fences cap outstanding frames and release a coalesced redraw', async ({
  page,
}) => {
  const frames = await page.evaluate(async () => {
    const cy = window.makeCy({ renderer: { backend: 'webgl2' } });
    await cy.ready;
    const rd = cy.renderer();
    const gl = rd.gl;
    const real = gl.clientWaitSync.bind(gl);
    let held = true;
    gl.clientWaitSync = (...args) =>
      held ? gl.TIMEOUT_EXPIRED : real(...args);
    for (let i = 0; i < 2; i++) {
      await new Promise((resolve) => {
        cy.one('render', resolve);
        rd.requestRender();
      });
    }
    rd.requestRender();
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    const blocked = cy.stats().frames;
    const render = new Promise((resolve) => cy.one('render', resolve));
    held = false;
    await render;
    const released = cy.stats().frames;
    cy.destroy();
    return { blocked, released };
  });
  expect(frames).toEqual({ blocked: 2, released: 3 });
});
