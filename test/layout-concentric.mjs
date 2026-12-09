import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Layout concentric', function(){

  var bb = { x1: 0, y1: 0, w: 400, h: 400 };
  var cy;

  afterEach(function(){
    cy.destroy();
  });

  var makeCy = function( levels, nodesPerLevel ){
    var elements = [];

    for( var l = 0; l < levels; l++ ){
      for( var i = 0; i < nodesPerLevel; i++ ){
        elements.push({ data: { id: 'n' + l + '-' + i, level: l } });
      }
    }

    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: elements
    });
  };

  var runLayout = function( bounds = bb ){
    cy.layout({
      name: 'concentric',
      boundingBox: bounds,
      fit: false,
      avoidOverlap: false,
      minNodeSpacing: 10,
      concentric: function( node ){ return node.data('level'); },
      levelWidth: function(){ return 1; }
    }).run();
  };

  var expectNodesInsideBoundingBox = function( bounds = bb ){
    cy.nodes().forEach(function( node ){
      var p = node.position();
      var halfW = node.outerWidth() / 2;
      var halfH = node.outerHeight() / 2;

      expect( p.x - halfW, node.id() + ' left' ).to.be.at.least( bounds.x1 );
      expect( p.x + halfW, node.id() + ' right' ).to.be.at.most( bounds.x1 + bounds.w );
      expect( p.y - halfH, node.id() + ' top' ).to.be.at.least( bounds.y1 );
      expect( p.y + halfH, node.id() + ' bottom' ).to.be.at.most( bounds.y1 + bounds.h );
    });
  };

  it('keeps many single-node levels inside the bounding box when avoidOverlap is false', function(){
    makeCy( 10, 1 );

    runLayout();

    expectNodesInsideBoundingBox();
  });

  it('keeps many multi-node levels inside the bounding box when avoidOverlap is false', function(){
    makeCy( 10, 4 );

    runLayout();

    expectNodesInsideBoundingBox();
  });

  it('keeps nodes inside a small box when the available radial step is negative', function(){
    var bounds = { x1: 0, y1: 0, w: 50, h: 50 };
    makeCy( 10, 1 );

    runLayout( bounds );

    expectNodesInsideBoundingBox( bounds );
  });

});
