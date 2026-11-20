import { test, expect } from '@playwright/test';
import { decodePng } from './lib/image-diff.mjs';
import {
  captureBackend,
  compareBackends,
  mountBackend,
} from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const node = (id, x, y, data = {}) => ({
  data: { id, ...data },
  position: { x, y },
});

const shapes = [
  'ellipse',
  'rectangle',
  'round-rectangle',
  'triangle',
  'pentagon',
  'hexagon',
  'heptagon',
  'octagon',
  'diamond',
  'rhomboid',
  'vee',
  'star',
  'tag',
  'polygon',
  'right-rhomboid',
  'concave-hexagon',
  'cut-rectangle',
  'round-triangle',
  'round-diamond',
  'round-pentagon',
  'round-hexagon',
  'round-heptagon',
  'round-octagon',
  'round-tag',
  'bottom-round-rectangle',
  'barrel',
];

const shapeScene = {
  elements: shapes.map((shape, i) =>
    node(shape, 54 + (i % 5) * 108, 45 + Math.floor(i / 5) * 82),
  ),
  style: {
    nodes: {
      width: 76,
      height: 56,
      label: '',
      'background-color': '#174997',
      'corner-radius': 8,
      'shape-polygon-points': [
        -1, -1, 0.65, -1, 1, 0, 0.65, 1, -1, 1, -0.45, 0,
      ],
    },
    bypasses: Object.fromEntries(shapes.map((shape) => [shape, { shape }])),
  },
};

const decorations = {
  elements: [
    node('layers', 55, 65),
    node('ghost', 175, 65),
    node('linear', 320, 65),
    node('radial', 440, 65),
    node('dashed', 65, 175),
    node('dotted', 200, 175),
    node('double', 335, 175),
    node('outline', 465, 175),
  ],
  style: {
    nodes: {
      width: 62,
      height: 48,
      shape: 'rectangle',
      label: '',
      'background-color': '#245ac2',
    },
    bypasses: {
      layers: {
        'underlay-color': '#f0c020',
        'underlay-opacity': 1,
        'underlay-padding': 13,
        'underlay-shape': 'round-rectangle',
        'underlay-corner-radius': 7,
        'overlay-color': '#dc2934',
        'overlay-opacity': 0.5,
        'overlay-padding': 5,
        'overlay-shape': 'ellipse',
      },
      ghost: {
        ghost: 'yes',
        'ghost-offset-x': 44,
        'ghost-offset-y': 20,
        'ghost-opacity': 0.5,
        opacity: 0.8,
      },
      linear: {
        'background-fill': 'linear-gradient',
        'background-gradient-direction': 'to-right',
        'background-gradient-stop-colors':
          '#ff0000 #ffff00 #00ff00 #0000ff #ff00ff',
        'background-gradient-stop-positions': '0% 25% 50% 75% 100%',
      },
      radial: {
        'background-fill': 'radial-gradient',
        'background-gradient-stop-colors': '#0020e8 #fae341',
      },
      dashed: {
        shape: 'round-rectangle',
        'border-width': 10,
        'border-position': 'outside',
        'border-color': '#f34526',
        'border-style': 'dashed',
        'border-dash-pattern': '13 6 3 5',
        'border-dash-offset': 3,
      },
      dotted: {
        shape: 'ellipse',
        'border-width': 10,
        'border-position': 'inside',
        'border-color': '#f34526',
        'border-style': 'dotted',
      },
      double: {
        'border-width': 15,
        'border-position': 'center',
        'border-color': '#f34526',
        'border-style': 'double',
      },
      outline: {
        shape: 'round-rectangle',
        'outline-width': 9,
        'outline-offset': 10,
        'outline-color': '#f34526',
        'outline-style': 'dashed',
      },
    },
  },
};

const compounds = {
  elements: [
    // Deliberately insert the inner parent before its outer parent.
    node('inner', 0, 0, { parent: 'outer' }),
    node('outer', 0, 0),
    node('left', 55, 90, { parent: 'inner' }),
    node('right', 145, 105, { parent: 'inner' }),
    node('upper', 86, 52, { parent: 'inner' }),
    node('end', 185, 65, { parent: 'outer' }),
    node('rounded', 0, 0),
    node('r1', 232, 80, { parent: 'rounded' }),
    node('r2', 293, 96, { parent: 'rounded' }),
    node('r3', 279, 49, { parent: 'rounded' }),
    node('concave', 0, 0),
    node('c1', 358, 75, { parent: 'concave' }),
    node('c2', 396, 104, { parent: 'concave' }),
    node('c3', 445, 72, { parent: 'concave' }),
    node('c4', 457, 115, { parent: 'concave' }),
  ],
  style: {
    nodes: { width: 21, height: 19, label: '', 'background-color': '#142857' },
    parents: { padding: 13, 'background-color': '#75bce9' },
    bypasses: {
      outer: { shape: 'convex-hull', 'background-color': '#f59247' },
      inner: { shape: 'convex-hull', 'background-color': '#2ca773' },
      rounded: { shape: 'round-convex-hull' },
      concave: { shape: 'concave-hull' },
    },
  },
};

