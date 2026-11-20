import { checkGlAllocation, dropGlTexture } from './ledger.mjs';
import {
  IMAGE_KIND_SDF,
  IMAGE_READY,
  IMAGE_TIER_SIZES,
  SDF_IMAGE_SIZE,
} from '../../image-registry.mjs';
import type { ImageEntry, ImageRegistry } from '../../image-registry.mjs';
import { computeSdf } from '../glyph-atlas.mjs';
import {
  ICON_TIER,
  IMAGE_MAX_LAYERS,
  IMAGE_TABLE_STRIDE,
  packImageTableRow,
  TierAllocator,
} from '../image-arrays.mjs';
import type { SdfAlphaGrid } from '../image-decoder.mjs';
import type { RecordTextures } from './record-textures.mjs';

const tiers = [...IMAGE_TIER_SIZES, SDF_IMAGE_SIZE];

interface ArrayStorage {
  texture: WebGLTexture;
  layers: number;
  mipLevels: number;
}

/** Reusable native RGBA and R8 array layers for the shared image registry. */
export class GlImageArrays {
  private readonly allocation: TierAllocator;
  private readonly arrays: (ArrayStorage | undefined)[] = [];
  private placeholder: WebGLTexture | null = null;
  private placeholderIcon: WebGLTexture | null = null;
  private readonly reader: WebGLFramebuffer;
  private readonly writer: WebGLFramebuffer;
  private rows = new Uint32Array(16 * IMAGE_TABLE_STRIDE);
  private first = Infinity;
  private last = 0;
  private initial = true;

  /** Allocate empty sampler bindings, copy framebuffers and the entry table. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly records: RecordTextures,
  ) {
    const reader = gl.createFramebuffer();
    const writer = gl.createFramebuffer();
    if (reader == null || writer == null) {
      gl.deleteFramebuffer(reader);
      gl.deleteFramebuffer(writer);
      throw new Error('WebGL2 could not allocate image copy framebuffers');
    }
    this.reader = reader;
    this.writer = writer;
    this.allocation = new TierAllocator(
      tiers.length,
      Math.min(IMAGE_MAX_LAYERS, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)),
    );
    try {
      this.placeholder = this.createArray(1, 1, 1, false);
      this.placeholderIcon = this.createArray(1, 1, 1, true);
      this.records.syncImageTable(this.rows);
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** A tier's array, or an empty texture of the same sampler type. */
  texture(tier: number): WebGLTexture | null {
    return (
      this.arrays[tier]?.texture ??
      (tier === ICON_TIER ? this.placeholderIcon : this.placeholder)
    );
  }

  /** Upload decoded entries or recover model-owned rasters on a fresh context. */
  sync(registry: ImageRegistry): number {
    for (const id of registry.takeFreed()) {
      this.allocation.free(id);
      this.setRow(id, [0, 0, 0, 0]);
    }
    const ready = registry.takeReady();
    const entries = this.initial
      ? registry.readyEntries()
      : ready.map((id) => registry.get(id));
    this.initial = false;
    let uploaded = 0;
    try {
      for (const entry of entries) {
        if (entry == null || entry.status !== IMAGE_READY || entry.data == null)
          continue;
        if (this.upload(entry)) uploaded++;
      }
    } finally {
      if (uploaded > 0) this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    }
    if (this.last > this.first)
      this.records.syncImageTable(this.rows, this.first, this.last);
    this.first = Infinity;
    this.last = 0;
    return uploaded;
  }

  private setRow(id: number, words: [number, number, number, number]): void {
    const start = id * IMAGE_TABLE_STRIDE;
    if (start + IMAGE_TABLE_STRIDE > this.rows.length) {
      let size = this.rows.length;
      while (size < start + IMAGE_TABLE_STRIDE) size *= 2;
      const next = new Uint32Array(size);
      next.set(this.rows);
      this.rows = next;
    }
    this.rows.set(words, start);
    this.first = Math.min(this.first, id);
    this.last = Math.max(this.last, id + 1);
  }

