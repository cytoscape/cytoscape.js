import { BUFFER_USAGE } from '../gpu/webgpu-constants.mjs';
import type { MirrorDevice } from './column-mirror.mjs';

/*
Persistent GPU buffer of SDF glyph instances with per-node ranges.

Each glyph stores its node *slot*, so the vertex shader reads the node
position buffer directly — labels follow drags/layouts on-GPU with zero
CPU work here.  Only text/style changes touch this buffer: a node's old
glyph run is tombstoned (sentinel nodeSlot ⇒ degenerate quad) and the new
run is appended; the store compacts when more than half the slots are
garbage.  Uploads are one coalesced dirty span per frame; capacity growth
reallocates the GPU buffer (old one destroyed behind onSubmittedWorkDone)
and bumps `version` for lazy bind-group rebuild — the ColumnMirror rules.

CPU-canonical layout, 18 words (72 bytes) per glyph, matching the WGSL
Glyph struct:
  u32 owner word (0xffffffff = dead; else bits 0..30 the owner slot, bit
  31 the autorotate flag — set only on the edge stream), u32 packed RGBA
  color, f32 offsetX/offsetY (model px from the anchor, quad top-left),
  f32 w/h (model px), f32 u0/v0/u1/v1,
  u32 packed outline RGBA, f32 outline half-width in SDF sample units,
  f32 zoomDprMin (min-zoomed-font-size / fontSize; the glyph cull hides
  the glyph when frame.zoomDpr < zoomDprMin — round 13 D2), f32 endParam
  (0 on the node and mid-edge streams; on the end-label streams the sign
  picks the end and |v| - 1 is the arc offset — round 13 D4),
  f32 rotation (the label's own text-rotation in radians, 0 when none —
  round 27.7; autorotate rides the owner word's flag instead), f32 pad,
  u32 edge source slot, u32 edge target slot (0 for node labels; the edge
  cull and label vertex stages share these so contours cost no extra
  endpoint storage binding).
A negative u0 marks a solid background quad (no atlas sample); its v0
carries the run's glyph-block height for LOD purposes.
*/

/*
Round 27.7 widened this from 14 to 16 words to carry a per-glyph
rotation while preserving the struct's 8-byte alignment. Round 82 adds
two endpoint slots at the tail; the resulting 72-byte record lets edge
labels share those slots with the hull-contour data without exceeding the
storage-binding limit.
*/
export const GLYPH_WORDS = 18;
export const GLYPH_BYTES = GLYPH_WORDS * 4;
export const DEAD_GLYPH = 0xffffffff;
/**
 * Bit 31 of the owner word: rotate the glyph to its edge's angle in the
 * VS (text-rotation: autorotate; edge glyph stream only — element slots
 * stay far below 2^31, and the dead sentinel is the full-ones word, so
 * the flag can never collide with either).
 */
export const GLYPH_ROTATE = 0x80000000;

const INITIAL_CAP = 256;
const COMPACT_MIN = 64;

interface Range {
  start: number;
  count: number;
  /** glyphs in the run that draw an outline ring (round 95); summed
   * into `outlinedTotal` so the renderer can skip the outline pass on
   * streams without one */
  outlined: number;
}

/**
 * Count the glyphs in an interleaved run that will draw an outline
 * ring: non-solid (u0 >= 0), outline width > 0, outline alpha > 0.
 * Solid background quads reuse the outline words as their text-border
 * (B6) and draw in the fill pass regardless, so they never count.
 */
const countOutlined = (glyphWords: Uint32Array): number => {
  const f32 = new Float32Array(
    glyphWords.buffer,
    glyphWords.byteOffset,
    glyphWords.length,
  );
  let n = 0;

  for (let at = 0; at < glyphWords.length; at += GLYPH_WORDS) {
    if (
      f32[at + 6] >= 0 && // not a solid background quad
      f32[at + 11] > 0 && // outline half-width, SDF sample units
      glyphWords[at + 10] >>> 24 !== 0 // packed outline alpha byte
    ) {
      n++;
    }
  }

  return n;
};

