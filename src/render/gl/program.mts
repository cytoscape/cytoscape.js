/**
 * Compile and link a GLSL pair, releasing the shader objects once linked.
 * WebGL owns them for the lifetime of the linked program.
 */
export function linkProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  label: string,
): WebGLProgram {
  const program = gl.createProgram();
  if (program == null) throw new Error(`WebGL2 could not create ${label}`);

  try {
    for (const [stage, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(stage);
      if (shader == null)
        throw new Error(`WebGL2 could not create a ${label} shader`);
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error(
            `WebGL2 ${label} shader: ${gl.getShaderInfoLog(shader)}`,
          );
        }
        gl.attachShader(program, shader);
      } finally {
        gl.deleteShader(shader);
      }
    }

    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`WebGL2 ${label} link: ${gl.getProgramInfoLog(program)}`);
    }
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }

  return program;
}

/** Linked WebGL program and its active uniform locations. */
export interface Program {
  handle: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation>;
}

/** Link a shader pair and cache only the uniforms the driver kept. */
export function makeProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  label: string,
): Program {
  const handle = linkProgram(gl, vertex, fragment, label);
  const uniforms = new Map<string, WebGLUniformLocation>();
  const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(handle, i)?.name;
    if (name == null) continue;
    const location = gl.getUniformLocation(handle, name);
    if (location != null) uniforms.set(name, location);
  }
  return { handle, uniforms };
}
