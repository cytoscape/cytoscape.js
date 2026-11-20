import {
  checkGlAllocation,
  dropGlBuffer,
  dropGlDepth,
  dropGlTexture,
  uploadGlBuffer,
} from './ledger.mjs';
import { PICK_TILE } from '../picking.mjs';

type Point = { x: number; y: number; pad: number };
type Request = Point & {
  at: number;
  resolvers: ((id: number | null) => void)[];
};
type Flight = {
  buffer: WebGLBuffer;
  fence: WebGLSync;
  request: Request;
  epoch: number;
  originX: number;
  originY: number;
};

const TILE_AREA = PICK_TILE * PICK_TILE;
const HALF = PICK_TILE / 2;
const RING_SIZE = 3;

/** A cursor-centered integer tile, with asynchronous readbacks and a local cache. */
export class GlPicking {
  private framebuffer: WebGLFramebuffer | null = null;
  private texture: WebGLTexture | null = null;
  private depth: WebGLRenderbuffer | null = null;
  private readonly free: WebGLBuffer[] = [];
  private readonly flights: Flight[] = [];
  private readonly pixels = new Uint32Array(TILE_AREA);
  private cache: { x: number; y: number; pad: number } | null = null;
  private request: Request | null = null;
  private epoch = 0;
  /** Wall time from the latest pick request to the available readback. */
  lastLatencyMs = 0;
  /** Number of ticks a pending pick waited for a free staging buffer. */
  deferrals = 0;

  /** Allocate a fixed pick tile and three staging buffers. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    try {
      this.framebuffer = gl.createFramebuffer();
      this.depth = gl.createRenderbuffer();
      this.texture = gl.createTexture();
      if (
        this.framebuffer == null ||
        this.depth == null ||
        this.texture == null
      )
        throw new Error('WebGL2 could not allocate the pick tile');
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, PICK_TILE, PICK_TILE);
      checkGlAllocation(
        gl,
        this.texture,
        'textures',
        'cy-gpu:pick-tile',
        TILE_AREA * 4,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
      gl.renderbufferStorage(
        gl.RENDERBUFFER,
        gl.DEPTH_COMPONENT32F,
        PICK_TILE,
        PICK_TILE,
      );
      checkGlAllocation(
        gl,
        this.depth,
        'textures',
        'cy-gpu:pick-depth',
        TILE_AREA * 4,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this.texture,
        0,
      );
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.RENDERBUFFER,
        this.depth,
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('WebGL2 pick tile framebuffer is incomplete');
      for (let i = 0; i < RING_SIZE; i++) {
        const buffer = gl.createBuffer();
        if (buffer == null)
          throw new Error('WebGL2 could not allocate pick staging');
        this.free.push(buffer);
        uploadGlBuffer(
          gl,
          buffer,
          gl.PIXEL_PACK_BUFFER,
          TILE_AREA * 4,
          gl.STREAM_READ,
          'cy-gpu:pick-staging',
        );
      }
    } catch (error) {
      this.destroy();
      throw error;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
  }

  /** The cache changes whenever store or viewport inputs change. */
  invalidateCache(): void {
    this.epoch++;
    this.cache = null;
  }

  /** Reuse the latest answer for the same halo within the captured tile. */
  cachedIdAt(x: number, y: number, pad: number): number | null {
    const cache = this.cache;
    if (cache == null || cache.pad !== pad) return null;
    const u = Math.floor(x) - cache.x;
    const v = Math.floor(y) - cache.y;
    if (u < 0 || u >= PICK_TILE || v < 0 || v >= PICK_TILE) return null;
    return this.pixels[(PICK_TILE - 1 - v) * PICK_TILE + u];
  }

  /** Latest position wins until a staging slot is available. */
  enqueue(x: number, y: number, pad: number): Promise<number | null> {
    return new Promise((resolve) => {
      const resolvers = this.request?.resolvers ?? [];
      resolvers.push(resolve);
      this.request = { x, y, pad, at: performance.now(), resolvers };
    });
  }

  /** Check whether a pick or readback still needs a frame tick. */
  pending(): boolean {
    return this.request != null || this.flights.length > 0;
  }

  /** Draw and stage one tile without blocking the UI thread. */
  submit(draw: (x: number, y: number, pad: number) => void): void {
    const request = this.request;
    if (request == null) return;
    const buffer = this.free.pop();
    if (buffer == null) {
      this.deferrals++;
      return;
    }
    const { gl } = this;
    const originX = Math.floor(request.x) - HALF;
    const originY = Math.floor(request.y) - HALF;
    this.request = null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, PICK_TILE, PICK_TILE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    try {
      draw(originX, originY, request.pad);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.readPixels(
        0,
        0,
        PICK_TILE,
        PICK_TILE,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        0,
      );
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence == null)
        throw new Error('WebGL2 could not fence a pick readback');
      this.flights.push({
        buffer,
        fence,
        request,
        epoch: this.epoch,
        originX,
        originY,
      });
      gl.flush();
    } catch (error) {
      this.free.push(buffer);
      for (const resolve of request.resolvers) resolve(null);
      throw error;
    } finally {
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /** Consume only signalled fences. GL stores rows starting at the bottom. */
  reap(): void {
    const { gl } = this;
    while (this.flights.length > 0) {
      const f = this.flights[0];
      const result = gl.clientWaitSync(f.fence, 0, 0);
      if (result === gl.TIMEOUT_EXPIRED) break;
      this.flights.shift();
      this.free.push(f.buffer);
      gl.deleteSync(f.fence);
      let id: number | null = null;
      if (result !== gl.WAIT_FAILED) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, f.buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.pixels);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        this.cache =
          f.epoch === this.epoch
            ? { x: f.originX, y: f.originY, pad: f.request.pad }
            : null;
        id = this.pixels[(HALF - 1) * PICK_TILE + HALF] || null;
        this.lastLatencyMs = performance.now() - f.request.at;
      }
      for (const resolve of f.request.resolvers) resolve(id);
    }
  }

  /** Resolve outstanding callers and release the tile and staging buffers. */
  destroy(): void {
    const { gl } = this;
    for (const f of this.flights) {
      for (const resolve of f.request.resolvers) resolve(null);
      gl.deleteSync(f.fence);
      dropGlBuffer(gl, f.buffer);
    }
    for (const resolve of this.request?.resolvers ?? []) resolve(null);
    for (const buffer of this.free) dropGlBuffer(gl, buffer);
    gl.deleteFramebuffer(this.framebuffer);
    dropGlTexture(gl, this.texture);
    dropGlDepth(gl, this.depth);
    this.flights.length = 0;
    this.free.length = 0;
    this.request = null;
    this.cache = null;
  }
}
