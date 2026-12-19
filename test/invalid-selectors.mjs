import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Invalid selectors', function(){

  var cy;

  beforeEach(function(){
    cy = cytoscape({
      styleEnabled: true,

      elements: {
        nodes: [
          { data: { id: 'n1', weight: 1 } },
          { data: { id: 'n2', weight: 2 } },
          { data: { id: 'n3', weight: 3 } }
        ]
      }
    });
  });

  afterEach(function(){
    cy.destroy();
  });

  var invalid = [ 'nodex', '[weight !!= 1]', 'node[weight > 2' ];

  invalid.forEach(function( selector ){
    it('should not match any elements for \'' + selector + '\'', function(){
      expect( cy.$( selector ) ).to.have.length( 0 );
      expect( cy.elements().filter( selector ) ).to.have.length( 0 );
    });

    it('should not match an element with is() for \'' + selector + '\'', function(){
      expect( cy.getElementById('n1').is( selector ) ).to.be.false;
    });
  });

  it('should not apply a JSON stylesheet block with an invalid selector', function(){
    var cy2 = cytoscape({
      styleEnabled: true,
      style: [
        { selector: 'node[weight > 2', style: { 'background-color': 'red' } }
      ],
      elements: [
        { data: { id: 'n1' } }
      ]
    });

    expect( cy2.getElementById('n1').style('background-color') ).to.not.equal('rgb(255,0,0)');

    cy2.destroy();
  });

  it('should still match valid selectors', function(){
    expect( cy.$('node[weight > 2]') ).to.have.length( 1 );
    expect( cy.$('#n1').is('node[weight > 0]') ).to.be.true;
  });
});
