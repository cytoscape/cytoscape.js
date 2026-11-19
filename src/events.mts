import type { AnnotationRecord } from './store/annotation-table.mjs';
import type { AnnotationCollection } from './annotations.mjs';
import { Emitter } from './emitter.mjs';
import type { Event } from './event.mjs';
import type { Listener } from './emitter.mjs';
import type { EventProps, EventTarget } from './event.mjs';
import type { GroupName, Ref } from './contract.mjs';
import type { GraphStore } from './store/graph-store.mjs';
import type { Collection } from './collection.mjs';
import type { Core } from './core.mjs';
import type { DefaultEdgeData, Untyped } from './data-typing.mjs';

/*
A single core emitter (v4's own since round 41.2 — it reused v3's
src/emitter.mts until then) with slot/predicate-qualified listeners
instead of per-element emitters.

- `cy.on(events, cb)`                → unqualified listener
- `cy.on(events, predicate, cb)`    → predicate qualifier (delegation)
- `eles.on(events, cb)`             → one listener per element, ref qualifier

v4 has no selector strings: delegation takes a predicate function over
the event target, e.g. `cy.on('tap', ele => ele.isNode(), cb)`.  The
predicate only runs for element targets; on `remove` events the target
handle's cached `id()`/`group()` stay readable, while live state reads
(`selected()` etc.) report the removed element as not having the state.

Compound bubbling (round 14.5): an element event on a node with
ancestors runs in *phases* — the origin element, each ancestor in
child->parent order, then the core — driven by `_emitOnEle` re-emitting
one Event object with a moving `_phaseRef`.  Per phase:

- element (ref-qualified) listeners fire in their own element's phase,
  with the callback context set to that element (v3's currentTarget)
  while `event.target` stays the originator;
- unqualified core listeners fire once, in the core phase;
- predicate listeners keep v3 delegation semantics: once, against the
  originator, when the event reaches the core.

`stopPropagation()` (or a callback returning false) between phases
halts the walk — the shared Event object carries the flag.  Flat emits
(no compounds, orphan/edge targets) never set `_phaseRef` and take
exactly the old single-emit path.

Known deviation from v3: listener firing order *within a phase* is
plain registration order on the single emitter; cross-phase order is
v3's bubble order.

Round 41.2 changed the emitter underneath all of this and nothing
above it: the phase rules below are the same functions, injected into
v4's emitter instead of v3's.  What went with v3's emitter is its
namespace parsing — see `emitter.mts`.
*/

/** A delegation predicate over an element event target; typed by the
 * instance's data shapes (round 140), untyped by default. */
export type ElePredicate<
  NodeData = Untyped,
  EdgeData = DefaultEdgeData<NodeData>,
> = (ele: Collection<NodeData, EdgeData>) => boolean;

/** What a listener is restricted to: a single element ref, or a predicate. */
export interface Qualifier {
  annotation?: AnnotationRecord;
  key?: string;
  ref?: Ref;
  fn?: ElePredicate;
}

/** The face an element handle shows the event system. */
export interface EleEventTarget {
  _eventRef(): Ref | null;
  id(): string | undefined;
  group(): GroupName | undefined;
}

/** A ref's identity as a string, generation included — so a recycled
 * slot never collides with the listeners of the element it replaced. */
export const refKey = (ref: Ref): string =>
  `${ref.group}:${ref.slot}:${ref.gen}`;

/** Element qualifier for `eles.on()`.  Ref qualifiers compare by `key`,
 * so `off()` matches a listener registered through a different handle
 * for the same element. */
export const refQualifier = (ref: Ref): Qualifier => ({
  key: 'ref:' + refKey(ref),
  ref,
});

/**
 * Predicate qualifiers compare by function identity (for off()).
 *
 * @param fn — the delegation predicate
 * @throws if given anything but a function — v4 has no selector strings,
 *   and a v3-style `cy.on('tap', 'node', cb)` used to be accepted here
 *   and then throw a TypeError inside the emitter on the *next* event of
 *   that type, which is both late and somewhere else (29.3)
 */
export const predicateQualifier = (fn: ElePredicate): Qualifier => {
  if (typeof fn !== 'function') {
    throw new Error(
      `Event delegation takes a predicate function, not ${
        typeof fn === 'string'
          ? `the selector string '${fn}'`
          : `a ${typeof fn}`
      } — ` +
        `v4 has no selector strings; use e.g. cy.on( 'tap', ele => ele.isNode(), handler )`,
    );
  }

  return { fn };
};

