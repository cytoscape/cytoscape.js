import { expect } from 'chai';
import cytoscape from '../src/index.mjs';
import { deserializeElements, serializeElements } from '../src/wire.mjs';

const shape = (id, props = {}) => ({
  kind: 'shape',
  data: { id },
  position: { x: 0, y: 0 },
  width: 40,
  height: 20,
  ...props,
});
const attach = (
  targetId,
  targetPoint = 'center',
  ownPoint = 'center',
  offset,
) => ({ targetId, targetPoint, ownPoint, ...(offset ? { offset } : {}) });
const make = () =>
  cytoscape({
    elements: [
      { data: { id: 'n' }, position: { x: 100, y: 60 } },
      { data: { id: 'm' }, position: { x: 200, y: 60 } },
      { data: { id: 'e', source: 'n', target: 'm' } },
    ],
  });

describe('authored annotations', () => {
  it('keeps graph collections, layouts and algorithms separate, with globally unique IDs', () => {
    const cy = make();
    const a = cy.addAnnotation(shape('a'));
    expect(a.kind()).to.equal('shape');
    expect(a.data('id')).to.equal('a');
    expect(cy.elements().length).to.equal(3);
    expect(cy.$id('a').empty()).to.equal(true);
    expect(() => cy.addAnnotation(shape('n'))).to.throw(/second object.*n/);
    expect(() => cy.add({ data: { id: 'a' } })).to.throw(/second element.*a/);
    expect(() =>
      cy.add({ columnar: true, nodes: { count: 1, ids: ['a'] } }),
    ).to.throw(/second element.*a/);
    expect(() => cy.addAnnotation(shape('a'))).to.throw(/second object.*a/);
    expect(() => cy.add(serializeElements([{ data: { id: 'a' } }]))).to.throw(
      /second element.*a/,
    );
    const b = cy.addAnnotation({ kind: 'text' });
    expect(b.id()).not.to.equal('a');
  });
  it('defaults to selectable, preserves tier/insertion order, and filters only annotation vocabulary', () => {
    const cy = cytoscape({
      annotations: [
        shape('a'),
        shape('b', { layer: 'background' }),
        { kind: 'text', data: { id: 'c', tag: 2 } },
      ],
    });
    expect(cy.annotations().map((a) => a.id())).to.deep.equal(['b', 'a', 'c']);
    expect(cy.annotations({ kind: 'shape' }).map((a) => a.id())).to.deep.equal([
      'b',
      'a',
    ]);
    expect(
      cy
        .annotations({ data: { tag: 2 } })
        .first()
        .id(),
    ).to.equal('c');
    cy.annotations().select();
    expect(cy.annotations({ selected: true }).length).to.equal(3);
    expect(() => cy.annotations({ nope: true })).to.throw(
      /Unknown annotation query key 'nope'/,
    );
    expect([...cy.annotations()].map((a) => a.id())).to.deep.equal([
      'b',
      'a',
      'c',
    ]);
    expect(cy.annotations({ kind: 'image' }).position()).to.equal(undefined);
    expect(cy.annotations({ kind: 'image' }).data()).to.equal(undefined);
  });
  it('separates metadata from kind, geometry and content, with one final-row data event', () => {
    const cy = cytoscape();
    const a = cy.addAnnotation(shape('a', { text: 'caption' }));
    const rows = [];
    a.on('data', (e) => rows.push(e.target.data()));
    const shared = { a: 1 };
    a.data({
      id: 'a',
      kind: 'application-kind',
      position: { x: 500, y: 600 },
      text: 'metadata',
      width: 999,
      shared,
    });
    expect(a.kind()).to.equal('shape');
    expect(a.position()).to.deep.equal({ x: 0, y: 0 });
    expect(a.width()).to.equal(40);
    expect(a.text()).to.equal('caption');
    expect(rows).to.have.length(1);
    expect(rows[0].text).to.equal('metadata');
    a.data({ id: 'a', shared, text: 'metadata' });
    expect(rows).to.have.length(1);
    a.data('shared', { a: 1 });
    expect(rows).to.have.length(2);
    a.data('arr', [1]);
    a.data('arr', [1]);
    expect(rows).to.have.length(4);
    a.removeData();
    expect(a.data()).to.deep.equal({ id: 'a' });
    expect(() => a.removeData('id')).to.throw(
      /immutable annotation data field 'id'/,
    );
    expect(() => a.data('id', 'other')).to.throw(
      /immutable annotation data field 'id'/,
    );
    a.off('data');
    a.data('done', true);
    expect(rows).to.have.length(5);
  });
  it('validates collection writes before mutation and maintains terminal removal', () => {
    const cy = cytoscape({ annotations: [shape('a'), shape('b')] });
    const all = cy.annotations();
    expect(() => all.data({ changed: true, id: 'a' })).to.throw(
      /immutable annotation/,
    );
    expect(all.first().data('changed')).to.equal(undefined);
    expect(() =>
      all.update({ kind: 'text', position: { x: 9, y: 9 } }),
    ).to.throw(/kind is immutable/);
    expect(all.first().position()).to.deep.equal({ x: 0, y: 0 });
    const old = all.first();
    old.remove();
    cy.addAnnotation(shape('a'));
    expect(old.removed()).to.equal(true);
    expect(old.id()).to.equal('a');
    expect(() => old.update({ text: 'x' })).to.throw(/removed annotation/);
    expect(all.filter((a) => !a.removed()).length).to.equal(1);
  });
  it('validates declarations, geometry, styles and kind-specific content', () => {
    const cy = cytoscape();
    expect(() => cy.addAnnotation({ kind: 'not-a-kind' })).to.throw(
      /Unknown annotation kind/,
    );
    expect(() =>
      cy.addAnnotation(shape('a', { layer: 'in-between' })),
    ).to.throw(/Unknown annotation layer/);
    expect(() => cy.addAnnotation(shape('a', { shape: 'octopus' }))).to.throw(
      /Unknown annotation shape/,
    );
    for (const position of [
      { x: NaN, y: 1 },
      { x: 1, y: Infinity },
    ])
      expect(() => cy.addAnnotation(shape('a', { position }))).to.throw(
        /geometry must be finite/,
      );
    expect(() => cy.addAnnotation(shape('a', { width: -1 }))).to.throw(
      /geometry must be finite/,
    );
    expect(() => cy.addAnnotation(shape('a', { text: 3 }))).to.throw(
      /text must be a string/,
    );
    expect(() => cy.addAnnotation({ kind: 'image', image: 3 })).to.throw(
      /image must be a URL string/,
    );
    expect(() =>
      cy.addAnnotation(shape('a', { style: { unknown: 1 } })),
    ).to.throw(/Unknown annotation style property/);
    expect(() =>
      cy.addAnnotation(shape('a', { style: { fontSize: { data: 'size' } } })),
    ).to.throw(/constants or state conditionals only/);
    expect(() =>
      cy.addAnnotation(shape('a', { style: { fontSize: NaN } })),
    ).to.throw(/Invalid annotation style value/);
    expect(() =>
      cy.addAnnotation(shape('a', { style: { fontSize: -1 } })),
    ).to.throw(/Invalid annotation style value/);
    expect(() =>
      cy.addAnnotation(shape('a', { style: { opacity: 2 } })),
    ).to.throw(/Invalid annotation style value/);
    expect(() =>
      cy.addAnnotation(shape('a', { style: { lineColor: 'not-a-color' } })),
    ).to.throw(/Invalid annotation style value/);
    const a = cy.addAnnotation(shape('a'));
    expect(() => a.update({ data: { id: 'other' } })).to.throw(
      /immutable annotation data/,
    );
    const image = cy.addAnnotation({ kind: 'image' });
    expect(() => image.text('x')).to.throw(/Only shape and text/);
    expect(() => a.image('x')).to.throw(/Only image/);
    expect(() => a.attachment('start', attach('a'))).to.throw(
      /Endpoint attachments/,
    );
    expect(() => a.resize({ x1: 0, y1: 0, w: -1, h: 4 })).to.throw(
      /resize box/,
    );
    expect(() => cytoscape({ annotationSnapDistance: -1 })).to.throw(
      /annotationSnapDistance/,
    );
    expect(() =>
      cytoscape({ annotationSnapDistance: { desktop: 4, touch: Infinity } }),
    ).to.throw(/annotationSnapDistance/);
  });
  it('resolves nine-point live chains, own-point alignment and model offsets through moves and layouts', () => {
    const cy = make();
    const a = cy.addAnnotation(
      shape('a', {
        attachment: attach('n', 'center', 'bottom-left', { x: 7, y: -3 }),
      }),
    );
    expect(a.position()).to.deep.equal({ x: 127, y: 47 });
    const b = cy.addAnnotation(
      shape('b', { attachment: attach('a', 'top-right', 'center') }),
    );
    const c = cy.addAnnotation(
      shape('c', { attachment: attach('b', 'center', 'center') }),
    );
    expect(c.position()).to.deep.equal({ x: 147, y: 37 });
    cy.$id('n').position({ x: 200, y: 100 });
    expect(c.position()).to.deep.equal({ x: 247, y: 77 });
    cy.layout({ name: 'grid', fit: false }).run();
    expect(a.position().x).to.equal(cy.$id('n').position().x + 27);
    const before = b.attachment();
    expect(() => b.attachment(attach('c'))).to.throw(/attachment cycle/);
    expect(b.attachment()).to.deep.equal(before);
    expect(() => b.attachment(attach('n', 'source'))).to.throw(
      /Invalid attachment/,
    );
    expect(() => b.attachment(attach('n', 'center', 'bad'))).to.throw(
      /Invalid attachment/,
    );
    expect(() =>
      b.attachment(attach('n', 'center', 'center', { x: Infinity, y: 0 })),
    ).to.throw(/Invalid attachment/);
    expect(b.attachment()).to.deep.equal(before);
    b.detach();
    const free = b.position();
    cy.$id('n').position({ x: 800, y: 900 });
    expect(b.position()).to.deep.equal(free);
  });
  it('edge anchors use existing rerouted endpoints and midpoint; ends detach independently', () => {
    const cy = make();
    const edge = cy.$id('e');
    const a = cy.addAnnotation({
      kind: 'arrow',
      data: { id: 'a' },
      attachments: { start: attach('e', 'source'), end: attach('e', 'target') },
    });
    expect(a.json().start).to.deep.equal(edge.sourceEndpoint());
    expect(a.json().end).to.deep.equal(edge.targetEndpoint());
    cy.$id('m').position({ x: 300, y: 80 });
    expect(a.json().end).to.deep.equal(edge.targetEndpoint());
    const caption = cy.addAnnotation({
      kind: 'text',
      attachment: attach('e', 'midpoint'),
    });
    expect(caption.position()).to.deep.equal(edge.midpoint());
    expect(() => caption.attachment(attach('e', 'top-center'))).to.throw(
      /Invalid attachment/,
    );
    a.detach('start');
    const start = a.json().start;
    cy.$id('n').position({ x: -100, y: 0 });
    expect(a.json().start).to.deep.equal(start);
    expect(a.json().end).to.deep.equal(edge.targetEndpoint());
    const end = a.json().end;
    edge.remove();
    expect(a.attachment('end')).to.equal(undefined);
    expect(a.json().end).to.deep.equal(end);
  });
  it('removing targets preserves resolved fallback and ID reuse never reattaches', () => {
    const cy = make();
    const a = cy.addAnnotation(shape('a', { attachment: attach('n') }));
    const b = cy.addAnnotation(shape('b', { attachment: attach('a') }));
    cy.$id('n').remove();
    expect(a.position()).to.deep.equal({ x: 100, y: 60 });
    expect(a.attachment()).to.equal(undefined);
    cy.add({ data: { id: 'n' }, position: { x: 999, y: 999 } });
    expect(a.position()).to.deep.equal({ x: 100, y: 60 });
    a.remove();
    expect(b.attachment()).to.equal(undefined);
    expect(b.position()).to.deep.equal({ x: 100, y: 60 });
  });
  it('loads forward references and missing targets, preserving fallback positions', () => {
    const cy = cytoscape({
      annotations: [
        shape('a', { attachment: attach('b') }),
        shape('b', { position: { x: 90, y: 30 } }),
      ],
    });
    expect(cy.annotations({ data: { id: 'a' } }).position()).to.deep.equal({
      x: 90,
      y: 30,
    });
    const warnings = [];
    const warn = console.warn;
    console.warn = (text) => warnings.push(text);
    try {
      const missing = cytoscape({
        annotations: [
          shape('a', {
            position: { x: 44, y: 22 },
            attachment: attach('missing'),
          }),
        ],
      })
        .annotations()
        .first();
      expect(missing.position()).to.deep.equal({ x: 44, y: 22 });
      expect(missing.attachment()).to.equal(undefined);
      expect(warnings[0]).to.match(/missing attachment target/);
    } finally {
      console.warn = warn;
    }
  });
  it('JSON/wire/independent and following clones preserve annotations, metadata and live links', async () => {
    const cy = make();
    const a = cy.addAnnotation(
      shape('a', {
        attachment: attach('n'),
        data: { id: 'a', nested: { values: [1, 2] } },
      }),
    );
    a.select();
    const json = cy.json();
    const byJson = cytoscape(json);
    expect(byJson.annotations().jsons()).to.deep.equal(
      cy.annotations().jsons(),
    );
    expect(byJson.annotations().first().selected()).to.equal(false);
    const wire = cy.serialize();
    expect(deserializeElements(wire).annotations).to.have.length(1);
    const byWire = cytoscape({ elements: wire });
    expect(byWire.annotations().jsons()).to.deep.equal(
      cy.annotations().jsons(),
    );
    const copy = cy.clone();
    copy.annotations().first().data('nested').values.push(3);
    expect(a.data('nested').values).to.deep.equal([1, 2]);
    const follower = cy.clone({ follow: { throttle: 0 } });
    follower.annotations().select();
    a.data('change', 8);
    a.update({ text: 'new' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(follower.annotations().first().text()).to.equal('new');
    expect(follower.annotations().first().data('change')).to.equal(8);
    expect(follower.annotations().first().selected()).to.equal(true);
    cy.destroy();
    follower.destroy();
  });
  it('fails every save for non-JSON metadata, identifying annotation and key', () => {
    for (const value of [
      () => {},
      Symbol('x'),
      2n,
      Infinity,
      new Date(),
      Object.defineProperty({}, 'hidden', { value: 1 }),
      Object.assign([1], { extra: 2 }),
      { x: undefined },
      [, 1],
      { x: NaN },
    ]) {
      const cy = cytoscape();
      const a = cy.addAnnotation(shape('bad'));
      a.data('payload', value);
      expect(() => a.json()).to.throw(
        /Annotation 'bad' metadata key 'payload' cannot round-trip/,
      );
      expect(() => cy.serialize()).to.throw(/metadata key 'payload'/);
      expect(() => cy.json()).to.throw(/metadata key 'payload'/);
    }
    const cycle = {};
    cycle.self = cycle;
    const a = cytoscape().addAnnotation(shape('bad'));
    a.data('cycle', cycle);
    expect(() => a.json()).to.throw(/metadata key 'cycle'/);
  });
  it('resize preserves dimensions, locking, fixed box anchors and visible caption overflow in fit', () => {
    const cy = cytoscape();
    const a = cy.addAnnotation(
      shape('a', {
        text: 'one two three four five six seven eight nine ten',
        width: 30,
        height: 10,
      }),
    );
    const before = a.boundingBox({ includeLabels: false });
    const bounds = a.boundingBox();
    expect(bounds.h).to.be.greaterThan(before.h);
    cy.fit();
    expect(cy.zoom()).to.be.lessThan(600 / before.h);
    a.resize({ x1: 10, y1: 20, x2: 50, y2: 40 });
    expect(a.position()).to.deep.equal({ x: 30, y: 30 });
    expect(a.width()).to.equal(40);
    a.lock().position({ x: 500, y: 500 });
    expect(a.position()).to.deep.equal({ x: 30, y: 30 });
    a.resize({ x1: 0, y1: 0, w: 200, h: 200 });
    expect(a.width()).to.equal(40);
    a.unlock();
    const line = cy.addAnnotation({
      kind: 'arrow',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      bends: [{ x: 50, y: 30 }],
    });
    line.resize({ x1: 0, y1: 0, w: 200, h: 60 });
    expect(line.json().bends).to.deep.equal([{ x: 100, y: 60 }]);
  });
  it('picks foreground, graph paint then background, and attributes overflow to its owner', () => {
    const cy = make();
    const bg = cy.addAnnotation(
      shape('bg', {
        height: 60,
        layer: 'background',
        position: { x: 100, y: 60 },
      }),
    );
    expect(cy.annotationAt({ x: 100, y: 60 })).to.equal(null);
    expect(cy.annotationAt({ x: 100, y: 80 })).to.equal(bg);
    const fg = cy.addAnnotation(shape('fg', { position: { x: 100, y: 60 } }));
    expect(cy.annotationAt({ x: 100, y: 60 })).to.equal(fg);
    fg.update({ selectable: false, grabbable: false });
    expect(cy.annotationAt({ x: 100, y: 60 })).to.equal(null);
    const caption = cy.addAnnotation(
      shape('caption', {
        text: 'one two three four five six seven',
        position: { x: 500, y: 100 },
        width: 30,
        height: 10,
      }),
    );
    expect(cy.annotationAt({ x: 500, y: 125 })).to.equal(caption);
    expect(cy.boundingBox().x2).to.be.greaterThan(
      cy.boundingBox({ includeAnnotations: false }).x2,
    );
    const pooled = cy.addAnnotation({ kind: 'image', image: 'test.png' });
    expect(cy._store.images.liveCount()).to.equal(1);
    pooled.image('second.png');
    expect(cy._store.images.liveCount()).to.equal(1);
    pooled.remove();
    expect(cy._store.images.liveCount()).to.equal(0);
  });

  it('rejects malformed experimental wire annotation sections explicitly', () => {
    const wire = serializeElements({ columnar: true, annotations: [] });
    const bytes = new Uint8Array(wire);
    bytes[bytes.length - 2] = 123;
    bytes[bytes.length - 1] = 125;
    expect(() => deserializeElements(wire)).to.throw(
      /annotations section must be an array/,
    );
  });

  it('publishes sidecar dirt independently to the renderer and a second consumer', () => {
    const cy = cytoscape();
    const consumer = cy._store.registerConsumer();
    consumer.take();
    cy._store.takeDelta();
    cy.addAnnotation(shape('a'));
    expect(consumer.take().annotations).to.equal(true);
    expect(cy._store.takeDelta().annotations).to.equal(true);
    expect(consumer.take().annotations).to.equal(undefined);
    consumer.dispose();
  });
});
