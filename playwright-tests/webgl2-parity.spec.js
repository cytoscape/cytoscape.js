import { test } from '@playwright/test';
import { captureBackend, compareBackends } from './lib/webgl-parity.mjs';

const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const fixture = {
  elements: [
    { data: { id: 'a' }, position: { x: 62, y: 70 } },
    { data: { id: 'b' }, position: { x: 187, y: 116 } },
    { data: { id: 'ab', source: 'a', target: 'b' } },
  ],
  style: {
    nodes: { width: 54, height: 45, 'background-color': '#1565c0' },
    edges: {
      width: 9,
      'line-color': '#183f53',
      'target-arrow-shape': 'triangle',
      'arrow-scale': 2.2,
    },
  },
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 256, height: 192 });
  await page.goto(PAGE);
});

async function requireWebGpu(page) {
  const reach = await page.evaluate(async () => {
    if (navigator.gpu == null) return 'navigator.gpu absent';
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter == null) return 'WebGPU adapter unavailable';
      const device = await adapter.requestDevice();
      device.destroy();
      return null;
    } catch (error) {
      return `WebGPU device unavailable: ${error.message}`;
    }
  });
  test.skip(reach != null, reach ?? '');
}

test('calibration: WebGPU against itself has byte-identical pixels', async ({
  page,
}, testInfo) => {
  await requireWebGpu(page);
  const first = await captureBackend(page, fixture, 'webgpu');
  const second = await captureBackend(page, fixture, 'webgpu');
  const exact = await compareBackends(second, first, testInfo, { exact: true });
  console.log(`WebGPU against itself: ${exact.mismatched} differing pixels`);
});

test('calibration: omitting all graph draws exceeds the cross-backend bound', async ({
  page,
}, testInfo) => {
  await requireWebGpu(page);
  const gpu = await captureBackend(page, fixture, 'webgpu');
  const gl = await captureBackend(page, { ...fixture, elements: [] }, 'webgl2');
  const missing = await compareBackends(gl, gpu, testInfo, {
    expectMismatch: true,
  });
  console.log(
    `Empty WebGL2 scene versus WebGPU graph: ${missing.mismatched} px (${(missing.ratio * 100).toFixed(4)}%)`,
  );
});

test('calibration: retains an enlarged feature and tolerates a subpixel edge shift', async ({
  page,
}, testInfo) => {
  const { baseline, gl, missing, gpu } = await page.evaluate(async () => {
    // Same analytic colours/coverage in a small independent pair of
    // shaders. The GL edge is shifted by 1/8 px to exercise AA tolerance.
    const code = (lang, marker, shift = 0) => {
      const args =
        lang === 'wgsl' ? ['let', 'vec2f', 'vec4f'] : ['float', 'vec2', 'vec4'];
      const [f, v2, v4] = args;
      return `
        ${f} distance = length(p - ${v2}(78.0 + ${shift === 0 ? '0.0' : shift}, 65.0)) - 32.25;
        ${f} coverage = 1.0 - smoothstep(-0.65, 0.65, distance);
        ${f} cap = 1.0 - step(8.0, max(abs(p.x - 132.0), abs(p.y - 65.0)));
        ${f} ink = max(coverage, ${marker ? 'cap' : '0.0'});
        return ${v4}(mix(1.0, 0.15, ink), mix(1.0, 0.42, ink), mix(1.0, 0.78, ink), 1.0);`;
    };
    const width = 256;
    const height = 192;
    const reference = async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      const device = await adapter?.requestDevice().catch(() => null);
      if (device == null) return null;
      const texture = device.createTexture({
        size: [width, height],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
      const shader = device.createShaderModule({
        code: `
        @vertex fn vertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
          let p = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
          return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
        }
        fn shade(p: vec2f) -> vec4f { ${code('wgsl', true)} }
        @fragment fn fragment(@builtin(position) at: vec4f) -> @location(0) vec4f {
          return shade(at.xy);
        }`,
      });
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vertex' },
        fragment: {
          module: shader,
          entryPoint: 'fragment',
          targets: [{ format: 'rgba8unorm' }],
        },
      });
      const buffer = device.createBuffer({
        size: width * height * 4,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          { view: texture.createView(), loadOp: 'clear', storeOp: 'store' },
        ],
      });
      pass.setPipeline(pipeline);
      pass.draw(3);
      pass.end();
      encoder.copyTextureToBuffer(
        { texture },
        { buffer, bytesPerRow: width * 4 },
        [width, height],
      );
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const output = document.createElement('canvas');
      output.width = width;
      output.height = height;
      output
        .getContext('2d')
        .putImageData(
          new ImageData(
            new Uint8ClampedArray(buffer.getMappedRange()).slice(),
            width,
            height,
          ),
          0,
          0,
        );
      const png = output.toDataURL();
      device.destroy();
      return png;
    };
    const webgl = (marker, shift) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const gl = canvas.getContext('webgl2', {
        antialias: false,
        preserveDrawingBuffer: true,
      });
      if (gl == null)
        throw new Error('WebGL2 calibration needs a WebGL2 context');
      const program = gl.createProgram();
      for (const [kind, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
          void main() {
            vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
            gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
          }`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es
          precision highp float;
          out vec4 color;
          vec4 shade(vec2 p) { ${code('glsl', marker, shift)} }
          void main() { color = shade(vec2(gl_FragCoord.x, ${height}.0 - gl_FragCoord.y)); }`,
        ],
      ]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas.toDataURL();
    };
    return {
      baseline: webgl(true, 0),
      gl: webgl(true, 0.125),
      missing: webgl(false, 0.125),
      gpu: await reference(),
    };
  });
  const healthy = await compareBackends(gl, baseline, testInfo);
  const control = await compareBackends(missing, baseline, testInfo, {
    expectMismatch: true,
  });
  if (gpu != null) await compareBackends(gl, gpu, testInfo);
  else
    testInfo.annotations.push({
      type: 'coverage gap',
      description: 'WebGPU unavailable for the cross-backend calibration',
    });
  console.log(
    `AA-shifted pair: ${healthy.mismatched} px; omitted marker: ${control.mismatched} px`,
  );
});
