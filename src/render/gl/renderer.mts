import {
  GROUP_EDGES,
  GROUP_NODES,
  LABEL_DECLUTTER_NONE,
} from '../../contract.mjs';
import type { RendererLike } from '../../core.mjs';
import { emptyGpuStats } from '../../gpu/gpu-ledger.mjs';
import { essentialWidest } from '../column-mirror.mjs';
import type {
  ExportOptions,
  GpuErrorInfo,
  RendererOptions,
  RendererStats,
  ViewportCounts,
} from '../../public-types.mjs';
import { mountCanvas, sizeCanvas } from '../canvas.mjs';
import type { RenderHost } from '../host.mjs';
import { GLYPH_WORDS } from '../glyph-buffer.mjs';
import { RASTER_PROMOTE_DELAY_MS } from '../label-layer.mjs';
import {
  DEFAULT_EDGE_WIDTH_FLOOR,
  DEFAULT_IMAGE_MIN_PX,
  DEFAULT_LABEL_FADE_PX,
  DEFAULT_LABEL_MIN_PX,
  MAX_IN_FLIGHT_FRAMES,
  SETTLE_TO_MAX_MS,
} from '../renderer.mjs';
import type { ExportedImage, ExportJob, ExportView } from '../renderer.mjs';
import {
  exportDeclutterGate,
  noteDeclutterDelta,
  updateDeclutter,
} from '../renderer/declutter.mjs';
import { resolveExportView } from '../renderer/export-view.mjs';
import { featureOf, preflight } from '../renderer/limits.mjs';
import { checkFonts, facesLanded, watchFonts } from '../renderer/fonts.mjs';
import { promoteVectorImages } from '../renderer/force.mjs';
import { cpuPickNodeTier } from '../renderer/pick.mjs';
import { DEFAULT_HIDE_PX, DEFAULT_NODE_LOD_PX } from '../../cpu-pick.mjs';
import type { AnnotationView } from '../../annotation-view.mjs';
import { GlAnnotationPipeline } from './annotation-pipeline.mjs';
import { NodePipeline } from './node-pipeline.mjs';
import { RecordTextures } from './record-textures.mjs';
import { EdgePipeline } from './edge-pipeline.mjs';
import type { EdgeFrame } from './edge-pipeline.mjs';
import { GlEmphasisVeil } from './emphasis.mjs';
import { GlExportTarget } from './export-target.mjs';
import type { GlExportReadback } from './export-target.mjs';
import type { FrameView } from './frame-view.mjs';
import { textureLayout } from './data-texture.mjs';
import { GlAllocationError, GlLedger } from './ledger.mjs';
import { GlPicking } from './picking.mjs';
import { PICK_TILE } from '../picking.mjs';
import { ScaleController } from '../scale-controller.mjs';
import { GlSceneTarget } from './scene-target.mjs';
import { GlFrameTimer } from './timer.mjs';
import { GlUpscaler } from './upscale.mjs';
import { countGlViewport } from './viewport-counts.mjs';
import { GlImageArrays } from './image-arrays.mjs';
import { LabelPipeline } from './label-pipeline.mjs';
import { createGlLabelLayout } from './label-resources.mjs';
import type { GlLabelLayout } from './label-resources.mjs';
import { TextureMirror } from './texture-mirror.mjs';

