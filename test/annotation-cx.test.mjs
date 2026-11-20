import { expect } from 'chai';
import { readFileSync } from 'node:fs';
import cytoscape, {
  annotationsFromCx,
  annotationsToCx,
} from '../src/index.mjs';
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/desktop-annotations.json', import.meta.url)),
);
const fields = (line) =>
  Object.fromEntries(
    line.split('|').map((pair) => {
      const i = pair.indexOf('=');
      return [pair.slice(0, i), pair.slice(i + 1)];
    }),
  );
describe('Desktop CX annotations', () => {
  it('imports a real Desktop fixture with verified geometry, colors, tier order, fonts and arrow references', () => {
    const defs = annotationsFromCx(fixture);
    expect(defs).to.have.length(11);
    expect(defs[0].layer).to.equal('background');
    expect(defs[1].data.id).to.equal('b8c46231-a41f-431d-bd0d-96bebc78d364');
    const ellipse = defs.find((d) => d.shape === 'ellipse');
    expect(ellipse.width).to.be.closeTo(
      56.25463449223812 / 0.8726824225841895,
      1e-12,
    );
    expect(ellipse.style['background-color']).to.equal('#000000');
    expect(ellipse.style['background-opacity']).to.equal(0.5);
    expect(ellipse.style['border-opacity']).to.equal(0.51);
    expect(ellipse.foreign.name).to.equal('Shape 3');
    const text = defs.find((d) => d.text === 'Text Box');
    expect(text.kind).to.equal('shape');
    expect(text.foreign.fontFamily).to.equal('Dialog');
    const arrow = defs.find((d) => d.kind === 'arrow');
    expect(arrow.attachments.start.targetId).to.equal(
      '9e9e8659-6781-459b-8be8-1635d2969fd0',
    );
    const cy = cytoscape({ annotations: defs });
    expect(cy.annotations().length).to.equal(11);
    const out = annotationsToCx(cy.annotations().jsons()).map(fields);
    const originals = fixture.map(fields);
    for (const original of originals) {
      const round = out.find((r) => r.uuid === original.uuid);
      for (const [key, value] of Object.entries(original)) {
        if (
          [
            'x',
            'y',
            'width',
            'height',
            'fontSize',
            'zoom',
            'fillOpacity',
            'edgeOpacity',
            'edgeThickness',
            'targetSize',
          ].includes(key)
        )
          expect(Number(round[key]), `${original.uuid}:${key}`).to.be.closeTo(
            Number(value),
            1e-9,
          );
        else expect(round[key], `${original.uuid}:${key}`).to.equal(value);
      }
    }
  });
  it('preserves unknown fields, raw equals signs, metadata, live links and bent line kind in extensions', () => {
    const cy = cytoscape({
      annotations: [
        {
          kind: 'text',
          data: { id: 'target', nested: { values: [1, 2] } },
          text: 'target',
          foreign: { future: 'value=with=equals' },
        },
        {
          kind: 'line',
          data: { id: 'line' },
          start: { x: 0, y: 0 },
          end: { x: 100, y: 30 },
          bends: [{ x: 50, y: 50 }],
          attachments: {
            end: {
              targetId: 'target',
              targetPoint: 'center',
              ownPoint: 'center',
            },
          },
          style: { lineColor: '#aabbcc', width: 3 },
        },
      ],
    });
    const defs = annotationsFromCx(annotationsToCx(cy.annotations().jsons()));
    const restored = cytoscape({ annotations: defs });
    const target = restored.annotations({ data: { id: 'target' } });
    expect(target.data('nested')).to.deep.equal({ values: [1, 2] });
    expect(target.json().foreign.future).to.equal('value=with=equals');
    const line = restored.annotations({ data: { id: 'line' } });
    expect(line.kind()).to.equal('line');
    expect(line.json().bends).to.deep.equal([{ x: 50, y: 50 }]);
    expect(line.attachment('end').targetId).to.equal('target');
  });
  it('preserves explicit arrow fallback coordinates and fills missing Desktop coordinates from the referenced annotation', () => {
    const [arrow] = annotationsFromCx([
      'type=x.ArrowAnnotation|uuid=arrow|sourceAnnotation=box|targetAnnotation=box|sourceX=17|sourceY=19|targetY=23',
      'type=x.ShapeAnnotation|uuid=box|x=100|y=200|width=20|height=10',
    ]);
    expect(arrow.start).to.deep.equal({ x: 17, y: 19 });
    expect(arrow.end).to.deep.equal({ x: 110, y: 23 });
    const [round] = annotationsFromCx(annotationsToCx([arrow]));
    expect(round.start).to.deep.equal(arrow.start);
    expect(round.end).to.deep.equal(arrow.end);
  });
  it('honors verified Desktop image URL and opacity fields, and preserves unsupported custom/group containers', () => {
    const warnings = [];
    const warn = console.warn;
    console.warn = (m) => warnings.push(m);
    try {
      const defs = annotationsFromCx([
        'type=x.ImageAnnotation|uuid=i|URL=https://example.test/image.png?a=b|opacity=0.6|width=80|height=40|x=5|y=6',
        'type=x.ShapeAnnotation|uuid=c|shapeType=CUSTOM|customShape=M 0 0 L 1 1',
        'type=x.GroupAnnotation|uuid=g|members=c',
      ]);
      expect(defs[0].kind).to.equal('image');
      expect(defs[0].image).to.equal('https://example.test/image.png?a=b');
      expect(defs[0].style.opacity).to.equal(0.6);
      expect(defs[1].shape).to.equal('custom');
      expect(defs[2].visible).to.equal(false);
      expect(warnings).to.have.length(2);
      const out = annotationsToCx(defs).map(fields);
      expect(out[1].customShape).to.equal('M 0 0 L 1 1');
      expect(out[2].members).to.equal('c');
      expect(out[2].type).to.match(/GroupAnnotation$/);
    } finally {
      console.warn = warn;
    }
  });
  it('replaces understood foreign fields after edits without reviving removed links, data, bends or content', () => {
    const encoded = (value) => encodeURIComponent(JSON.stringify(value));
    const link = {
      targetId: 'target',
      targetPoint: 'center',
      ownPoint: 'center',
    };
    const cy = cytoscape({
      annotations: annotationsFromCx([
        'type=x.ShapeAnnotation|uuid=target|text=old caption|future=kept',
        `type=x.TextAnnotation|uuid=caption|cyjsAttachment=${encoded(link)}|cyjsData=${encoded({ old: 1 })}`,
        `type=x.ArrowAnnotation|uuid=arrow|sourceAnnotation=target|targetAnnotation=target|cyjsAttachments=${encoded({ start: link, end: link })}|cyjsBends=${encoded([{ x: 20, y: 30 }])}`,
        'type=x.ImageAnnotation|uuid=image|URL=old.png',
      ]),
    });
    cy.annotations({ data: { id: 'target' } }).update({ text: undefined });
    cy.annotations({ data: { id: 'caption' } })
      .detach()
      .removeData();
    cy.annotations({ data: { id: 'arrow' } })
      .detach()
      .update({ bends: [] });
    cy.annotations({ data: { id: 'image' } }).update({ image: undefined });
    const saved = annotationsToCx(cy.annotations().jsons());
    const restored = cytoscape({ annotations: annotationsFromCx(saved) });
    const caption = restored.annotations({ data: { id: 'caption' } });
    expect(caption.attachment()).to.equal(undefined);
    expect(caption.data()).to.deep.equal({ id: 'caption' });
    const arrow = restored.annotations({ data: { id: 'arrow' } });
    expect(arrow.attachment('start')).to.equal(undefined);
    expect(arrow.attachment('end')).to.equal(undefined);
    expect(arrow.json().bends).to.deep.equal([]);
    const target = restored.annotations({ data: { id: 'target' } });
    expect(target.text()).to.equal(undefined);
    expect(target.json().foreign.future).to.equal('kept');
    expect(restored.annotations({ data: { id: 'image' } }).image()).to.equal(
      undefined,
    );
    const out = saved.map(fields);
    expect(out.find((d) => d.uuid === 'arrow')).not.to.have.any.keys(
      'sourceAnnotation',
      'targetAnnotation',
    );
  });
  it('limits extension state to boolean view-independent flags', () => {
    const state = encodeURIComponent(
      JSON.stringify({
        visible: false,
        selectable: false,
        locked: true,
        grabbable: false,
        kind: 'image',
        data: { id: 'wrong' },
        position: { x: 999, y: 999 },
        selected: true,
      }),
    );
    const [definition] = annotationsFromCx([
      `type=x.ShapeAnnotation|uuid=a|cyjsState=${state}`,
    ]);
    expect(definition.kind).to.equal('shape');
    expect(definition.data).to.deep.equal({ id: 'a' });
    expect(definition.position.x).not.to.equal(999);
    expect(definition).not.to.have.property('selected');
    expect(definition).to.include({
      visible: false,
      selectable: false,
      locked: true,
      grabbable: false,
    });
    expect(() =>
      annotationsFromCx(['type=x.ShapeAnnotation|cyjsState=null']),
    ).to.throw(/state must be an object/);
    expect(() =>
      annotationsFromCx([
        `type=x.ShapeAnnotation|cyjsState=${encodeURIComponent('{"locked":1}')}`,
      ]),
    ).to.throw(/state 'locked' must be boolean/);
  });
  it('rejects malformed types, fields, numeric values, zoom, shapes and unencodable pipes explicitly', () => {
    expect(() => annotationsFromCx(['x=1'])).to.throw(
      /missing CX annotation type/,
    );
    expect(() => annotationsFromCx(['broken'])).to.throw(
      /Malformed CX annotation field/,
    );
    expect(() => annotationsFromCx(['type=x.ShapeAnnotation|x=oops'])).to.throw(
      /Invalid CX annotation number 'x'/,
    );
    expect(() => annotationsFromCx(['type=x.ShapeAnnotation|zoom=0'])).to.throw(
      /zoom must be positive/,
    );
    expect(() =>
      annotationsFromCx(['type=x.ShapeAnnotation|shapeType=OCTOPUS']),
    ).to.throw(/Unknown CX annotation shape/);
    expect(() =>
      annotationsToCx([{ kind: 'text', data: { id: 'a' }, text: 'a|b' }]),
    ).to.throw(/CX field 'text'.*separator/);
    expect(() =>
      annotationsToCx([
        { kind: 'text', data: { id: 'a' }, foreign: { zoom: 'oops' } },
      ]),
    ).to.throw(/Invalid CX annotation number 'zoom'/);
  });
});
