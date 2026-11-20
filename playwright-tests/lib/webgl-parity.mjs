import { PNG } from 'pngjs';
import { decodePng, diffPngs } from './image-diff.mjs';

/**
 * One bound for all backend comparisons. pixelmatch discounts identified
 * antialias pixels; no scene masks or feature-specific bounds are applied.
 */
export const WEBGL_PARITY = Object.freeze({
  threshold: 0.05,
  maxDiffRatio: 0.001,
});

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
  await settleFrame(page, 'cy');
  return await page
    .locator('#cytoscape')
    .screenshot({ animations: 'disabled', scale: 'css' });
}

// Add a scene when the families it exercises have been ported and its
// corresponding broken-port control exceeds the shared bound.
const readyScenes = new Set([
  'border-styles',
  'core-active-bg',
  'core-selection-box',
  'ghost',
  'node-layers',
  'parity-barrel',
  'parity-border-dashed',
  'parity-border-dotted-double',
  'parity-border-ellipse',
  'parity-border-geom',
  'parity-border-poly',
  'parity-ghost',
  'parity-node-layers',
  'parity-outline',
  'parity-outline-style',
  'parity-polygon',
  'parity-round-shapes',
  'polygon-shapes',
  'selection-overridden',
  'shape-polygon',
  'shapes-27',
  'shapes-27-round',
]);

// Keep the captured PNG goldens at their established sizes. Enlarge the
// small pending features in the live pair so omitting them exceeds the bound.
const parityMagnification = {
  'feature-paint-fills': { fontSize: 24 },
  'selection-accent': { edgeWidth: 8 },
};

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
        async ({ source, backend, selector, magnify }) => {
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
          if (magnify?.fontSize != null)
            replay.nodes().style('font-size', magnify.fontSize);
          if (magnify?.edgeWidth != null)
            replay.edges().style('width', magnify.edgeWidth);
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
        { source, backend, selector, magnify: parityMagnification[name] },
      );
      await page.waitForFunction(
        () => window.__backendParityCy._store.images.pendingCount() === 0,
      );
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
