import { wgsl } from '../gpu/wgsl.mjs';
import { BUFFER_USAGE, SHADER_STAGE } from '../gpu/webgpu-constants.mjs';
import { FRAME_STRUCT } from './shaders/common.mjs';
import { SDF, ARROW_POLY } from './shaders/sdf.mjs';
import { ARROW_ENUM } from '../style/tables.mjs';
import {
  annotationShapeId,
  ANNOTATION_STAR6,
  ANNOTATION_STAR6_POINTS,
} from '../annotation-shapes.mjs';
import { arrowSizeModel } from '../shape-points.mjs';
import { PROP } from '../style-props.mjs';
import { color2tuple } from '../util/colors.mjs';
import {
  layoutLabelBlock,
  WRAP_WRAP,
  OFLOW_ANYWHERE,
  JUSTIFY_CENTER,
  JUSTIFY_LEFT,
  JUSTIFY_RIGHT,
} from '../label-wrap.mjs';
import { annotationVisible } from '../annotation-view.mjs';
import type { AnnotationView } from '../annotation-view.mjs';
import { lazyRenderPipeline } from './lazy-pipeline.mjs';
import { DEPTH_FORMAT, PREMULTIPLIED_BLEND } from './node-pipeline.mjs';
import type { GlyphAtlas } from './glyph-atlas.mjs';
import type { ImageArrays } from './image-arrays.mjs';