function rgb(png, x, y) {
  const from = (x + y * png.width) * 4;
  return [...png.data.subarray(from, from + 3)];
}

async function captureNodes(page, scene, testInfo) {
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
    console.log(`[node parity] ${testInfo.title}: ${result.mismatched} px`);
    return decodePng(gl);
  }

  testInfo.annotations.push({
    type: 'coverage gap',
    description: 'WebGPU unavailable; WebGL2 framebuffer checks still ran',
  });
  await mountBackend(page, scene, 'webgl2');
  return decodePng(await readWebglFrame(page));
}

// Read before the swap clears the default framebuffer. In WebKit the
// headless screenshot compositor can capture a previous blank frame.
async function readWebglFrame(page) {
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

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 540, height: 510 });
  await page.goto(PAGE);
});

test('node SDF inventory including anisotropic and rounded polygons', async ({
  page,
}, testInfo) => {
  const png = await captureNodes(page, shapeScene, testInfo);
  for (const [i, shape] of shapes.entries()) {
    const x = 54 + (i % 5) * 108;
    const y = 45 + Math.floor(i / 5) * 82;
    let ink = 0;
    for (let dy = -29; dy <= 29; dy++) {
      for (let dx = -39; dx <= 39; dx++) {
        if (rgb(png, x + dx, y + dy)[0] < 90) ink++;
      }
    }
    expect(ink, shape).toBeGreaterThan(950);
    if (shape !== 'rectangle') expect(ink, shape).toBeLessThan(4240);
    else expect(ink, shape).toBeGreaterThan(4240);
  }
});

test('node borders, gradient stops, outlines, ghosts and layers', async ({
  page,
}, testInfo) => {
  if (process.env.WEBGL2_NODE_CONTROL === 'skip-underlay') {
    await page.evaluate(() => {
      const makeCy = window.makeCy;
      window.makeCy = (options) => {
        const cy = makeCy(options);
        if (options.renderer.backend === 'webgl2') {
          cy.ready.then(() => {
            const pipeline = cy.renderer().nodes;
            const draw = pipeline.drawLayer.bind(pipeline);
            pipeline.drawLayer = (mirror, frame, store, underlay) => {
              if (!underlay) draw(mirror, frame, store, underlay);
            };
          });
        }
        return cy;
      };
    });
  }
  const png = await captureNodes(page, decorations, testInfo);
  expect(rgb(png, 16, 65), 'underlay beyond the body and overlay').toEqual([
    240, 192, 32,
  ]);
  const composite = rgb(png, 55, 65);
  expect(composite[0], 'overlay adds red over the blue base').toBeGreaterThan(
    100,
  );
  expect(
    composite[2],
    'overlay preserves some underlying blue',
  ).toBeGreaterThan(85);
  expect(rgb(png, 234, 85)[2], 'ghost beyond its body').toBeGreaterThan(210);
  expect(rgb(png, 234, 85)[0], 'ghost beyond its body').toBeLessThan(185);
  expect(rgb(png, 304, 65)[0], 'linear second stop').toBeGreaterThan(210);
  expect(rgb(png, 320, 65)[1], 'linear third stop').toBeGreaterThan(210);
  expect(rgb(png, 335, 65)[2], 'linear fourth stop').toBeGreaterThan(200);
  expect(rgb(png, 440, 65)[2], 'radial centre').toBeGreaterThan(205);
  expect(rgb(png, 465, 65)[0], 'radial outer ring').toBeGreaterThan(155);
  for (const [name, x, y] of [
    ['dashed', 65, 175],
    ['dotted', 200, 175],
    ['double', 335, 175],
    ['outline', 465, 175],
  ]) {
    let marks = 0;
    for (let dy = -42; dy <= 42; dy++) {
      for (let dx = -47; dx <= 47; dx++) {
        const color = rgb(png, x + dx, y + dy);
        if (color[0] > 210 && color[1] < 145 && color[2] < 125) marks++;
      }
    }
    expect(marks, `${name} stroke ink`).toBeGreaterThan(170);
  }
});

