import {
  GROUP_EDGES,
  GROUP_NODES,
  LABEL_DECLUTTER_NONE,
} from '../../contract.mjs';
import type { RendererLike } from '../../core.mjs';
import { emptyGpuStats } from '../../gpu/gpu-ledger.mjs';
import type { RendererOptions, RendererStats } from '../../public-types.mjs';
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
} from '../renderer.mjs';
import { noteDeclutterDelta, updateDeclutter } from '../renderer/declutter.mjs';
import { checkFonts, watchFonts } from '../renderer/fonts.mjs';
import { promoteVectorImages } from '../renderer/force.mjs';
import { cpuPickNodeTier } from '../renderer/pick.mjs';
import { DEFAULT_HIDE_PX, DEFAULT_NODE_LOD_PX } from '../../cpu-pick.mjs';
import { NodePipeline } from './node-pipeline.mjs';
import { RecordTextures } from './record-textures.mjs';
import { EdgePipeline } from './edge-pipeline.mjs';
import { GlImageArrays } from './image-arrays.mjs';
import { LabelPipeline } from './label-pipeline.mjs';
import { createGlLabelLayout } from './label-resources.mjs';
import type { GlLabelLayout } from './label-resources.mjs';
import { TextureMirror } from './texture-mirror.mjs';

/** The same-thread WebGL2 renderer. The store is canonical across context loss. */
export class WebGL2Renderer implements RendererLike {
  /** Canvas consumed by the pointer handler. */
  readonly canvas: HTMLCanvasElement;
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
  private nodes: NodePipeline | null = null;
  private edges: EdgePipeline | null = null;
  private labels: LabelPipeline | null = null;
  private imageArrays: GlImageArrays | null = null;
  private rasterPromotionTimer: ReturnType<typeof setTimeout> | null = null;
  private seenCompactEpoch = 0;
  private readonly observer: ResizeObserver | null;
  private readonly offInvalidate: () => void;
  private readonly offViewport: () => void;
  private readonly fences: WebGLSync[] = [];
  private dprQuery: MediaQueryList | null = null;
  private frameId: number | null = null;
  private needsDraw = true;
  private frames = 0;
  private cpuFrameMs = 0;
  private previousUploads = 0;
  private restore: {
    resolve: () => void;
    reject: (reason: Error) => void;
  } | null = null;

