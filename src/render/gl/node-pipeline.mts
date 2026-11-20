import { dropGlBuffer, uploadGlBuffer } from './ledger.mjs';
import type { FrameView } from './frame-view.mjs';
import { COL, GROUP_NODES } from '../../contract.mjs';
import type { ColumnId } from '../../contract.mjs';
import type { RenderStoreView } from '../host.mjs';
import { makeProgram } from './program.mjs';
import type { Program } from './program.mjs';
import type { GlImageArrays } from './image-arrays.mjs';
import type { RecordTextures } from './record-textures.mjs';
import { CHART_FRAGMENT, CHART_VERTEX } from './shaders/chart.mjs';
import { IMAGE_FRAGMENT, IMAGE_VERTEX } from './shaders/image.mjs';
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

const surfaceTextures = {
  ...layerTextures,
  borderWidths: COL.NODE_BORDER_WIDTH,
  borderGeometry: COL.NODE_BORDER_GEOM,
  opacities: COL.NODE_OPACITY,
};

interface NodeFrame extends FrameView {
  hidePx: number;
  nodeLodPx: number;
  imageMinPx: number;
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
  private image: Program | null = null;
  private chart: Program | null = null;

  /** Set up one indexed quad and the parent's instanced slot attribute. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const quad = gl.createBuffer();
    const parents = gl.createBuffer();
    if (vao == null || quad == null || parents == null) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, quad);
      dropGlBuffer(gl, parents);
      throw new Error('WebGL2 could not allocate node draw bindings');
    }

    this.vao = vao;
    this.quad = quad;
    this.parents = parents;
    gl.bindVertexArray(vao);
    try {
      uploadGlBuffer(
        gl,
        quad,
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint16Array([0, 1, 2, 2, 1, 3]),
        gl.STATIC_DRAW,
        'cy-gpu:node-quad',
      );
    } catch (error) {
      gl.deleteVertexArray(vao);
      dropGlBuffer(gl, quad);
      dropGlBuffer(gl, parents);
      throw error;
    }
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
    extra: Record<string, WebGLTexture | null> = {},
    arrays?: GlImageArrays,
  ) {
    const { gl } = this;
    const loc = (name: string) => program.uniforms.get(name) ?? null;
    gl.useProgram(program.handle);
    gl.bindVertexArray(this.vao);
    gl.uniform1ui(loc('rowMask'), mirror.layout.rowWidth - 1);
    gl.uniform1ui(loc('rowShift'), mirror.layout.rowShift);
    gl.uniform2f(loc('viewportPx'), frame.width, frame.height);
    gl.uniform2f(loc('panPx'), frame.panX, frame.panY);
    gl.uniform1f(loc('zoomDpr'), frame.zoomDpr);
    gl.uniform1i(loc('emphasisPass'), frame.emphasisPass);
    gl.uniform1i(
      loc('hasGradients'),
      Number(mirror.hasGradients(COL.NODE_GRADIENT)),
    );
    gl.uniform1f(loc('hidePx'), frame.hidePx);
    gl.uniform1f(loc('nodeLodPx'), frame.nodeLodPx);
    gl.uniform1f(loc('imageMinPx'), frame.imageMinPx);

    let unit = 0;
    const bind = (
      name: string,
      texture: WebGLTexture | null,
      target: number = gl.TEXTURE_2D,
    ): void => {
      const location = loc(name);
      if (location == null) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, texture);
      gl.uniform1i(location, unit++);
    };
    for (const [name, id] of Object.entries(columns)) {
      bind(name, mirror.column(id).texture);
    }
    bind('polyBlob', mirror.blob('poly').texture);
    for (const [name, texture] of Object.entries(extra)) bind(name, texture);
    if (arrays != null) {
      bind('tier0', arrays.texture(0), gl.TEXTURE_2D_ARRAY);
      bind('tier1', arrays.texture(1), gl.TEXTURE_2D_ARRAY);
      bind('tier2', arrays.texture(2), gl.TEXTURE_2D_ARRAY);
      bind('iconAtlas', arrays.texture(3), gl.TEXTURE_2D_ARRAY);
    }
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
    const depth = (this.depth ??= makeProgram(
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
    const body = (this.body ??= makeProgram(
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
    this.drawTier(order, slots);
  }

  private drawTier(order: Uint32Array | null, slots: number): void {
    const { gl } = this;
    if (order != null) {
      if (this.parentOrder !== order) {
        uploadGlBuffer(
          gl,
          this.parents,
          gl.ARRAY_BUFFER,
          order,
          gl.DYNAMIC_DRAW,
          'cy-gpu:parent-order',
        );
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

  /** Paint the registered image layers across visible nodes of this tier. */
  drawImages(
    mirror: TextureMirror,
    frame: NodeFrame,
    store: RenderStoreView,
    parent: boolean,
    arrays: GlImageArrays,
    records: RecordTextures,
  ): void {
    const order = parent ? store.parentOrder() : null;
    const slots = order?.length ?? store.highWater(GROUP_NODES);
    if (slots === 0) return;
    const { gl } = this;
    const program = (this.image ??= makeProgram(
      gl,
      IMAGE_VERTEX,
      IMAGE_FRAGMENT,
      'node images',
    ));
    this.setup(
      program,
      mirror,
      frame,
      { ...surfaceTextures, imageRefs: COL.NODE_IMAGE_REF },
      {
        imageBlob: mirror.blob('image').texture,
        imageTable: records.imageTable.texture,
      },
      arrays,
    );
    gl.uniform1i(program.uniforms.get('parentPass') ?? null, Number(parent));
    this.drawTier(order, slots);
  }

  /** Paint the packed chart records across visible nodes of this tier. */
  drawCharts(
    mirror: TextureMirror,
    frame: NodeFrame,
    store: RenderStoreView,
    parent: boolean,
  ): void {
    const order = parent ? store.parentOrder() : null;
    const slots = order?.length ?? store.highWater(GROUP_NODES);
    if (slots === 0) return;
    const { gl } = this;
    const program = (this.chart ??= makeProgram(
      gl,
      CHART_VERTEX,
      CHART_FRAGMENT,
      'node charts',
    ));
    this.setup(
      program,
      mirror,
      frame,
      { ...surfaceTextures, chartRefs: COL.NODE_CHART_REF },
      {
        chartBlob: mirror.blob('chart').texture,
      },
    );
    gl.uniform1i(program.uniforms.get('parentPass') ?? null, Number(parent));
    this.drawTier(order, slots);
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
    const layer = (this.layer ??= makeProgram(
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
    dropGlBuffer(gl, this.quad);
    dropGlBuffer(gl, this.parents);
    for (const program of [
      this.body,
      this.depth,
      this.layer,
      this.image,
      this.chart,
    ]) {
      gl.deleteProgram(program?.handle ?? null);
    }
  }
}
