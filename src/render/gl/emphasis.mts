import { glsl } from './glsl.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import { HEADER } from './shaders/common.mjs';

export const FULLSCREEN_VERTEX = glsl`${HEADER}
out vec2 vUv;
void main() {
  vec2 p = vec2(float(gl_VertexID & 1) * 2.0, float(gl_VertexID >> 1) * 2.0);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const VEIL_FRAGMENT = glsl`${HEADER}
uniform vec4 under;
out vec4 colorOut;
void main() { colorOut = under; }
`;

/** Composite the dimmed tier over the same background before drawing the raised tier. */
export class GlEmphasisVeil {
  private readonly program: Program;

  /** Link the veil shader once per context. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = makeProgram(
      gl,
      FULLSCREEN_VERTEX,
      VEIL_FRAGMENT,
      'emphasis veil',
    );
  }

  /** Weigh the dimmed scene against its premultiplied background. */
  draw(
    opacity: number,
    under: readonly [number, number, number, number],
  ): void {
    const { gl, program } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program.handle);
    gl.uniform4f(program.uniforms.get('under') ?? null, ...under);
    gl.blendColor(0, 0, 0, opacity);
    gl.blendFunc(gl.ONE_MINUS_CONSTANT_ALPHA, gl.CONSTANT_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Release the fullscreen program. */
  destroy(): void {
    this.gl.deleteProgram(this.program.handle);
  }
}
