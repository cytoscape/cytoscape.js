import { CURVED_EDGE_SHADER } from './shaders.mjs';
import { PICK_DEPTH_STENCIL } from './picking.mjs';
import { createQuadStripIndexBuffer } from './quad-index.mjs';
import { SHADER_STAGE } from '../gpu/webgpu-constants.mjs';
import { DEPTH_FORMAT, PREMULTIPLIED_BLEND } from './node-pipeline.mjs';
import { CURVE_SEGS } from '../curve-geometry.mjs';
import type { ColumnMirror } from './column-mirror.mjs';
import { PAIRED_ARGS_OFFSET } from './cull.mjs';
import type { CulledGroup } from './cull.mjs';
import type { ColumnId } from '../contract.mjs';
import { COL } from '../contract.mjs';
import { lazyRenderPipeline } from './lazy-pipeline.mjs';

/**
 * Curved-edge render + picking pipelines (round 12a): one instance per
 * curved edge, drawn as a strip of CURVE_SEGS quads whose vertex shader
 * evaluates the curve from live positions + per-edge params (see
 * CURVED_EDGE_SHADER).  The vertex stage binds 6 columns + the curve
 * param blob + the visible list — exactly WebGPU's base
 * 8-storage-buffer budget (node size and border ride the derived
 * node.outerHalf column); the paint columns bind fragment-only (flat
 * instance fetch).
 */

/** vertex-stage columns, bindings 1..6 (0 is the Frame uniform; the
 * curve param blob binds at 7) */
const VERTEX_COLUMNS: ColumnId[] = [
  COL.EDGE_ENDPOINTS,
  COL.EDGE_WIDTH,
  COL.NODE_POSITION,
  COL.NODE_OUTER_GEOM,
  COL.EDGE_CURVE_PARAMS,
];

/** fragment-stage columns, bindings 8..10 */
const FRAGMENT_COLUMNS: ColumnId[] = [
  COL.EDGE_LINE_COLOR,
  COL.EDGE_OPACITY,
  COL.EDGE_LINE_STYLE,
  // per-edge dash pattern/offset/cap (round 13 B3)
  COL.EDGE_DASH_PATTERN,
  COL.EDGE_DASH_META,
];

export class CurvedEdgePipeline {
  private pipeline: GPURenderPipeline;
  private foldPipeline: () => GPURenderPipeline;
  private pickPipeline: () => GPURenderPipeline;
  /** the layer strokes (round 13 A2), one per layer since round 88 */
  private underlayPipeline: () => GPURenderPipeline;
  private overlayPipeline: () => GPURenderPipeline;
  /** the paired casing-then-line draw (round 124.4) */
  private casedPipeline: () => GPURenderPipeline;
  private casedFoldPipeline: () => GPURenderPipeline;
  private layerBindLayout: GPUBindGroupLayout;
  /** the cased draw's layout: the fused vertex set plus the paint set */
  private casedBindLayout: GPUBindGroupLayout;
  private bindLayout: GPUBindGroupLayout;
  private stripIndex: GPUBuffer;
  /** one cached bind group per uniform buffer (render frame vs pick frame) */
  private bindGroups: Map<
    GPUBuffer,
    Map<string, { group: GPUBindGroup; version: number }>
  >;

