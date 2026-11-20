import { COL } from '../../contract.mjs';
import type { ColumnId } from '../../contract.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import { ARROW_FRAGMENT, ARROW_VERTEX } from './shaders/arrow.mjs';
import { EDGE_FRAGMENT, EDGE_VERTEX } from './shaders/edge.mjs';
import type { TextureMirror } from './texture-mirror.mjs';

const geometryColumns = {
  edgeEndpoints: COL.EDGE_ENDPOINTS,
  edgeWidths: COL.EDGE_WIDTH,
  edgeFlags: COL.EDGE_FLAGS,
  nodeFlags: COL.NODE_FLAGS,
  nodeOuterGeometry: COL.NODE_OUTER_GEOM,
  nodePositions: COL.NODE_POSITION,
  curveParams: COL.EDGE_CURVE_PARAMS,
};

const lineColumns = {
  ...geometryColumns,
  lineColors: COL.EDGE_LINE_COLOR,
  edgeOpacities: COL.EDGE_OPACITY,
  lineStyles: COL.EDGE_LINE_STYLE,
  dashPatterns: COL.EDGE_DASH_PATTERN,
  dashMetas: COL.EDGE_DASH_META,
  edgeGradients: COL.EDGE_GRADIENT,
};

const arrowColumns = {
  ...geometryColumns,
  arrowShapes: COL.EDGE_ARROW_SHAPES,
  arrowWidths: COL.EDGE_ARROW_WIDTHS,
};

const arrowColorColumns = [
  COL.EDGE_TARGET_ARROW,
  COL.EDGE_SOURCE_ARROW,
  COL.EDGE_MID_TARGET_ARROW,
  COL.EDGE_MID_SOURCE_ARROW,
] as const;

/** View transform and conservative scene bounds used by straight edges. */
export interface EdgeFrame {
  panX: number;
  panY: number;
  zoomDpr: number;
  edgeWidthFloor: number;
  edgeDim: number;
  haystackSlack: number;
  arrowScaleMax: number;
  arrowWidthMax: number;
}

/** Indexed straight strokes, caps, casing and arrowhead quads. */
export class StraightEdgePipeline {
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private line: Program | null = null;
  private arrow: Program | null = null;

  /** Create the instanced draw bindings, with programs linked on use. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const quad = gl.createBuffer();
    if (vao == null || quad == null) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(quad);
      throw new Error('WebGL2 could not allocate edge draw bindings');
    }
    this.vao = vao;
    this.quad = quad;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array([0, 1, 2, 2, 1, 3]),
      gl.STATIC_DRAW,
    );
    gl.bindVertexArray(null);
  }

  private bind(
    program: Program,
    mirror: TextureMirror,
    frame: EdgeFrame,
    columns: Record<string, ColumnId>,
  ) {
    const { gl } = this;
    const loc = (name: string) => program.uniforms.get(name) ?? null;
    gl.useProgram(program.handle);
    gl.uniform1ui(loc('rowMask'), mirror.layout.rowWidth - 1);
    gl.uniform1ui(loc('rowShift'), mirror.layout.rowShift);
    gl.uniform2f(
      loc('viewportPx'),
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
    );
    gl.uniform2f(loc('panPx'), frame.panX, frame.panY);
    gl.uniform1f(loc('zoomDpr'), frame.zoomDpr);
    gl.uniform1f(loc('edgeWidthFloor'), frame.edgeWidthFloor);
    gl.uniform1f(loc('edgeDim'), frame.edgeDim);
    gl.uniform1f(loc('haystackSlack'), frame.haystackSlack);
    gl.uniform1f(loc('arrowScaleMax'), frame.arrowScaleMax);
    gl.uniform1f(loc('arrowWidthMax'), frame.arrowWidthMax);

    let unit = 0;
    const texture = (name: string, handle: WebGLTexture | null): void => {
      const location = loc(name);
      if (location == null) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, handle);
      gl.uniform1i(location, unit++);
    };
    for (const [name, id] of Object.entries(columns))
      texture(name, mirror.column(id).texture);
    texture('polyBlob', mirror.blob('poly').texture);
  }

  private draw(count: number): void {
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(this.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, count);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Draw a stroke stream, doubling its instances to interleave casing. */
  drawStrokes(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    pass: 'line' | 'cased' | 'underlay' | 'overlay',
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const line = (this.line ??= makeProgram(
      gl,
      EDGE_VERTEX,
      EDGE_FRAGMENT,
      'straight edges',
    ));
    const mode =
      pass === 'line' ? 0 : pass === 'cased' ? 1 : pass === 'underlay' ? 2 : 3;
    const layerRecord =
      pass === 'cased'
        ? COL.EDGE_CASING
        : pass === 'underlay'
          ? COL.EDGE_UNDERLAY
          : COL.EDGE_OVERLAY;
    this.bind(line, mirror, frame, { ...lineColumns, layerRecord });
    gl.uniform1i(line.uniforms.get('edgePass') ?? null, mode);
    this.draw(pass === 'cased' ? slots * 2 : slots);
  }

  /** Draw the selected endpoint or midpoint arrowheads. */
  drawArrows(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    end: 0 | 1 | 2 | 3,
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const arrow = (this.arrow ??= makeProgram(
      gl,
      ARROW_VERTEX,
      ARROW_FRAGMENT,
      'straight arrows',
    ));
    this.bind(arrow, mirror, frame, {
      ...arrowColumns,
      arrowColors: arrowColorColumns[end],
    });
    gl.uniform1ui(arrow.uniforms.get('arrowEnd') ?? null, end);
    this.draw(slots);
  }

  /** Release the draw bindings and any programs linked on this context. */
  destroy(): void {
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.quad);
    this.gl.deleteProgram(this.line?.handle ?? null);
    this.gl.deleteProgram(this.arrow?.handle ?? null);
  }
}
