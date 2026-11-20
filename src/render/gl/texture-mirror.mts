import {
  COL,
  COLUMN_SPECS,
  columnSpec,
  GROUP_EDGES,
  GROUP_NODES,
} from '../../contract.mjs';
import { CurveStrokePaint } from '../curve-stroke-paint.mjs';
import type {
  ColumnId,
  ColumnSpec,
  GroupName,
  ModelView,
  StoreDelta,
} from '../../contract.mjs';
import { DataTexture, textureLayout } from './data-texture.mjs';
import type { TextureLayout, TextureWords } from './data-texture.mjs';

const blobKinds = ['curve', 'poly', 'image', 'chart'] as const;
type BlobKind = (typeof blobKinds)[number];

function usesInteger(spec: ColumnSpec): boolean {
  return (
    spec.ctor !== Float32Array ||
    spec.id === COL.EDGE_WIDTH ||
    spec.id === COL.NODE_OUTER_GEOM
  );
}

function columnWords(spec: ColumnSpec, view: ModelView): TextureWords {
  const data = view.column(spec.id);
  return usesInteger(spec)
    ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    : (data as Float32Array);
}

/**
 * The WebGL2 counterpart to the storage-buffer mirror. Columns keep
 * the same bytes and dirty-span semantics. Normal columns occupy one
 * texel per slot, with wide (eight-word) records occupying two.
 */
export class TextureMirror {
  /** Shared row width and shift for all textures in this mirror. */
  readonly layout: TextureLayout;
  /** Change counter for texture bindings. */
  version = 0;
  private readonly columns = new Map<ColumnId, DataTexture>();
  private readonly blobs = new Map<BlobKind, DataTexture>();
  private capacities: Record<GroupName, number>;
  /** Dirty-span summary of authored curved stroke paint. */
  readonly curvePaint: CurveStrokePaint;
  private destroyed = false;

  /** Allocate and upload each model column and blob. */
  constructor(
    gl: WebGL2RenderingContext,
    private readonly view: ModelView,
    layout = textureLayout(gl),
  ) {
    this.layout = layout;
    this.curvePaint = new CurveStrokePaint(view);
    this.capacities = {
      [GROUP_NODES]: view.capacity(GROUP_NODES),
      [GROUP_EDGES]: view.capacity(GROUP_EDGES),
    };

    try {
      for (const spec of COLUMN_SPECS) {
        const words = spec.bytesPerSlot / 4;
        const texels = Math.min(words, 4) as 1 | 2 | 4;
        const texture = new DataTexture(
          gl,
          layout,
          texels,
          usesInteger(spec),
          spec.id,
        );
        this.columns.set(spec.id, texture);
        texture.sync(columnWords(spec, view));
      }
      for (const kind of blobKinds) {
        const texture = new DataTexture(
          gl,
          layout,
          1,
          kind === 'chart',
          `${kind} blob`,
        );
        this.blobs.set(kind, texture);
        texture.sync(this.blobWords(kind));
      }
      this.version++;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** Cumulative bytes transferred. */
  get uploadedBytes(): number {
    let bytes = 0;
    for (const texture of this.columns.values()) bytes += texture.uploadedBytes;
    for (const texture of this.blobs.values()) bytes += texture.uploadedBytes;
    return bytes;
  }

  /** Current texture for a model column, valid until its next replacement. */
  column(id: ColumnId): DataTexture {
    return this.columns.get(id)!;
  }

  /** Current texture for a model blob. */
  blob(kind: BlobKind): DataTexture {
    return this.blobs.get(kind)!;
  }

  private blobWords(kind: BlobKind): TextureWords {
    if (kind === 'curve') return this.view.curveBlob();
    if (kind === 'poly') return this.view.polyBlob();
    if (kind === 'image') return this.view.imageBlob();
    const chart = this.view.chartBlob();
    return new Uint32Array(chart.buffer, chart.byteOffset, chart.length);
  }

  /** Reallocate grown or compacted groups, and upload the remaining spans. */
  sync(delta: StoreDelta): void {
    if (this.destroyed) return;
    const { view } = this;
    const next = {
      [GROUP_NODES]: view.capacity(GROUP_NODES),
      [GROUP_EDGES]: view.capacity(GROUP_EDGES),
    };
    const resized = {
      [GROUP_NODES]:
        delta.resized[GROUP_NODES] ||
        next[GROUP_NODES] !== this.capacities[GROUP_NODES],
      [GROUP_EDGES]:
        delta.resized[GROUP_EDGES] ||
        next[GROUP_EDGES] !== this.capacities[GROUP_EDGES],
    };
    this.curvePaint.update(delta, resized[GROUP_EDGES]);

    for (const spec of COLUMN_SPECS) {
      if (resized[spec.group])
        this.column(spec.id).sync(columnWords(spec, view), 0, undefined, true);
    }
    if (resized[GROUP_NODES] || resized[GROUP_EDGES]) this.version++;
    this.capacities = next;

    for (const span of delta.spans) {
      const spec = columnSpec(span.column);
      if (resized[spec.group]) continue;
      const words = spec.bytesPerSlot / 4;
      this.column(spec.id).sync(
        columnWords(spec, view),
        span.start * words,
        span.end * words,
      );
    }

    const { curveBlob, polyBlob, imageBlob, chartBlob } = delta;
    const spans = [curveBlob, polyBlob, imageBlob, chartBlob];
    for (const [i, kind] of blobKinds.entries()) {
      const span = spans[i];
      if (span == null) continue;
      const blob = this.blob(kind);
      const version = blob.version;
      blob.sync(this.blobWords(kind), span.start, span.end, span.resized);
      if (blob.version !== version) this.version++;
    }
  }

  /** Release every column and blob texture; later sync calls do nothing. */
  destroy(): void {
    for (const texture of this.columns.values()) texture.destroy();
    for (const texture of this.blobs.values()) texture.destroy();
    this.destroyed = true;
  }
}
