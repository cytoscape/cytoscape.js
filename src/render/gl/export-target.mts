import { dropGlBuffer, uploadGlBuffer } from './ledger.mjs';
import type { ExportedImage, ExportView } from '../renderer.mjs';
import { FULLSCREEN_VERTEX } from './emphasis.mjs';
import type { FrameView } from './frame-view.mjs';
import { glsl } from './glsl.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import { GlSceneTarget } from './scene-target.mjs';
import { HEADER } from './shaders/common.mjs';

const PACK_FRAGMENT = glsl`${HEADER}
uniform sampler2D scene;
uniform int sourceHeight;
out vec4 straightRgba;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(scene, ivec2(p.x, sourceHeight - 1 - p.y), 0);
  straightRgba = c.a == 0.0 ? vec4(0.0) : vec4(c.rgb / c.a, c.a);
}
`;

const MAX_PACK_BYTES = 0x7fffffff;
const MAX_TILE_EDGE = 2048;

/** Framebuffer export with a top-down, straight-alpha RGBA staging buffer. */
export class GlExportTarget {
  private readonly scene: GlSceneTarget;
  private readonly output: GlSceneTarget;
  private readonly program: Program;
  private readonly limit: number;

  /** Create the packing pass and read the context's explicit tile limits. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.scene = new GlSceneTarget(
      gl,
      'cy-gpu:export-target',
      'cy-gpu:export-depth',
    );
    this.output = new GlSceneTarget(gl, 'cy-gpu:export-pack', null);
    this.program = makeProgram(
      gl,
      FULLSCREEN_VERTEX,
      PACK_FRAGMENT,
      'export pack',
    );
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const max = Math.min(
      MAX_TILE_EDGE,
      viewport[0],
      viewport[1],
      gl.getParameter(gl.MAX_TEXTURE_SIZE),
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    );
    // Even rows preserve the fullscreen derivative origin across tile borders.
    this.limit = Math.max(1, max - (max % 2));
  }

  /** Submit all tiles from the same store snapshot and return the pending copy. */
  submit(view: ExportView, paint: (tile: FrameView) => void): GlExportReadback {
    const { gl } = this;
    const { wPx: width, hPx: height } = view;
    const bytes = width * height * 4;
    if (!Number.isSafeInteger(bytes) || bytes > MAX_PACK_BYTES)
      throw new RangeError(
        'WebGL2 image dimensions exceed the pixel pack buffer limit',
      );
    const buffer = gl.createBuffer();
    if (buffer == null)
      throw new Error('WebGL2 could not allocate export staging');
    try {
      uploadGlBuffer(
        gl,
        buffer,
        gl.PIXEL_PACK_BUFFER,
        bytes,
        gl.STREAM_READ,
        'cy-gpu:export-pixels',
      );
      gl.pixelStorei(gl.PACK_ROW_LENGTH, width);
      for (let top = 0; top < height; top += this.limit) {
        for (let left = 0; left < width; left += this.limit) {
          const w = Math.min(width - left, this.limit);
          const h = Math.min(height - top, this.limit);
          this.scene.bind(w, h);
          paint({
            width: w,
            height: h,
            panX: view.panX - left,
            panY: view.panY - top,
            zoomDpr: view.zoom,
            edgeZoom: view.zoom,
            emphasisPass: 0,
          });
          this.pack(w, h);
          gl.readPixels(
            0,
            0,
            w,
            h,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            (top * width + left) * 4,
          );
        }
      }
      const copyError = gl.getError();
      if (copyError !== gl.NO_ERROR)
        throw new Error(
          `WebGL2 could not stage the export pixels (GL error ${copyError})`,
        );
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence == null)
        throw new Error('WebGL2 could not fence the exported pixels');
      gl.flush();
      return new GlExportReadback(gl, fence, buffer, width, height);
    } catch (error) {
      dropGlBuffer(gl, buffer);
      throw error;
    } finally {
      gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  private pack(width: number, height: number): void {
    const { gl, program } = this;
    this.output.bind(width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(program.handle);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.color);
    gl.uniform1i(program.uniforms.get('scene') ?? null, 0);
    gl.uniform1i(program.uniforms.get('sourceHeight') ?? null, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
  }

  /** Free the two scratch targets and the packing program. */
  destroy(): void {
    this.gl.deleteProgram(this.program.handle);
    this.scene.destroy();
    this.output.destroy();
  }
}

/** One PBO and fence holding a fully staged image. */
export class GlExportReadback {
  /** Capture the resources and dimensions for one submitted image. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly fence: WebGLSync,
    private readonly buffer: WebGLBuffer,
    private readonly width: number,
    private readonly height: number,
  ) {}

  /** Read only a signalled buffer, otherwise leave the copy staged. */
  collect(): ExportedImage | null {
    const { gl, width, height } = this;
    const status = gl.clientWaitSync(this.fence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return null;
    if (status === gl.WAIT_FAILED)
      throw new Error('WebGL2 export was lost before the pixels were ready');
    const data = new Uint8ClampedArray(width * height * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    try {
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      const error = gl.getError();
      if (error !== gl.NO_ERROR)
        throw new Error(`WebGL2 export readback failed (GL error ${error})`);
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    return { data, width, height };
  }

  /** Release the staged storage after success, cancellation or a readback error. */
  destroy(): void {
    this.gl.deleteSync(this.fence);
    dropGlBuffer(this.gl, this.buffer);
  }
}
