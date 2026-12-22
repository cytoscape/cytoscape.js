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

  var getRadii = function( nodes ){
    return nodes.map(function( node ){
      var p = node.position();

      return Math.hypot( p.x - bb.w / 2, p.y - bb.h / 2 );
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

  it('puts nodes with equal values on the same level when there are no edges', function(){
    makeCy( 1, 4 );

    cy.layout({ name: 'concentric', boundingBox: bb, fit: false }).run();

    var radii = getRadii( cy.nodes() );

    expect( radii[0] ).to.be.above( 0 );
    radii.forEach(function( r ){ expect( r ).to.be.closeTo( radii[0], 1e-6 ); });
  });

  it('does not stack the nodes of the first level when avoidOverlap is false', function(){
    makeCy( 1, 4 );

    runLayout();

    var radii = getRadii( cy.nodes() );

    expect( radii[0] ).to.be.above( 0 );
    radii.forEach(function( r ){ expect( r ).to.be.closeTo( radii[0], 1e-6 ); });
    expectNodesInsideBoundingBox();
  });

  it('uses the largest gap between neighbouring levels when equidistant is true', function(){
    // one node in the centre, eight nodes on the next level and one node on each of the last two
    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [ 3, 2, 2, 2, 2, 2, 2, 2, 2, 1, 0 ].map(function( level ){
        return { data: { level: level } };
      })
    });

    var getLevelRadii = function( equidistant ){
      cy.layout({
        name: 'concentric',
        boundingBox: bb,
        fit: false,
        equidistant: equidistant,
        concentric: function( node ){ return node.data('level'); },
        levelWidth: function(){ return 1; }
      }).run();

      return [ 3, 2, 1, 0 ].map(function( level ){
        return getRadii( cy.nodes( '[level = ' + level + ']' ) )[0];
      });
    };

    var radii = getLevelRadii( false );
    var gap = radii[1] - radii[0];

    expect( radii[2] - radii[1] ).to.be.below( gap );
    expect( radii[3] - radii[2] ).to.be.below( gap );

    getLevelRadii( true ).forEach(function( r, i ){
      expect( r ).to.be.closeTo( radii[0] + gap * i, 1e-6 );
    });
  });

  it('keeps two levels in place when equidistant is true', function(){
    makeCy( 2, 4 );

    var layout = function( equidistant ){
      cy.layout({
        name: 'concentric',
        boundingBox: bb,
        fit: false,
        equidistant: equidistant,
        concentric: function( node ){ return node.data('level'); },
        levelWidth: function(){ return 1; }
      }).run();

      return getRadii( cy.nodes() );
    };

    var radii = layout( false );

    layout( true ).forEach(function( r, i ){ expect( r ).to.be.closeTo( radii[i], 1e-6 ); });
  });

});