const STRIDE = 28;
const STAR6 = ANNOTATION_STAR6_POINTS.reduce(
  (text, n, i) =>
    text + (i % 2 ? `${n.toFixed(8)}),` : `vec2f(${n.toFixed(8)},`),
  '',
).slice(0, -1);
const SHADER = wgsl`
${FRAME_STRUCT}
struct Instance { box: vec4f, fill: vec4f, stroke: vec4f, info: vec4f, uv: vec4f, ends: vec4f, extra: vec4f }
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> instances: array<Instance>;
@group(0) @binding(2) var atlas: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var<storage, read> polyBlob: array<f32>;
@group(0) @binding(5) var<storage, read> images: array<vec4u>;
@group(0) @binding(6) var image0: texture_2d_array<f32>;
@group(0) @binding(7) var image1: texture_2d_array<f32>;
@group(0) @binding(8) var image2: texture_2d_array<f32>;
${SDF}
${ARROW_POLY.fns}
fn star6SD(p:vec2f, half:vec2f)->f32 {
  var points=array<vec2f,12>(${STAR6});
  var d=1e12; var sign=1.; var j=11u;
  for(var i=0u;i<12u;i++) {
    let a=points[i]*half;let b=points[j]*half;let edge=b-a;let w=p-a;
    let v=w-edge*clamp(dot(w,edge)/dot(edge,edge),0.,1.);d=min(d,dot(v,v));
    let c1=p.y>=a.y;let c2=p.y<b.y;let c3=edge.x*w.y>edge.y*w.x;
    if((c1&&c2&&c3)||(!c1&&!c2&&!c3)){sign=-sign;}j=i;
  }
  return sign*sqrt(d);
}
struct Out { @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) local: vec2f,
  @location(2) @interpolate(flat) index: u32 }
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let corners = array<vec2f, 6>(vec2f(-1.,-1.), vec2f(1.,-1.), vec2f(-1.,1.), vec2f(-1.,1.), vec2f(1.,-1.), vec2f(1.,1.));
  let a = instances[i]; let c = corners[v];
  let margin = select(1. / frame.zoomDpr + a.info.z * .5, 0., a.info.x == 1. || a.info.x == 3.);
  let half = a.box.zw * .5 + vec2f(margin);
  let local = c * half;
  let cs = cos(a.info.w); let sn = sin(a.info.w);
  let model = a.box.xy + vec2f(local.x * cs - local.y * sn, local.x * sn + local.y * cs);
  let px = model * frame.zoomDpr + frame.panPx;
  var o: Out;
  o.position = vec4f(px / frame.viewportPx * vec2f(2., -2.) + vec2f(-1.,1.), .95, 1.);
  o.local = local * frame.zoomDpr;
  o.uv = mix(a.uv.xy, a.uv.zw, (c + vec2f(1.)) * .5);
  o.index = i; return o;
}
@fragment fn fs(o: Out) -> @location(0) vec4f {
  let a = instances[o.index]; let mode = a.info.x;
  let sample = textureSampleLevel(atlas, samp, o.uv, 0.).r;
  let aa = max(fwidth(sample), .0001);
  if (mode == 1.) { let alpha = smoothstep(.5-aa, .5+aa, sample) * a.fill.a; return vec4f(a.fill.rgb * alpha, alpha); }
  if (mode == 3.) {
    let image = images[u32(a.extra.x)];
    if ((image.x & 3u) != 1u) { return vec4f(0.); }
    let tier = (image.x >> 2u) & 3u; let layer = i32(image.x >> 4u);
    let dims = vec2f(f32(image.z & 65535u), f32(image.z >> 16u));
    var rgba: vec4f;
    if (tier == 0u) { rgba = textureSampleLevel(image0, samp, o.uv * dims / vec2f(textureDimensions(image0)), layer, 0.); }
    else if (tier == 1u) { rgba = textureSampleLevel(image1, samp, o.uv * dims / vec2f(textureDimensions(image1)), layer, 0.); }
    else { rgba = textureSampleLevel(image2, samp, o.uv * dims / vec2f(textureDimensions(image2)), layer, 0.); }
    let alpha = rgba.a * a.fill.a; return vec4f(rgba.rgb * a.fill.a, alpha);
  }
  if(mode==4.) {
    let p=o.local;let s=a.extra.z*frame.zoomDpr;var sd=1e6;
    switch u32(a.info.y) {
${ARROW_POLY.cases.split('in.widthModel').join('a.extra.w')}
      case 4u: { sd=length(p)-.15*s; }
      default: {}
    }
    let alpha=(1.-smoothstep(-.5,.5,sd))*a.fill.a;
    return vec4f(a.fill.rgb*alpha,alpha);
  }
  let half = a.box.zw * frame.zoomDpr * .5;
  var distance = nodeSD(u32(a.info.y), o.local, max(half, vec2f(.0001)), min(min(half.x,half.y)*.5,8.*frame.zoomDpr), 0u, frame.zoomDpr);
  if(u32(a.info.y)==${ANNOTATION_STAR6}u){distance=star6SD(o.local,half);}
  if (mode == 2. && a.extra.y > 0.) {
    let period = select(12., 4., a.extra.y == 2.) * frame.zoomDpr;
    if (fract((o.local.x + half.x + a.extra.z * frame.zoomDpr) / period) > .5) { return vec4f(0.); }
  }
  let border = a.info.z * frame.zoomDpr;
  let outer = 1. - smoothstep(-.5, .5, distance - border * .5);
  let inner = 1. - smoothstep(-.5, .5, distance + border * .5);
  let fillA = a.fill.a * inner;
  let strokeA = a.stroke.a * max(0., outer - inner);
  return vec4f(a.fill.rgb * fillA + a.stroke.rgb * strokeA, fillA + strokeA);
}
`;
const rgba = (
  value: string | number | boolean | undefined,
  opacity: number,
): number[] => {
  const c = color2tuple(String(value)) ?? [0, 0, 0, 1];
  return [c[0] / 255, c[1] / 255, c[2] / 255, (c[3] ?? 1) * opacity];
};
/** Lazy direct-draw annotations: shared shape SDFs, global glyph atlas and pooled images. */
export class AnnotationPipeline {
  private readonly layout: GPUBindGroupLayout;
  private readonly background: () => GPURenderPipeline;
  private readonly foreground: () => GPURenderPipeline;
  private buffer: GPUBuffer;
  private cap = 1;
  private readonly empty: GPUBuffer;
  private words: number[] = [];
  private generation = '';
  private ranges: { view: AnnotationView; first: number; count: number }[] = [];
  /** @param device — owner device @param format — scene color format */
  constructor(
    private readonly device: GPUDevice,
    format: GPUTextureFormat,
  ) {
    const vf = SHADER_STAGE.VERTEX | SHADER_STAGE.FRAGMENT;
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: vf, buffer: { type: 'uniform' } },
        { binding: 1, visibility: vf, buffer: { type: 'read-only-storage' } },
        {
          binding: 2,
          visibility: SHADER_STAGE.FRAGMENT,
          texture: { sampleType: 'float' },
        },
        {
          binding: 3,
          visibility: SHADER_STAGE.FRAGMENT,
          sampler: { type: 'filtering' },
        },
        {
          binding: 4,
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 5,
          visibility: SHADER_STAGE.FRAGMENT,
          buffer: { type: 'read-only-storage' },
        },
        ...[6, 7, 8].map((binding) => ({
          binding,
          visibility: SHADER_STAGE.FRAGMENT,
          texture: {
            sampleType: 'float' as const,
            viewDimension: '2d-array' as const,
          },
        })),
      ],
    });
    const module = device.createShaderModule({
      label: 'cy-gpu:annotations',
      code: SHADER,
    });
    const layout = device.createPipelineLayout({
      bindGroupLayouts: [this.layout],
    });
    const create = (depthCompare: GPUCompareFunction) =>
      lazyRenderPipeline(device, {
        label: `cy-gpu:annotations-${depthCompare}`,
        layout,
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [{ format, blend: PREMULTIPLIED_BLEND }],
        },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: DEPTH_FORMAT,
          depthWriteEnabled: false,
          depthCompare,
        },
      });
    this.background = create('less');
    this.foreground = create('always');
    this.buffer = this.allocate(STRIDE * 4);
    this.empty = device.createBuffer({ size: 16, usage: BUFFER_USAGE.STORAGE });
  }
  /** Build small direct instance streams; geometry remains CPU canonical. @param views — resolved authored objects @param atlas — the instance's existing face */
  prepare(views: AnnotationView[], atlas: GlyphAtlas): void {
    const generation = `${views[0]?.version ?? ''}:${atlas.generation}:${atlas.layoutGeneration}`;
    if (generation === this.generation) return;
    this.generation = generation;
    this.words = [];
    this.ranges = [];
    for (const view of views) {
      const first = this.words.length / STRIDE;
      const d = view.definition,
        g = view.geometry,
        s = view.style;
      const opacity = Number(s[PROP.OPACITY]);
      const put = (
        box: number[],
        fill: number[],
        stroke: number[],
        info: number[],
        uv = [0, 0, 1, 1],
        extra = [0, 0, 0, 0],
      ) =>
        this.words.push(
          ...box,
          ...fill,
          ...stroke,
          ...info,
          ...uv,
          0,
          0,
          0,
          0,
          ...extra,
        );
      const body = [(g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2, g.w, g.h];
      if (d.kind === 'shape' && d.shape !== 'custom')
        put(
          body,
          rgba(
            s[PROP.BACKGROUND_COLOR],
            opacity * Number(s[PROP.BACKGROUND_OPACITY]),
          ),
          rgba(s[PROP.BORDER_COLOR], opacity * Number(s[PROP.BORDER_OPACITY])),
          [
            0,
            annotationShapeId(String(s[PROP.SHAPE] ?? d.shape ?? 'rectangle')),
            Number(s[PROP.BORDER_WIDTH]),
            0,
          ],
        );
      if (d.kind === 'image' && view.imageId != null)
        put(
          body,
          [1, 1, 1, opacity],
          [0, 0, 0, 0],
          [3, 2, 0, 0],
          [0, 0, 1, 1],
          [view.imageId, 0, 0, 0],
        );
      if (view.path != null) {
        const path = view.path;
        let along = 0;
        const color = rgba(
          s[PROP.LINE_COLOR],
          opacity * Number(s[PROP.LINE_OPACITY]),
        );
        const width = Number(s[PROP.WIDTH]);
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i],
            length = Math.hypot(b.x - a.x, b.y - a.y);
          put(
            [(a.x + b.x) / 2, (a.y + b.y) / 2, length, width],
            color,
            [0, 0, 0, 0],
            [2, 2, 0, Math.atan2(b.y - a.y, b.x - a.x)],
            [0, 0, 1, 1],
            [
              0,
              s[PROP.LINE_STYLE] === 'dashed'
                ? 1
                : s[PROP.LINE_STYLE] === 'dotted'
                  ? 2
                  : 0,
              along,
              0,
            ],
          );
          along += length;
        }
        for (const [name, at, other] of [
          [PROP.SOURCE_ARROW_SHAPE, path[0], path[1]],
          [
            PROP.TARGET_ARROW_SHAPE,
            path[path.length - 1],
            path[path.length - 2],
          ],
        ] as const) {
          if (s[name] == null || s[name] === 'none' || other == null) continue;
          const size = arrowSizeModel(width, Number(s[PROP.ARROW_SCALE]));
          const angle =
            Math.atan2(at.y - other.y, at.x - other.x) - Math.PI / 2;
          const color = rgba(
            s[
              name === PROP.SOURCE_ARROW_SHAPE
                ? PROP.SOURCE_ARROW_COLOR
                : PROP.TARGET_ARROW_COLOR
            ] ?? s[PROP.LINE_COLOR],
            opacity * Number(s[PROP.LINE_OPACITY]),
          );
          put(
            [at.x, at.y, size * 2, size * 2],
            color,
            [0, 0, 0, 0],
            [4, ARROW_ENUM[String(s[name])], 0, angle],
            [0, 0, 1, 1],
            [0, 0, size, width],
          );
        }
      }
      if (view.caption != null && (d.kind === 'shape' || d.kind === 'text')) {
        const size = view.caption.fontSize;
        const scale = size / 32;
        const block = layoutLabelBlock(
          d.text!,
          (ch) => atlas.metrics(ch),
          atlas.ascent,
          32,
          {
            wrap: WRAP_WRAP,
            maxWidth: d.width! / scale,
            overflowWrap: OFLOW_ANYWHERE,
            justification:
              s[PROP.TEXT_HALIGN] === 'left'
                ? JUSTIFY_LEFT
                : s[PROP.TEXT_HALIGN] === 'right'
                  ? JUSTIFY_RIGHT
                  : JUSTIFY_CENTER,
            lineHeight: view.caption.lineHeight,
          },
        );
        const p = {
          x: (view.caption.bounds.x1 + view.caption.bounds.x2) / 2,
          y: (view.caption.bounds.y1 + view.caption.bounds.y2) / 2,
        };
        const color = rgba(s[PROP.COLOR], opacity);
        for (const glyph of block.glyphs)
          put(
            [
              p.x + (glyph.x + glyph.w / 2) * scale,
              p.y + (glyph.y + glyph.h / 2 - block.height / 2) * scale,
              glyph.w * scale,
              glyph.h * scale,
            ],
            color,
            [0, 0, 0, 0],
            [1, 0, 0, 0],
            [glyph.u0, glyph.v0, glyph.u1, glyph.v1],
          );
      }
      this.ranges.push({
        view,
        first,
        count: this.words.length / STRIDE - first,
      });
    }
    if (this.words.length === 0) return;
    if (this.words.length > this.cap) {
      const old = this.buffer;
      this.cap = Math.max(this.words.length, this.cap * 2);
      this.buffer = this.allocate(this.cap * 4);
      void this.device.queue.onSubmittedWorkDone().then(() => old.destroy());
    }
    this.device.queue.writeBuffer(this.buffer, 0, new Float32Array(this.words));
  }
  /** Draw a structural tier with the same CPU cull for viewport and export. @param pass — scene pass @param uniform — current transform @param frame — CPU uniform values @param layer — structural tier @param atlas — shared face @param images — pooled image arrays */
  draw(
    pass: GPURenderPassEncoder,
    uniform: GPUBuffer,
    frame: ArrayLike<number>,
    layer: 'background' | 'foreground',
    atlas: GlyphAtlas,
    images: ImageArrays,
  ): void {
    const visible = this.ranges.filter(
      (r) =>
        r.count > 0 &&
        r.view.definition.layer === layer &&
        annotationVisible(r.view, frame),
    );
    if (!visible.length) return;
    const group = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: { buffer: this.buffer } },
        { binding: 2, resource: atlas.texture.createView() },
        { binding: 3, resource: atlas.sampler },
        { binding: 4, resource: { buffer: this.empty } },
        { binding: 5, resource: { buffer: images.tableBuffer() } },
        ...[0, 1, 2].map((tier) => ({
          binding: 6 + tier,
          resource: images.view(tier),
        })),
      ],
    });
    pass.setPipeline(
      layer === 'background' ? this.background() : this.foreground(),
    );
    pass.setBindGroup(0, group);
    for (const range of visible) pass.draw(6, range.count, 0, range.first);
  }
  /** Release every owned buffer; shared atlas/images remain with the renderer. */
  destroy(): void {
    this.buffer.destroy();
    this.empty.destroy();
  }
  private allocate(size: number): GPUBuffer {
    return this.device.createBuffer({
      label: 'cy-gpu:annotation-instances',
      size: Math.max(16, size),
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
    });
  }
}
