import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Layout breadthfirst', function(){

  it('scans each root neighbourhood at most once when sorting a level', function(){
    const cy = cytoscape({
      headless: true,
      elements: ['b', 'a', 'c'].map( id => ({ data: { id } }) )
    });

    const scans = [];
    cy.nodes().forEach( node => {
      const neighborhood = node.neighborhood;
      node.neighborhood = function( ...args ){
        scans.push( this.id() );
        return neighborhood.apply( this, args );
      };
    } );

    cy.layout({ name: 'breadthfirst', directed: true }).run();

    const order = cy.nodes().sort( (a, b) => a.position('x') - b.position('x') ).map( node => node.id() );
    cy.destroy();

    expect( order ).to.deep.equal([ 'a', 'b', 'c' ]);
    expect( scans ).to.have.lengthOf( new Set( scans ).size );
  });

});
