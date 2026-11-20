import { dropGlBuffer, uploadGlBuffer } from './ledger.mjs';
import type { FrameView } from './frame-view.mjs';
import { COL } from '../../contract.mjs';
import type { ColumnId } from '../../contract.mjs';
import type { DataTexture } from './data-texture.mjs';
import type { GlLabelLayout } from './label-resources.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import { labelFragment, labelVertex } from './shaders/label.mjs';
import type { TextureMirror } from './texture-mirror.mjs';

const nodeColumns: Record<string, ColumnId> = {
  nodePositions: COL.NODE_POSITION,
  nodeFlags: COL.NODE_FLAGS,
  nodeOpacities: COL.NODE_OPACITY,
};
const edgeColumns: Record<string, ColumnId> = {
  nodePositions: COL.NODE_POSITION,
  nodeFlags: COL.NODE_FLAGS,
  nodeOuterGeometry: COL.NODE_OUTER_GEOM,
  edgeFlags: COL.EDGE_FLAGS,
  edgeWidths: COL.EDGE_WIDTH,
  curveParams: COL.EDGE_CURVE_PARAMS,
};

interface LabelFrame extends FrameView {
  labelFadePx: number;
  labelMinPx: number;
}

/** Indexed label quads sampling the shared glyph stream and R8 atlas. */
export class LabelPipeline {
  private readonly vao: WebGLVertexArrayObject;
  private readonly indices: WebGLBuffer;
  private readonly programs: (Program | null)[] = [null, null, null, null];

  /** Allocate the instanced quad index bindings. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const indices = gl.createBuffer();
    if (vao == null || indices == null) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, indices);
      throw new Error('WebGL2 could not allocate label draw bindings');
    }
    this.vao = vao;
    this.indices = indices;
    gl.bindVertexArray(vao);
    try {
      uploadGlBuffer(
        gl,
        indices,
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint16Array([0, 1, 2, 2, 1, 3]),
        gl.STATIC_DRAW,
        'cy-gpu:label-quad',
      );
    } catch (error) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, indices);
      throw error;
    }
    gl.bindVertexArray(null);
  }

  /** Draw all outline streams under the four fill streams. */
  draw(
    mirror: TextureMirror,
    labels: GlLabelLayout,
    gate: DataTexture,
    frame: LabelFrame,
  ): void {
    const { gl } = this;
    const streams = [
      labels.glyphs,
      labels.edgeGlyphs,
      labels.sourceGlyphs,
      labels.targetGlyphs,
    ];
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);

    for (const outline of [true, false]) {
      for (const [role, stream] of streams.entries()) {
        if (stream.highWater === 0 || (outline && !stream.hasOutline()))
          continue;
        const edge = role > 0;
        const key = (edge ? 2 : 0) + Number(outline);
        const program = (this.programs[key] ??= makeProgram(
          gl,
          labelVertex(edge),
          labelFragment(outline),
          `${edge ? 'edge' : 'node'} label ${outline ? 'outline' : 'fill'}`,
        ));
        const loc = (name: string) => program.uniforms.get(name) ?? null;
        gl.useProgram(program.handle);
        gl.uniform1ui(loc('rowMask'), mirror.layout.rowWidth - 1);
        gl.uniform1ui(loc('rowShift'), mirror.layout.rowShift);
        gl.uniform2f(loc('viewportPx'), frame.width, frame.height);
        gl.uniform2f(loc('panPx'), frame.panX, frame.panY);
        gl.uniform1f(loc('zoomDpr'), frame.zoomDpr);
        gl.uniform1i(loc('emphasisPass'), frame.emphasisPass);
        gl.uniform1f(loc('labelFadePx'), frame.labelFadePx);
        gl.uniform1f(loc('labelMinPx'), frame.labelMinPx);

        let unit = 0;
        const texture = (name: string, handle: WebGLTexture | null): void => {
          const location = loc(name);
          if (location == null) return;
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, handle);
          gl.uniform1i(location, unit++);
        };
        texture('glyphRecords', stream.buffer().texture);
        texture('glyphAtlas', labels.atlas.texture);
        for (const [name, id] of Object.entries(
          edge ? edgeColumns : nodeColumns,
        )) {
          texture(name, mirror.column(id).texture);
        }
        if (edge) {
          texture('curveBlob', mirror.blob('curve').texture);
          texture('polyBlob', mirror.blob('poly').texture);
        } else {
          texture('labelGate', gate.texture);
        }
        gl.drawElementsInstanced(
          gl.TRIANGLES,
          6,
          gl.UNSIGNED_SHORT,
          0,
          stream.highWater,
        );
      }
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Release the quad geometry and any programs linked on this context. */
  destroy(): void {
    this.gl.deleteVertexArray(this.vao);
    dropGlBuffer(this.gl, this.indices);
    for (const program of this.programs)
      this.gl.deleteProgram(program?.handle ?? null);
  }
}