test('nested compound bodies preserve paint order and all hull variants draw', async ({
  page,
}, testInfo) => {
  const png = await captureNodes(page, compounds, testInfo);
  expect(rgb(png, 90, 83), 'inner parent above outer parent').toEqual([
    44, 167, 115,
  ]);
  expect(rgb(png, 165, 83), 'outer parent beyond the inner').toEqual([
    245, 146, 71,
  ]);
  expect(rgb(png, 270, 77), 'rounded convex parent').toEqual([117, 188, 233]);
  expect(rgb(png, 401, 100), 'child above concave parent').toEqual([
    20, 40, 87,
  ]);
  let concave = 0;
  for (let y = 36; y < 137; y++) {
    for (let x = 335; x < 482; x++) {
      if (rgb(png, x, y)[0] === 117) concave++;
    }
  }
  expect(concave).toBeGreaterThan(2000);
});

test('opaque depth prepass leaves translucent, gradient, double and antialias pixels available', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const cy = window.makeCy({
      renderer: { backend: 'webgl2', pixelRatio: 1 },
      elements: [60, 160, 260, 360].map((x, i) => ({
        data: { id: String(i) },
        position: { x, y: 70 },
      })),
      style: {
        nodes: {
          width: 60,
          height: 48,
          shape: 'rectangle',
          'background-color': '#1565c0',
        },
        bypasses: {
          1: { opacity: 0.55 },
          2: {
            'background-fill': 'linear-gradient',
            'background-gradient-stop-colors': '#0000ff #ff0000',
          },
          3: { 'border-style': 'double', 'border-width': 8 },
        },
      },
    });
    await cy.ready;
    const gl = cy.renderer().gl;
    const probe = gl.createProgram();
    for (const [type, source] of [
      [
        gl.VERTEX_SHADER,
        `#version 300 es
        void main() {
          vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
          gl_Position = vec4(p * 2.0 - 1.0, 0.5, 1.0);
        }`,
      ],
      [
        gl.FRAGMENT_SHADER,
        `#version 300 es
        precision highp float;
        out vec4 color;
        void main() { color = vec4(1.0, 0.0, 0.0, 1.0); }`,
      ],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(probe, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(probe);
    if (!gl.getProgramParameter(probe, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(probe));

    let depth;
    const original = gl.drawElementsInstanced.bind(gl);
    gl.drawElementsInstanced = (...args) => {
      original(...args);
      // The depth prepass is the only color-masked draw.
      if (gl.getParameter(gl.COLOR_WRITEMASK).some(Boolean)) return;

      const previous = gl.getParameter(gl.CURRENT_PROGRAM);
      gl.useProgram(probe);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      gl.depthFunc(gl.LESS);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixel = new Uint8Array(4);
      depth = [60, 89, 160, 260, 360].map((x) => {
        gl.readPixels(
          x,
          gl.drawingBufferHeight - 71,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixel,
        );
        return pixel[0];
      });
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.depthFunc(gl.ALWAYS);
      gl.depthMask(true);
      gl.colorMask(false, false, false, false);
      gl.useProgram(previous);
    };
    await new Promise((resolve) => {
      cy.one('render', resolve);
      cy.renderer().requestRender();
    });
    const error = gl.getError();
    gl.deleteProgram(probe);
    cy.destroy();
    return { depth, error };
  });
  expect(result).toEqual({ depth: [0, 255, 255, 255, 255], error: 0 });
});

test('device-pixel LOD floors tiny bodies and culls hidden nodes', async ({
  page,
}, testInfo) => {
  const scene = {
    renderer: { pixelRatio: 2, hidePx: 8, nodeLodPx: 12 },
    elements: [
      node('tiny', 60, 60),
      node('full', 115, 60),
      node('hidden', 170, 60),
    ],
    style: {
      nodes: {
        width: 25,
        height: 20,
        shape: 'rectangle',
        'background-color': '#c92b33',
      },
      bypasses: {
        tiny: { width: 2, height: 1.5 },
        hidden: { visibility: 'hidden' },
      },
    },
  };
  const png = await captureNodes(page, scene, testInfo);
  expect(rgb(png, 115, 60)).toEqual([201, 43, 51]);
  expect(rgb(png, 170, 60)).toEqual([255, 255, 255]);
  const tiny = rgb(png, 60, 60);
  expect(tiny[0]).toBeGreaterThan(215);
  expect(tiny[1]).toBeGreaterThan(125);
  expect(tiny[1]).toBeLessThan(170);
  expect(rgb(png, 63, 63)).toEqual([255, 255, 255]);
});