/** Storage operations for the packed glyph records. */
export interface GlyphBufferTarget<Resource> {
  /** Allocate room for the given number of packed words. */
  create(capacityWords: number): Resource;
  /** Replace a contiguous range of words at the same offset. */
  write(
    resource: Resource,
    words: Uint32Array,
    start: number,
    end: number,
  ): void;
  /** Release the resource when its submitted work no longer needs it. */
  retire(resource: Resource): void;
  /** Release a resource after its owning renderer stops drawing. */
  destroy(resource: Resource): void;
}

/** Own glyph runs, dirty spans and compaction independently of the backend. */
export class GlyphRunBuffer<Resource> {
  /** bumps whenever the GPU buffer is reallocated ⇒ bind groups must be rebuilt */
  version: number;
  /** one past the highest glyph slot in use; the draw's instance count */
  highWater: number;
  /** total bytes uploaded via writeBuffer (stats) */
  uploadedBytes: number;
  /**
   * The most glyph slots the GPU buffer may grow to (round 138): the
   * device's bindable size over 64 bytes, and the cull's dispatch
   * reach.  Growth past it is declined — the buffer keeps its old
   * size, and {@link unfitBytes} says what was asked for.
   */
  maxSlots = Infinity;
  /** the bytes a declined growth would have needed; 0 while it fits */
  unfitBytes = 0;
  /** the renderer stopped drawing labels (round 138): sync is a no-op */
  disabled = false;

  private cap: number;
  private words: Uint32Array;
  private ranges: Map<number, Range>;
  private outlinedTotal: number;
  private garbage: number;
  private dirtyStart: number;
  private dirtyEnd: number;
  private fullUpload: boolean;
  private gpu: Resource;
  private gpuCap: number;
  private destroyed: boolean;

  /**
   * Allocates the CPU staging array and its GPU buffer at the same
   * capacity.  One instance backs one glyph stream (node, mid-edge,
   * source, target labels), since the owner-slot key space and the
   * draw's instance range are per-stream.
   *
   * @param target — allocation and upload operations for this stream
   * @param initialCap — glyph slots to preallocate; capacity doubles on
   * demand, so this only trades startup bytes against early reallocs
   */
  constructor(
    private readonly target: GlyphBufferTarget<Resource>,
    initialCap: number = INITIAL_CAP,
  ) {
    this.version = 0;
    this.highWater = 0;
    this.uploadedBytes = 0;
    this.cap = initialCap;
    this.words = new Uint32Array(initialCap * GLYPH_WORDS);
    this.ranges = new Map();
    this.outlinedTotal = 0;
    this.garbage = 0;
    this.dirtyStart = Infinity;
    this.dirtyEnd = 0;
    this.fullUpload = false;
    this.destroyed = false;
    this.gpuCap = initialCap;
    this.gpu = this.createGpuBuffer(initialCap);
  }

  /** live glyph count (for stats) */
  count(): number {
    return this.highWater - this.garbage;
  }

  /**
   * Whether any live glyph in the stream draws an outline ring.  The
   * renderer's round-95 outline pass (all outlines under all fills, so
   * a glyph's ring never bites the previous letter's ink) is skipped
   * per stream — before any GPU work — when this is false.
   */
  hasOutline(): boolean {
    return this.outlinedTotal > 0;
  }

  /**
   * The glyph instance storage buffer.  Its identity survives set() and
   * compaction but not a capacity growth, which sync() services by
   * reallocating and bumping `version` — so callers must re-read it (and
   * rebuild any bind group holding it) whenever `version` changes.
   */
  buffer(): Resource {
    return this.gpu;
  }

  /**
   * Slot compaction (19.4): drop every run at once — the owner slots
   * baked into the instances are stale wholesale, and an incremental
   * rebuild would leave ghost ranges keyed by old slots (a moved
   * element's stale run can alias a different element's new slot).  The
   * store marks all labels dirty at compaction, so the next process()
   * pass rebuilds the live runs against the new slots.
   */
  clear(): void {
    if (this.highWater === 0 && this.ranges.size === 0) {
      return;
    }

    this.ranges.clear();
    this.outlinedTotal = 0;
    this.garbage = 0;
    this.highWater = 0;
    this.dirtyStart = Infinity;
    this.dirtyEnd = 0;
    this.fullUpload = true;
  }

