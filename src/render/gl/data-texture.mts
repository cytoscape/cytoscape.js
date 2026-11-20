import {
  checkGlAllocation,
  dropGlTexture,
  GlAllocationError,
} from './ledger.mjs';

/** Words share one linear address space per texture, across power-of-two rows. */
export interface TextureLayout {
  readonly rowWidth: number;
  readonly rowShift: number;
  readonly maxTexels: number;
}

export type TextureWords = Uint32Array | Float32Array;

/** Choose an address width both WebGL and the shaders can represent. */
export function textureLayout(gl: WebGL2RenderingContext): TextureLayout {
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const rowShift = Math.floor(Math.log2(Math.min(4096, max)));
  const rowWidth = 2 ** rowShift;
  return { rowWidth, rowShift, maxTexels: rowWidth * max };
}

/**
 * A nearest-sampled WebGL data texture. Uploads accept a dirty range in
 * source words and write at most three rectangles (first partial row,
 * whole rows, last partial row). Sub-texel spans include neighboring words
 * from the same backing array. The final texel is zero padded if needed.
 */
export class DataTexture {
  /** Current texture handle, available after the first upload. */
  texture: WebGLTexture | null = null;
  /** Increments when storage is replaced. */
  version = 0;
  /** Bytes sent to the context, including an aligned tail. */
  uploadedBytes = 0;
  /** Allocated texture width in texels. */
  width = 0;
  /** Allocated texture height in texels. */
  height = 0;
  private words = -1;
  private readonly internalFormat: number;
  private readonly format: number;
  private readonly type: number;

  /** Describe the texture format before allocating storage. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly layout: TextureLayout,
    readonly components: 1 | 2 | 4,
    readonly isInteger: boolean,
    readonly label: string,
  ) {
    const index = Math.log2(components);
    this.internalFormat = (
      isInteger
        ? [gl.R32UI, gl.RG32UI, gl.RGBA32UI]
        : [gl.R32F, gl.RG32F, gl.RGBA32F]
    )[index];
    this.format = (
      isInteger
        ? [gl.RED_INTEGER, gl.RG_INTEGER, gl.RGBA_INTEGER]
        : [gl.RED, gl.RG, gl.RGBA]
    )[index];
    this.type = isInteger ? gl.UNSIGNED_INT : gl.FLOAT;
  }

  /** Replace storage on capacity changes, or upload the affected texels. */
  sync(
    data: TextureWords,
    start = 0,
    end = data.length,
    replace = false,
  ): void {
    const { gl, components } = this;
    const allocate = replace || data.length !== this.words;
    const texels = Math.ceil(data.length / components);
    let texture = this.texture;

    if (allocate) {
      if (texels > this.layout.maxTexels) {
        throw new GlAllocationError({
          kind: 'unfit',
          label: this.label,
          bytes: data.byteLength,
          message: `WebGL2 data texture ${this.label} needs ${texels} texels; limit is ${this.layout.maxTexels}`,
        });
      }
      texture = gl.createTexture();
      const width = Math.min(this.layout.rowWidth, Math.max(1, texels));
      const height = Math.max(1, Math.ceil(texels / width));
      try {
        if (texture != null) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texStorage2D(gl.TEXTURE_2D, 1, this.internalFormat, width, height);
        }
        checkGlAllocation(
          gl,
          texture,
          'textures',
          this.label,
          width * height * components * 4,
        );
      } catch (error) {
        dropGlTexture(gl, texture);
        throw error;
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      dropGlTexture(gl, this.texture);
      this.texture = texture;
      this.width = width;
      this.height = height;
      this.words = data.length;
      this.version++;
      start = 0;
      end = data.length;
    } else if (end > start) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
    }

    if (end <= start) return;

    const first = Math.floor(start / components);
    const last = Math.ceil(end / components);
    const alignedLast = Math.min(last, Math.floor(data.length / components));
    if (alignedLast > first) this.upload(data, first, alignedLast);

    if (last > alignedLast) {
      const tail = this.isInteger
        ? new Uint32Array(components)
        : new Float32Array(components);
      tail.set(data.subarray(alignedLast * components));
      const [x, y] = this.address(alignedLast);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        1,
        1,
        this.format,
        this.type,
        tail,
      );
      this.uploadedBytes += tail.byteLength;
    }
  }

  /** Model texel address as used by GLSL texelFetch. */
  address(texel: number): [number, number] {
    return [texel & (this.layout.rowWidth - 1), texel >>> this.layout.rowShift];
  }

  private upload(data: TextureWords, texel: number, end: number): void {
    const { gl, width, components } = this;
    while (texel < end) {
      const [x, y] = this.address(texel);
      const rows = x === 0 ? Math.floor((end - texel) / width) : 0;
      const w = rows > 0 ? width : Math.min(width - x, end - texel);
      const h = Math.max(1, rows);
      const next = texel + w * h;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        w,
        h,
        this.format,
        this.type,
        data.subarray(texel * components, next * components),
      );
      this.uploadedBytes += w * h * components * 4;
      texel = next;
    }
  }

  /** Release the texture immediately; WebGL keeps in-flight commands safe. */
  destroy(): void {
    dropGlTexture(this.gl, this.texture);
    this.texture = null;
    this.words = -1;
  }
}