  /** Mount the canvas and start building its context resources. */
  constructor(
    readonly host: RenderHost,
    private readonly container: HTMLElement,
    readonly opts: RendererOptions,
  ) {
    this.store = host.store;

    if (container.ownerDocument == null) {
      throw new Error('WebGL2 needs a container in a browser document');
    }

    const canvas = mountCanvas(container);
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      premultipliedAlpha: true,
    });
    if (gl == null) {
      canvas.remove();
      throw new Error('Could not get a WebGL2 canvas context');
    }

    this.canvas = canvas;
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.offInvalidate = this.store.onInvalidate(() => this.requestRender());
    this.offViewport = this.host.onViewportChange(() => {
      this.requestRender();
      this.scheduleRasterPromotion();
    });
    this.observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(this.onResize);
    this.observer?.observe(this.container);
    this.resize();
    this.watchDpr();
    watchFonts(this);
    this.ready = Promise.resolve().then(() => {
      if (!this.destroyed && this.restore == null) this.rebuild();
    });
  }

  private rebuild(): void {
    this.store.flushDerived();
    this.mirror = new TextureMirror(this.gl, this.store);
    this.records = new RecordTextures(this.gl, this.mirror.layout);
    this.nodes = new NodePipeline(this.gl);
    this.labelLayer = createGlLabelLayout(
      this.gl,
      this.mirror.layout,
      this.store,
    );
    this.labelLayer.setMaxGlyphs(
      Math.floor((this.mirror.layout.maxTexels * 4) / GLYPH_WORDS),
    );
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
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    if (this.opts.pixelRatio == null || this.opts.pixelRatio === 'auto') {
      this.dprQuery =
        this.container.ownerDocument.defaultView?.matchMedia(
          `(resolution: ${this.dpr}dppx)`,
        ) ?? null;
      this.dprQuery?.addEventListener('change', this.onDprChange);
    }
  }

  /** Re-measure CSS and drawing buffer dimensions. */
  resize(): void {
    if (this.destroyed) return;
    const ratio = this.opts.pixelRatio;
    this.dpr =
      typeof ratio === 'number'
        ? ratio
        : this.container.ownerDocument.defaultView?.devicePixelRatio || 1;
    sizeCanvas(this.container, this.canvas, this.dpr);
    this.requestRender();
    this.scheduleRasterPromotion();
  }

  /** Coalesce invalidations into the next frame with room on the GPU queue. */
  requestRender(): void {
    this.needsDraw = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.destroyed || this.mirror == null || this.frameId != null) return;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = null;
      try {
        this.draw();
      } catch (error) {
        this.releaseResources();
        this.host.emitError(String(error));
      }
    });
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
    if (this.needsDraw && this.fences.length < MAX_IN_FLIGHT_FRAMES) {
      const start = performance.now();
      this.needsDraw = false;
      this.store.flushDerived();
      const delta = this.store.takeDelta();
      mirror.sync(delta);
      noteDeclutterDelta(this, delta);
      this.store.takeMapperSpans();
      this.prepareLabels();
      if (this.records != null && this.store.images.liveCount() > 0) {
        this.imageArrays ??= new GlImageArrays(gl, this.records);
      }
      if (this.imageArrays?.sync(this.store.images))
        this.scheduleRasterPromotion();
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.depthMask(false);
      this.drawScene(mirror);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence != null) this.fences.push(fence);
      gl.flush();
      this.frames++;
      this.cpuFrameMs = performance.now() - start;
      this.host.emitRender();
    }
    if (this.needsDraw || this.fences.length > 0) this.schedule();
  }

  private prepareLabels(): void {
    const { labelLayer, records, store } = this;
    if (labelLayer == null || records == null) return;
    if (this.seenCompactEpoch !== store.compactEpoch) {
      this.seenCompactEpoch = store.compactEpoch;
      labelLayer.onCompacted();
    }
    labelLayer.process();
    if (labelLayer.unfitBytes() > 0) labelLayer.disable();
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
    if (this.store.images.liveCount() === 0) return;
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
      if (this.labelLayer?.maybePromote(zoomDpr)) this.requestRender();
    }, RASTER_PROMOTE_DELAY_MS);
  }

  private drawScene(mirror: TextureMirror): void {
    const { nodes, store, host, dpr, imageArrays, records } = this;
    if (nodes == null) return;

    const pan = host.viewport.pan();
    const frame = {
      panX: pan.x * dpr,
      panY: pan.y * dpr,
      zoomDpr: host.viewport.zoom() * dpr,
      hidePx: this.opts.hidePx ?? DEFAULT_HIDE_PX,
      nodeLodPx: this.opts.nodeLodPx ?? DEFAULT_NODE_LOD_PX,
      imageMinPx: this.opts.imageMinPx ?? DEFAULT_IMAGE_MIN_PX,
    };

    nodes.drawDepth(mirror, frame, store);
    if (store.parentCount() > 0) {
      nodes.drawBodies(mirror, frame, store, 'parents');
      if (
        imageArrays != null &&
        records != null &&
        store.images.liveCount() > 0
      )
        nodes.drawImages(mirror, frame, store, true, imageArrays, records);
      if (store.chartCount() > 0) nodes.drawCharts(mirror, frame, store, true);
    }
    this.drawEdges(mirror, frame);
    if (store.ghostCount() > 0)
      nodes.drawBodies(mirror, frame, store, 'ghosts');
    if (store.underlayCount() > 0) nodes.drawLayer(mirror, frame, store, true);
    nodes.drawBodies(mirror, frame, store, 'leaf');
    if (imageArrays != null && records != null && store.images.liveCount() > 0)
      nodes.drawImages(mirror, frame, store, false, imageArrays, records);
    if (store.chartCount() > 0) nodes.drawCharts(mirror, frame, store, false);
    if (store.overlayCount() > 0) nodes.drawLayer(mirror, frame, store, false);
    if (
      this.labelLayer != null &&
      this.records != null &&
      this.labelLayer.count() > 0
    ) {
      this.labels ??= new LabelPipeline(this.gl);
      this.labels.draw(mirror, this.labelLayer, this.records.labelGate, {
        ...frame,
        labelFadePx: this.opts.labelFadePx ?? DEFAULT_LABEL_FADE_PX,
        labelMinPx: this.opts.labelMinPx ?? DEFAULT_LABEL_MIN_PX,
      });
    }
  }

  private drawEdges(
    mirror: TextureMirror,
    viewport: { panX: number; panY: number; zoomDpr: number },
  ): void {
    const { host, store } = this;
    const slots = store.highWater(GROUP_EDGES);
    if (slots === 0) return;
    const edges = (this.edges ??= new EdgePipeline(this.gl));
    const zoom = host.viewport.zoom();
    const frame = {
      ...viewport,
      edgeWidthFloor: this.opts.edgeWidthFloor ?? DEFAULT_EDGE_WIDTH_FLOOR,
      edgeDim: this.opts.edgeDimming
        ? Math.min(0.85, Math.max(0, 1 - zoom) * 0.85)
        : 0,
      haystackSlack: store.haystackSlack(),
      curveSlack: store.curveSlack(),
      arrowScaleMax: store.arrowScaleMax(),
      arrowWidthMax: store.arrowWidthMax(),
    };

    const curved = store.hasCurvedEdges();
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

  /** Use the CPU node pick shared with WebGPU and the worker host. */
  pickNodeSync(x: number, y: number, padPx = 0): number | null {
    if (this.destroyed) return null;
    return (
      cpuPickNodeTier(this, x * this.dpr, y * this.dpr, padPx * this.dpr)
        ?.slot ?? null
    );
  }

  /** Return the node's packed pick ID; edge picking is a later pass. */
  async pick(
    x: number,
    y: number,
    pads?: { nodePadPx?: number },
  ): Promise<number | null> {
    const slot = this.pickNodeSync(x, y, pads?.nodePadPx);
    return slot == null ? null : slot + 1;
  }

  /** Visible counts are driven by the draw predicates as their passes land. */
  async viewportCounts(): Promise<null> {
    return null;
  }

  /** Force layout uses the CPU executor on this backend. */
  forceActive(): boolean {
    return false;
  }

  /** Image export is added with the framebuffer export pass. */
  async exportImage(): Promise<never> {
    throw new Error('Image export is unavailable on the WebGL2 renderer');
  }

  /** Read the backend and its counters. */
  stats(): RendererStats {
    return {
      backend: 'webgl2',
      frames: this.frames,
      cpuFrameMs: this.cpuFrameMs,
      gpuFrameMs: 0,
      gpuFrameReadings: 0,
      renderScale: 1,
      uploadedBytes: this.previousUploads + this.currentUploads(),
      nodes: this.store.count(GROUP_NODES),
      edges: this.store.count(GROUP_EDGES),
      glyphs: this.labelLayer?.count() ?? 0,
      pickLatencyMs: 0,
      pickDeferrals: 0,
      mapperUploadedBytes: 0,
      mapperDispatches: 0,
      labelShapeHits: this.labelLayer?.memoHits ?? 0,
      labelShapeMisses: this.labelLayer?.memoMisses ?? 0,
      glyphAtlasTier: this.labelLayer?.atlas.tier ?? 1,
      gpu: emptyGpuStats(),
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
    if (this.rasterPromotionTimer != null)
      clearTimeout(this.rasterPromotionTimer);
    this.rasterPromotionTimer = null;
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
      this.container.ownerDocument.fonts.removeEventListener(
        'loadingdone',
        this.onFontsLoadingDone,
      );
      this.onFontsLoadingDone = null;
    }
    this.dprQuery?.removeEventListener('change', this.onDprChange);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.canvas.remove();
  }
}
