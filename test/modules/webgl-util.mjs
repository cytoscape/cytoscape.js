import { describe, it } from 'mocha';
import { expect } from 'chai';
import cytoscape from '../../src/index.mjs';
import { isSimpleShape } from '../../src/extensions/renderer/canvas/webgl/webgl-util.mjs';
import { RENDER_TARGET } from '../../src/extensions/renderer/canvas/webgl/drawing-elements-webgl.mjs';

describe('webgl-util', function(){

  const createCy = () => cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [
      { data: { id: 'plain' } },
      { data: { id: 'pie' } },
      { data: { id: 'ring' } },
      { data: { id: 'stripe' } },
      { data: { id: 'stripe-ellipse' } }
    ],
    style: [
      { selector: 'node', style: { 'background-color': '#f4f4f4', 'border-width': 1 } },
      { selector: '#pie, #ring', style: {
        'pie-size': '95%',
        'pie-1-background-color': '#7570b3',
        'pie-1-background-size': 40,
        'pie-2-background-color': '#d95f02',
        'pie-2-background-size': 60
      } },
      { selector: '#ring', style: { 'pie-hole': '50%', 'shape': 'ellipse' } },
      { selector: '#stripe, #stripe-ellipse', style: {
        'stripe-size': '70%',
        'stripe-1-background-color': '#7570b3',
        'stripe-1-background-size': 40,
        'stripe-2-background-color': '#d95f02',
        'stripe-2-background-size': 60,
        'stripe-2-background-opacity': 0.5
      } },
      { selector: '#stripe-ellipse', style: { 'shape': 'ellipse' } }
    ]
  });

  it('isSimpleShape() keeps a plain node on the simple-shape path', function(){
    const cy = createCy();
    expect(isSimpleShape(cy.$id('plain'), RENDER_TARGET.SCREEN)).to.equal(true);
    cy.destroy();
  });

  it('isSimpleShape() sends a node with pie slices to the texture path', function(){
    const cy = createCy();
    expect(isSimpleShape(cy.$id('pie'), RENDER_TARGET.SCREEN)).to.equal(false);
    expect(isSimpleShape(cy.$id('ring'), RENDER_TARGET.SCREEN)).to.equal(false);
    cy.destroy();
  });

  it('isSimpleShape() keeps a pie node on the simple-shape path when picking', function(){
    const cy = createCy();
    expect(isSimpleShape(cy.$id('pie'), RENDER_TARGET.PICKING)).to.equal(true);
    cy.destroy();
  });

  it('isSimpleShape() sends a node with stripes to the texture path', function(){
    const cy = createCy();
    expect(isSimpleShape(cy.$id('stripe'), RENDER_TARGET.SCREEN)).to.equal(false);
    expect(isSimpleShape(cy.$id('stripe-ellipse'), RENDER_TARGET.SCREEN)).to.equal(false);
    cy.destroy();
  });

  it('isSimpleShape() keeps a stripe node on the simple-shape path when picking', function(){
    const cy = createCy();
    expect(isSimpleShape(cy.$id('stripe'), RENDER_TARGET.PICKING)).to.equal(true);
    cy.destroy();
  });

});
