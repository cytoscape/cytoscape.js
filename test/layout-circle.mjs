import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Layout circle', function(){

  var cy;

  beforeEach(function(){
    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [
        { data: { id: 'a', weight: 3 } },
        { data: { id: 'b', weight: 1 } },
        { data: { id: 'c', weight: 4 } },
        { data: { id: 'd', weight: 2 } }
      ]
    });
  });

  afterEach(function(){
    cy.destroy();
  });

  // node ids in clockwise order from the top of the circle
  var getOrder = function( options ){
    cy.layout( Object.assign({
      name: 'circle',
      boundingBox: { x1: 0, y1: 0, w: 400, h: 400 },
      fit: false
    }, options) ).run();

    var angle = function( node ){
      var pos = node.position();
      var fromTop = Math.atan2( pos.y - 200, pos.x - 200 ) + Math.PI / 2;

      return ( fromTop + 2 * Math.PI ) % ( 2 * Math.PI );
    };

    return cy.nodes().toArray()
      .sort(function( n1, n2 ){ return angle( n1 ) - angle( n2 ); })
      .map(function( node ){ return node.id(); });
  };

  it('places the nodes in collection order by default', function(){
    expect( getOrder() ).to.deep.equal([ 'a', 'b', 'c', 'd' ]);
  });

  it('places the nodes in the order given by `sort`', function(){
    var order = getOrder({
      sort: function( n1, n2 ){ return n1.data('weight') - n2.data('weight'); }
    });

    expect( order ).to.deep.equal([ 'b', 'd', 'a', 'c' ]);
  });

  it('sorts only the childless nodes of a compound graph', function(){
    cy.add({ data: { id: 'p', weight: 0 } });
    cy.$('#c, #d').move({ parent: 'p' });

    cy.layout({
      name: 'circle',
      boundingBox: { x1: 0, y1: 0, w: 400, h: 400 },
      fit: false,
      sort: function( n1, n2 ){ return n1.data('weight') - n2.data('weight'); }
    }).run();

    // the first node goes to the top
    expect( cy.$id('b').position('x') ).to.be.closeTo( 200, 1e-6 );
    expect( cy.$id('b').position('y') ).to.be.lessThan( 200 );

    // the third node goes to the bottom
    expect( cy.$id('a').position('x') ).to.be.closeTo( 200, 1e-6 );
    expect( cy.$id('a').position('y') ).to.be.greaterThan( 200 );
  });

});
