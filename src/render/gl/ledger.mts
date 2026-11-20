import { emptyGpuStats, ledgerLabel } from '../../gpu/gpu-ledger.mjs';
import type { GpuErrorInfo, GpuMemoryStats } from '../../public-types.mjs';

type Allocation = {
  kind: 'buffers' | 'textures';
  label: string;
  bytes: number;
};
const ledgers = new WeakMap<WebGL2RenderingContext, GlLedger>();

/** A synchronous GL allocation or fit failure, with the renderer's public error fields. */
export class GlAllocationError extends Error {
  /** Keep the label, requested bytes and error category for feature degradation. */
  constructor(readonly info: GpuErrorInfo) {
    super(info.message);
  }
}

/** Counts native storage allocations without holding a resource alive. */
export class GlLedger {
  private readonly byResource = new WeakMap<object, Allocation>();
  private totals = emptyGpuStats();
  /** Whether the context generation has been lost or destroyed. */
  closed = false;

  /** Register the ledger used by allocations on this context generation. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    ledgers.set(gl, this);
  }

  /** Allocate an owned buffer through the same storage checks as the renderer. */
  uploadBuffer(
    buffer: WebGLBuffer,
    target: number,
    bytes: number,
    usage: number,
    label: string,
  ): void {
    uploadGlBuffer(this.gl, buffer, target, bytes, usage, label);
  }

  /** Record initialized storage, replacing prior storage attached to this handle. */
  replace(resource: object, allocation: Allocation): void {
    this.retire(resource);
    this.byResource.set(resource, allocation);
    const { totals } = this;
    const { kind, label, bytes } = allocation;
    const row = totals.byLabel[label] ?? { count: 0, bytes: 0 };
    totals.byLabel[label] = { count: row.count + 1, bytes: row.bytes + bytes };
    totals[kind]++;
    totals.allocations++;
    totals.liveBytes += bytes;
    totals.peakBytes = Math.max(totals.peakBytes, totals.liveBytes);
  }

  /** Remove a resource's last allocated size from the live counts. */
  retire(resource: object): void {
    const found = this.byResource.get(resource);
    if (found == null || this.closed) return;
    this.byResource.delete(resource);
    const { kind, label, bytes } = found;
    const { totals } = this;
    const row = totals.byLabel[label];
    if (row.count === 1) delete totals.byLabel[label];
    else
      totals.byLabel[label] = {
        count: row.count - 1,
        bytes: row.bytes - bytes,
      };
    totals[kind]--;
    totals.liveBytes -= bytes;
  }

  /** Count an allocation that reached GL and was refused. */
  refused(): void {
    this.totals.allocationFailures++;
  }

  /** Return an independent snapshot for stats and worker messages. */
  snapshot(): GpuMemoryStats {
    return { ...this.totals, byLabel: { ...this.totals.byLabel } };
  }

  /** A lost or destroyed context released all tracked storage. */
  close(): void {
    this.closed = true;
    this.totals = {
      ...this.totals,
      liveBytes: 0,
      buffers: 0,
      textures: 0,
      byLabel: {},
    };
  }
}

/** Inspect the context immediately after a storage allocation and account for it. */
export function checkGlAllocation(
  gl: WebGL2RenderingContext,
  resource: object | null,
  kind: Allocation['kind'],
  label: string,
  bytes: number,
): asserts resource is object {
  const error = gl.getError();
  const ledger = ledgers.get(gl);
  if (error !== gl.NO_ERROR || resource == null) {
    ledger?.refused();
    throw new GlAllocationError({
      kind:
        error === gl.OUT_OF_MEMORY
          ? 'out-of-memory'
          : error === gl.NO_ERROR || error === gl.CONTEXT_LOST_WEBGL
            ? 'internal'
            : 'validation',
      label,
      bytes,
      message: `${label}: WebGL2 refused an allocation of ${bytes} bytes (GL error ${error})`,
    });
  }
  ledger?.replace(resource, { kind, label: ledgerLabel(label), bytes });
}

/** Retire tracked memory before deleting a native storage handle. */
export function retireGlStorage(
  gl: WebGL2RenderingContext,
  resource: object | null,
): void {
  if (resource != null) ledgers.get(gl)?.retire(resource);
}

/** Free native texture storage and retire its ledger entry. */
export function dropGlTexture(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture | null,
): void {
  retireGlStorage(gl, texture);
  gl.deleteTexture(texture);
}

/** Free native buffer storage and retire its ledger entry. */
export function dropGlBuffer(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer | null,
): void {
  retireGlStorage(gl, buffer);
  gl.deleteBuffer(buffer);
}

/** Free native depth storage and retire its ledger entry. */
export function dropGlDepth(
  gl: WebGL2RenderingContext,
  depth: WebGLRenderbuffer | null,
): void {
  retireGlStorage(gl, depth);
  gl.deleteRenderbuffer(depth);
}

/** Bind a storage buffer, allocate its bytes and account for the result. */
export function uploadGlBuffer(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer | null,
  target: number,
  data: number | ArrayBufferView,
  usage: number,
  label: string,
): void {
  if (buffer != null) {
    gl.bindBuffer(target, buffer);
    if (typeof data === 'number') gl.bufferData(target, data, usage);
    else gl.bufferData(target, data, usage);
  }
  checkGlAllocation(
    gl,
    buffer,
    'buffers',
    label,
    typeof data === 'number' ? data : data.byteLength,
  );
}
