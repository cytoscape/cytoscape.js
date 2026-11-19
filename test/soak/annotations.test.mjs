import { expect } from 'chai';
import cytoscape from '../../src/index.mjs';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
describe('soak: authored annotations', () => {
  it('collects destroyed cores, sidecars, interned handles and following views', async () => {
    const held = [];
    const dropped = [];
    const create = (i) => {
      const cy = cytoscape({
        elements: [{ data: { id: 'n' } }],
        annotations: [
          {
            kind: 'shape',
            data: { id: 'a', nested: { values: [1, 2, 3] } },
            attachment: {
              targetId: 'n',
              targetPoint: 'center',
              ownPoint: 'center',
            },
          },
        ],
      });
      const handle = cy.annotations().first();
      const follow = cy.clone({ follow: { throttle: 0 } });
      dropped.push(
        new WeakRef(cy),
        new WeakRef(cy._store.annotations),
        new WeakRef(handle),
        new WeakRef(follow),
      );
      cy.destroy();
      follow.destroy();
      if (i === 0) held.push(cy);
    };
    for (let i = 0; i < 30; i++) create(i);
    for (let i = 0; i < 10; i++) {
      global.gc();
      await tick();
      await tick();
    }
    expect(
      dropped.slice(4).filter((r) => r.deref() !== undefined),
    ).to.have.length(0);
    expect(held[0].annotations().first().id()).to.equal('a');
  });
  it('releases pooled image ownership across annotation churn and replacement', () => {
    const cy = cytoscape();
    for (let i = 0; i < 300; i++) {
      const a = cy.addAnnotation({
        kind: 'image',
        data: { id: 'a' },
        image: 'first.png',
      });
      const b = cy.addAnnotation({
        kind: 'image',
        data: { id: 'b' },
        image: 'first.png',
      });
      expect(cy._store.images.liveCount()).to.equal(1);
      a.image('second.png');
      expect(cy._store.images.liveCount()).to.equal(2);
      a.remove();
      b.remove();
      expect(cy._store.images.liveCount()).to.equal(0);
    }
    expect(cy.annotations().length).to.equal(0);
    cy.destroy();
  });
});
