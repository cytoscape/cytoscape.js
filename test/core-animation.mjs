import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Core animation', function(){

  var cy;

  beforeEach(function(){
    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      maxZoom: 5,
      layout: { name: 'preset' },
      elements: [
        { data: { id: 'a' }, position: { x: 100, y: 50 } },
        { data: { id: 'b' }, position: { x: -30, y: 20 } }
      ]
    });
  });

  afterEach(function(){
    cy.destroy();
  });

  // the viewport after centring on `a` at the given zoom level without animation
  var getCentered = function( zoom ){
    return { zoom: zoom, pan: cy.getCenterPan( cy.$id('a'), zoom ) };
  };

  var animate = async function( zoom ){
    await cy.animation({
      center: { eles: cy.$id('a') },
      zoom: zoom,
      duration: 20
    }).play().promise();

    return { zoom: cy.zoom(), pan: cy.pan() };
  };

  it('centers with a zoom number', async function(){
    expect( await animate( 2 ) ).to.deep.equal( getCentered( 2 ) );
  });

  it('centers with a zoom object', async function(){
    expect( await animate({ level: 2 }) ).to.deep.equal( getCentered( 2 ) );
  });

  it('centers with a zoom object at the current zoom level', async function(){
    expect( await animate({ level: 1 }) ).to.deep.equal( getCentered( 1 ) );
  });

  it('centers with a zoom object above the maximum zoom', async function(){
    expect( await animate({ level: 100 }) ).to.deep.equal( getCentered( 5 ) );
  });

  it('keeps the zoom object position when it is specified with center', async function(){
    var expected = cy.getZoomedViewport({ level: 2, position: { x: 10, y: 10 } });
    var viewport = await animate({ level: 2, position: { x: 10, y: 10 } });

    expect( viewport ).to.deep.equal({ zoom: expected.zoom, pan: expected.pan });
  });

});
