import cytoscape from '../../src/test.mjs';
import coords from '../../src/extensions/renderer/base/coord-ele-math/coords.mjs';
import { describe } from 'mocha';
import { expect } from 'chai';

describe('Edge hit testing', function(){
  it('uses each arrow scale override and inherits the shared scale', function(){
    const cy = cytoscape({
      styleEnabled: true,
      elements: [
        { data: { id: 'a' } },
        { data: { id: 'b' } },
        { data: { id: 'e', source: 'a', target: 'b' } }
      ],
      style: [ { selector: 'edge', style: {
        width: 1,
        'arrow-scale': 2,
        'source-arrow-scale': 4,
        'mid-target-arrow-scale': 6
      } } ]
    });

    try {
      const edge = cy.$('#e')[0];
      Object.assign(edge._private.rscratch, {
        edgeType: 'straight', allpts: [0, 0, 100, 0]
      });

      const sizes = [];
      const renderer = {
        getArrowWidth: (width, scale) => width * scale,
        arrowShapes: {
          none: {
            roughCollide: () => true,
            collide: (x, y, size) => { sizes.push(size); return false; }
          }
        }
      };

      expect(coords.checkEdgeHitAt.call(renderer, edge, 50, 50, 0)).to.equal(null);
      expect(sizes).to.deep.equal([4, 2, 2, 6]);
    } finally {
      cy.destroy();
    }
  });

  it('keeps the higher z-index edge when a closer lower edge also overlaps the pointer', function(){
    const cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [
        { data: { id: 'a' } },
        { data: { id: 'b' } },
        { data: { id: 'high', source: 'a', target: 'b' } },
        { data: { id: 'low', source: 'a', target: 'b' } }
      ]
    });

    try {
      const high = cy.$('#high')[0];
      const low = cy.$('#low')[0];

      high.style({ width: 20, 'z-index': 10 });
      low.style({ width: 2, 'z-index': 1 });

      Object.assign(high._private.rscratch, {
        edgeType: 'straight', allpts: [0, 0, 100, 0]
      });
      Object.assign(low._private.rscratch, {
        edgeType: 'straight', allpts: [0, 8, 100, 8]
      });

      const renderer = {
        cy,
        getCachedZSortedEles: () => [low, high],
        checkNodeHitAt: () => false,
        checkLabelHitAt: () => false,
        arrowShapes: {},
        getArrowWidth: () => 0
      };

      const near = coords.findNearestElements.call(renderer, 50, 10, false, false);
      expect(near[0].id()).to.equal('high');
    } finally {
      cy.destroy();
    }
  });
});
