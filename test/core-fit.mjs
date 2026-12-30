import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Core fit', function(){

  var cy;

  beforeEach(function(){
    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      layout: { name: 'preset' },
      style: [
        { selector: 'node', style: { 'width': 10, 'height': 10 } }
      ],
      elements: [
        { data: { id: 'a' }, position: { x: 0, y: 0 } },
        { data: { id: 'b' }, position: { x: 90, y: 90 } }
      ]
    });
  });

  afterEach(function(){
    cy.destroy();
  });

  // a headless instance has no container to get its size from
  var setSize = function( width, height ){
    cy._private.sizeCache = { width: width, height: height };
  };

  var bb = { x1: 0, y1: 0, x2: 100, y2: 100 };

  it('leaves the padding around the elements', function(){
    setSize( 300, 300 );
    cy.fit( bb, 50 );

    expect( cy.zoom() ).to.equal( 2 );
    expect( cy.pan() ).to.deep.equal({ x: 50, y: 50 });
  });

  it('ignores padding that leaves no space in either dimension', function(){
    setSize( 50, 50 );
    cy.fit( bb, 30 );

    expect( cy.zoom() ).to.equal( 0.5 );
    expect( cy.pan() ).to.deep.equal({ x: 0, y: 0 });
  });

  it('ignores padding that leaves no space in one dimension', function(){
    setSize( 300, 60 );
    cy.fit( bb, 30 );

    expect( cy.zoom() ).to.equal( 0.6 );
    expect( cy.pan() ).to.deep.equal({ x: 120, y: 0 });
  });

  it('keeps a graph visible when a layout runs in a short container', function(){
    setSize( 300, 50 );
    cy.layout({ name: 'grid', padding: 30 }).run();

    expect( cy.zoom() ).to.be.greaterThan( 0.1 );
  });

});