/** Native WebGL2 rendering on a DOM or transferred canvas. The store survives loss. */
export class WebGL2Renderer implements RendererLike {
  /** Canvas consumed by the pointer handler. */
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Context owned by this canvas. */
  readonly gl: WebGL2RenderingContext;
  /** Resolves when the initial resources are available. */
  readonly ready: Promise<void>;
  /** CPU-canonical scene data supplied by the render host. */
  readonly store: RenderHost['store'];
  /** Notify the core of context loss and its eventual restoration. */
  onDeviceLost: ((message: string, restored: Promise<void>) => void) | null =
    null;
  /** Current ratio of device pixels to CSS pixels. */
  dpr = 1;
  /** Column and blob textures for the current context. */
  mirror: TextureMirror | null = null;
  /** Textures reserved for renderer-owned record streams. */
  records: RecordTextures | null = null;
  /** Shared text layout and the active GL glyph resources. */
  labelLayer: GlLabelLayout | null = null;
  /** Last font census size used by the shared font watch. */
  fontSetSize = 0;
  /** Already examined font faces for the shared font watch. */
  readonly seenFaces = new WeakSet<FontFace>();
  /** Whether the font watch has a pending document-font readiness check. */
  fontsReadyArmed = false;
  /** The registered font watch listener, released when detached. */
  onFontsLoadingDone: ((event: Event) => void) | null = null;
  /** Whether node positions or flags changed for decluttering. */
  declutterInputsDirty = true;
  /** Whether the blend-order flags changed for priority-based fade. */
  declutterFlagsDirty = true;
  /** The declutter mode applied in the previous frame. */
  declutterMode = LABEL_DECLUTTER_NONE;
  /** The region last decided by the shared declutter pass. */
  declutterViewKey = '';
  /** Whether this renderer has released its browser listeners. */
  destroyed = false;
  /** Optional drawing families disabled after a limit or allocation failure. */
  readonly degraded = new Set<string>();
  /** Allocation ledger for the current native context generation. */
  ledger: GlLedger | null = null;
  private nodes: NodePipeline | null = null;
  private edges: EdgePipeline | null = null;
  private labels: LabelPipeline | null = null;
  private imageArrays: GlImageArrays | null = null;
  private annotations: GlAnnotationPipeline | null = null;
  private veil: GlEmphasisVeil | null = null;
  private picking: GlPicking | null = null;
  private readonly scaleCtl: ScaleController;
  private timer: GlFrameTimer | null = null;
  private lowRes: GlSceneTarget | null = null;
  private upscaler: GlUpscaler | null = null;
  private exportTarget: GlExportTarget | null = null;
  private pendingExports: ExportJob[] = [];
  private readonly exportCopies = new Map<GlExportReadback, ExportJob>();
  private scaleSettleTimer: ReturnType<typeof setTimeout> | null = null;
  private rasterPromotionTimer: ReturnType<typeof setTimeout> | null = null;
  private seenCompactEpoch = 0;
  private readonly observer: ResizeObserver | null;
  private readonly container: HTMLElement | null;
  private readonly offInvalidate: () => void;
  private readonly offViewport: () => void;
  private readonly fences: WebGLSync[] = [];
  private dprQuery: MediaQueryList | null = null;
  private frameId: number | null = null;
  private needsDraw = true;
  private frames = 0;
  private cpuFrameMs = 0;
  private previousUploads = 0;
  private countWaiters: ((counts: ViewportCounts | null) => void)[] = [];
  private restore: {
    resolve: () => void;
    reject: (reason: Error) => void;
  } | null = null;

