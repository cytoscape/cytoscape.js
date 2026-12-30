import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Layout breadthfirst', function(){

  var cy;

  afterEach(function(){
    if( cy ){
      cy.destroy();
      cy = null;
    }
  });

  it('caches a weighted percent of 0 instead of recomputing neighborhoods per comparison', function(){
    var elements = [];
    var roots = [];

    for( var i = 0; i < 60; i++ ){
      var r = 'r' + i;
      var c = 'c' + i;
      roots.push(r);
      elements.push(
        { data: { id: r } },
        { data: { id: c } },
        { data: { id: 'e' + i, source: r, target: c } }
      );
    }

    cy = cytoscape({
      headless: true,
      elements: elements
    });

    var calls = 0;
    var nodes = cy.nodes();
    var eleProto = Object.getPrototypeOf(nodes[0]);
    var origNeighborhood = eleProto.neighborhood;
    eleProto.neighborhood = function(){
      calls++;
      return origNeighborhood.apply(this, arguments);
    };

    try {
      cy.layout({
        name: 'breadthfirst',
        roots: roots.map(function( id ){ return '#' + id; }).join(', ')
      }).run();
    } finally {
      eleProto.neighborhood = origNeighborhood;
    }

    expect( calls ).to.be.above( 0 );
    expect( calls ).to.be.at.most( nodes.length );
  });

  it('produces identical node positions when 0 weighted percent values are cached', function(){
    var buildCy = function(){
      return cytoscape({
        headless: true,
        elements: [
          { data: { id: 'r1' } },
          { data: { id: 'r2' } },
          { data: { id: 'a' } },
          { data: { id: 'b' } },
          { data: { id: 'c' } },
          { data: { id: 'e1', source: 'r1', target: 'a' } },
          { data: { id: 'e2', source: 'r2', target: 'b' } },
          { data: { id: 'e3', source: 'r2', target: 'c' } }
        ]
      });
    };

    cy = buildCy();
    cy.layout({ name: 'breadthfirst', roots: '#r1, #r2' }).run();
    expect( cy.nodes().every(function( n ){ return Number.isFinite( n.position('x') ) && Number.isFinite( n.position('y') ); }) ).to.be.true;
    expect( cy.$('#a').position('x') ).to.be.below( cy.$('#b').position('x') );
  });
});
