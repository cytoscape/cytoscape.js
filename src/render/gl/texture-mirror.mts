import {
  COL,
  COLUMN_SPECS,
  columnSpec,
  GROUP_EDGES,
  GROUP_NODES,
  REF_OFFSET_FLOATS,
  CHART_REF_MAX_WORDS,
} from '../../contract.mjs';
import type { GpuErrorInfo } from '../../public-types.mjs';
import { anyGradient } from '../column-mirror.mjs';
import { CurveStrokePaint } from '../curve-stroke-paint.mjs';
import { featureOf } from '../renderer/limits.mjs';
import type {
  ColumnId,
  ColumnSpec,
  GroupName,
  ModelView,
  StoreDelta,
} from '../../contract.mjs';
import { DataTexture, textureLayout } from './data-texture.mjs';
import type { TextureLayout, TextureWords } from './data-texture.mjs';
import { GlAllocationError } from './ledger.mjs';

const blobKinds = ['curve', 'poly', 'image', 'chart'] as const;
type BlobKind = (typeof blobKinds)[number];
const zeroGradient = new Uint32Array(8);
const isGradient = (id: ColumnId): boolean =>
  id === COL.NODE_GRADIENT || id === COL.EDGE_GRADIENT;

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
  private readonly dropped = new Set<string>();
  private readonly gradients = new Set<ColumnId>();
  private gradientsFailed = false;
  private capacities: Record<GroupName, number>;
  /** Dirty-span summary of authored curved stroke paint. */
  readonly curvePaint: CurveStrokePaint;
  private destroyed = false;

  /** Allocate and upload each model column and blob. */
  constructor(
    gl: WebGL2RenderingContext,
    private readonly view: ModelView,
    layout = textureLayout(gl),
    private readonly onFeatureError?: (info: GpuErrorInfo) => void,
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
          `cy-gpu:${spec.id}`,
        );
        this.columns.set(spec.id, texture);
        this.syncColumn(spec, 0, view.capacity(spec.group), true);
      }
      for (const kind of blobKinds) {
        const texture = new DataTexture(
          gl,
          layout,
          1,
          kind === 'chart',
          `cy-gpu:${kind}-blob`,
        );
        this.blobs.set(kind, texture);
        this.syncBlob(kind);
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

  /** Whether this gradient column has populated GPU records. */
  hasGradients(id: ColumnId): boolean {
    return (
      !this.gradientsFailed &&
      (this.onFeatureError == null || this.gradients.has(id))
    );
  }

  private blobWords(kind: BlobKind): TextureWords {
    if (kind === 'curve') return this.view.curveBlob();
    if (kind === 'poly') return this.view.polyBlob();
    if (kind === 'image') return this.view.imageBlob();
    const chart = this.view.chartBlob();
    return new Uint32Array(chart.buffer, chart.byteOffset, chart.length);
  }

  private update(texture: DataTexture, write: () => void): void {
    if (this.dropped.has(texture.label)) return;
    try {
      write();
    } catch (error) {
      const feature = featureOf(texture.label);
      if (
        !(error instanceof GlAllocationError) ||
        this.onFeatureError == null ||
        feature == null ||
        feature === 'frames'
      )
        throw error;
      this.dropped.add(texture.label);
      if (feature === 'gradients') this.gradientsFailed = true;
      texture.destroy();
      this.onFeatureError(error.info);
      texture.sync(
        texture.isInteger
          ? new Uint32Array(texture.components)
          : new Float32Array(texture.components),
      );
    }
  }

  private syncColumn(
    spec: ColumnSpec,
    start: number,
    end: number,
    replace = false,
  ): void {
    const texture = this.column(spec.id);
    const data = columnWords(spec, this.view);
    this.update(texture, () => {
      if (
        isGradient(spec.id) &&
        this.onFeatureError != null &&
        !this.gradients.has(spec.id)
      ) {
        if (!anyGradient(data as Uint32Array, start, end)) {
          if (texture.texture == null) texture.sync(zeroGradient);
          return;
        }
        this.gradients.add(spec.id);
        replace = true;
      }
      const words = spec.bytesPerSlot / 4;
      texture.sync(data, start * words, end * words, replace);
    });
  }

  private syncBlob(
    kind: BlobKind,
    span?: { start: number; end: number; resized: boolean },
  ): void {
    const texture = this.blob(kind);
    const version = texture.version;
    this.update(texture, () => {
      const length =
        kind === 'image'
          ? this.view.imageBlobLength()
          : kind === 'chart'
            ? this.view.chartBlobLength()
            : 0;
      const limit = kind === 'image' ? REF_OFFSET_FLOATS : CHART_REF_MAX_WORDS;
      if (length > limit)
        throw new GlAllocationError({
          kind: 'unfit',
          label: texture.label,
          bytes: length * 4,
          message: `${texture.label}: the ${length}-word pool exceeds its ${limit}-word record reference reach`,
        });
      texture.sync(this.blobWords(kind), span?.start, span?.end, span?.resized);
    });
    if (texture.version !== version) this.version++;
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
      if (resized[spec.group]) this.syncColumn(spec, 0, next[spec.group], true);
    }
    if (resized[GROUP_NODES] || resized[GROUP_EDGES]) this.version++;
    this.capacities = next;

    for (const span of delta.spans) {
      const spec = columnSpec(span.column);
      if (resized[spec.group]) continue;
      this.syncColumn(spec, span.start, span.end);
    }

    const { curveBlob, polyBlob, imageBlob, chartBlob } = delta;
    const spans = [curveBlob, polyBlob, imageBlob, chartBlob];
    for (const [i, kind] of blobKinds.entries()) {
      const span = spans[i];
      if (span == null) continue;
      this.syncBlob(kind, span);
    }
  }

  /** Release every column and blob texture; later sync calls do nothing. */
  destroy(): void {
    for (const texture of this.columns.values()) texture.destroy();
    for (const texture of this.blobs.values()) texture.destroy();
    this.destroyed = true;
  }
}