  /** Mount the canvas and start building its context resources. */
  constructor(
    readonly host: RenderHost,
    mount:
      | HTMLElement
      | { canvas: OffscreenCanvas; width: number; height: number; dpr: number },
    readonly opts: RendererOptions,
  ) {
    this.store = host.store;
    this.scaleCtl = new ScaleController(
      opts.renderScaleMin,
      opts.renderScaleMax,
    );

    const offscreen = 'canvas' in mount ? mount : null;
    const container = offscreen == null ? (mount as HTMLElement) : null;
    this.container = container;
    const canvas = offscreen?.canvas ?? mountCanvas(container!);
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      premultipliedAlpha: true,
    });
    if (gl == null) {
      if (container != null) (canvas as HTMLCanvasElement).remove();
      throw new Error('Could not get a WebGL2 canvas context');
    }

    this.canvas = canvas;
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.offInvalidate = this.store.onInvalidate(() => {
      this.picking?.invalidateCache();
      this.requestRender();
    });
    this.offViewport = this.host.onViewportChange(() => {
      this.picking?.invalidateCache();
      this.requestRender();
      this.scheduleRasterPromotion();
    });
    this.observer =
      typeof ResizeObserver === 'undefined' || container == null
        ? null
        : new ResizeObserver(this.onResize);
    if (container != null) {
      this.observer?.observe(container);
      this.resize();
      this.watchDpr();
    } else if (offscreen != null) {
      this.setSize(offscreen.width, offscreen.height, offscreen.dpr);
    }
    watchFonts(this);
    this.ready = Promise.resolve().then(() => {
      if (this.destroyed || this.restore != null) return;
      try {
        this.rebuild();
      } catch (error) {
        if (error instanceof GlAllocationError)
          this.reportAllocation(error.info, 'frames');
        throw error;
      }
    });
  }

  private rebuild(): void {
    this.store.flushDerived();
    const layout = textureLayout(this.gl);
    // GL exposes no general buffer-size query. Buffer offsets and the
    // largest instanced count (two cases per edge) use signed API reach.
    const fit = {
      limits: {
        maxTextureTexels: layout.maxTexels,
        maxBufferSize: 0x7fffffff,
        maxDrawSlots: 0x3fffffff,
      },
      nodes: essentialWidest(GROUP_NODES),
      edges: essentialWidest(GROUP_EDGES),
    };
    preflight(this, fit);
    this.host.reportDeviceFit(fit);
    this.degraded.clear();
    this.ledger = new GlLedger(this.gl);
    this.mirror = new TextureMirror(this.gl, this.store, layout, (info) =>
      this.reportAllocation(info),
    );
    this.records = new RecordTextures(this.gl, this.mirror.layout);
    this.nodes = new NodePipeline(this.gl);
    this.timer = new GlFrameTimer(this.gl);
    this.withFeature('labels', () => {
      this.labelLayer = createGlLabelLayout(this.gl, layout, this.store);
      this.labelLayer.setMaxGlyphs(
        Math.floor((layout.maxTexels * 4) / GLYPH_WORDS),
      );
    });
    this.gl.enable(this.gl.BLEND);
    this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA);
    this.store.takeDelta();
    this.store.takeMapperSpans();
    this.seenCompactEpoch = this.store.compactEpoch;
    this.store.images.setDecoder(this.host.createImageDecoder());
    this.requestRender();
  }

  private onLost = (event: Event): void => {
    event.preventDefault();
    if (this.destroyed || this.restore != null) return;
    this.releaseResources();
    const restored = new Promise<void>((resolve, reject) => {
      this.restore = { resolve, reject };
    });
    if (this.onDeviceLost == null) {
      void restored.catch((error: unknown) =>
        this.host.emitError(String(error)),
      );
    } else {
      this.onDeviceLost(
        (event as WebGLContextEvent).statusMessage || 'WebGL2 context lost',
        restored,
      );
    }
  };

  private onRestored = (): void => {
    const restore = this.restore;
    if (this.destroyed || restore == null) return;
    this.restore = null;
    try {
      this.store.markAllLabelsDirty();
      this.rebuild();
      this.draw();
      restore.resolve();
    } catch (error) {
      restore.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };

  private onResize = (): void => {
    const { width, height } = this.canvas;
    this.resize();
    if (width !== this.canvas.width || height !== this.canvas.height) {
      this.host.emitResize();
    }
  };

  private onDprChange = (): void => {
    this.resize();
    this.host.emitResize();
    this.watchDpr();
  };

  private watchDpr(): void {
    const container = this.container;
    if (container == null) return;
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    if (this.opts.pixelRatio == null || this.opts.pixelRatio === 'auto') {
      this.dprQuery =
        container.ownerDocument.defaultView?.matchMedia(
          `(resolution: ${this.dpr}dppx)`,
        ) ?? null;
      this.dprQuery?.addEventListener('change', this.onDprChange);
    }
  }

  /** Re-measure CSS and drawing buffer dimensions. */
  resize(): void {
    const container = this.container;
    if (this.destroyed || container == null) return;
    const ratio = this.opts.pixelRatio;
    this.dpr =
      typeof ratio === 'number'
        ? ratio
        : container.ownerDocument.defaultView?.devicePixelRatio || 1;
    sizeCanvas(container, this.canvas as HTMLCanvasElement, this.dpr);
    this.picking?.invalidateCache();
    this.requestRender();
    this.scheduleRasterPromotion();
  }

  /** Apply the transferred canvas dimensions and DPR sent by the worker host. */
  setSize(width: number, height: number, dpr: number): void {
    if (this.destroyed) return;
    this.dpr = dpr;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.picking?.invalidateCache();
    this.requestRender();
    this.scheduleRasterPromotion();
  }

  /** Rebuild text that used a fallback before a worker font arrived. */
  fontFacesLanded(faces: readonly { family: string }[]): void {
    facesLanded(this, faces);
  }

  /** Coalesce invalidations into the next frame with room on the GPU queue. */
  requestRender(): void {
    this.needsDraw = true;
    this.schedule();
  }

  private schedule(): void {
    if (
      this.destroyed ||
      this.mirror == null ||
      this.frameId != null ||
      this.degraded.has('frames')
    )
      return;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = null;
      try {
        this.draw();
      } catch (error) {
        if (error instanceof GlAllocationError) {
          this.reportAllocation(error.info, 'frames');
          return;
        }
        this.releaseResources();
        this.host.emitError(String(error));
      }
    });
  }

  private reportAllocation(info: GpuErrorInfo, fallback?: string): void {
    const feature =
      (info.label == null ? null : featureOf(info.label)) ?? fallback;
    if (feature == null) {
      this.host.emitGpuError(info);
      return;
    }
    if (this.degraded.has(feature)) return;
    this.degraded.add(feature);
    if (feature === 'labels') this.labelLayer?.disable();
    if (feature === 'frames') {
      this.picking?.destroy();
      this.picking = null;
      this.completeCounts(null);
      this.releaseExports();
    }
    this.host.emitGpuError({ ...info, degraded: feature });
    if (feature !== 'frames') this.requestRender();
  }

  private withFeature(feature: string, run: () => void): void {
    if (this.degraded.has(feature)) return;
    try {
      run();
    } catch (error) {
      if (!(error instanceof GlAllocationError)) throw error;
      this.reportAllocation(error.info, feature);
    }
  }

  private draw(): void {
    const { gl, mirror } = this;
    if (mirror == null || gl.isContextLost()) return;
    while (this.fences.length > 0) {
      const fence = this.fences[0];
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) break;
      gl.deleteSync(fence);
      this.fences.shift();
    }
    const start = performance.now();
    this.collectExports();
    this.host.animations.tick(start);
    this.timer?.collect();
    const picking = this.picking;
    picking?.reap();
    const present = this.needsDraw && this.fences.length < MAX_IN_FLIGHT_FRAMES;
    if (present || picking?.pending()) this.syncStore(mirror);
    picking?.submit((x, y, pad) => this.drawPick(mirror, x, y, pad));
    if (present) {
      this.needsDraw = false;
      const authored = this.prepareScene(mirror);
      const scale = this.scaleCtl.scale;
      const view = this.viewAtScale(scale);
      if (scale < 1) {
        this.lowRes ??= new GlSceneTarget(gl);
        this.lowRes.bind(view.width, view.height);
      }
      const query = this.timer?.begin() ?? null;
      try {
        this.clearTarget(view);
        this.drawTiers(mirror, authored, view, scale);
        if (scale < 1 && this.lowRes != null) {
          this.upscaler ??= new GlUpscaler(gl);
          this.upscaler.draw(this.lowRes);
        }
      } finally {
        this.timer?.end(query);
      }
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence != null) this.fences.push(fence);
      gl.flush();
      this.frames++;
      this.cpuFrameMs = performance.now() - start;
      if (this.countWaiters.length > 0) this.completeCounts(view);
      this.host.emitRender();
      if (this.scaleCtl.frameDrawn(start, this.timer?.lastMs ?? 0) != null)
        this.needsDraw = true;
      this.scheduleScaleSettle();
    } else if (this.needsDraw) {
      this.scaleCtl.frameStalled(start);
    }
    if (!this.needsDraw && this.pendingExports.length > 0)
      this.submitExports(mirror);
    if (
      this.needsDraw ||
      this.fences.length > 0 ||
      picking?.pending() ||
      this.pendingExports.length > 0 ||
      this.exportCopies.size > 0 ||
      this.host.animations.active()
    )
      this.schedule();
  }

  private viewAtScale(scale: number): FrameView {
    const { gl, host, dpr } = this;
    const pan = host.viewport.pan();
    const ratio = dpr * scale;
    return {
      width: Math.max(1, Math.round(gl.drawingBufferWidth * scale)),
      height: Math.max(1, Math.round(gl.drawingBufferHeight * scale)),
      panX: pan.x * ratio,
      panY: pan.y * ratio,
      zoomDpr: host.viewport.zoom() * ratio,
      emphasisPass: 0,
    };
  }

  private clearTarget(
    view: FrameView,
    under: readonly [number, number, number, number] = [0, 0, 0, 0],
  ): void {
    const { gl } = this;
    gl.viewport(0, 0, view.width, view.height);
    gl.depthMask(true);
    gl.clearColor(...under);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
  }

  private prepareScene(mirror: TextureMirror): AnnotationView[] {
    this.withFeature('labels', () => this.prepareLabels());
    const authored = this.host.annotationViews?.() ?? [];
    if (
      this.records != null &&
      (this.store.images.liveCount() > 0 || authored.length > 0)
    )
      this.withFeature('images', () => {
        this.imageArrays ??= new GlImageArrays(this.gl, this.records!);
      });
    if (this.labelLayer != null && authored.length > 0) {
      this.annotations ??= new GlAnnotationPipeline(this.gl, mirror.layout);
      this.annotations.prepare(authored, this.labelLayer.atlas);
    }
    this.withFeature('images', () => {
      if (this.imageArrays?.sync(this.store.images))
        this.scheduleRasterPromotion();
    });
    return authored;
  }

  private scheduleScaleSettle(): void {
    if (this.scaleSettleTimer != null) clearTimeout(this.scaleSettleTimer);
    if (this.scaleCtl.scale === this.scaleCtl.max) return;
    this.scaleSettleTimer = setTimeout(() => {
      this.scaleSettleTimer = null;
      if (!this.needsDraw && this.scaleCtl.settleToMax() != null)
        this.requestRender();
    }, SETTLE_TO_MAX_MS);
  }

  private syncStore(mirror: TextureMirror): void {
    this.store.flushDerived();
    const delta = this.store.takeDelta();
    mirror.sync(delta);
    noteDeclutterDelta(this, delta);
    this.store.takeMapperSpans();
  }

  private prepareLabels(): void {
    const { labelLayer, records, store } = this;
    if (labelLayer == null || records == null) return;
    if (this.seenCompactEpoch !== store.compactEpoch) {
      this.seenCompactEpoch = store.compactEpoch;
      labelLayer.onCompacted();
    }
    labelLayer.process();
    const over = labelLayer.unfitBytes();
    if (over > 0) {
      this.reportAllocation(
        {
          kind: 'unfit',
          label: 'cy-gpu:glyphs',
          bytes: over,
          message: 'The glyph stream exceeds the WebGL2 texture limit',
        },
        'labels',
      );
      return;
    }
    checkFonts(this);
    if (labelLayer.takeMaxFontRose()) this.scheduleRasterPromotion();
    updateDeclutter(this);
    if (labelLayer.glyphs.highWater > 0) {
      const declutter = labelLayer.declutter;
      declutter.ensure(Math.max(1, store.capacity(GROUP_NODES)));
      const span = declutter.takeGateSpan();
      records.syncLabelGate(
        declutter.gate,
        span?.lo ?? 0,
        span == null ? 0 : span.hi + 1,
      );
    }
  }

  private promoteImages(): void {
    if (this.store.images.liveCount() === 0 || this.degraded.has('images'))
      return;
    const { host, dpr, gl } = this;
    const pan = host.viewport.pan();
    promoteVectorImages(host, {
      zoomDpr: host.viewport.zoom() * dpr,
      panX: pan.x * dpr,
      panY: pan.y * dpr,
      vw: gl.drawingBufferWidth,
      vh: gl.drawingBufferHeight,
    });
  }

  private scheduleRasterPromotion(): void {
    if (this.store.images.liveCount() === 0 && !this.labelLayer?.canPromote())
      return;
    if (this.rasterPromotionTimer != null)
      clearTimeout(this.rasterPromotionTimer);
    this.rasterPromotionTimer = setTimeout(() => {
      this.rasterPromotionTimer = null;
      this.promoteImages();
      const zoomDpr = this.host.viewport.zoom() * this.dpr;
      this.withFeature('labels', () => {
        if (this.labelLayer?.maybePromote(zoomDpr)) this.requestRender();
      });
    }, RASTER_PROMOTE_DELAY_MS);
  }

  private drawTiers(
    mirror: TextureMirror,
    authored: AnnotationView[],
    view: FrameView,
    scale = 1,
    under: readonly [number, number, number, number] = [0, 0, 0, 0],
  ): void {
    const { gl } = this;
    const dim = this.store.emphasisDim();
    this.drawScene(
      mirror,
      authored,
      { ...view, emphasisPass: dim < 0 ? 0 : 1 },
      scale,
    );
    if (dim < 0) return;
    this.veil ??= new GlEmphasisVeil(gl);
    this.veil.draw(dim, under);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
    this.drawScene(mirror, authored, { ...view, emphasisPass: 2 }, scale);
  }

  private drawScene(
    mirror: TextureMirror,
    authored: AnnotationView[],
    view: FrameView,
    scale: number,
  ): void {
    const { nodes, store, imageArrays, records } = this;
    if (nodes == null) return;

    const frame = {
      ...view,
      hidePx: this.opts.hidePx ?? DEFAULT_HIDE_PX,
      nodeLodPx: this.opts.nodeLodPx ?? DEFAULT_NODE_LOD_PX,
      imageMinPx: (this.opts.imageMinPx ?? DEFAULT_IMAGE_MIN_PX) * scale,
    };
    const drawImages =
      imageArrays != null &&
      records != null &&
      store.imageCount() > 0 &&
      !this.degraded.has('images');
    const drawCharts = store.chartCount() > 0 && !this.degraded.has('charts');
    const drawAnnotations = (layer: 'background' | 'foreground'): void => {
      if (
        authored.length === 0 ||
        this.labelLayer == null ||
        imageArrays == null ||
        records == null
      )
        return;
      this.annotations?.draw(
        layer,
        [frame.width, frame.height, frame.panX, frame.panY, frame.zoomDpr],
        this.labelLayer.atlas,
        imageArrays,
        records,
        mirror,
        !this.degraded.has('images'),
      );
    };

    nodes.drawDepth(mirror, frame, store);
    drawAnnotations('background');
    if (store.parentCount() > 0) {
      nodes.drawBodies(mirror, frame, store, 'parents');
      if (drawImages)
        nodes.drawImages(mirror, frame, store, true, imageArrays, records);
      if (drawCharts) nodes.drawCharts(mirror, frame, store, true);
    }
    this.drawEdges(mirror, frame);
    if (store.ghostCount() > 0)
      nodes.drawBodies(mirror, frame, store, 'ghosts');
    if (store.underlayCount() > 0) nodes.drawLayer(mirror, frame, store, true);
    nodes.drawBodies(mirror, frame, store, 'leaf');
    if (drawImages)
      nodes.drawImages(mirror, frame, store, false, imageArrays, records);
    if (drawCharts) nodes.drawCharts(mirror, frame, store, false);
    if (store.overlayCount() > 0) nodes.drawLayer(mirror, frame, store, false);
    if (
      this.labelLayer != null &&
      this.records != null &&
      !this.degraded.has('labels') &&
      this.labelLayer.count() > 0
    ) {
      this.labels ??= new LabelPipeline(this.gl);
      this.labels.draw(mirror, this.labelLayer, this.records.labelGate, {
        ...frame,
        labelFadePx: (this.opts.labelFadePx ?? DEFAULT_LABEL_FADE_PX) * scale,
        labelMinPx: (this.opts.labelMinPx ?? DEFAULT_LABEL_MIN_PX) * scale,
      });
    }
    drawAnnotations('foreground');
  }

  private drawEdges(mirror: TextureMirror, viewport: FrameView): void {
    const { host, store } = this;
    const slots = store.highWater(GROUP_EDGES);
    if (slots === 0) return;
    const edges = (this.edges ??= new EdgePipeline(this.gl));
    const frame = this.edgeFrame(viewport);

    const curved = store.hasCurvedEdges() && !this.degraded.has('curves');
    if (store.edgeUnderlayCount() > 0) {
      edges.drawStrokes(mirror, frame, slots, 'underlay');
      if (curved) edges.drawCurvedLayer(mirror, frame, slots, 'underlay');
    }
    const cased = store.casingCount() > 0;
    edges.drawStrokes(mirror, frame, slots, cased ? 'cased' : 'line');
    if (curved) edges.drawCurvedStrokes(mirror, frame, slots, cased);
    const ends = host.arrowEnds();
    if (ends.target) edges.drawArrows(mirror, frame, slots, 0);
    if (ends.source) edges.drawArrows(mirror, frame, slots, 1);
    if (curved && ends.target) edges.drawArrows(mirror, frame, slots, 0, true);
    if (curved && ends.source) edges.drawArrows(mirror, frame, slots, 1, true);
    if (store.midArrowCount() > 0) {
      const mids = host.midArrowEnds();
      if (mids.target) edges.drawArrows(mirror, frame, slots, 2);
      if (mids.source) edges.drawArrows(mirror, frame, slots, 3);
      if (curved && mids.target)
        edges.drawArrows(mirror, frame, slots, 2, true);
      if (curved && mids.source)
        edges.drawArrows(mirror, frame, slots, 3, true);
    }
    if (store.edgeOverlayCount() > 0) {
      edges.drawStrokes(mirror, frame, slots, 'overlay');
      if (curved) edges.drawCurvedLayer(mirror, frame, slots, 'overlay');
    }
  }

  private edgeFrame(view: FrameView, pickPadPx?: number): EdgeFrame {
    const { store, host, opts } = this;
    return {
      ...view,
      edgeWidthFloor: opts.edgeWidthFloor ?? DEFAULT_EDGE_WIDTH_FLOOR,
      edgeDim:
        pickPadPx == null && opts.edgeDimming
          ? Math.min(
              0.85,
              Math.max(0, 1 - (view.edgeZoom ?? host.viewport.zoom())) * 0.85,
            )
          : 0,
      haystackSlack: store.haystackSlack(),
      curveSlack: store.curveSlack(),
      arrowScaleMax: store.arrowScaleMax(),
      arrowWidthMax: store.arrowWidthMax(),
      pickPadPx,
    };
  }

  private drawPick(
    mirror: TextureMirror,
    x: number,
    y: number,
    pad: number,
  ): void {
    const { host, store, dpr } = this;
    const slots = store.highWater(GROUP_EDGES);
    if (slots === 0) return;
    const edges = (this.edges ??= new EdgePipeline(this.gl));
    const pan = host.viewport.pan();
    const frame = this.edgeFrame(
      {
        width: PICK_TILE,
        height: PICK_TILE,
        panX: pan.x * dpr - x,
        panY: pan.y * dpr - y,
        zoomDpr: host.viewport.zoom() * dpr,
        emphasisPass: 0,
      },
      pad,
    );
    const curved = store.hasCurvedEdges() && !this.degraded.has('curves');
    const ends = host.arrowEnds();
    for (const curvedStream of [false, true]) {
      if (curvedStream && !curved) continue;
      edges.drawPickStrokes(mirror, frame, slots, curvedStream);
      if (ends.target) edges.drawArrows(mirror, frame, slots, 0, curvedStream);
      if (ends.source) edges.drawArrows(mirror, frame, slots, 1, curvedStream);
    }
    if (store.midArrowCount() > 0) {
      const mids = host.midArrowEnds();
      for (const curvedStream of [false, true]) {
        if (curvedStream && !curved) continue;
        if (mids.target)
          edges.drawArrows(mirror, frame, slots, 2, curvedStream);
        if (mids.source)
          edges.drawArrows(mirror, frame, slots, 3, curvedStream);
      }
    }
  }

  /** Use the CPU node pick shared with WebGPU and the worker host. */
  pickNodeSync(x: number, y: number, padPx = 0): number | null {
    if (this.destroyed) return null;
    return (
      cpuPickNodeTier(this, x * this.dpr, y * this.dpr, padPx * this.dpr)
        ?.slot ?? null
    );
  }

  /** Pick a leaf on the CPU, then consult the edge tile before a parent hit. */
  async pick(
    x: number,
    y: number,
    pads?: { nodePadPx?: number; edgePadPx?: number },
  ): Promise<number | null> {
    if (this.destroyed || this.mirror == null || this.degraded.has('frames'))
      return null;
    const xPx = x * this.dpr;
    const yPx = y * this.dpr;
    const nodePad = (pads?.nodePadPx ?? 0) * this.dpr;
    const edgePad = (pads?.edgePadPx ?? 0) * this.dpr;
    const hit = cpuPickNodeTier(this, xPx, yPx, nodePad);
    const nodeId = hit == null ? null : hit.slot + 1;
    if ((hit != null && !hit.isParent) || this.store.count(GROUP_EDGES) === 0)
      return nodeId;
    let picking: GlPicking;
    try {
      picking = this.picking ??= new GlPicking(this.gl);
    } catch (error) {
      if (!(error instanceof GlAllocationError)) throw error;
      this.reportAllocation(error.info);
      return nodeId;
    }
    const cached = picking.cachedIdAt(xPx, yPx, edgePad);
    if (cached != null) return cached || nodeId;
    const epoch = this.store.compactEpoch;
    const result = picking.enqueue(xPx, yPx, edgePad);
    this.schedule();
    const id = await result;
    if (id != null) return id;
    if (this.destroyed || this.mirror == null || hit == null) return null;
    if (epoch === this.store.compactEpoch) return nodeId;
    const next = cpuPickNodeTier(this, xPx, yPx, nodePad);
    return next == null ? null : next.slot + 1;
  }

  /** Return visible elements using the scene's cull inputs and scale. */
  async viewportCounts(): Promise<ViewportCounts | null> {
    if (this.destroyed || this.mirror == null || this.degraded.has('frames'))
      return null;
    return new Promise((resolve) => {
      this.countWaiters.push(resolve);
      this.requestRender();
    });
  }

  private completeCounts(view: FrameView | null): void {
    const waiters = this.countWaiters;
    this.countWaiters = [];
    const counts =
      view == null
        ? null
        : countGlViewport(
            this.store,
            view,
            this.opts.hidePx ?? DEFAULT_HIDE_PX,
            this.opts.edgeWidthFloor ?? DEFAULT_EDGE_WIDTH_FLOOR,
            !this.degraded.has('curves'),
          );
    for (const resolve of waiters) resolve(counts);
  }

  /** Force layout uses the CPU executor on this backend. */
  forceActive(): boolean {
    return false;
  }

  /** Resolve public export geometry through the same model viewport as WebGPU. */
  async exportImage(opts: ExportOptions = {}): Promise<ExportedImage> {
    await this.ready;
    if (this.container == null)
      throw new Error('The WebGL2 worker requires a resolved export view');
    return this.exportFromView(
      resolveExportView(
        opts,
        this.container.clientWidth,
        this.container.clientHeight,
        () => this.host.bounds?.() ?? this.store.boundingBox(),
        this.host.viewport,
      ),
    );
  }

  /** Queue an already resolved figure for the next coherent frame. */
  async exportFromView(view: ExportView): Promise<ExportedImage> {
    await this.ready;
    const viewState = {
      zoomDpr: view.zoom,
      panX: view.panX,
      panY: view.panY,
      vw: view.wPx,
      vh: view.hPx,
    };
    if (this.store.images.liveCount() > 0 && !this.degraded.has('images')) {
      const waitForImages = async () => {
        if (!this.store.images.busy()) return;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            this.store.images.whenSettled(),
            new Promise<void>((resolve) => {
              timeout = setTimeout(resolve, 2000);
            }),
          ]);
        } finally {
          clearTimeout(timeout);
        }
      };
      await waitForImages();
      promoteVectorImages(this.host, viewState, false);
      await waitForImages();
    }
    if (
      this.destroyed ||
      this.mirror == null ||
      this.gl.isContextLost() ||
      this.degraded.has('frames')
    )
      throw new Error('Cannot export an image: the renderer is unavailable');
    this.withFeature('labels', () => {
      this.labelLayer?.maybePromote(view.zoom);
    });
    return new Promise((resolve, reject) => {
      this.pendingExports.push({ view, resolve, reject });
      this.schedule();
    });
  }

  private submitExports(mirror: TextureMirror): void {
    this.syncStore(mirror);
    const authored = this.prepareScene(mirror);
    const jobs = this.pendingExports;
    this.pendingExports = [];
    for (const job of jobs) {
      try {
        this.exportTarget ??= new GlExportTarget(this.gl);
        const { records, labelLayer } = this;
        const figure = exportDeclutterGate(this, job.view);
        if (figure != null) records?.syncLabelGate(figure);
        const bg = job.view.bg;
        const a = bg?.[3] ?? 0;
        const under =
          bg == null
            ? ([0, 0, 0, 0] as const)
            : ([
                (bg[0] / 255) * a,
                (bg[1] / 255) * a,
                (bg[2] / 255) * a,
                a,
              ] as const);
        try {
          const copy = this.exportTarget.submit(job.view, (tile) => {
            this.clearTarget(tile, under);
            this.drawTiers(mirror, authored, tile, 1, under);
          });
          this.exportCopies.set(copy, job);
        } finally {
          if (figure != null && labelLayer != null)
            records?.syncLabelGate(labelLayer.declutter.gate);
        }
      } catch (error) {
        if (error instanceof GlAllocationError)
          this.host.emitGpuError(error.info);
        job.reject(error as Error);
      }
    }
  }

  private collectExports(): void {
    for (const [copy, job] of this.exportCopies) {
      try {
        const image = copy.collect();
        if (image == null) continue;
        job.resolve(image);
      } catch (error) {
        job.reject(error as Error);
      }
      this.exportCopies.delete(copy);
      copy.destroy();
    }
  }

  /** Read the backend and its counters. */
  stats(): RendererStats {
    return {
      backend: 'webgl2',
      frames: this.frames,
      cpuFrameMs: this.cpuFrameMs,
      gpuFrameMs: this.timer?.lastMs ?? 0,
      gpuFrameReadings: this.timer?.readings ?? 0,
      renderScale: this.scaleCtl.scale,
      uploadedBytes: this.previousUploads + this.currentUploads(),
      nodes: this.store.count(GROUP_NODES),
      edges: this.store.count(GROUP_EDGES),
      glyphs: this.labelLayer?.count() ?? 0,
      pickLatencyMs: this.picking?.lastLatencyMs ?? 0,
      pickDeferrals: this.picking?.deferrals ?? 0,
      mapperUploadedBytes: 0,
      mapperDispatches: 0,
      labelShapeHits: this.labelLayer?.memoHits ?? 0,
      labelShapeMisses: this.labelLayer?.memoMisses ?? 0,
      glyphAtlasTier: this.labelLayer?.atlas.tier ?? 1,
      gpu: this.ledger?.snapshot() ?? emptyGpuStats(),
    };
  }

  private currentUploads(): number {
    return (
      (this.mirror?.uploadedBytes ?? 0) +
      (this.labelLayer?.uploadedBytes() ?? 0) +
      (this.records?.labelGate.uploadedBytes ?? 0)
    );
  }

  private releaseResources(): void {
    if (this.frameId != null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
    for (const fence of this.fences) this.gl.deleteSync(fence);
    this.fences.length = 0;
    this.previousUploads += this.currentUploads();
    this.mirror?.destroy();
    this.mirror = null;
    this.imageArrays?.destroy();
    this.imageArrays = null;
    this.annotations?.destroy();
    this.annotations = null;
    this.veil?.destroy();
    this.veil = null;
    this.picking?.destroy();
    this.picking = null;
    this.completeCounts(null);
    this.timer?.destroy();
    this.timer = null;
    this.lowRes?.destroy();
    this.lowRes = null;
    this.upscaler?.destroy();
    this.upscaler = null;
    this.releaseExports();
    if (this.scaleSettleTimer != null) clearTimeout(this.scaleSettleTimer);
    this.scaleSettleTimer = null;
    this.records?.destroy();
    this.records = null;
    this.nodes?.destroy();
    this.nodes = null;
    this.edges?.destroy();
    this.edges = null;
    this.labels?.destroy();
    this.labels = null;
    this.labelLayer?.destroy();
    this.labelLayer = null;
    this.ledger?.close();
    if (this.rasterPromotionTimer != null)
      clearTimeout(this.rasterPromotionTimer);
    this.rasterPromotionTimer = null;
  }

  private releaseExports(): void {
    const exportError = new Error(
      'WebGL2 renderer became unavailable before export completed',
    );
    for (const job of this.pendingExports) job.reject(exportError);
    this.pendingExports.length = 0;
    for (const [copy, job] of this.exportCopies) {
      copy.destroy();
      job.reject(exportError);
    }
    this.exportCopies.clear();
    this.exportTarget?.destroy();
    this.exportTarget = null;
  }

  /** Release browser listeners and renderer resources. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.restore?.reject(
      new Error('The WebGL2 renderer was detached during recovery'),
    );
    this.restore = null;
    this.releaseResources();
    this.store.images.setDecoder(null);
    this.offInvalidate();
    this.offViewport();
    this.observer?.disconnect();
    if (this.onFontsLoadingDone != null) {
      this.container?.ownerDocument.fonts.removeEventListener(
        'loadingdone',
        this.onFontsLoadingDone,
      );
      this.onFontsLoadingDone = null;
    }
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    if (this.container != null) (this.canvas as HTMLCanvasElement).remove();
  }
}
