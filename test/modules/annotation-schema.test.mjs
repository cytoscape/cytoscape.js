import { expect } from 'chai';
import { readFileSync } from 'node:fs';
import cytoscape, { annotationsFromCx } from '../../src/index.mjs';
import { makeValidator } from '../../scripts/schemas.mjs';
const { validate } = makeValidator();
describe('authored annotation schema', () => {
  it('accepts every real Desktop declaration and each authored kind in saved JSON', () => {
    const fixture = JSON.parse(
      readFileSync(
        new URL('../fixtures/desktop-annotations.json', import.meta.url),
      ),
    );
    const definitions = [
      ...annotationsFromCx(fixture),
      { kind: 'image', data: { id: 'image' }, image: 'test.png' },
      {
        kind: 'line',
        data: { id: 'line' },
        start: { x: 10, y: 20 },
        end: { x: 30, y: 40 },
      },
    ];
    const cy = cytoscape({ annotations: definitions });
    const json = cy.json();
    expect(validate('cytoscape-options.schema.json', json).valid).to.equal(
      true,
    );
    for (const d of cy.annotations().jsons())
      expect(
        validate('annotation.schema.json', d).valid,
        JSON.stringify(d),
      ).to.equal(true);
  });
  it('rejects invalid kind, missing identity structure, invalid points and negative dimensions', () => {
    for (const definition of [
      { kind: 'group' },
      { kind: 'shape', data: { id: 2 } },
      { kind: 'shape', width: -1 },
      {
        kind: 'shape',
        attachment: { targetId: 'n', targetPoint: 'third', ownPoint: 'center' },
      },
      { kind: 'image', text: 'not image content' },
    ])
      expect(validate('annotation.schema.json', definition).valid).to.equal(
        false,
      );
  });
});
