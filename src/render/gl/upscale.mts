import { FULLSCREEN_VERTEX } from './emphasis.mjs';
import { glsl } from './glsl.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import type { GlSceneTarget } from './scene-target.mjs';
import { HEADER } from './shaders/common.mjs';

// Same nine bilinear taps as WebGPU's Catmull-Rom pass. Premultiplied alpha
// is filtered with the color and negative lobes are clamped at output.
const FRAGMENT = glsl`${HEADER}
uniform sampler2D scene;
uniform vec2 sourceSize;
in vec2 vUv;
out vec4 colorOut;

void main() {
  vec2 point = vUv * sourceSize;
  vec2 unit = floor(point - 0.5) + 0.5;
  vec2 f = point - unit;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 taps[3] = vec2[3]((unit - 1.0) / sourceSize,
    (unit + w2 / w12) / sourceSize, (unit + 2.0) / sourceSize);
  vec2 weights[3] = vec2[3](w0, w12, w3);
  vec4 accum = vec4(0.0);
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
    accum += textureLod(scene, vec2(taps[x].x, taps[y].y), 0.0) * weights[x].x * weights[y].y;
  }
  colorOut = clamp(accum, 0.0, 1.0);
}
`;

/** Resample the low-resolution native target into the full canvas. */
export class GlUpscaler {
  private readonly program: Program;
  /** Link the fullscreen resampling shader. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = makeProgram(gl, FULLSCREEN_VERTEX, FRAGMENT, 'upscale');
  }

  /** Replace the canvas with the resampled scene. */
  draw(source: GlSceneTarget): void {
    const { gl, program } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(program.handle);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.color);
    gl.uniform1i(program.uniforms.get('scene') ?? null, 0);
    gl.uniform2f(
      program.uniforms.get('sourceSize') ?? null,
      source.width,
      source.height,
    );
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
  }

  /** Release the upscaling program. */
  destroy(): void {
    this.gl.deleteProgram(this.program.handle);
  }
}
