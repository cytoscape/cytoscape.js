import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Layout spacingFactor with unmoved nodes', function(){

  var cy;

  beforeEach(function(){
    cy = cytoscape({
      headless: true,
      layout: { name: 'preset' }, // keep the element positions below
      elements: [
        { data: { id: 'a' }, position: { x: 100, y: 100 } },
        { data: { id: 'b' }, position: { x: 200, y: 150 } },
        { data: { id: 'c' }, position: { x: 300, y: 200 } }
      ]
    });
  });

  afterEach(function(){
    cy.destroy();
  });

  var expectPositions = function( positions ){
    Object.keys( positions ).forEach(function( id ){
      expect( cy.$id( id ).position(), id ).to.deep.equal( positions[ id ] );
    });
  };

  it('spaces the other nodes in a preset layout when a node is locked', function(){
    cy.$id('a').lock();

    cy.layout({ name: 'preset', spacingFactor: 2, fit: false }).run();

    expectPositions({
      a: { x: 100, y: 100 },
      b: { x: 150, y: 125 },
      c: { x: 350, y: 225 }
    });
  });

  it('spaces the other nodes in a preset layout when a node has no given position', function(){
    cy.layout({
      name: 'preset',
      positions: { b: { x: 0, y: 0 }, c: { x: 10, y: 20 } },
      spacingFactor: 2,
      fit: false
    }).run();

    expectPositions({
      a: { x: 100, y: 100 },
      b: { x: -5, y: -10 },
      c: { x: 15, y: 30 }
    });
  });

  it('spaces the other nodes in a grid layout when a node is locked', function(){
    cy.$id('a').lock();

    cy.layout({
      name: 'grid',
      boundingBox: { x1: 0, y1: 0, w: 300, h: 100 },
      rows: 1,
      cols: 3,
      avoidOverlap: false,
      spacingFactor: 2,
      fit: false
    }).run();

    expectPositions({
      a: { x: 100, y: 100 },
      b: { x: 0, y: 50 },
      c: { x: 200, y: 50 }
    });
  });

});