  /**
   * Replace (or clear, with null) a node's glyph run.  `glyphWords` is the
   * interleaved GLYPH_WORDS-per-glyph data (f32 fields bit-cast into u32).
   */
  set(nodeSlot: number, glyphWords: Uint32Array | null): void {
    if (this.disabled) {
      return; // round 138: nothing draws, so nothing is kept either
    }

    const old = this.ranges.get(nodeSlot);

    // round 25.5: a same-count replacement — the steady state of a
    // font-size tween's per-tick rebuild — rewrites the run in place:
    // no tombstones, no highWater growth, no compaction churn, and the
    // dirty span covers exactly the rewritten range
    if (
      old != null &&
      glyphWords != null &&
      glyphWords.length === old.count * GLYPH_WORDS
    ) {
      const outlined = countOutlined(glyphWords);

      this.outlinedTotal += outlined - old.outlined;
      old.outlined = outlined;
      this.words.set(glyphWords, old.start * GLYPH_WORDS);
      this.markDirty(old.start, old.start + old.count);

      return;
    }

    if (old != null) {
      for (let i = 0; i < old.count; i++) {
        this.words[(old.start + i) * GLYPH_WORDS] = DEAD_GLYPH;
      }

      this.markDirty(old.start, old.start + old.count);
      this.ranges.delete(nodeSlot);
      this.outlinedTotal -= old.outlined;
      this.garbage += old.count;
    }

    if (glyphWords != null && glyphWords.length > 0) {
      const count = glyphWords.length / GLYPH_WORDS;

      if (!Number.isInteger(count)) {
        throw new Error('Glyph data must be a whole number of glyphs');
      }

      const outlined = countOutlined(glyphWords);

      if (!this.ensureCapacity(this.highWater + count)) {
        return; // past maxSlots: the run is not kept (unfitBytes says so)
      }

      this.words.set(glyphWords, this.highWater * GLYPH_WORDS);
      this.ranges.set(nodeSlot, { start: this.highWater, count, outlined });
      this.markDirty(this.highWater, this.highWater + count);
      this.highWater += count;
      this.outlinedTotal += outlined;
    }

    if (this.garbage > COMPACT_MIN && this.garbage > this.highWater / 2) {
      this.compact();
    }
  }

  /** Upload pending changes; no-op when clean. */
  sync(): void {
    if (this.destroyed || this.disabled) {
      return;
    }

    if (this.gpuCap !== this.cap && this.cap > this.maxSlots) {
      // round 138: past the device's limits — no realloc, no upload
      // into a buffer too small for it; the renderer degrades labels
      this.unfitBytes = this.cap * GLYPH_BYTES;

      return;
    }

    if (this.gpuCap !== this.cap) {
      const old = this.gpu;

      this.gpu = this.createGpuBuffer(this.cap); // uploads the full contents
      this.gpuCap = this.cap;
      this.version++;
      this.fullUpload = false;
      this.dirtyStart = Infinity;
      this.dirtyEnd = 0;

      this.target.retire(old);

      return;
    }

    let start: number;
    let end: number;

    if (this.fullUpload) {
      start = 0;
      end = this.highWater;
    } else if (this.dirtyStart < this.dirtyEnd) {
      start = this.dirtyStart;
      end = Math.min(this.dirtyEnd, this.highWater);
    } else {
      return;
    }

    if (end > start) {
      this.target.write(
        this.gpu,
        this.words,
        start * GLYPH_WORDS,
        end * GLYPH_WORDS,
      );
      this.uploadedBytes += (end - start) * GLYPH_BYTES;
    }

    this.fullUpload = false;
    this.dirtyStart = Infinity;
    this.dirtyEnd = 0;
  }

