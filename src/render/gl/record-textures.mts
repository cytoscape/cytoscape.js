import { GLYPH_WORDS } from '../glyph-buffer.mjs';
import { IMAGE_TABLE_STRIDE } from '../image-arrays.mjs';
import { DataTexture } from './data-texture.mjs';
import type { TextureLayout } from './data-texture.mjs';

/**
 * Textures for the renderer-owned record streams. Their producers send
 * whole backing arrays plus an optional dirty range in records.
 */
export class RecordTextures {
  /** Glyph owner and geometry words. */
  readonly glyphs: DataTexture;
  /** Per-slot label visibility gate. */
  readonly labelGate: DataTexture;
  /** Image tier, layer and dimension words. */
  readonly imageTable: DataTexture;

  /** Set up descriptors for renderer-owned records. */
  constructor(gl: WebGL2RenderingContext, layout: TextureLayout) {
    this.glyphs = new DataTexture(gl, layout, 4, true, 'cy-gpu:glyphs');
    this.labelGate = new DataTexture(gl, layout, 1, false, 'cy-gpu:label-gate');
    this.imageTable = new DataTexture(
      gl,
      layout,
      4,
      true,
      'cy-gpu:image-table',
    );
  }

  /**
   * Glyph fields stay densely packed as 18 mixed words. An odd glyph
   * starts halfway into an RGBA texel; a glyph touches five texels.
   */
  syncGlyphs(
    words: Uint32Array,
    first = 0,
    end = words.length / GLYPH_WORDS,
  ): void {
    this.glyphs.sync(words, first * GLYPH_WORDS, end * GLYPH_WORDS);
  }

  /** Copy the declutter gate's float values. */
  syncLabelGate(values: Float32Array, first = 0, end = values.length): void {
    this.labelGate.sync(values, first, end);
  }

  /** Copy the image mapping and dimension words, four per registry ID. */
  syncImageTable(
    words: Uint32Array,
    first = 0,
    end = words.length / IMAGE_TABLE_STRIDE,
  ): void {
    this.imageTable.sync(
      words,
      first * IMAGE_TABLE_STRIDE,
      end * IMAGE_TABLE_STRIDE,
    );
  }

  /** Release the record textures. */
  destroy(): void {
    this.glyphs.destroy();
    this.labelGate.destroy();
    this.imageTable.destroy();
  }
}
