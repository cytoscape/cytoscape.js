import { PNG } from 'pngjs';
import { expect } from '@playwright/test';
import { decodePng, diffPngs } from './image-diff.mjs';

/**
 * One bound for all backend comparisons. pixelmatch discounts identified
 * antialias pixels; no scene masks or feature-specific bounds are applied.
 */
export const WEBGL_PARITY = Object.freeze({
  threshold: 0.05,
  maxDiffRatio: 0.001,
});

/** Probe GL on a transferred canvas inside a real worker. */
export async function workerWebgl2Reach(page) {
  return page.evaluate(async () => {
    if (
      typeof Worker === 'undefined' ||
      !HTMLCanvasElement.prototype.transferControlToOffscreen
    )
      return false;
    const source = URL.createObjectURL(
      new Blob(
        [
          `onmessage = ({data}) => {
      const gl = data.getContext('webgl2');
      postMessage(gl != null && String(gl.getParameter(gl.VERSION)).includes('WebGL 2'));
    }`,
        ],
        { type: 'text/javascript' },
      ),
    );
    const worker = new Worker(source);
    const canvas = document
      .createElement('canvas')
      .transferControlToOffscreen();
    try {
      return await new Promise((resolve) => {
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = () => resolve(false);
        worker.postMessage(canvas, [canvas]);
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(source);
    }
  });
}

/** Compare encoded captures and attach both inputs plus the counted diff. */
export async function compareBackends(
  webgl2Png,
  webgpuPng,
  testInfo,
  { exact = false, expectMismatch = false } = {},
) {
  const actual = decodePng(webgl2Png);
  const expected = decodePng(webgpuPng);
  const matchingSize =
    actual.width === expected.width && actual.height === expected.height;
  if (!matchingSize) {
    await attachCaptures();
    throw new Error(
      `Backend dimensions differ: ${actual.width}×${actual.height} vs ${expected.width}×${expected.height}`,
    );
  }
  const { mismatched, ratio, diff } = diffPngs(actual, expected, {
    threshold: exact ? 0 : WEBGL_PARITY.threshold,
  });
  const rawExact = actual.data.equals(expected.data);
  const within = exact ? rawExact : ratio <= WEBGL_PARITY.maxDiffRatio;
  if (within === expectMismatch) {
    await attachCaptures();
    await testInfo.attach('backend-diff', {
      body: PNG.sync.write(diff),
      contentType: 'image/png',
    });
    throw new Error(
      `${mismatched} px (${(ratio * 100).toFixed(4)}%), raw exact ${rawExact}; ` +
        (exact
          ? 'expected byte identity'
          : `bound ${(WEBGL_PARITY.maxDiffRatio * 100).toFixed(3)}%`) +
        (expectMismatch ? ', expected the control to exceed the bound' : ''),
    );
  }
  return { mismatched, ratio, rawExact };

  async function attachCaptures() {
    for (const [name, image] of [
      ['webgl2', actual],
      ['webgpu', expected],
    ]) {
      await testInfo.attach(name, {
        body: PNG.sync.write(image),
        contentType: 'image/png',
      });
    }
  }
}

async function settleFrame(page, instance) {
  await page.evaluate(async (instance) => {
    const cy = window[instance];
    const renderer = cy.renderer();
    await new Promise((resolve, reject) => {
      cy.one('render', () => {
        // Ensure the raster is ready before asking the compositor for pixels.
        // The application frame path itself remains asynchronous.
        if (renderer.gl != null) {
          renderer.gl.finish();
          resolve();
        } else {
          renderer.device.queue.onSubmittedWorkDone().then(resolve, reject);
        }
      });
      renderer.requestRender();
    });
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  }, instance);
}

/** Mount the graph fixture on the requested backend and verify its identity. */
export async function mountBackend(page, options, backend) {
  await page.evaluate(
    async ({ options, backend }) => {
      await document.fonts.load('12px "Open Sans"');
      await document.fonts.ready;
      window.cy?.destroy();
      const cy = window.makeCy({
        ...options,
        renderer: {
          pixelRatio: 1,
          renderScaleMin: 1,
          renderScaleMax: 1,
          ...options.renderer,
          backend,
        },
      });
      await cy.ready;
      if (cy.stats().backend !== backend)
        throw new Error(`Expected ${backend}`);
    },
    { options, backend },
  );
}

/** Draw the same graph fixture on a requested backend and capture its container. */
export async function captureBackend(page, options, backend) {
  await mountBackend(page, options, backend);
  await waitForImages(page);
  await settleFrame(page, 'cy');
  return await page
    .locator('#cytoscape')
    .screenshot({ animations: 'disabled', scale: 'css' });
}

async function waitForImages(page) {
  await waitForSceneImages(page, 'cy');
}

async function waitForSceneImages(page, instance) {
  await page.waitForFunction((instance) => {
    const cy = window[instance];
    const images = cy._store.images;
    const renderer = cy.renderer();
    return (
      images.liveCount() === 0 ||
      (images.pendingCount() === 0 &&
        !images.busy() &&
        renderer.imagePromoteTimer == null &&
        renderer.rasterPromotionTimer == null)
    );
  }, instance);
}

// Add a scene when the families it exercises have been ported and its
// corresponding broken-port control exceeds the shared bound.
const readyScenes = new Set([
  'emphasis-tiers',
  'feature-emphasis-declutter',
  'feature-emphasis-declutter-dimOpacity-0',
  'feature-emphasis-declutter-dimOpacity-1',
  'feature-emphasis-declutter-labelDeclutter-none',
  'feature-annotations-arrows',
  'feature-annotations-background',
  'feature-annotations-foreground',
  'feature-annotations-images',
  'feature-annotations-text',
  'charts-heat-bars',
  'charts-pie-stripes',
  'feature-charts-bars',
  'feature-charts-heat',
  'feature-charts-palette',
  'feature-compounds-miniature',
  'feature-images-layers',
  'images-basic',
  'images-cover-clip',
  'images-multi',
  'images-sdf-icons',
  'parity-charts-pie',
  'parity-charts-stripes',
  'parity-images',
  'parity-images-multi',
  'arrow-gap',
  'arrow-scalars',
  'arrow-shapes',
  'bezier-bundles',
  'border-styles',
  'bundles-wide',
  'compound-loops',
  'compounds',
  'core-active-bg',
  'core-selection-box',
  'curved-arrows',
  'curved-edge-labels',
  'edge-label-autorotate',
  'edge-labels',
  'edge-layers',
  'end-labels',
  'far-zoom-lod',
  'feature-arrows-scalars',
  'feature-arrows-shapes',
  'feature-compounds-hulls',
  'feature-compounds-hulls-exclude',
  'feature-compounds-minimums',
  'feature-compounds-padding-sides',
  'feature-compounds-padding-width',
  'feature-compounds-padding-width-paddingRelativeTo-average',
  'feature-compounds-padding-width-paddingRelativeTo-height',
  'feature-compounds-padding-width-paddingRelativeTo-max',
  'feature-compounds-padding-width-paddingRelativeTo-min',
  'feature-edges-endpoints',
  'feature-edges-loops',
  'feature-edges-radius-arc',
  'feature-edges-radius-influence',
  'feature-edges-routes',
  'feature-edges-taxi',
  'feature-labels-edges',
  'feature-labels-font-keywords',
  'feature-labels-font-keywords-fontStyle-italic',
  'feature-labels-font-keywords-fontStyle-oblique',
  'feature-labels-font-keywords-fontWeight-100',
  'feature-labels-font-keywords-fontWeight-200',
  'feature-labels-font-keywords-fontWeight-300',
  'feature-labels-font-keywords-fontWeight-500',
  'feature-labels-font-keywords-fontWeight-600',
  'feature-labels-font-keywords-fontWeight-700',
  'feature-labels-font-keywords-fontWeight-800',
  'feature-labels-font-keywords-fontWeight-900',
  'feature-labels-font-keywords-fontWeight-bold',
  'feature-labels-font-keywords-fontWeight-bolder',
  'feature-labels-font-keywords-fontWeight-lighter',
  'feature-labels-font-keywords-fontWeight-normal',
  'feature-labels-nodes',
  'feature-mappers-scales',
  'feature-paint-borders',
  'feature-paint-edges',
  'feature-paint-fills',
  'feature-paint-ghosts',
  'feature-paint-layers',
  'feature-paint-nodes',
  'feature-paint-outlines',
  'feature-shapes-underlays',
  'ghost',
  'gradients',
  'haystack',
  'label-align',
  'label-border-styles',
  'label-boxes',
  'label-outline-closeup',
  'label-outline-words',
  'label-visuals',
  'labels-bold-italic',
  'labels-open-sans',
  'labels-wrap',
  'labels-wrap-edge',
  'labels-zoom-closeup',
  'line-styles',
  'manual-endpoints',
  'mapped-colors',
  'mid-arrows',
  'node-layers',
  'nodes-edges-arrows',
  'parity-arrow-alpha',
  'parity-arrow-gap',
  'parity-arrow-hollow',
  'parity-arrow-size',
  'parity-barrel',
  'parity-basic',
  'parity-border-dashed',
  'parity-border-dotted-double',
  'parity-border-ellipse',
  'parity-border-geom',
  'parity-border-poly',
  'parity-bundle-wide',
  'parity-casing',
  'parity-closeup-bends',
  'parity-closeup-bundle-wide',
  'parity-closeup-curves',
  'parity-closeup-edges',
  'parity-closeup-gap',
  'parity-closeup-heads',
  'parity-closeup-hollow',
  'parity-closeup-labels',
  'parity-closeup-layer-arrows',
  'parity-closeup-layer-caps',
  'parity-closeup-layer-hairpins',
  'parity-closeup-layer-joins',
  'parity-closeup-layer-underarrows',
  'parity-closeup-layers',
  'parity-closeup-midarrow',
  'parity-closeup-text-border-style',
  'parity-compound-arrows',
  'parity-compound-loops',
  'parity-compounds',
  'parity-curves',
  'parity-dash-props',
  'parity-edge-layers',
  'parity-endpoints',
  'parity-ghost',
  'parity-gradients',
  'parity-haystack0',
  'parity-node-layers',
  'parity-opacity-split',
  'parity-outline',
  'parity-outline-style',
  'parity-outlined-labels',
  'parity-polygon',
  'parity-round-shapes',
  'parity-routes',
  'parity-selection',
  'parity-selection-named',
  'parity-text-rotation',
  'parity-transform',
  'parity-triangle',
  'polygon-shapes',
  'segments-families',
  'selection-accent',
  'selection-overridden',
  'self-loops',
  'shape-polygon',
  'shapes-27',
  'shapes-27-round',
  'straight-triangle',
  'taxi-families',
  'unbundled-bezier',
]);

export function isBackendParity(testInfo) {
  return testInfo.project.name.startsWith('webgl2-');
}

/**
 * Replay the live v4 scene from either existing visual inventory on both
 * backends. Capture the same CSS viewport on both sides, before either
 * backend's export path. The v3 comparisons may mask labels; this pair
 * compares the complete v4 surfaces.
 */
export async function compareExistingScene(
  page,
  testInfo,
  name,
  source,
  capture,
) {
  const selector = '#backend-parity-scene';
  const captures = [];
  for (const backend of ['webgpu', 'webgl2']) {
    try {
      await page.evaluate(
        async ({ source, backend, selector }) => {
          const reference = window[source];
          const box = reference.container().getBoundingClientRect();
          const mount = document.createElement('div');
          mount.id = selector.slice(1);
          Object.assign(mount.style, {
            position: 'fixed',
            left: '0',
            top: '0',
            width: `${box.width}px`,
            height: `${box.height}px`,
            background: '#fff',
            zIndex: '1000',
          });
          document.body.appendChild(mount);
          const graph = reference.json(true);
          // The original dim-opacity: 1 scene is visually neutral.
          // Make its pending emphasis pass observable in the live pair.
          const emphasis = reference
            .elements()
            .filter((ele) => ele.emphasized())
            .map((ele) => ele.id());
          await document.fonts.ready;
          const replay = window.cytoscape({
            ...graph,
            container: mount,
            renderer: {
              ...reference._options.renderer,
              backend,
              worker: false,
              pixelRatio: 1,
              renderScaleMin: 1,
              renderScaleMax: 1,
            },
          });
          window.__backendParityCy = replay;
          await replay.ready;
          if (replay.stats().backend !== backend)
            throw new Error(`Expected ${backend}`);
          if (emphasis.length > 0) {
            const ids = new Set(emphasis);
            replay.emphasize(
              replay.elements().filter((ele) => ids.has(ele.id())),
            );
          }
        },
        {
          source,
          backend,
          selector,
        },
      );
      await waitForSceneImages(page, '__backendParityCy');
      await settleFrame(page, '__backendParityCy');
      captures.push(
        capture == null
          ? await page
              .locator(selector)
              .screenshot({ animations: 'disabled', scale: 'css' })
          : await capture(selector),
      );
    } finally {
      await page.evaluate((selector) => {
        window.__backendParityCy?.destroy();
        delete window.__backendParityCy;
        document.querySelector(selector)?.remove();
      }, selector);
    }
  }
  const expectMismatch = !readyScenes.has(name);
  const result = await compareBackends(captures[1], captures[0], testInfo, {
    expectMismatch,
  });
  console.log(
    `[webgl2 parity] ${name}: ${result.mismatched} px (${(result.ratio * 100).toFixed(4)}%)${expectMismatch ? ' · drawing pending' : ''}`,
  );
}

/** Compare the family scene where both backends are reachable. */
export async function captureFamily(page, scene, testInfo) {
  const gpuAvailable = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter == null) return false;
    try {
      const device = await adapter.requestDevice();
      device.destroy();
      return true;
    } catch {
      return false;
    }
  });
  if (gpuAvailable) {
    const gl = await captureBackend(page, scene, 'webgl2');
    const error = await page.evaluate(() => window.cy.renderer().gl.getError());
    expect(error).toBe(0);
    const gpu = await captureBackend(page, scene, 'webgpu');
    const result = await compareBackends(gl, gpu, testInfo);
    console.log(`[family parity] ${testInfo.title}: ${result.mismatched} px`);
    return decodePng(gl);
  }

  testInfo.annotations.push({
    type: 'coverage gap',
    description: 'WebGPU unavailable; WebGL2 framebuffer checks still ran',
  });
  await mountBackend(page, scene, 'webgl2');
  await waitForImages(page);
  return decodePng(await readWebglFrame(page));
}