const isEleTarget = (target: unknown): target is EleEventTarget => {
  return (
    target != null && typeof (target as EleEventTarget)._eventRef === 'function'
  );
};

const sameRef = (a: Ref, b: Ref): boolean => {
  return a.group === b.group && a.slot === b.slot && a.gen === b.gen;
};

/** The bubbling-phase fields _emitOnEle stamps onto the shared Event
 * (round 14.5): a ref during element phases, null during the core
 * phase, absent entirely on flat emits. */
export interface PhasedEvent extends Event {
  _phaseRef?: Ref | null;
  _phaseEle?: unknown;
}

/** The face the core shows the event system (the emitter context and default target). */
export interface CoreLike {
  _store: GraphStore;
}

/**
 * Build the one Emitter a core owns.  Every listener in v4 — core,
 * delegated, and per-element — lives on this single emitter and is told
 * apart by its qualifier, so the store keeps no per-element emitters.
 * The wiring here is what implements the phase rules described above:
 * `eventMatches` decides which listeners fire in which bubbling phase,
 * and `callbackContext` supplies v3's `currentTarget` semantics.
 *
 * @param cy — the core; becomes the emitter context and the default
 *   `event.target`
 * @returns the emitter, to be stored on the core
 */
export const makeCoreEmitter = <TCy extends CoreLike>(
  cy: TCy,
): Emitter<TCy, Qualifier> => {
  return new Emitter<TCy, Qualifier>({
    context: cy,

    qualifierCompare: (q1, q2) => {
      if (q1 == null || q2 == null) {
        return q1 == null && q2 == null;
      }

      if (q1.annotation != null || q2.annotation != null)
        return q1.annotation === q2.annotation;

      if (q1.fn != null || q2.fn != null) {
        return q1.fn === q2.fn;
      }

      return q1.key === q2.key;
    },

    eventMatches: (
      ctx: TCy,
      listener: Listener<Qualifier>,
      eventObj: Event,
    ): boolean => {
      const qualifier = listener.qualifier;
      const phaseRef = (eventObj as PhasedEvent)._phaseRef;

      if (qualifier == null) {
        // unqualified listeners fire once: in the core phase (or flat mode)
        return phaseRef === undefined || phaseRef === null;
      }

      const target = eventObj.target;

      if (qualifier.annotation != null)
        return (
          (target as AnnotationCollection)?._rows?.[0] === qualifier.annotation
        );

      if (!isEleTarget(target)) {
        return false;
      }

      const ref = target._eventRef();

      if (ref == null) {
        return false;
      }

      if (qualifier.ref != null) {
        // phased mode: an element listener fires in its element's phase
        if (phaseRef !== undefined) {
          return phaseRef != null && sameRef(qualifier.ref, phaseRef);
        }

        return sameRef(qualifier.ref, ref);
      }

      if (qualifier.fn != null) {
        // predicates keep v3 delegation: once, against the originator,
        // when the event reaches the core
        if (phaseRef !== undefined && phaseRef !== null) {
          return false;
        }

        return qualifier.fn(target as unknown as Collection);
      }

      return false;
    },

    addEventFields: (ctx: TCy, evt: EventProps) => {
      evt.cy = ctx as unknown as Core;

      if (evt.target == null) {
        evt.target = ctx as unknown as EventTarget;
      }
    },

    callbackContext: (
      ctx: TCy,
      listener: Listener<Qualifier>,
      eventObj: Event,
    ) => {
      if (listener.qualifier != null) {
        // during an ancestor phase the context is the phase element
        // (v3's currentTarget); event.target stays the originator
        return (eventObj as PhasedEvent)._phaseEle ?? eventObj.target;
      }

      return ctx;
    },
  });
};

/** Whether any listener is registered for the given event type (used to skip hot-path emits). */
export const hasListeners = (
  emitter: { listeners: { type: string }[] },
  type: string,
): boolean => {
  const listeners = emitter.listeners;

  for (let i = 0; i < listeners.length; i++) {
    if (listeners[i].type === type) {
      return true;
    }
  }

  return false;
};
