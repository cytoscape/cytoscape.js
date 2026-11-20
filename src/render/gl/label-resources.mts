import { checkGlAllocation, dropGlTexture } from './ledger.mjs';
import { GlyphAtlasRaster } from '../glyph-atlas.mjs';
import { GlyphRunBuffer } from '../glyph-buffer.mjs';
import type { GlyphBufferTarget } from '../glyph-buffer.mjs';
import type { RenderStoreView } from '../host.mjs';
import { LabelLayout } from '../label-layer.mjs';
import { DataTexture } from './data-texture.mjs';
import type { TextureLayout } from './data-texture.mjs';

export type GlLabelLayout = LabelLayout<
  GlyphAtlasRaster<WebGLTexture>,
  GlyphRunBuffer<DataTexture>
>;

/** Connect shared glyph layout and rasterization to native GL texture storage. */
export function createGlLabelLayout(
  gl: WebGL2RenderingContext,
  layout: TextureLayout,
  store: RenderStoreView,
): GlLabelLayout {
  const atlas = new GlyphAtlasRaster<WebGLTexture>({
    create: (edge) => {
      const texture = gl.createTexture();
      try {
        if (texture != null) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, edge, edge);
        }
        checkGlAllocation(
          gl,
          texture,
          'textures',
          'cy-gpu:glyph-atlas',
          edge * edge,
        );
      } catch (error) {
        dropGlTexture(gl, texture);
        throw error;
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    },
    write: (texture, x, y, width, height, bytes) => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        width,
        height,
        gl.RED,
        gl.UNSIGNED_BYTE,
        bytes,
      );
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    },
    destroy: (texture) => dropGlTexture(gl, texture),
  });

  const target: GlyphBufferTarget<DataTexture> = {
    create: () => new DataTexture(gl, layout, 4, true, 'cy-gpu:glyphs'),
    write: (stream, words, start, end) => stream.sync(words, start, end),
    retire: (stream) => stream.destroy(),
    destroy: (stream) => stream.destroy(),
  };
  return new LabelLayout(store, atlas, () => new GlyphRunBuffer(target));
}
