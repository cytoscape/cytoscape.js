import { COL, GROUP_NODES } from '../../contract.mjs';
import type { ColumnId } from '../../contract.mjs';
import type { RenderStoreView } from '../host.mjs';
import { linkProgram } from './program.mjs';
import { LAYER_FRAGMENT, LAYER_VERTEX } from './shaders/node-layer.mjs';
import {
  NODE_DEPTH_FRAGMENT,
  NODE_FRAGMENT,
  NODE_VERTEX,
} from './shaders/node.mjs';
import type { TextureMirror } from './texture-mirror.mjs';

const bodyTextures = {
  positions: COL.NODE_POSITION,
  sizes: COL.NODE_SIZE,
  flags: COL.NODE_FLAGS,
  fillColors: COL.NODE_FILL_COLOR,
  borderColors: COL.NODE_BORDER_COLOR,
  borderWidths: COL.NODE_BORDER_WIDTH,
  opacities: COL.NODE_OPACITY,
  gradients: COL.NODE_GRADIENT,
  ghosts: COL.NODE_GHOST,
  borderGeometry: COL.NODE_BORDER_GEOM,
  dashPatterns: COL.NODE_BORDER_DASH,
  dashMeta: COL.NODE_BORDER_DASH_META,
} satisfies Record<string, ColumnId>;

const layerTextures = {
  positions: COL.NODE_POSITION,
  sizes: COL.NODE_SIZE,
  flags: COL.NODE_FLAGS,
};

interface NodeFrame {
  panX: number;
  panY: number;
  zoomDpr: number;
  hidePx: number;
  nodeLodPx: number;
}

interface Program {
  handle: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation>;
}

function program(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  label: string,
): Program {
  const handle = linkProgram(gl, vertex, fragment, label);
  const uniforms = new Map<string, WebGLUniformLocation>();
  const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(handle, i)?.name;
    if (name == null) continue;
    const location = gl.getUniformLocation(handle, name);
    if (location != null) uniforms.set(name, location);
  }
  return { handle, uniforms };
}

/** Instanced node body, depth and node-layer passes over the model mirror. */
export class NodePipeline {
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly parents: WebGLBuffer;
  private parentOrder: Uint32Array | null = null;
  private body: Program | null = null;
  private depth: Program | null = null;
  private layer: Program | null = null;

  /** Set up one indexed quad and the parent's instanced slot attribute. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const quad = gl.createBuffer();
    const parents = gl.createBuffer();
    if (vao == null || quad == null || parents == null) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(quad);
      gl.deleteBuffer(parents);
      throw new Error('WebGL2 could not allocate node draw bindings');
    }

    this.vao = vao;
    this.quad = quad;
    this.parents = parents;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array([0, 1, 2, 2, 1, 3]),
      gl.STATIC_DRAW,
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, parents);
    gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
  }

  private setup(
    program: Program,
    mirror: TextureMirror,
    frame: NodeFrame,
    columns: Record<string, ColumnId>,
  ) {
    const { gl } = this;
    const loc = (name: string) => program.uniforms.get(name) ?? null;
    gl.useProgram(program.handle);
    gl.bindVertexArray(this.vao);
    gl.uniform1ui(loc('rowMask'), mirror.layout.rowWidth - 1);
    gl.uniform1ui(loc('rowShift'), mirror.layout.rowShift);
    gl.uniform2f(
      loc('viewportPx'),
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
    );
    gl.uniform2f(loc('panPx'), frame.panX, frame.panY);
    gl.uniform1f(loc('zoomDpr'), frame.zoomDpr);
    gl.uniform1f(loc('hidePx'), frame.hidePx);
    gl.uniform1f(loc('nodeLodPx'), frame.nodeLodPx);

    let unit = 0;
    const bind = (name: string, texture: WebGLTexture | null): void => {
      const location = loc(name);
      if (location == null) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(location, unit++);
    };
    for (const [name, id] of Object.entries(columns)) {
      bind(name, mirror.column(id).texture);
    }
    bind('polyBlob', mirror.blob('poly').texture);
  }

  private draw(instances: number): void {
    const { gl } = this;
    gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, instances);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Seed depth with the interior of opaque on-screen leaf nodes. */
  drawDepth(
    mirror: TextureMirror,
    frame: NodeFrame,
    store: RenderStoreView,
  ): void {
    const slots = store.highWater(GROUP_NODES);
    if (slots === 0) return;
    const { gl } = this;
    const depth = (this.depth ??= program(
      gl,
      NODE_VERTEX,
      NODE_DEPTH_FRAGMENT,
      'node depth',
    ));
    this.setup(depth, mirror, frame, bodyTextures);
    gl.uniform1i(depth.uniforms.get('nodePass') ?? null, 3);
    gl.vertexAttribI4ui(0, 0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    gl.colorMask(false, false, false, false);
    this.draw(slots);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
  }

  /** Draw bodies, the parent permutation, or shifted ghosts. */
  drawBodies(
    mirror: TextureMirror,
    frame: NodeFrame,
    store: RenderStoreView,
    kind: 'leaf' | 'parents' | 'ghosts',
  ): void {
    const { gl } = this;
    const order = kind === 'parents' ? store.parentOrder() : null;
    const slots = order?.length ?? store.highWater(GROUP_NODES);
    if (slots === 0) return;
    const body = (this.body ??= program(
      gl,
      NODE_VERTEX,
      NODE_FRAGMENT,
      'node paint',
    ));
    gl.disable(gl.DEPTH_TEST);
    this.setup(body, mirror, frame, bodyTextures);
    gl.uniform1i(
      body.uniforms.get('nodePass') ?? null,
      order != null ? 1 : kind === 'ghosts' ? 2 : 0,
    );
    if (order != null) {
      if (this.parentOrder !== order) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.parents);
        gl.bufferData(gl.ARRAY_BUFFER, order, gl.DYNAMIC_DRAW);
        this.parentOrder = order;
      }
      gl.enableVertexAttribArray(0);
    } else {
      gl.vertexAttribI4ui(0, 0, 0, 0, 0);
    }
    this.draw(slots);
    if (order != null) {
      gl.bindVertexArray(this.vao);
      gl.disableVertexAttribArray(0);
      gl.bindVertexArray(null);
    }
  }

  /** Draw the chosen styled layer over or underneath the bodies. */
  drawLayer(
    mirror: TextureMirror,
    frame: NodeFrame,
    store: RenderStoreView,
    underlay: boolean,
  ): void {
    const slots = store.highWater(GROUP_NODES);
    if (slots === 0) return;
    const { gl } = this;
    const layer = (this.layer ??= program(
      gl,
      LAYER_VERTEX,
      LAYER_FRAGMENT,
      'node layer',
    ));
    this.setup(layer, mirror, frame, {
      ...layerTextures,
      layers: underlay ? COL.NODE_UNDERLAY : COL.NODE_OVERLAY,
    });
    if (underlay) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.depthFunc(gl.LESS);
    } else {
      gl.disable(gl.DEPTH_TEST);
    }
    this.draw(slots);
    gl.disable(gl.DEPTH_TEST);
  }

  /** Drop all program and draw bindings for the old context. */
  destroy(): void {
    const { gl } = this;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.parents);
    for (const program of [this.body, this.depth, this.layer]) {
      gl.deleteProgram(program?.handle ?? null);
    }
  }
}
