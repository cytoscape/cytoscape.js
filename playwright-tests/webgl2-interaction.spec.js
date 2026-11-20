import { test, expect } from '@playwright/test';
import {
  compareBackends,
  mountBackend,
  readWebglFrame,
} from './lib/webgl-parity.mjs';
import { decodePng } from './lib/image-diff.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y, parent) => ({
  data: { id, ...(parent == null ? {} : { parent }) },
  position: { x, y },
});
const edge = (id, source, target) => ({ data: { id, source, target } });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 440 });
  await page.goto(PAGE);
});

async function canCompare(page, testInfo) {
  const available = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter == null) return false;
    const device = await adapter.requestDevice();
    device.destroy();
    return true;
  });
  if (!available)
    testInfo.annotations.push({
      type: 'coverage gap',
      description: 'No WebGPU adapter. WebGL2 assertions still ran.',
    });
  return available;
}

async function capture(page, backend) {
  if (backend === 'webgl2') await readWebglFrame(page);
  else
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          cy.one('render', () =>
            cy
              .renderer()
              .device.queue.onSubmittedWorkDone()
              .then(resolve, reject),
          );
          cy.renderer().requestRender();
        }),
    );
  return page.locator('#cytoscape').screenshot({ animations: 'disabled' });
}

test('uses nearest edge, arrow, event filtering, the cache and viewport invalidation', async ({
  page,
}, testInfo) => {
  const scene = {
    elements: [
      node('parent', 318, 125),
      node('pc1', 259, 90, 'parent'),
      node('pc2', 397, 160, 'parent'),
      node('a', 55, 125),
      node('b', 550, 125),
      node('c', 55, 135),
      node('d', 550, 135),
      node('f', 900, 800),
      edge('upper', 'a', 'b'),
      edge('lower', 'c', 'd'),
      edge('disabled', 'a', 'b'),
      edge('loop', 'a', 'a'),
    ],
    style: {
      nodes: { width: 16, height: 16 },
      parents: { padding: 18, 'background-color': '#d0e4f0' },
      edges: {
        width: 4,
        'curve-style': 'straight',
        'target-arrow-shape': 'triangle',
        'target-arrow-color': '#112233',
        'arrow-scale': 2,
      },
      bypasses: {
        disabled: { events: 'no', width: 15, 'target-arrow-shape': 'none' },
        lower: { 'target-arrow-shape': 'none' },
        loop: {
          'curve-style': 'bezier',
          width: 5,
          'target-arrow-shape': 'none',
        },
      },
    },
  };
  const supportsGpu = await canCompare(page, testInfo);
  const samples = async (backend) => {
    await mountBackend(page, scene, backend);
    return page.evaluate(async () => {
      const idAt = async (x, y, pad) =>
        cy
          ._decodePick(await cy.renderer().pick(x, y, { edgePadPx: pad }))
          ?.id() ?? null;
      const first = await idAt(300, 128, 9);
      const latency = cy.stats().pickLatencyMs;
      const second = await idAt(303, 133, 9);
      const cached = cy.stats().pickLatencyMs === latency;
      const parent = await idAt(315, 153, 0);
      const tip = await idAt(522, 129, 0);
      const counts = await cy.viewportCounts();
      cy.pan({ x: 0, y: 60 });
      const afterPan = await idAt(303, 193, 9);
      return { first, second, cached, parent, tip, counts, afterPan, latency };
    });
  };
  const gl = await samples('webgl2');
  expect(gl).toMatchObject({
    first: 'upper',
    second: 'lower',
    cached: true,
    parent: 'parent',
    tip: 'upper',
    counts: { nodes: 7, edges: 4 },
    afterPan: 'lower',
  });
  expect(gl.latency).toBeGreaterThan(0);
  if (supportsGpu) {
    const { latency: gpuLatency, ...gpu } = await samples('webgpu');
    const { latency, ...state } = gl;
    expect(state).toEqual(gpu);
    console.log(
      `[pick tile latency] WebGL2 ${latency.toFixed(2)}ms, WebGPU ${gpuLatency.toFixed(2)}ms`,
    );
  }
});

