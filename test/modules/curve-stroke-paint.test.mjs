import { expect } from 'chai';
import cytoscape from '../../src/index.mjs';
import { GROUP_EDGES } from '../../src/contract.mjs';
import { CurveStrokePaint } from '../../src/render/curve-stroke-paint.mjs';

describe('curved stroke opacity summary', () => {
  it('tracks alpha changes and relocates the summary after growth and compaction', () => {
    const cy = cytoscape({
      headless: true,
      elements: [{ data: { id: 'a' } }, { data: { id: 'b' } }],
      style: { edges: { 'curve-style': 'segments' } },
    });
    const store = cy._store;
    const paint = new CurveStrokePaint(store);
    const refresh = () => {
      const delta = store.takeDelta();
      paint.update(delta, delta.resized[GROUP_EDGES]);
      return paint.translucent();
    };
    const addEdge = (id) => cy.add({ data: { id, source: 'a', target: 'b' } });
    const first = addEdge('first');
    expect(refresh()).to.equal(false);

    first.style('line-color', 'rgba(0, 0, 0, 0.5)');
    expect(refresh()).to.equal(true);
    first.style('line-color', '#000');
    expect(refresh()).to.equal(false);

    const capacity = store.capacity(GROUP_EDGES);
    for (let i = 0; i <= capacity; i++) addEdge(`filler${i}`);
    const last = cy.$id(`filler${capacity}`);
    last.style('opacity', 0.5);
    expect(store.capacity(GROUP_EDGES)).to.be.greaterThan(capacity);
    expect(refresh()).to.equal(true);

    cy.edges().not(last).remove();
    store.compact();
    expect(refresh()).to.equal(true);
    last.style('opacity', 1);
    expect(refresh()).to.equal(false);
    cy.destroy();
  });
});
