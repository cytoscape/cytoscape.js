import { dropGlBuffer, uploadGlBuffer } from './ledger.mjs';
import type { FrameView } from './frame-view.mjs';
import { COL } from '../../contract.mjs';
import type { ColumnId } from '../../contract.mjs';
import { CURVE_SEGS } from '../../curve-geometry.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import { arrowFragment, arrowVertex } from './shaders/arrow.mjs';
import { EDGE_PICK_FRAGMENT } from './shaders/pick.mjs';
import {
  CURVED_LAYER_FRAGMENT,
  CURVED_LAYER_VERTEX,
  CURVED_STROKE_VERTEX,
} from './shaders/curved-edge.mjs';
import { edgeFragment, EDGE_VERTEX } from './shaders/edge.mjs';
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

/** View transform and conservative scene bounds used by edge passes. */
export interface EdgeFrame extends FrameView {
  edgeWidthFloor: number;
  edgeDim: number;
  haystackSlack: number;
  curveSlack: number;
  arrowScaleMax: number;
  arrowWidthMax: number;
  pickPadPx?: number;
}

/** Indexed strokes, casing, edge layers and arrowhead quads. */
export class EdgePipeline {
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private line: Program | null = null;
  private arrows: (Program | null)[] = [null, null];
  private curvedLayer: Program | null = null;
  private curvedStrokes: (Program | null)[] = [null, null];
  private pickStrokes: (Program | null)[] = [null, null];
  private pickArrows: (Program | null)[] = [null, null];

  /** Create the instanced draw bindings, with programs linked on use. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const quad = gl.createBuffer();
    if (vao == null || quad == null) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, quad);
      throw new Error('WebGL2 could not allocate edge draw bindings');
    }
    this.vao = vao;
    this.quad = quad;
    gl.bindVertexArray(vao);
    const indices = new Uint16Array(CURVE_SEGS * 6);
    for (let step = 0; step < CURVE_SEGS; step++) {
      const base = step * 4;
      indices.set(
        [base, base + 1, base + 2, base + 2, base + 1, base + 3],
        step * 6,
      );
    }
    try {
      uploadGlBuffer(
        gl,
        quad,
        gl.ELEMENT_ARRAY_BUFFER,
        indices,
        gl.STATIC_DRAW,
        'cy-gpu:edge-quad',
      );
    } catch (error) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, quad);
      throw error;
    }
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
    gl.uniform2f(loc('viewportPx'), frame.width, frame.height);
    gl.uniform2f(loc('panPx'), frame.panX, frame.panY);
    gl.uniform1f(loc('zoomDpr'), frame.zoomDpr);
    gl.uniform1i(loc('emphasisPass'), frame.emphasisPass);
    gl.uniform1i(
      loc('hasGradients'),
      Number(mirror.hasGradients(COL.EDGE_GRADIENT)),
    );
    gl.uniform1f(loc('edgeWidthFloor'), frame.edgeWidthFloor);
    gl.uniform1f(loc('edgeDim'), frame.edgeDim);
    gl.uniform1f(loc('haystackSlack'), frame.haystackSlack);
    gl.uniform1f(loc('curveSlack'), frame.curveSlack);
    gl.uniform1f(loc('arrowScaleMax'), frame.arrowScaleMax);
    gl.uniform1f(loc('arrowWidthMax'), frame.arrowWidthMax);
    gl.uniform1i(loc('pickMode'), Number(frame.pickPadPx != null));
    gl.uniform1f(loc('pickPadPx'), frame.pickPadPx ?? 0);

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
    texture('curveBlob', mirror.blob('curve').texture);
  }

  private draw(
    count: number,
    steps = 1,
    writeDepth = false,
    pick = false,
  ): void {
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(writeDepth);
    gl.depthFunc(pick ? gl.LEQUAL : gl.LESS);
    gl.bindVertexArray(this.vao);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      steps * 6,
      gl.UNSIGNED_SHORT,
      0,
      count,
    );
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Draw a curved underlay or overlay with an equal-depth capsule union. */
  drawCurvedLayer(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    pass: 'underlay' | 'overlay',
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const program = (this.curvedLayer ??= makeProgram(
      gl,
      CURVED_LAYER_VERTEX,
      CURVED_LAYER_FRAGMENT,
      'curved edge layers',
    ));
    const underlay = pass === 'underlay';
    this.bind(program, mirror, frame, {
      ...geometryColumns,
      layerRecord: underlay ? COL.EDGE_UNDERLAY : COL.EDGE_OVERLAY,
    });
    gl.uniform1i(program.uniforms.get('edgePass') ?? null, underlay ? 2 : 3);
    this.draw(slots, CURVE_SEGS, true);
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
      edgeFragment(),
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

  /** Draw the line and optional casing of each curved edge in slot order. */
  drawCurvedStrokes(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    cased: boolean,
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const fold = mirror.curvePaint.translucent();
    const program = (this.curvedStrokes[Number(fold)] ??= makeProgram(
      gl,
      CURVED_STROKE_VERTEX,
      edgeFragment(fold),
      'curved edge strokes',
    ));
    this.bind(program, mirror, frame, {
      ...lineColumns,
      layerRecord: COL.EDGE_CASING,
    });
    gl.uniform1i(program.uniforms.get('edgePass') ?? null, cased ? 1 : 0);
    this.draw(cased ? slots * 2 : slots, CURVE_SEGS, fold);
  }

  /** Draw the selected endpoint or midpoint arrowheads. */
  drawArrows(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    end: 0 | 1 | 2 | 3,
    curved = false,
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const pick = frame.pickPadPx != null;
    const programs = pick ? this.pickArrows : this.arrows;
    const arrow = (programs[Number(curved)] ??= makeProgram(
      gl,
      arrowVertex(curved),
      arrowFragment(pick),
      curved ? 'curved arrows' : 'straight arrows',
    ));
    this.bind(arrow, mirror, frame, {
      ...arrowColumns,
      arrowColors: arrowColorColumns[end],
    });
    gl.uniform1ui(arrow.uniforms.get('arrowEnd') ?? null, end);
    this.draw(slots, 1, pick, pick);
  }

  /** Draw the same line intervals into the nearest-wins pick tile. */
  drawPickStrokes(
    mirror: TextureMirror,
    frame: EdgeFrame,
    slots: number,
    curved: boolean,
  ): void {
    if (slots === 0) return;
    const { gl } = this;
    const program = (this.pickStrokes[Number(curved)] ??= makeProgram(
      gl,
      curved ? CURVED_STROKE_VERTEX : EDGE_VERTEX,
      EDGE_PICK_FRAGMENT,
      curved ? 'curved edge pick' : 'straight edge pick',
    ));
    this.bind(program, mirror, frame, geometryColumns);
    gl.uniform1i(program.uniforms.get('edgePass') ?? null, 0);
    this.draw(slots, curved ? CURVE_SEGS : 1, true, true);
  }

  /** Release the draw bindings and any programs linked on this context. */
  destroy(): void {
    this.gl.deleteVertexArray(this.vao);
    dropGlBuffer(this.gl, this.quad);
    this.gl.deleteProgram(this.line?.handle ?? null);
    this.gl.deleteProgram(this.curvedLayer?.handle ?? null);
    for (const program of [
      ...this.arrows,
      ...this.curvedStrokes,
      ...this.pickArrows,
      ...this.pickStrokes,
    ])
      this.gl.deleteProgram(program?.handle ?? null);
  }
}