  /**
   * Compiles the curved-edge shader, allocates the CURVE_SEGS-quad strip
   * index buffer and builds the scene, pick and layer pipelines.  Two
   * bind group layouts are needed rather than one: the layer draw binds
   * its layer record where the scene draw binds the paint columns, and
   * its vertex stage swaps the two node-geometry columns for the fused
   * node.outerGeom (round 58) so edge.width — the arrow-trim word —
   * fits the 8-storage-buffer budget, since a layout entry counts even
   * when the shader never reads it.
   *
   * @param device — the device that owns the pipelines and strip index
   * @param format — the scene colour target's format (the pick target is
   * always r32uint)
   * @param visibleLayout — the curved-edge culler's @group(1) layout
   */
  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    visibleLayout: GPUBindGroupLayout,
  ) {
    const module = device.createShaderModule({
      label: 'cy-gpu:curved-edge-shader',
      code: CURVED_EDGE_SHADER,
    });

    this.stripIndex = createQuadStripIndexBuffer(device, CURVE_SEGS);

    this.bindLayout = device.createBindGroupLayout({
      label: 'cy-gpu:curved-edge-bind-layout',
      entries: [
        {
          binding: 0,
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        ...VERTEX_COLUMNS.map((id, i) => ({
          binding: i + 1,
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        })),
        {
          // the curve param blob (12b route families)
          binding: VERTEX_COLUMNS.length + 1,
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        {
          binding: VERTEX_COLUMNS.length + 2,
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        ...FRAGMENT_COLUMNS.map((id, i) => ({
          binding: VERTEX_COLUMNS.length + 3 + i,
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        })),
        {
          // the line-fill gradient record (C2), fragment-only
          binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 4,
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
      ],
    });

    const layout = device.createPipelineLayout({
      bindGroupLayouts: [this.bindLayout, visibleLayout],
    });

    // the layer draw's own layout: the same binding numbers minus the
    // two node-geometry columns (bindings 4/5), which the round-58 fused
    // node.outerGeom column replaces — freeing the slot that lets the
    // layer vertex stage keep edge.width (the arrow-trim word) within
    // the 8-buffer budget (layouts count against the per-stage limit
    // even for bindings a shader never references)
    this.layerBindLayout = device.createBindGroupLayout({
      label: 'cy-gpu:curved-edge-layer-bind-layout',
      entries: [
        {
          binding: 0,
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        ...VERTEX_COLUMNS.map((id, i) => ({ id, binding: i + 1 }))
          .filter((entry) => entry.id !== COL.EDGE_ENDPOINTS)
          .map((entry) => ({
            binding: entry.binding,
            visibility: SHADER_STAGE.VERTEX,
            buffer: { type: 'read-only-storage' as GPUBufferBindingType },
          })),
        {
          binding: VERTEX_COLUMNS.length + 1, // the curve param blob
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        {
          binding: VERTEX_COLUMNS.length + 2,
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        {
          binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 3, // the layer record
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
      ],
    });

    const layerLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.layerBindLayout, visibleLayout],
    });

    // the cased draw's layout (124.4): the layer layout's vertex set —
    // fused node geometry, so edge.width and the casing record both fit
    // the 8-buffer budget — plus the scene draw's fragment set; the
    // casing record is visible to both stages
    this.casedBindLayout = device.createBindGroupLayout({
      label: 'cy-gpu:curved-edge-cased-bind-layout',
      entries: [
        {
          binding: 0,
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { type: 'uniform' },
        },
        ...VERTEX_COLUMNS.map((id, i) => ({ id, binding: i + 1 }))
          .filter((entry) => entry.id !== COL.EDGE_ENDPOINTS)
          .map((entry) => ({
            binding: entry.binding,
            visibility: SHADER_STAGE.VERTEX,
            buffer: { type: 'read-only-storage' as GPUBufferBindingType },
          })),
        {
          binding: VERTEX_COLUMNS.length + 1, // the curve param blob
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        {
          binding: VERTEX_COLUMNS.length + 2,
          visibility: SHADER_STAGE.VERTEX,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        ...FRAGMENT_COLUMNS.map((id, i) => ({
          binding: VERTEX_COLUMNS.length + 3 + i,
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        })),
        {
          binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 3, // the casing record
          visibility: SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
        {
          binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 4, // the gradient record
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' as GPUBufferBindingType },
        },
      ],
    });

    const casedLayout = device.createPipelineLayout({
      bindGroupLayouts: [this.casedBindLayout, visibleLayout],
    });

    const descriptor = (
      cased: boolean,
      fold: boolean,
    ): GPURenderPipelineDescriptor => ({
      label: `cy-gpu:curved-edge${cased ? '-cased' : ''}${fold ? '-fold' : ''}-pipeline`,
      layout: cased ? casedLayout : layout,
      vertex: { module, entryPoint: cased ? 'vsCurvedCased' : 'vsCurvedEdge' },
      fragment: {
        module,
        entryPoint: `fsCurved${fold ? '' : 'Opaque'}${cased ? 'Cased' : 'Edge'}`,
        targets: [{ format, blend: PREMULTIPLIED_BLEND }],
      },
      primitive: { topology: 'triangle-list' },
      // Overlapping quads of one edge share a depth and blend once.
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: fold,
        depthCompare: 'less',
      },
    });

    this.pipeline = device.createRenderPipeline(descriptor(false, false));
    this.foldPipeline = lazyRenderPipeline(device, descriptor(false, true));

    this.pickPipeline = lazyRenderPipeline(device, {
      label: 'cy-gpu:curved-edge-pick-pipeline',
      layout,
      vertex: { module, entryPoint: 'vsCurvedEdge' },
      fragment: {
        module,
        entryPoint: 'fsCurvedEdgePick',
        targets: [{ format: 'r32uint' }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: PICK_DEPTH_STENCIL, // round 105: nearest-wins
    });

    // the layer strokes (round 88.2): capsule steps that overlap at every
    // joint, so the pass *writes* depth — each instance at its own depth
    // (on either side of the stroke and arrow bands), and a fragment of
    // the same edge fails 'less' where an
    // earlier quad of it already drew: v3's stroke-once compositing,
    // with separate edges still blending over each other
    const layerPipeline = (label: string, entryPoint: string) =>
      lazyRenderPipeline(device, {
        label,
        layout: layerLayout,
        vertex: { module, entryPoint },
        fragment: {
          module,
          entryPoint: 'fsCurvedLayer',
          targets: [{ format, blend: PREMULTIPLIED_BLEND }],
        },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: DEPTH_FORMAT,
          depthWriteEnabled: true,
          depthCompare: 'less',
        },
      });

    this.underlayPipeline = layerPipeline(
      'cy-gpu:curved-edge-underlay-pipeline',
      'vsCurvedUnderlay',
    );
    this.overlayPipeline = layerPipeline(
      'cy-gpu:curved-edge-overlay-pipeline',
      'vsCurvedOverlay',
    );

    this.casedPipeline = lazyRenderPipeline(device, descriptor(true, false));
    this.casedFoldPipeline = lazyRenderPipeline(device, descriptor(true, true));

    this.bindGroups = new Map();
  }

  private ensureBindGroup(
    device: GPUDevice,
    uniform: GPUBuffer,
    mirror: ColumnMirror,
    layer:
      | typeof COL.EDGE_OVERLAY
      | typeof COL.EDGE_UNDERLAY
      | typeof COL.EDGE_CASING
      | 'main'
      | 'cased' = 'main',
  ): GPUBindGroup {
    let perUniform = this.bindGroups.get(uniform);

    if (perUniform == null) {
      perUniform = new Map();
      this.bindGroups.set(uniform, perUniform);
    }

    const cached = perUniform.get(layer);

    if (cached != null && cached.version === mirror.version) {
      return cached.group;
    }

    const cased = layer === 'cased';
    const forLayer = layer !== 'main' && !cased;
    const fused = forLayer || cased;
    const group = device.createBindGroup({
      label: 'cy-gpu:curved-edge-bind-group',
      layout: cased
        ? this.casedBindLayout
        : forLayer
          ? this.layerBindLayout
          : this.bindLayout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        ...VERTEX_COLUMNS.map((id, i) => ({ id, binding: i + 1 }))
          .filter((entry) => !fused || entry.id !== COL.EDGE_ENDPOINTS)
          .map((entry) => ({
            binding: entry.binding,
            resource: { buffer: mirror.buffer(entry.id) },
          })),
        {
          binding: VERTEX_COLUMNS.length + 1,
          resource: { buffer: mirror.blobBuffer() },
        },
        {
          binding: VERTEX_COLUMNS.length + 2,
          resource: { buffer: mirror.polyBlobBuffer() },
        },
        ...(forLayer
          ? []
          : FRAGMENT_COLUMNS.map((id, i) => ({
              binding: VERTEX_COLUMNS.length + 3 + i,
              resource: { buffer: mirror.buffer(id) },
            }))),
        ...(fused
          ? [
              {
                binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 3,
                resource: {
                  buffer: mirror.buffer(
                    cased ? COL.EDGE_CASING : (layer as ColumnId),
                  ),
                },
              },
            ]
          : []),
        ...(forLayer
          ? []
          : [
              {
                binding: VERTEX_COLUMNS.length + FRAGMENT_COLUMNS.length + 4,
                resource: { buffer: mirror.buffer(COL.EDGE_GRADIENT) },
              },
            ]),
      ],
    });

    perUniform.set(layer, { group, version: mirror.version });

    return group;
  }

  /**
   * The curved-edge draw: one CURVE_SEGS-quad strip per visible curved
   * edge, the curve re-evaluated in the vertex shader from live endpoint
   * positions and the edge's route params, so a node drag needs no
   * geometry re-upload.  Draws off the culled stream's primary indirect
   * args (offset 0) — the arrowheads use the same stream's single-quad
   * args instead.
   *
   * @param pass — the render pass being encoded
   * @param device — the device, for lazy bind group rebuilds
   * @param uniform — the Frame uniform; the render and pick frames each
   * get their own cached bind group
   * @param mirror — the column mirror; its `version` drives the rebuild
   * @param instances — the culled curved-edge count, used only to skip an
   * empty draw; the indirect buffer carries the real count
   * @param cull — the curved-edge culled group; its compute pass must
   * already be encoded
   * @param pick — true to write edge ids to the r32uint pick target
   */
  draw(
    pass: GPURenderPassEncoder,
    device: GPUDevice,
    uniform: GPUBuffer,
    mirror: ColumnMirror,
    instances: number,
    cull: CulledGroup,
    pick: boolean = false,
  ): void {
    if (instances === 0) {
      return;
    }

    pass.setPipeline(
      pick
        ? this.pickPipeline()
        : mirror.hasTranslucentCurvePaint()
          ? this.foldPipeline()
          : this.pipeline,
    );
    pass.setBindGroup(0, this.ensureBindGroup(device, uniform, mirror));
    pass.setBindGroup(1, cull.visibleBindGroup());
    pass.setIndexBuffer(this.stripIndex, 'uint16');
    pass.drawIndexedIndirect(cull.indirect, 0);
  }

  /**
   * The curved scene draw with per-edge casings (round 124.4): two
   * instances per visible curved edge off the paired args block — the
   * casing, then the line — v3's per-edge order.  Replaces `draw` plus
   * the casing layer pass whenever any edge carries a casing.
   *
   * @param pass — the render pass being encoded
   * @param device — the device, for lazy bind group rebuilds
   * @param uniform — the Frame uniform
   * @param mirror — the column mirror
   * @param instances — the culled curved-edge count (skip when 0)
   * @param cull — the curved-edge culled group
   */
  drawCased(
    pass: GPURenderPassEncoder,
    device: GPUDevice,
    uniform: GPUBuffer,
    mirror: ColumnMirror,
    instances: number,
    cull: CulledGroup,
  ): void {
    if (instances === 0) {
      return;
    }

    pass.setPipeline(
      mirror.hasTranslucentCurvePaint()
        ? this.casedFoldPipeline()
        : this.casedPipeline(),
    );
    pass.setBindGroup(
      0,
      this.ensureBindGroup(device, uniform, mirror, 'cased'),
    );
    pass.setBindGroup(1, cull.visibleBindGroup());
    pass.setIndexBuffer(this.stripIndex, 'uint16');
    pass.drawIndexedIndirect(cull.indirect, PAIRED_ARGS_OFFSET);
  }

  /** The overlay/underlay stroke draw (round 13 A2), off the curved
   * visible list — disabled instances collapse in the VS.  Each layer
   * has its own pipeline (round 88): its own depth band, and its own
   * span (88.3). */
  drawLayer(
    pass: GPURenderPassEncoder,
    device: GPUDevice,
    uniform: GPUBuffer,
    mirror: ColumnMirror,
    instances: number,
    cull: CulledGroup,
    layer: typeof COL.EDGE_OVERLAY | typeof COL.EDGE_UNDERLAY,
  ): void {
    if (instances === 0) {
      return;
    }

    pass.setPipeline(
      layer === COL.EDGE_OVERLAY
        ? this.overlayPipeline()
        : this.underlayPipeline(),
    );
    pass.setBindGroup(0, this.ensureBindGroup(device, uniform, mirror, layer));
    pass.setBindGroup(1, cull.visibleBindGroup());
    pass.setIndexBuffer(this.stripIndex, 'uint16');
    pass.drawIndexedIndirect(cull.indirect, 0);
  }
}
