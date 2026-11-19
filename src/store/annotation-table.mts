import { IMAGE_KIND_AUTO } from '../image-registry.mjs';
import type { ImageRegistry } from '../image-registry.mjs';
import { DATA_ID } from '../contract.mjs';
import type {
  AnnotationDefinition,
  AnnotationAttachment,
  AnnotationPatch,
} from '../annotation-types.mjs';

/** CPU-owned record. Handles retain this identity, never a reusable slot. */
export interface AnnotationRecord {
  definition: AnnotationDefinition;
  alive: boolean;
  selected: boolean;
  active: boolean;
  generation: number;
  imageId?: number;
  imageUrl?: string;
}
const KINDS = new Set(['shape', 'text', 'line', 'arrow', 'image']);
const SHAPES = new Set([
  'rectangle',
  'round-rectangle',
  'ellipse',
  'triangle',
  'pentagon',
  'hexagon',
  'heptagon',
  'octagon',
  'star',
  'star5',
  'star6',
  'diamond',
  'parallelogram',
  'custom',
]);
/** Validate before committing a record replacement. @internal */
export function validateAnnotation(def: AnnotationDefinition): void {
  if (!KINDS.has(def.kind))
    throw new Error(`Unknown annotation kind '${def.kind}'`);
  if (def.layer !== 'background' && def.layer !== 'foreground')
    throw new Error(`Unknown annotation layer '${def.layer}'`);
  if (def.kind === 'shape' && !SHAPES.has(def.shape ?? 'rectangle'))
    throw new Error(`Unknown annotation shape '${def.shape}'`);
  const points = [def.position];
  if (def.kind === 'line' || def.kind === 'arrow')
    points.push(def.start, def.end, ...(def.bends ?? []));
  if (
    points.some(
      (p) => p == null || !Number.isFinite(p.x) || !Number.isFinite(p.y),
    ) ||
    !Number.isFinite(def.width) ||
    !Number.isFinite(def.height) ||
    def.width! < 0 ||
    def.height! < 0
  ) {
    throw new Error(
      'Annotation geometry must be finite with non-negative dimensions',
    );
  }
  if (
    (def.kind === 'shape' || def.kind === 'text') &&
    def.text != null &&
    typeof def.text !== 'string'
  )
    throw new Error('Annotation text must be a string');
  if (
    def.kind === 'image' &&
    def.image != null &&
    typeof def.image !== 'string'
  )
    throw new Error('Annotation image must be a URL string');
}
/** Isolated geometry and structural copies; runtime metadata shares values like element data. @internal */
export function copyAnnotation(
  def: AnnotationDefinition,
): AnnotationDefinition {
  const out = {
    ...def,
    data: { ...def.data },
    position: { ...def.position! },
    style: { ...def.style },
    foreign: { ...def.foreign },
  };
  if ('attachment' in def && def.attachment != null)
    (out as typeof def).attachment = copyAttachment(def.attachment);
  if (def.kind === 'line' || def.kind === 'arrow')
    Object.assign(out, {
      start: { ...def.start! },
      end: { ...def.end! },
      bends: def.bends?.map((p) => ({ ...p })),
      attachments: Object.fromEntries(
        Object.entries(def.attachments ?? {}).map(([k, a]) => [
          k,
          copyAttachment(a!),
        ]),
      ),
    });
  return out;
}
/** Copy one attachment without exposing mutable structural references. @internal */
export function copyAttachment(a: AnnotationAttachment): AnnotationAttachment {
  return { ...a, ...(a.offset == null ? {} : { offset: { ...a.offset } }) };
}
/** Reject silent JSON losses, with the owning ID and top-level metadata key. @internal */
export function persistentAnnotation(
  def: AnnotationDefinition,
): AnnotationDefinition {
  const check = (v: unknown, seen: Set<object>): boolean => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean')
      return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (typeof v !== 'object' || seen.has(v)) return false;
    if (
      !Array.isArray(v) &&
      Object.getPrototypeOf(v) !== Object.prototype &&
      Object.getPrototypeOf(v) !== null
    )
      return false;
    if (Reflect.ownKeys(v).some((k) => typeof k === 'symbol')) return false;
    if (Array.isArray(v)) {
      if (
        Object.getPrototypeOf(v) !== Array.prototype ||
        Reflect.ownKeys(v).length !== v.length + 1
      )
        return false;
    } else if (Reflect.ownKeys(v).length !== Object.keys(v).length)
      return false;
    seen.add(v);
    const valid = Array.isArray(v)
      ? Array.from(v).every((x) => check(x, seen))
      : Object.keys(v).every((k) =>
          check((v as Record<string, unknown>)[k], seen),
        );
    seen.delete(v);
    return valid;
  };
  for (const [key, value] of Object.entries(def.data ?? {})) {
    if (!check(value, new Set()))
      throw new Error(
        `Annotation '${def.data?.[DATA_ID]}' metadata key '${key}' cannot round-trip through JSON`,
      );
  }
  return JSON.parse(JSON.stringify(def));
}
/** Store-owned insertion-order sidecar; no graph group, adjacency or slots. @internal */
export class AnnotationTable {
  /** Live identities, in insertion order. */
  readonly records = new Map<string, AnnotationRecord>();
  /** Monotone coarse invalidation counter. */
  epoch = 0;
  private generation = 0;
  /** @param invalidate — use the store's existing invalidation channel */
  constructor(
    private readonly invalidate: () => void,
    private readonly images: () => ImageRegistry,
  ) {}
  /** Schedule a frame and mark the whole small population dirty. */
  touch(): void {
    this.epoch++;
    this.invalidate();
  }
  /** Prepare a normalized declaration without mutating the sidecar. @param def — authored declaration @param id — globally unique identity @returns normalized definition @throws for invalid geometry, kind, layer or content */
  prepare(def: AnnotationDefinition, id: string): AnnotationDefinition {
    const line = def.kind === 'line' || def.kind === 'arrow';
    const normalized = copyAnnotation({
      layer: 'foreground',
      width: 100,
      height: 50,
      position: { x: 0, y: 0 },
      ...(line ? { start: { x: 0, y: 0 }, end: { x: 100, y: 0 } } : {}),
      ...def,
      data: { ...def.data, [DATA_ID]: id },
    } as AnnotationDefinition);
    if ('attachment' in normalized && normalized.attachment == null)
      delete normalized.attachment;
    if (line) delete (normalized as { attachment?: unknown }).attachment;
    validateAnnotation(normalized);
    return normalized;
  }
  /** Insert a validated declaration. @param definition — prepared declaration @returns stable identity record */
  add(definition: AnnotationDefinition): AnnotationRecord {
    const row = {
      definition,
      alive: true,
      selected: false,
      active: false,
      generation: ++this.generation,
    };
    this.syncImage(row);
    this.records.set(definition.data![DATA_ID]!, row);
    this.touch();
    return row;
  }
  /** Validate a replacement without mutation. @param row — existing identity @param patch — authored changes @returns prepared replacement @throws for dead handles or changes to immutable kind/identity */
  replacement(
    row: AnnotationRecord,
    patch: AnnotationPatch,
  ): AnnotationDefinition {
    if (!row.alive) throw new Error('Can not update a removed annotation');
    const old = row.definition;
    if (patch.kind != null && patch.kind !== old.kind)
      throw new Error('Annotation kind is immutable');
    if (
      patch.data?.[DATA_ID] != null &&
      patch.data[DATA_ID] !== old.data![DATA_ID]
    )
      throw new Error(
        "Can not change the immutable annotation data field 'id'",
      );
    return this.prepare(
      {
        ...old,
        ...patch,
        data: { ...old.data, ...patch.data },
      } as AnnotationDefinition,
      old.data![DATA_ID]!,
    );
  }
  /** Remove terminally; reusing the ID never revives this identity. @param row — record to remove */
  remove(row: AnnotationRecord): void {
    if (!row.alive) return;
    if (row.imageId != null) this.images().release(row.imageId);
    row.imageId = undefined;
    row.alive = false;
    row.selected = false;
    this.records.delete(row.definition.data![DATA_ID]!);
    this.touch();
  }
  /** Match image ownership to authored resource changes. @param row — live record */
  syncImage(row: AnnotationRecord): void {
    const d = row.definition;
    const url = d.kind === 'image' ? d.image : undefined;
    if (row.imageUrl === url) return;
    if (row.imageId != null) this.images().release(row.imageId);
    row.imageUrl = url;
    row.imageId = url ? this.images().acquire(url, IMAGE_KIND_AUTO) : undefined;
  }
  /** Paint order: insertion order within each tier. @returns a fresh list of live records */
  list(): AnnotationRecord[] {
    const all = [...this.records.values()];
    return [
      ...all.filter((a) => a.definition.layer === 'background'),
      ...all.filter((a) => a.definition.layer === 'foreground'),
    ];
  }
}
