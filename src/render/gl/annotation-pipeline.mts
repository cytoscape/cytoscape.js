import type { AnnotationView } from '../../annotation-view.mjs';
import { AnnotationRecords } from '../annotation-records.mjs';
import type { GlyphAtlasRaster } from '../glyph-atlas.mjs';
import { DataTexture } from './data-texture.mjs';
import type { TextureLayout } from './data-texture.mjs';
import type { GlImageArrays } from './image-arrays.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import type { RecordTextures } from './record-textures.mjs';
import {
  ANNOTATION_FRAGMENT,
  ANNOTATION_VERTEX,
} from './shaders/annotation.mjs';
import type { TextureMirror } from './texture-mirror.mjs';

/** Native direct drawing of the shared annotation instance stream. */
export class GlAnnotationPipeline {
  private readonly records = new AnnotationRecords();
  private readonly storage: DataTexture;
  private program: Program | null = null;

  /** Set up the instance texture using the mirror layout. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly layout: TextureLayout,
  ) {
    this.storage = new DataTexture(
      gl,
      layout,
      4,
      false,
      'cy-gpu:annotation-instances',
    );
  }

  /** Refresh the GPU stream when authoring, attachments or caption metrics change. */
  prepare(
    views: AnnotationView[],
    atlas: GlyphAtlasRaster<WebGLTexture>,
  ): void {
    const words = this.records.prepare(views, atlas);
    if (words == null || words.length === 0) return;
    this.storage.sync(words);
  }

  /** Draw an annotation layer at the existing position in the scene order. */
  draw(
    layer: 'background' | 'foreground',
    frame: [number, number, number, number, number],
    atlas: GlyphAtlasRaster<WebGLTexture>,
    images: GlImageArrays,
    records: RecordTextures,
    mirror: TextureMirror,
    imagePaint: boolean,
  ): void {
    const visible = this.records.visible(layer, frame);
    if (visible.length === 0) return;
    const { gl } = this;
    const program = (this.program ??= makeProgram(
      gl,
      ANNOTATION_VERTEX,
      ANNOTATION_FRAGMENT,
      'annotations',
    ));
    const loc = (name: string) => program.uniforms.get(name) ?? null;
    gl.useProgram(program.handle);
    gl.uniform1ui(loc('rowMask'), this.layout.rowWidth - 1);
    gl.uniform1ui(loc('rowShift'), this.layout.rowShift);
    gl.uniform2f(loc('viewportPx'), frame[0], frame[1]);
    gl.uniform2f(loc('panPx'), frame[2], frame[3]);
    gl.uniform1f(loc('zoomDpr'), frame[4]);
    gl.uniform1i(loc('imagePaint'), Number(imagePaint));
    const textures = [
      ['annotationRecords', gl.TEXTURE_2D, this.storage.texture],
      ['glyphAtlas', gl.TEXTURE_2D, atlas.texture],
      ['imageTable', gl.TEXTURE_2D, records.imageTable.texture],
      ['polyBlob', gl.TEXTURE_2D, mirror.blob('poly').texture],
      ['tier0', gl.TEXTURE_2D_ARRAY, images.texture(0)],
      ['tier1', gl.TEXTURE_2D_ARRAY, images.texture(1)],
      ['tier2', gl.TEXTURE_2D_ARRAY, images.texture(2)],
    ] as const;
    for (let unit = 0; unit < textures.length; unit++) {
      const [name, target, texture] = textures[unit];
      if (loc(name) == null) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, texture);
      gl.uniform1i(loc(name), unit);
    }
    if (layer === 'background') {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
    }
    // quadCorner derives vertices from indices. The buffer stores no vertex data.
    for (const { first, count } of visible) {
      gl.uniform1ui(loc('firstInstance'), first);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Release the program and the packed instance storage. */
  destroy(): void {
    this.storage.destroy();
    this.gl.deleteProgram(this.program?.handle ?? null);
  }
}