  /**
   * Stop the stream for good (round 138: the renderer degraded labels):
   * the runs, the CPU words and the GPU buffer go — the buffer behind
   * the submitted work that may still bind it, replaced by a one-glyph
   * one — and every later set() and sync() is a no-op.  A stream that
   * reached the device's ceiling held a gigabyte on each side.
   */
  release(): void {
    if (this.disabled) {
      return;
    }

    const old = this.gpu;

    this.disabled = true;
    this.ranges.clear();
    this.outlinedTotal = 0;
    this.garbage = 0;
    this.highWater = 0;
    this.cap = 1;
    this.words = new Uint32Array(GLYPH_WORDS);
    this.gpu = this.createGpuBuffer(1);
    this.gpuCap = 1;
    this.version++;
    this.target.retire(old);
  }

  /**
   * Destroys the GPU buffer immediately and latches sync() to a no-op.
   * Unlike the deferred destroy on realloc this does not wait on
   * submitted work, so the caller must already have stopped encoding
   * draws against this stream.  The CPU words are left intact.
   */
  destroy(): void {
    this.destroyed = true;
    this.target.destroy(this.gpu);
  }

  private markDirty(start: number, end: number): void {
    this.dirtyStart = Math.min(this.dirtyStart, start);
    this.dirtyEnd = Math.max(this.dirtyEnd, end);
  }

  /** Grow the CPU words to hold `needed` glyphs; false — and nothing
   * grown — when that capacity is past `maxSlots` (round 138: the CPU
   * array stops where the GPU buffer must, or a stream the device cannot
   * bind would still grow the heap — 2.5M labelled nodes failed a 2 GiB
   * ArrayBuffer allocation inside the frame before this cap). */
  private ensureCapacity(needed: number): boolean {
    if (needed <= this.cap) {
      return true;
    }

    let cap = this.cap;

    while (cap < needed) {
      cap *= 2;
    }

    if (cap > this.maxSlots && needed <= this.maxSlots) {
      cap = this.maxSlots; // the last growth stops at the ceiling itself
    }

    if (cap > this.maxSlots) {
      this.unfitBytes = Math.max(this.unfitBytes, cap * GLYPH_BYTES);

      return false;
    }

    const grown = new Uint32Array(cap * GLYPH_WORDS);

    grown.set(this.words);
    this.words = grown;
    this.cap = cap;
    // the GPU-side realloc + full re-upload happens on the next sync()

    return true;
  }

  private compact(): void {
    const compacted = new Uint32Array(this.cap * GLYPH_WORDS);
    let write = 0;

    for (const [nodeSlot, range] of this.ranges) {
      compacted.set(
        this.words.subarray(
          range.start * GLYPH_WORDS,
          (range.start + range.count) * GLYPH_WORDS,
        ),
        write * GLYPH_WORDS,
      );

      this.ranges.set(nodeSlot, {
        start: write,
        count: range.count,
        outlined: range.outlined,
      });
      write += range.count;
    }

    this.words = compacted;
    this.highWater = write;
    this.garbage = 0;
    this.fullUpload = true; // stale tail beyond highWater is never drawn
  }

  private createGpuBuffer(cap: number): Resource {
    const buffer = this.target.create(cap * GLYPH_WORDS);

    // full upload of current contents (mirrors ColumnMirror realloc behavior)
    if (this.highWater > 0) {
      this.target.write(buffer, this.words, 0, this.highWater * GLYPH_WORDS);
      this.uploadedBytes += this.highWater * GLYPH_BYTES;
    }

    return buffer;
  }
}

/** Store the shared glyph records in a WebGPU storage buffer. */
export class GlyphBuffer extends GlyphRunBuffer<GPUBuffer> {
  /** Allocate the WebGPU stream while retaining the standard CPU record layout. */
  constructor(device: MirrorDevice, initialCap = INITIAL_CAP) {
    super(
      {
        create: (words) =>
          device.createBuffer({
            label: 'cy-gpu:glyphs',
            size: Math.max(words * 4, 4),
            usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          }),
        write: (buffer, words, start, end) =>
          device.queue.writeBuffer(
            buffer,
            start * 4,
            words.buffer,
            words.byteOffset + start * 4,
            (end - start) * 4,
          ),
        retire: (old) => {
          void device.queue.onSubmittedWorkDone().then(() => old.destroy());
        },
        destroy: (buffer) => buffer.destroy(),
      },
      initialCap,
    );
  }
}