test('keeps overlapping caption and edge hits, joint drag, solo detach and snap in sync', async ({
  page,
}, testInfo) => {
  const supportsGpu = await canCompare(page, testInfo);
  const scene = {
    elements: [
      node('a', 145, 138),
      node('b', 465, 138),
      node('label', 307, 221),
      edge('cross', 'a', 'b'),
    ],
    style: {
      nodes: {
        width: 32,
        height: 32,
        'background-color': '#2977a4',
        'font-family': "'Open Sans', sans-serif",
      },
      edges: { width: 5, 'curve-style': 'straight', 'line-color': '#7357a7' },
      bypasses: {
        label: {
          label: 'graph label',
          'font-size': 22,
          'text-halign': 'center',
          'text-valign': 'center',
          'text-margin-y': -83,
        },
      },
    },
    annotations: [
      {
        data: { id: 'caption' },
        kind: 'text',
        layer: 'foreground',
        position: { x: 307, y: 138 },
        width: 148,
        height: 20,
        text: 'annotation',
        style: { color: '#1b682c', fontSize: 25 },
      },
      {
        data: { id: 'follower' },
        kind: 'shape',
        position: { x: 480, y: 300 },
        width: 76,
        height: 52,
        style: { backgroundColor: '#e56d2d' },
      },
    ],
  };
  async function replay(backend) {
    await mountBackend(page, scene, backend);
    await page.evaluate(() => {
      window.trace = [];
      cy.annotations().on('annotationtap', (ev) =>
        window.trace.push([ev.target.id(), ev.annotationPart]),
      );
      cy.on('tap', (ev) => {
        if (ev.target.isEdge?.()) window.trace.push([ev.target.id(), 'body']);
      });
    });
    await page.mouse.click(307, 138);
    await page.waitForFunction(() => window.trace.length === 1);
    await page.evaluate(() =>
      cy.annotations({ data: { id: 'caption' } }).remove(),
    );
    await page.mouse.down();
    await page.waitForFunction(() => cy._pointer.lastPick?.id() === 'cross');
    await page.mouse.up();
    await page.waitForFunction(() => window.trace.length === 2);
    await page.evaluate(() => {
      cy.annotations({ data: { id: 'follower' } })
        .attachment({
          targetId: 'a',
          targetPoint: 'center',
          ownPoint: 'center',
        })
        .select();
      cy.$id('a').select();
    });
    await page.mouse.move(145, 138);
    await page.mouse.down();
    await page.mouse.move(204, 176, { steps: 5 });
    await page.mouse.up();
    const state = () =>
      page.evaluate(() => {
        const a = cy.annotations({ data: { id: 'follower' } });
        return {
          attach: a.attachment() ?? null,
          position: a.position(),
          node: cy.$id('a').position(),
          selected: a.selected(),
        };
      });
    const joint = await state();
    await page.evaluate(() => cy.$id('a').unselect());
    await page.mouse.move(204, 176);
    await page.mouse.down();
    await page.mouse.move(230, 201);
    const detached = await state();
    await page.mouse.move(462, 137, { steps: 5 });
    await page.mouse.up();
    const snapped = await state();
    return {
      joint,
      detached,
      snapped,
      trace: await page.evaluate(() => window.trace),
      png: await capture(page, backend),
    };
  }
  const { png, ...gl } = await replay('webgl2');
  expect(gl.trace).toEqual([
    ['caption', 'label'],
    ['cross', 'body'],
  ]);
  expect(gl.joint).toMatchObject({
    attach: { targetId: 'a' },
    position: { x: 204, y: 176 },
    node: { x: 204, y: 176 },
    selected: true,
  });
  expect(gl.detached.attach).toBeNull();
  expect(gl.snapped).toMatchObject({
    attach: { targetId: 'b' },
    position: { x: 465, y: 138 },
    selected: true,
  });
  if (supportsGpu) {
    const { png: expected, ...gpu } = await replay('webgpu');
    expect(gl).toEqual(gpu);
    const result = await compareBackends(png, expected, testInfo);
    console.log(`[gesture parity] ${result.mismatched} px`);
  }
});

test('draws a scaled emphasized scene and restores native framebuffer state', async ({
  page,
}, testInfo) => {
  const supportsGpu = await canCompare(page, testInfo);
  if (process.env.WEBGL2_INTERACTION_CONTROL === 'skip-veil') {
    await page.evaluate(() => {
      const makeCy = window.makeCy;
      window.makeCy = (options) => {
        const cy = makeCy(options);
        if (options.renderer.backend === 'webgl2') {
          cy.ready.then(() => {
            cy.renderer().veil = { draw: () => {}, destroy: () => {} };
          });
        }
        return cy;
      };
    });
  }
  const scene = {
    elements: [node('dim', 160, 135), node('raise', 236, 175)],
    style: {
      core: { 'dim-opacity': 0.42 },
      nodes: {
        shape: 'ellipse',
        width: 132,
        height: 114,
        'background-color': '#1d6ba0',
      },
      bypasses: { raise: { 'background-color': '#d76d26' } },
    },
    renderer: { renderScaleMin: 0.5, renderScaleMax: 0.5 },
  };
  await mountBackend(page, scene, 'webgl2');
  await page.evaluate(() => cy.emphasize(cy.$id('raise')));
  const gl = decodePng(await readWebglFrame(page));
  const pixel = (x, y) =>
    Array.from(
      gl.data.subarray((y * gl.width + x) * 4, (y * gl.width + x) * 4 + 3),
    );
  const scale = await page.evaluate(() => cy.stats().renderScale);
  if (supportsGpu) {
    const actual = await capture(page, 'webgl2');
    await mountBackend(page, scene, 'webgpu');
    await page.evaluate(() => cy.emphasize(cy.$id('raise')));
    const expected = await capture(page, 'webgpu');
    const result = await compareBackends(actual, expected, testInfo);
    console.log(`[emphasis and upscale parity] ${result.mismatched} px`);
  }
  expect(pixel(140, 130)).toEqual([160, 193, 215]);
  expect(pixel(224, 170)).toEqual([215, 109, 38]);
  expect(scale).toBe(0.5);
});