// Read before the swap clears the default framebuffer. In WebKit the
// headless screenshot compositor can capture a previous blank frame.
export async function readWebglFrame(page) {
  return await page.evaluate(async () => {
    const cy = window.cy;
    const renderer = cy.renderer();
    const { gl, canvas } = renderer;
    return await new Promise((resolve, reject) => {
      cy.one('render', () => {
        const w = gl.drawingBufferWidth;
        const h = gl.drawingBufferHeight;
        const source = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, source);
        const error = gl.getError();
        if (error !== gl.NO_ERROR) {
          reject(new Error(`WebGL2 framebuffer read returned ${error}`));
          return;
        }

        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          // Sample the CSS-pixel centres from the bottom-up drawing buffer.
          const row = (h - 1 - Math.floor(((y + 0.5) * h) / height)) * w;
          for (let x = 0; x < width; x++) {
            const from = (row + Math.floor(((x + 0.5) * w) / width)) * 4;
            const to = (y * width + x) * 4;
            const white = 255 - source[from + 3];
            data[to] = source[from] + white;
            data[to + 1] = source[from + 1] + white;
            data[to + 2] = source[from + 2] + white;
            data[to + 3] = 255;
          }
        }
        const out = document.createElement('canvas');
        out.width = width;
        out.height = height;
        out
          .getContext('2d')
          .putImageData(new ImageData(data, width, height), 0, 0);
        resolve(out.toDataURL());
      });
      renderer.requestRender();
    });
  });
}
