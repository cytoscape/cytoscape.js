import { checkGlAllocation, dropGlDepth, dropGlTexture } from './ledger.mjs';
/** A reusable premultiplied RGBA color texture and single-sample depth target. */
export class GlSceneTarget {
  private depth: WebGLRenderbuffer | null = null;
  /** Framebuffer for the current dimensions. */
  framebuffer: WebGLFramebuffer | null = null;
  /** Sampleable premultiplied scene color. */
  color: WebGLTexture | null = null;
  /** Current color and depth width in pixels. */
  width = 0;
  /** Current color and depth height in pixels. */
  height = 0;

  /** Hold the owning context until the first target size is requested. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly colorLabel = 'cy-gpu:scene-target',
    private readonly depthLabel: string | null = 'cy-gpu:depth-target',
  ) {}

  /** Allocate for a changed target size and bind it for drawing. */
  bind(width: number, height: number): void {
    const { gl } = this;
    if (
      this.framebuffer != null &&
      width === this.width &&
      height === this.height
    ) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      return;
    }
    this.destroy();
    try {
      this.framebuffer = gl.createFramebuffer();
      this.color = gl.createTexture();
      if (this.depthLabel != null) this.depth = gl.createRenderbuffer();
      if (this.framebuffer == null || this.color == null)
        throw new Error('WebGL2 could not allocate a scene framebuffer');
      gl.bindTexture(gl.TEXTURE_2D, this.color);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
      checkGlAllocation(
        gl,
        this.color,
        'textures',
        this.colorLabel,
        width * height * 4,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.depthLabel != null) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
        gl.renderbufferStorage(
          gl.RENDERBUFFER,
          gl.DEPTH_COMPONENT24,
          width,
          height,
        );
        checkGlAllocation(
          gl,
          this.depth,
          'textures',
          this.depthLabel,
          width * height * 4,
        );
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this.color,
        0,
      );
      if (this.depthLabel != null)
        gl.framebufferRenderbuffer(
          gl.FRAMEBUFFER,
          gl.DEPTH_ATTACHMENT,
          gl.RENDERBUFFER,
          this.depth,
        );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('WebGL2 scene framebuffer is incomplete');
      this.width = width;
      this.height = height;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** Release the current texture and depth target on resize or shutdown. */
  destroy(): void {
    const { gl } = this;
    gl.deleteFramebuffer(this.framebuffer);
    dropGlDepth(gl, this.depth);
    dropGlTexture(gl, this.color);
    this.framebuffer = null;
    this.depth = null;
    this.color = null;
  }
}
