import { DATA_ID } from './contract.mjs';
import type { Core } from './core.mjs';
import type { EventHandler } from './emitter.mjs';
import type {
  AnnotationAttachment,
  AnnotationDefinition,
  AnnotationPatch,
  AnnotationQuery,
  AnnotationResize,
  AnnotationStyle,
} from './annotation-types.mjs';
import type { AnnotationRecord } from './store/annotation-table.mjs';
import {
  copyAnnotation,
  copyAttachment,
  persistentAnnotation,
} from './store/annotation-table.mjs';
import {
  annotationBounds,
  annotationBox,
  annotationEnd,
  annotationGeometry,
  annotationPosition,
  annotationStyle,
  annotationTarget,
  validateAttachments,
} from './annotation-geometry.mjs';
import type { AnnotationBounds } from './annotation-geometry.mjs';
import type { Position } from './types.mjs';

const handles = new WeakMap<AnnotationRecord, AnnotationCollection>();
/** Intern one annotation handle without mixing it with graph collections. @internal */
export function annotationHandle(
  cy: Core,
  row: AnnotationRecord,
): AnnotationCollection {
  let h = handles.get(row);
  if (h == null) {
    h = new AnnotationCollection(cy, [row], true);
    handles.set(row, h);
  }
  return h;
}
/** A predicate over one annotation and its insertion-order index. */
export type AnnotationPredicate = (
  annotation: AnnotationCollection,
  index: number,
) => boolean;
/** Separate ordered collection of authored annotations, with first-item reads and atomic bulk writes. */
export class AnnotationCollection implements Iterable<AnnotationCollection> {
  [index: number]: AnnotationCollection;
  /** Number of identities, including terminally removed handles in a retained collection.
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.length); // 1
   */
  readonly length: number;
  /** @internal */
  readonly _cy: Core;
  /** @internal */
  readonly _rows: AnnotationRecord[];
  /** @internal */
  constructor(_cy: Core, _rows: AnnotationRecord[], singleton = false) {
    this._cy = _cy;
    this._rows = _rows;
    this.length = _rows.length;
    for (let i = 0; i < _rows.length; i++)
      this[i] = singleton ? this : annotationHandle(_cy, _rows[i]);
  }
  /** Iterate one annotation at a time. @returns an iterator */
  *[Symbol.iterator](): Iterator<AnnotationCollection> {
    for (let i = 0; i < this.length; i++) yield this[i];
  }
  /** Apply a callback in paint order.
   * @param callback — receives handle and index
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * annotations.forEach(() => count++);
   * console.log(count); // 1
   */
  forEach(
    callback: (annotation: AnnotationCollection, index: number) => void,
  ): this {
    for (let i = 0; i < this.length; i++) callback(this[i], i);
    return this;
  }
  /** Materialize callback results.
   * @param callback — receives handle and index
   * @returns mapped values
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.map(a => a.id())); // ["note"]
   */
  map<T>(
    callback: (annotation: AnnotationCollection, index: number) => T,
  ): T[] {
    return this._rows.map((_, i) => callback(this[i], i));
  }
  /** The first handle or an empty collection.
   * @returns a collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.first().id()); // 'note'
   */
  first(): AnnotationCollection {
    return this[0] ?? new AnnotationCollection(this._cy, []);
  }
  /** Whether this collection contains no identities.
   * @returns true when empty
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.empty()); // false
   */
  empty(): boolean {
    return this.length === 0;
  }
  /** Immutable identity, retained after removal.
   * @returns the first ID or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.id()); // 'note'
   */
  id(): string | undefined {
    return this._rows[0]?.definition.data?.[DATA_ID];
  }
  /** Built-in kind; metadata named kind is independent.
   * @returns first built-in kind or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.kind()); // 'shape'
   */
  kind(): AnnotationDefinition['kind'] | undefined {
    return this._rows[0]?.definition.kind;
  }
  /** First structural paint tier.
   * @returns the layer or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.layer()); // 'foreground'
   */
  layer(): 'background' | 'foreground' | undefined {
    return this._rows[0]?.definition.layer;
  }
  /** Whether the first identity is terminally removed.
   * @returns true for removed or empty
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.removed()); // false
   */
  removed(): boolean {
    return !this._rows[0]?.alive;
  }
  /** Filter by predicate or structured kind, layer, state and metadata query.
   * @param query — filter, preserving order
   * @returns matching identities
   * @throws for unknown query keys
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.filter({ kind: 'shape' }).length); // 1
   */
  filter(query: AnnotationPredicate | AnnotationQuery): AnnotationCollection {
    if (typeof query === 'function')
      return new AnnotationCollection(
        this._cy,
        this._rows.filter((_, i) => query(this[i], i)),
      );
    const keys = Object.keys(query);
    for (const key of keys)
      if (
        ![
          'kind',
          'layer',
          'selected',
          'selectable',
          'locked',
          'visible',
          'data',
        ].includes(key)
      )
        throw new Error(`Unknown annotation query key '${key}'`);
    return this.filter(
      (a) =>
        !a.removed() &&
        keys.every((key) => {
          const row = a._rows[0];
          const d = row.definition;
          if (key === 'data')
            return Object.entries(query.data!).every(
              ([k, v]) => d.data?.[k] === v,
            );
          if (key === 'selected') return row.selected === query.selected;
          if (key === 'selectable' || key === 'visible')
            return (d[key] !== false) === query[key];
          if (key === 'locked') return (d.locked === true) === query.locked;
          return d[key as 'kind' | 'layer'] === query[key as 'kind' | 'layer'];
        }),
    );
  }
  /** Read application metadata plus immutable id.
   * @returns a shallow snapshot or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.data().id); // 'note'
   */
  data(): Record<string, unknown> | undefined;
  /** Read one application field.
   * @param key — field name
   * @returns value or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.data('id')); // 'note'
   */
  data(key: string): unknown;
  /** Replace one application field on every live identity.
   * @param key — field name
   * @param value — undefined removes a field
   * @returns this collection
   * @throws for a changed identity
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data('score', 9);
   * console.log(annotations.data('score')); // 9
   */
  data(key: string, value: unknown): this;
  /** Merge application fields once per annotation, suppressing unchanged values by identity.
   * @param patch — fields to replace
   * @returns this collection
   * @throws for changed identities, before any writes
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data({ score: 9 });
   * console.log(annotations.data('score')); // 9
   */
  data(patch: Record<string, unknown>): this;
  /** Dispatch the documented reader and writer overloads.
   * @param key — field name or row patch
   * @param value — replacement field value
   * @returns the first value or this collection
   * @throws for invalid writes, as documented by the setter overloads
   */
  data(key?: string | Record<string, unknown>, value?: unknown): unknown {
    if (arguments.length === 0)
      return this._rows[0]?.alive
        ? { ...this._rows[0].definition.data }
        : undefined;
    if (typeof key === 'string' && arguments.length === 1)
      return this._rows[0]?.alive
        ? this._rows[0].definition.data?.[key]
        : undefined;
    const patch = typeof key === 'string' ? { [key]: value } : key!;
    for (const row of this._rows)
      if (
        row.alive &&
        DATA_ID in patch &&
        patch[DATA_ID] !== row.definition.data![DATA_ID]
      )
        throw new Error(
          "Can not change the immutable annotation data field 'id'",
        );
    const changed: AnnotationRecord[] = [];
    for (const row of this._rows) {
      if (!row.alive) continue;
      const data = row.definition.data!;
      let dirty = false;
      for (const [k, v] of Object.entries(patch)) {
        if (k === DATA_ID || data[k] === v) continue;
        if (v === undefined) delete data[k];
        else
          Object.defineProperty(data, k, {
            value: v,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        dirty = true;
      }
      if (dirty) changed.push(row);
    }
    if (changed.length) this._cy._store.annotations.touch();
    for (const row of changed) this._emit('data', row);
    return this;
  }
  /** Clear application fields while preserving identity.
   * @param names — optional whitespace-separated keys
   * @returns this collection
   * @throws when explicitly removing id
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.data('score', 9);
   * annotations.removeData('score');
   * annotations.removeData();
   * console.log(annotations.data('score')); // undefined
   */
  removeData(names?: string): this {
    const keys = names?.split(/\s+/).filter(Boolean);
    if (keys?.includes(DATA_ID))
      throw new Error(
        "Can not remove the immutable annotation data field 'id'",
      );
    for (const row of this._rows)
      if (row.alive)
        annotationHandle(this._cy, row).data(
          Object.fromEntries(
            (
              keys ??
              Object.keys(row.definition.data!).filter((k) => k !== DATA_ID)
            ).map((k) => [k, undefined]),
          ),
        );
    return this;
  }
  /** Read the resolved center in model pixels.
   * @returns first position or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.position({ x: 20, y: 10 });
   * console.log(annotations.position().x); // 20
   */
  position(): Position | undefined;
  /** Move every unlocked annotation, detaching its live attachment.
   * @param position — model center
   * @returns this collection
   * @throws for invalid geometry before mutation
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.position({ x: 20, y: 10 });
   * console.log(annotations.position().x); // 20
   */
  position(position: Position): this;
  position(position?: Position): Position | undefined | this {
    if (position === undefined)
      return this._rows[0]?.alive
        ? annotationPosition(this._cy, this._rows[0])
        : undefined;
    return this.update({ position, attachment: null });
  }
  /** Authored width, unaffected by text wrapping.
   * @returns first width or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.width()); // 40
   */
  width(): number | undefined {
    return this._rows[0]?.alive ? this._rows[0].definition.width : undefined;
  }
  /** Authored height, unaffected by text wrapping.
   * @returns first height or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.height()); // 20
   */
  height(): number | undefined {
    return this._rows[0]?.alive ? this._rows[0].definition.height : undefined;
  }
  /** Read authored caption text.
   * @returns first text or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.text('new caption');
   * console.log(annotations.text()); // 'new caption'
   */
  text(): string | undefined;
  /** Replace authored text on text-bearing annotations.
   * @param text — displayed caption
   * @returns this collection
   * @throws on kinds with no authored text
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.text('new caption');
   * console.log(annotations.text()); // 'new caption'
   */
  text(text: string): this;
  /** Dispatch the documented reader and writer overloads.
   * @param text — optional authored text
   * @returns the first value or this collection
   * @throws for invalid writes, as documented by the setter overloads
   */
  text(text?: string): string | undefined | this {
    if (text === undefined) {
      const d = this._rows[0]?.definition;
      return d != null && 'text' in d ? d.text : undefined;
    }
    if (
      this._rows.some(
        (r) => r.definition.kind !== 'shape' && r.definition.kind !== 'text',
      )
    )
      throw new Error('Only shape and text annotations have authored text');
    return this.update({ text });
  }
  /** Read the first image resource URL.
   * @returns URL or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'image' });
   * annotations.image('image.png');
   * console.log(annotations.image()); // 'image.png'
   */
  image(): string | undefined;
  /** Replace the image resource independently of metadata.
   * @param image — resource URL
   * @returns this collection
   * @throws on non-image kinds
   * @example
   * const annotations = cy.addAnnotation({ kind: 'image' });
   * annotations.image('image.png');
   * console.log(annotations.image()); // 'image.png'
   */
  image(image: string): this;
  /** Dispatch the documented reader and writer overloads.
   * @param image — optional resource URL
   * @returns the first value or this collection
   * @throws for invalid writes, as documented by the setter overloads
   */
  image(image?: string): string | undefined | this {
    if (image === undefined) {
      const d = this._rows[0]?.definition;
      return d?.kind === 'image' ? d.image : undefined;
    }
    if (this._rows.some((r) => r.definition.kind !== 'image'))
      throw new Error('Only image annotations have an image resource');
    return this.update({ image });
  }
  /** Read a caption or line-end attachment.
   * @param end — start/end for lines and arrows
   * @returns a copied attachment or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(annotations.attachment().targetId); // 'a'
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.attachment('start');
   */
  attachment(end?: 'start' | 'end'): AnnotationAttachment | undefined;
  /** Replace caption attachment.
   * @param attachment — validated live link
   * @returns this collection
   * @throws for invalid targets, points or cycles, leaving prior links intact
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(annotations.attachment().targetId); // 'a'
   */
  attachment(attachment: AnnotationAttachment): this;
  /** Replace one line-end attachment.
   * @param end — endpoint
   * @param attachment — validated live link
   * @returns this collection
   * @throws for invalid links
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.attachment('start', { targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * console.log(arrow.attachment('start').targetId); // 'a'
   */
  attachment(end: 'start' | 'end', attachment: AnnotationAttachment): this;
  /** Dispatch caption and endpoint attachment overloads.
   * @param end — caption link or endpoint name
   * @param attachment — optional endpoint link
   * @returns first link or this collection
   * @throws for invalid targets, points, cycles or endpoint kinds
   */
  attachment(
    end?: 'start' | 'end' | AnnotationAttachment,
    attachment?: AnnotationAttachment,
  ): AnnotationAttachment | undefined | this {
    if (typeof end === 'object') return this.update({ attachment: end });
    if (attachment != null) {
      const plans = new Map<AnnotationRecord, AnnotationDefinition>();
      for (const row of this._rows) {
        const d = row.definition;
        if (d.kind !== 'line' && d.kind !== 'arrow')
          throw new Error('Endpoint attachments require a line or arrow');
        plans.set(
          row,
          this._cy._store.annotations.replacement(row, {
            attachments: { ...d.attachments, [end!]: attachment },
          }),
        );
      }
      return this._apply(plans);
    }
    const d = this._rows[0]?.definition;
    const a =
      d == null
        ? undefined
        : end == null
          ? 'attachment' in d
            ? d.attachment
            : undefined
          : d.kind === 'line' || d.kind === 'arrow'
            ? d.attachments?.[end]
            : undefined;
    return a == null ? undefined : copyAttachment(a);
  }
  /** Release a caption or line end at its last resolved position.
   * @param end — start/end, or omit to release all links
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.attachment({ targetId: 'a', targetPoint: 'center', ownPoint: 'center' });
   * annotations.detach();
   * const arrow = cy.addAnnotation({ kind: 'arrow' });
   * arrow.detach('start');
   * console.log(annotations.attachment()); // undefined
   */
  detach(end?: 'start' | 'end'): this {
    for (const row of this._rows) {
      if (!row.alive) continue;
      const d = row.definition;
      if (d.kind === 'line' || d.kind === 'arrow') {
        for (const e of end == null ? (['start', 'end'] as const) : [end]) {
          if (d.attachments?.[e] != null) {
            d[e] = annotationEnd(this._cy, row, e);
            delete d.attachments[e];
            this._cy._store.annotations.touch();
          }
        }
      } else if ('attachment' in d && d.attachment != null) {
        d.position = annotationPosition(this._cy, row);
        delete d.attachment;
        this._cy._store.annotations.touch();
      }
    }
    return this;
  }
  /** Validate all authored changes and attachments before replacing anything.
   * @param patch — immutable kind/identity cannot change
   * @returns this collection
   * @throws for invalid updates or removed handles
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.update({ text: 'updated' });
   * console.log(annotations.text()); // 'updated'
   */
  update(patch: AnnotationPatch): this {
    const plans = new Map<AnnotationRecord, AnnotationDefinition>();
    for (const row of this._rows) {
      const p = { ...patch };
      if (row.definition.locked || this._cy._autolock) {
        delete p.position;
        delete p.width;
        delete p.height;
        delete p.start;
        delete p.end;
        delete p.bends;
      }
      if (
        p.position != null &&
        (row.definition.kind === 'line' || row.definition.kind === 'arrow')
      ) {
        const d = row.definition;
        const center = annotationPosition(this._cy, row);
        const delta = {
          x: p.position.x - center.x,
          y: p.position.y - center.y,
        };
        const shift = (point: Position): Position => ({
          x: point.x + delta.x,
          y: point.y + delta.y,
        });
        p.start ??= shift(annotationEnd(this._cy, row, 'start'));
        p.end ??= shift(annotationEnd(this._cy, row, 'end'));
        p.bends ??= d.bends?.map(shift);
        p.attachments = {};
      }
      if (p.style != null) p.style = annotationStyle(p.style);
      plans.set(row, this._cy._store.annotations.replacement(row, p));
    }
    return this._apply(plans);
  }
  /** Resize by corners or top-left/dimensions; line bends scale, stroke and head size stay fixed.
   * @param box — non-negative model rectangle
   * @returns this collection
   * @throws before any mutation for invalid rectangles
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.resize({ x1: 0, y1: 0, w: 80, h: 40 });
   * console.log(annotations.width()); // 80
   */
  resize(box: AnnotationResize): this {
    const x2 = 'x2' in box ? box.x2 : box.x1 + box.w;
    const y2 = 'y2' in box ? box.y2 : box.y1 + box.h;
    if (
      ![box.x1, box.y1, x2, y2].every(Number.isFinite) ||
      x2 < box.x1 ||
      y2 < box.y1
    )
      throw new Error(
        'Annotation resize box must be finite with non-negative dimensions',
      );
    const plans = new Map<AnnotationRecord, AnnotationDefinition>();
    for (const row of this._rows) {
      if (row.definition.locked || this._cy._autolock) continue;
      const d = row.definition;
      const old = annotationGeometry(this._cy, row);
      const patch: AnnotationPatch = {
        position: { x: (box.x1 + x2) / 2, y: (box.y1 + y2) / 2 },
        width: x2 - box.x1,
        height: y2 - box.y1,
        attachment: null,
      };
      if (d.kind === 'line' || d.kind === 'arrow') {
        const scale = (p: Position): Position => ({
          x: box.x1 + (old.w ? (p.x - old.x1) / old.w : 0.5) * (x2 - box.x1),
          y: box.y1 + (old.h ? (p.y - old.y1) / old.h : 0.5) * (y2 - box.y1),
        });
        Object.assign(patch, {
          start: scale(annotationEnd(this._cy, row, 'start')),
          end: scale(annotationEnd(this._cy, row, 'end')),
          bends: d.bends?.map(scale),
          attachments: {},
        });
      }
      plans.set(row, this._cy._store.annotations.replacement(row, patch));
    }
    return this._apply(plans);
  }
  /** Read first authored bypasses.
   * @returns a copy or undefined
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.style({ backgroundColor: '#ff0000' });
   * console.log(annotations.style()['background-color']); // '#ff0000'
   */
  style(): AnnotationStyle | undefined;
  /** Merge constants/state-conditionals into every object's bypasses.
   * @param style — applicable properties
   * @returns this collection
   * @throws for unsupported style names or values
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.style({ backgroundColor: '#ff0000' });
   * console.log(annotations.style()['background-color']); // '#ff0000'
   */
  style(style: AnnotationStyle): this;
  style(style?: AnnotationStyle): AnnotationStyle | undefined | this {
    if (style == null)
      return this._rows[0] == null
        ? undefined
        : { ...this._rows[0].definition.style };
    const normalized = annotationStyle(style);
    const plans = new Map(
      this._rows.map((row) => [
        row,
        this._cy._store.annotations.replacement(row, {
          style: { ...row.definition.style, ...normalized },
        }),
      ]),
    );
    return this._apply(plans);
  }
  /** First selection state, local to this view.
   * @returns selected state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.selected()); // false
   */
  selected(): boolean {
    return this._rows[0]?.alive === true && this._rows[0].selected;
  }
  /** First selection permission.
   * @returns selectable state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.selectable()); // true
   */
  selectable(): boolean {
    return (
      this._rows[0]?.alive === true &&
      this._rows[0].definition.selectable !== false
    );
  }
  /** First lock state, including the instance gate.
   * @returns locked state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.locked()); // false
   */
  locked(): boolean {
    return this._cy._autolock || this._rows[0]?.definition.locked === true;
  }
  /** First body-drag permission.
   * @returns grabbable state
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.grabbable()); // true
   */
  grabbable(): boolean {
    return (
      this._rows[0]?.alive === true &&
      !this._cy._autoungrabify &&
      !this.locked() &&
      this._rows[0].definition.grabbable !== false
    );
  }
  /** Select every eligible annotation; application bulk selection remains explicit.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.select();
   * console.log(annotations.selected()); // true
   */
  select(): this {
    return this._select(true);
  }
  /** Clear selection.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.select().unselect();
   * console.log(annotations.selected()); // false
   */
  unselect(): this {
    return this._select(false);
  }
  /** Lock authored geometry.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.lock();
   * console.log(annotations.locked()); // true
   */
  lock(): this {
    return this.update({ locked: true });
  }
  /** Unlock authored geometry.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.lock().unlock();
   * console.log(annotations.locked()); // false
   */
  unlock(): this {
    return this.update({ locked: false });
  }
  /** Remove every identity and detach followers at their current positions.
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * annotations.remove();
   * console.log(annotations.removed()); // true
   */
  remove(): this {
    for (const row of this._rows)
      if (row.alive) {
        detachAnnotationTarget(this._cy, row.definition.data![DATA_ID]!);
        this._cy._store.annotations.remove(row);
        this._emit('remove', row);
      }
    return this;
  }
  /** Visible bounds, including wrapped overflow, stroke and arrow heads.
   * @param options — omit captions with includeLabels:false
   * @returns union, or an empty box
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.boundingBox({ includeLabels: false }).w); // 40
   * annotations.boundingBox();
   */
  boundingBox(options: { includeLabels?: boolean } = {}): AnnotationBounds {
    const boxes = this._rows
      .filter((r) => r.alive && r.definition.visible !== false)
      .map((r) =>
        options.includeLabels === false
          ? annotationGeometry(this._cy, r)
          : annotationBounds(this._cy, r),
      );
    return boxes.length === 0
      ? annotationBox(0, 0, 0, 0)
      : annotationBox(
          Math.min(...boxes.map((b) => b.x1)),
          Math.min(...boxes.map((b) => b.y1)),
          Math.max(...boxes.map((b) => b.x2)),
          Math.max(...boxes.map((b) => b.y2)),
        );
  }
  /** Save first authored declaration and resolved fallback, excluding per-view selection.
   * @returns deep JSON snapshot or undefined
   * @throws with annotation ID/key for metadata that cannot round-trip
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.json().data.id); // 'note'
   */
  json(): AnnotationDefinition | undefined {
    const row = this._rows[0];
    if (row == null) return undefined;
    const d = copyAnnotation(row.definition);
    d.position = annotationPosition(this._cy, row);
    if (d.kind === 'line' || d.kind === 'arrow') {
      d.start = annotationEnd(this._cy, row, 'start');
      d.end = annotationEnd(this._cy, row, 'end');
    }
    return persistentAnnotation(d);
  }
  /** Save all live annotations in collection order.
   * @returns independent JSON declarations
   * @throws for unsavable metadata
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * console.log(annotations.jsons().length); // 1
   */
  jsons(): AnnotationDefinition[] {
    return this.filter((a) => !a.removed()).map((a) => a.json()!);
  }
  /** Listen only to these identities, through the shared core emitter.
   * @param events — space-separated names
   * @param callback — handler
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * annotations.on('data', () => count++);
   * annotations.data('score', 9);
   * console.log(count); // 1
   */
  on(events: string, callback: EventHandler): this {
    for (const row of this._rows)
      this._cy._emitter.on(events, { annotation: row }, callback);
    return this;
  }
  /** Remove annotation-qualified handlers.
   * @param events — optional names
   * @param callback — optional handler
   * @returns this collection
   * @example
   * const annotations = cy.addAnnotation({ kind: 'shape', data: { id: 'note' }, text: 'caption', width: 40, height: 20 });
   * let count = 0;
   * const handler = () => count++;
   * annotations.on('data', handler).off('data', handler);
   * annotations.off('data');
   * annotations.off();
   * annotations.data('score', 9);
   * console.log(count); // 0
   */
  off(events?: string, callback?: EventHandler): this {
    for (const row of this._rows)
      this._cy._emitter.off(events ?? '*', { annotation: row }, callback);
    return this;
  }
  /** @internal */
  _apply(plans: Map<AnnotationRecord, AnnotationDefinition>): this {
    for (const [row, d] of plans) validateAttachments(this._cy, row, d, plans);
    for (const [row, d] of plans) {
      row.definition = d;
      this._cy._store.annotations.syncImage(row);
    }
    if (plans.size) this._cy._store.annotations.touch();
    for (const row of plans.keys()) this._emit('annotationupdate', row);
    return this;
  }
  /** @internal */
  _select(selected: boolean): this {
    for (const row of this._rows) {
      if (
        !row.alive ||
        row.selected === selected ||
        (selected &&
          (row.definition.selectable === false || this._cy._autounselectify))
      )
        continue;
      row.selected = selected;
      this._cy._store.annotations.touch();
      this._emit(selected ? 'select' : 'unselect', row);
    }
    return this;
  }
  /** @internal */
  _emit(type: string, row: AnnotationRecord): void {
    this._cy._emitter.emit({ type, target: annotationHandle(this._cy, row) });
  }
}
/** Detach links before an identity disappears, never resurrecting by ID. @internal */
export function detachAnnotationTarget(cy: Core, id: string): void {
  for (const row of cy._store.annotations.records.values()) {
    const d = row.definition;
    const handle = annotationHandle(cy, row);
    if (d.kind === 'line' || d.kind === 'arrow') {
      for (const end of ['start', 'end'] as const)
        if (d.attachments?.[end]?.targetId === id) handle.detach(end);
    } else if ('attachment' in d && d.attachment?.targetId === id)
      handle.detach();
  }
}
/** Load a complete list before resolving links; missing targets keep saved fallbacks. @internal */
export function loadAnnotations(
  cy: Core,
  definitions: AnnotationDefinition[],
): void {
  const pending: { row: AnnotationRecord; definition: AnnotationDefinition }[] =
    [];
  for (const d of definitions) {
    const bare = { ...d };
    if ('attachment' in bare) delete bare.attachment;
    if (bare.kind === 'line' || bare.kind === 'arrow') delete bare.attachments;
    const handle = cy.addAnnotation(bare);
    pending.push({ row: handle._rows[0], definition: d });
  }
  for (const { row, definition } of pending) {
    const d = copyAnnotation({
      ...row.definition,
      ...definition,
      data: { ...row.definition.data, ...definition.data },
    } as AnnotationDefinition);
    if (d.kind === 'line' || d.kind === 'arrow') {
      for (const end of ['start', 'end'] as const) {
        const a = d.attachments?.[end];
        if (
          a != null &&
          annotationTarget(cy, a.targetId, a.targetPoint) == null
        ) {
          console.warn(
            `Annotation '${d.data![DATA_ID]}' missing attachment target '${a.targetId}'; loaded detached`,
          );
          delete d.attachments![end];
        }
      }
    } else if (
      'attachment' in d &&
      d.attachment != null &&
      annotationTarget(cy, d.attachment.targetId, d.attachment.targetPoint) ==
        null
    ) {
      console.warn(
        `Annotation '${d.data![DATA_ID]}' missing attachment target '${d.attachment.targetId}'; loaded detached`,
      );
      delete d.attachment;
    }
    d.style = annotationStyle(d.style);
    validateAttachments(cy, row, d);
    row.definition = d;
    cy._store.annotations.syncImage(row);
  }
  if (pending.length) cy._store.annotations.touch();
}

/** Reconcile saved annotation state while keeping surviving identities and per-view selection. @internal */
export function patchAnnotations(
  cy: Core,
  definitions: AnnotationDefinition[],
  mode: 'merge' | 'reconcile',
): void {
  const table = cy._store.annotations;
  const ids = new Set(definitions.map((d) => d.data?.[DATA_ID]));
  if (mode === 'reconcile')
    for (const row of [...table.records.values()])
      if (!ids.has(row.definition.data![DATA_ID]))
        annotationHandle(cy, row).remove();
  const added: AnnotationDefinition[] = [];
  const existing: {
    row: AnnotationRecord;
    definition: AnnotationDefinition;
  }[] = [];
  for (const def of definitions) {
    const row =
      def.data?.[DATA_ID] == null
        ? undefined
        : table.records.get(def.data[DATA_ID]);
    if (row == null) added.push(def);
    else {
      const d = table.replacement(row, def);
      if ('attachment' in d) delete d.attachment;
      if (d.kind === 'line' || d.kind === 'arrow') delete d.attachments;
      existing.push({ row, definition: def });
      row.definition = d;
    }
  }
  loadAnnotations(cy, added);
  for (const { row, definition } of existing) {
    const d = table.prepare(definition, row.definition.data![DATA_ID]!);
    d.style = annotationStyle(d.style);
    validateAttachments(cy, row, d);
    row.definition = d;
    cy._store.annotations.syncImage(row);
  }
  if (definitions.length || mode === 'reconcile') table.touch();
}