  private createArray(
    size: number,
    layers: number,
    mips: number,
    icon: boolean,
  ): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    const label =
      size === 1
        ? icon
          ? 'cy-gpu:icon-placeholder'
          : 'cy-gpu:image-placeholder'
        : icon
          ? 'cy-gpu:image-icons'
          : `cy-gpu:image-tier-${size}`;
    let texels = 0;
    for (let mip = 0; mip < mips; mip++) texels += (size >> mip) ** 2;
    try {
      if (texture != null) {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texStorage3D(
          gl.TEXTURE_2D_ARRAY,
          mips,
          icon ? gl.R8 : gl.RGBA8,
          size,
          size,
          layers,
        );
      }
      checkGlAllocation(
        gl,
        texture,
        'textures',
        label,
        texels * layers * (icon ? 1 : 4),
      );
    } catch (error) {
      dropGlTexture(gl, texture);
      throw error;
    }
    gl.texParameteri(
      gl.TEXTURE_2D_ARRAY,
      gl.TEXTURE_MIN_FILTER,
      mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private grow(tier: number): ArrayStorage {
    const { gl } = this;
    const size = tiers[tier];
    const layers = this.allocation.capacity(tier);
    const old = this.arrays[tier];
    const mipLevels = tier === ICON_TIER ? 1 : Math.log2(size) + 1;
    const texture = this.createArray(
      size,
      layers,
      mipLevels,
      tier === ICON_TIER,
    );
    if (old != null) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reader);
      for (let mip = 0; mip < mipLevels; mip++) {
        const dim = size >> mip;
        for (let layer = 0; layer < old.layers; layer++) {
          gl.framebufferTextureLayer(
            gl.READ_FRAMEBUFFER,
            gl.COLOR_ATTACHMENT0,
            old.texture,
            mip,
            layer,
          );
          gl.copyTexSubImage3D(
            gl.TEXTURE_2D_ARRAY,
            mip,
            0,
            0,
            layer,
            0,
            0,
            dim,
            dim,
          );
        }
      }
      dropGlTexture(gl, old.texture);
    }
    const next = { texture, layers, mipLevels };
    this.arrays[tier] = next;
    return next;
  }

  private upload(entry: ImageEntry): boolean {
    const { gl } = this;
    const icon = entry.kind === IMAGE_KIND_SDF;
    const tier = icon ? ICON_TIER : entry.tier;
    const placement = this.allocation.alloc(entry.id, tier);
    if (placement == null) {
      this.setRow(entry.id, [0, 0, 0, 0]);
      return false;
    }
    const size = tiers[tier];
    const array = placement.grew ? this.grow(tier) : this.arrays[tier]!;
    const { layer } = placement;
    const w = Math.min(entry.width, size);
    const h = Math.min(entry.height, size);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, array.texture);
    if (w < size || h < size) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.writer);
      gl.framebufferTextureLayer(
        gl.DRAW_FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        array.texture,
        0,
        layer,
      );
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    }
    if (icon) {
      const grid = entry.data as SdfAlphaGrid;
      const sdf = computeSdf(grid.alpha, grid.width, grid.height);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        layer,
        w,
        h,
        1,
        gl.RED,
        gl.UNSIGNED_BYTE,
        sdf,
      );
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    } else {
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        layer,
        w,
        h,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        entry.data as ImageBitmap,
      );
      this.mipChain(array, size, layer);
    }
    this.setRow(entry.id, packImageTableRow(entry, tier, layer, w, h));
    return true;
  }

  private mipChain(array: ArrayStorage, size: number, layer: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reader);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.writer);
    for (let mip = 1; mip < array.mipLevels; mip++) {
      const src = size >> (mip - 1);
      const dst = size >> mip;
      gl.framebufferTextureLayer(
        gl.READ_FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        array.texture,
        mip - 1,
        layer,
      );
      gl.framebufferTextureLayer(
        gl.DRAW_FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        array.texture,
        mip,
        layer,
      );
      gl.blitFramebuffer(
        0,
        0,
        src,
        src,
        0,
        0,
        dst,
        dst,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
    }
  }

  /** Release both placeholders, copied tier storage and staging framebuffers. */
  destroy(): void {
    const { gl } = this;
    for (const array of this.arrays)
      if (array != null) dropGlTexture(gl, array.texture);
    dropGlTexture(gl, this.placeholder);
    dropGlTexture(gl, this.placeholderIcon);
    gl.deleteFramebuffer(this.reader);
    gl.deleteFramebuffer(this.writer);
  }
}
