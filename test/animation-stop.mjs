import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

describe('Animation stop', function(){

  var cy, node;

  beforeEach(function(){
    cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [ { data: { id: 'a' }, position: { x: 0, y: 0 } } ]
    });

    node = cy.$id('a');
  });

  afterEach(function(){
    cy.destroy();
  });

  var nextFrame = function(){
    return new Promise(function( resolve ){ cy.one( 'step', function(){ resolve(); } ); });
  };

  it('ele.stop() lets a stopped animation be played again', async function(){
    var ani = node.animation({ position: { x: 100, y: 0 }, duration: 30 });

    ani.play();
    await nextFrame();
    node.stop();

    expect( ani.playing() ).to.be.false;
    expect( node.animated() ).to.be.false;

    await ani.play().promise();

    expect( node.position('x') ).to.equal( 100 );
  });

  it('cy.stop() lets a stopped animation be played again', async function(){
    var ani = cy.animation({ pan: { x: 100, y: 0 }, duration: 30 });

    ani.play();
    await nextFrame();
    cy.stop();

    expect( ani.playing() ).to.be.false;

    await ani.play().promise();

    expect( cy.pan('x') ).to.equal( 100 );
  });

  it('ele.stop( true ) lets a queued animation be played again', async function(){
    var first = node.animation({ position: { x: 50, y: 0 }, duration: 1000 });
    var queued = node.animation({ position: { x: 100, y: 0 }, duration: 30, queue: true });

    first.play();
    queued.play();
    await nextFrame();
    node.stop( true );

    await queued.play().promise();

    expect( node.position('x') ).to.equal( 100 );
  });

  it('ele.clearQueue() lets a queued animation be played again', async function(){
    var first = node.animation({ position: { x: 50, y: 0 }, duration: 30 });
    var queued = node.animation({ position: { x: 100, y: 0 }, duration: 30, queue: true });

    first.play();
    queued.play();
    node.clearQueue();
    await first.promise();

    expect( node.position('x') ).to.equal( 50 );

    await queued.play().promise();

    expect( node.position('x') ).to.equal( 100 );
  });

  it('ele.stop() in a step callback lets another animation be replayed', async function(){
    var stopped = false;
    var first = node.animation({ position: { x: 50, y: 0 }, duration: 0 });
    var second = node.animation({
      position: { x: 10, y: 0 },
      duration: 1000,
      step: function(){
        if( stopped ){ return; }

        stopped = true;
        node.stop();
        first.play();
      }
    });

    first.play();
    second.play();
    await first.promise();

    expect( node.position('x') ).to.equal( 50 );
    expect( node.animated() ).to.be.false;

    // the queue still advances
    await node.animation({ position: { x: 100, y: 0 }, duration: 30, queue: true }).play().promise();

    expect( node.position('x') ).to.equal( 100 );
  });

  it('ele.stop() in a complete callback lets another animation be played', async function(){
    var next = node.animation({ position: { x: 100, y: 0 }, duration: 30 });

    node.animation({
      position: { x: 50, y: 0 },
      duration: 30,
      complete: function(){
        node.stop();
        next.play();
      }
    }).play();

    await next.promise();

    expect( node.position('x') ).to.equal( 100 );
  });

  it('ele.stop( false, true ) still jumps to the end', async function(){
    var ani = node.animation({ position: { x: 100, y: 0 }, duration: 100000 });

    ani.play();
    await nextFrame();
    node.stop( false, true );
    await ani.promise();

    expect( node.position('x') ).to.equal( 100 );
  });

});
