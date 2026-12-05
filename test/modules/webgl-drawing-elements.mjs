import { describe, it } from 'mocha';
import { expect } from 'chai';
import * as drawingElements from '../../src/extensions/renderer/canvas/webgl/drawing-elements-webgl.mjs';
import BRp from '../../src/extensions/renderer/base/arrow-shapes.mjs';

const { ElementDrawingWebGL, RENDER_TARGET } = drawingElements;

const createBuffer = (size) => ({
  view: new Float32Array(size),
  getView() {
    return this.view;
  }
});

const createTextureDrawing = (renderTarget) => ({
  atlasManager: {
    getRenderTypeOpts: () => ({}),
    getAtlasInfo: () => [ {
      atlas: {},
      bb: { x1: 0, y1: 0, w: 10, h: 10 },
      tex1: { x: 0, y: 0, w: 10, h: 10 },
      tex2: { x: 0, y: 0, w: 0, h: 0 }
    } ]
  },
  batchManager: {
    canAddToCurrentBatch: () => true,
    getAtlasIndexForBatch: () => 0
  },
  _isVisible: () => true,
  vertTypeBuffer: createBuffer(1),
  indexBuffer: createBuffer(4),
  atlasIdBuffer: createBuffer(1),
  texBuffer: createBuffer(4),
  colorBuffer: createBuffer(4),
  transformBuffer: { getMatrixView: () => new Float32Array(9) },
  setTransformMatrix(){},
  renderTarget,
  instanceCount: 0,
  wrappedCount: 0,
  maxInstances: 10,
  endBatch(){}
});

const createTexturedEle = (effectiveOpacity, textOpacity) => ({
  isEdge: () => false,
  effectiveOpacity: () => effectiveOpacity,
  pstyle: (name) => ({ 'text-opacity': { value: textOpacity } })[name]
});


const createSimpleShapeDrawing = ({ zoom = 1, pixelRatio = 1 } = {}) => {
  const setTransformMatrixCalls = [];
  const drawing = {
    simpleShapeOptions: new Map([[
      'node-body',
      {
        shapeProps: {
          shape: 'shape',
          color: 'background-color',
          opacity: 'background-opacity',
          radius: 'corner-radius',
          border: true
        },
        getBoundingBox: () => ({ x1: 0, y1: 0, w: 10, h: 10 })
      }
    ]]),
    r: { pixelRatio, cy: { zoom: () => zoom } },
    _isVisible: () => true,
    _getVertTypeForShape: () => 4,
    _getDrawnBorder: ElementDrawingWebGL.prototype._getDrawnBorder,
    colorBuffer: createBuffer(4),
    borderColorBuffer: createBuffer(4),
    lineWidthBuffer: createBuffer(2),
    vertTypeBuffer: createBuffer(1),
    indexBuffer: createBuffer(4),
    cornerRadiusBuffer: createBuffer(4),
    transformBuffer: { getMatrixView: () => new Float32Array(9) },
    renderTarget: RENDER_TARGET.SCREEN,
    instanceCount: 0,
    simpleCount: 0,
    maxInstances: 10,
    endBatch(){},
    setTransformMatrix(...args){ setTransformMatrixCalls.push(args); },
    setTransformMatrixCalls
  };
  return drawing;
};

const createBorderedNode = (borderWidth, borderPosition = 'center') => {
  const styles = {
    shape: { value: 'rectangle' },
    'background-color': { value: [255, 0, 0] },
    'background-opacity': { value: 1 },
    'corner-radius': { value: 'auto', pfValue: 0 },
    'border-width': { value: borderWidth },
    'border-color': { value: [0, 0, 0] },
    'border-opacity': { value: 1 },
    'border-position': { value: borderPosition }
  };
  return {
    visible: () => true,
    effectiveOpacity: () => 1,
    pstyle: (name) => styles[name]
  };
};

const createArrowDrawing = () => ({
  r: { getArrowWidth: (width, scale) => width * 10 * scale },
  vertTypeBuffer: createBuffer(1),
  indexBuffer: createBuffer(4),
  colorBuffer: createBuffer(4),
  cornerRadiusBuffer: createBuffer(4),
  pointAPointBBuffer: createBuffer(4),
  transformBuffer: { getMatrixView: () => new Float32Array(9) },
  instanceCount: 0,
  maxInstances: 10,
  endBatch(){}
});

const createArrowEdge = (shape, fill, arrowWidth = { value: 'match-line' }) => {
  const styles = {
    'target-arrow-shape': { value: shape },
    'target-arrow-fill': { value: fill },
    'target-arrow-color': { value: [0, 0, 0] },
    'target-arrow-width': arrowWidth,
    'target-arrow-scale': { value: 'inherit' },
    'arrow-scale': { value: 1 },
    'opacity': { value: 1 },
    'line-opacity': { value: 1 },
    'width': { value: 2, pfValue: 2 }
  };
  return {
    visible: () => true,
    pstyle: (name) => styles[name],
    _private: { rscratch: { arrowEndX: 10, arrowEndY: 20, tgtArrowAngle: 0 } }
  };
};

const drawArrow = (shape, fill, arrowWidth) => {
  const drawing = createArrowDrawing();
  ElementDrawingWebGL.prototype.drawEdgeArrow.call(drawing, createArrowEdge(shape, fill, arrowWidth), 0, 'target');
  return drawing;
};

const arrowShapeNames = [
  'triangle', 'triangle-tee', 'circle-triangle', 'triangle-cross', 'triangle-backcurve',
  'vee', 'tee', 'square', 'circle', 'diamond', 'chevron'
];

describe('webgl-drawing-elements', function(){

  it('drawEdgeArrow() writes a different shape for each arrow shape', function(){
    const shapeData = arrowShapeNames.map(shape => {
      const drawing = drawArrow(shape, 'filled');
      expect(drawing.instanceCount).to.equal(1);
      return [ ...drawing.cornerRadiusBuffer.view, ...drawing.pointAPointBBuffer.view ].join(',');
    });

    expect(new Set(shapeData).size).to.equal(arrowShapeNames.length);
  });

  it('drawEdgeArrow() writes the same shape for arrow and triangle', function(){
    expect(drawArrow('arrow', 'filled').cornerRadiusBuffer.view)
      .to.deep.equal(drawArrow('triangle', 'filled').cornerRadiusBuffer.view);
  });

  it('drawEdgeArrow() writes the hollow flag and the stroke half width in arrow units', function(){
    arrowShapeNames.forEach(shape => {
      const filled = drawArrow(shape, 'filled').cornerRadiusBuffer.view;
      const hollow = drawArrow(shape, 'hollow').cornerRadiusBuffer.view;

      expect(filled[0]).to.equal(hollow[0]);
      expect(filled[1]).to.equal(0);
      expect(hollow[1]).to.equal(1);
      expect(filled[2]).to.equal(0);
      // arrow-width match-line: stroke is the edge width 2, arrow size is 20
      expect(hollow[2]).to.be.closeTo(2 / 20 / 2, 0.000001);
    });
  });

  it('drawEdgeArrow() uses arrow-width for the stroke of a hollow arrow', function(){
    const px = drawArrow('triangle', 'hollow', { value: 4, pfValue: 4, units: 'px' }).cornerRadiusBuffer.view;
    expect(px[2]).to.be.closeTo(4 / 20 / 2, 0.000001);

    const percent = drawArrow('triangle', 'hollow', { value: 150, pfValue: 1.5, units: '%' }).cornerRadiusBuffer.view;
    expect(percent[2]).to.be.closeTo(3 / 20 / 2, 0.000001);
  });

  it('drawEdgeArrow() pads the bounding box of a hollow arrow for its mitered corners', function(){
    const arrowWidth = { value: 6, pfValue: 6, units: 'px' };
    const halfWidth = 6 / 20 / 2;

    // triangle tip: interior angle 2 * atan(0.15 / 0.3)
    const triangle = drawArrow('triangle', 'hollow', arrowWidth).pointAPointBBuffer.view;
    const tipMiter = halfWidth / Math.sin(Math.atan(0.15 / 0.3));
    expect(triangle[3]).to.be.at.least(0 + tipMiter - 0.000001);

    // diamond side corners: interior angle 90 degrees
    const diamond = drawArrow('diamond', 'hollow', arrowWidth).pointAPointBBuffer.view;
    expect(diamond[0]).to.be.at.most(-0.15 - halfWidth * Math.SQRT2 + 0.000001);
    expect(diamond[2]).to.be.at.least(0.15 + halfWidth * Math.SQRT2 - 0.000001);

    // a filled arrow has no stroke, so no padding
    expect(drawArrow('triangle', 'filled', arrowWidth).pointAPointBBuffer.view)
      .to.deep.equal(new Float32Array([ -0.15, -0.3, 0.15, 0 ]));
  });

  it('drawEdgeArrow() makes the triangle-cross bar as tall as the edge width', function(){
    const drawing = drawArrow('triangle-cross', 'filled');
    expect(drawing.cornerRadiusBuffer.view[3]).to.be.closeTo(2 / 20, 0.000001);
    expect(drawing.pointAPointBBuffer.view[1]).to.be.closeTo(-0.4 - 2 / 20, 0.000001);
  });

  it('ARROW_SHAPES uses the same points as the base renderer arrow shapes', function(){
    const r = {};
    BRp.registerArrowShapes.call(r);
    const base = r.arrowShapes;
    const { ARROW_SHAPES } = drawingElements;
    expect(ARROW_SHAPES).to.be.an('object');

    expect(ARROW_SHAPES['triangle'].convex).to.deep.equal([ base['triangle'].points ]);
    expect(ARROW_SHAPES['triangle-tee'].convex).to.deep.equal([ base['triangle-tee'].points, base['triangle-tee'].pointsTee ]);
    expect(ARROW_SHAPES['triangle-cross'].convex).to.deep.equal([ base['triangle-cross'].points ]);
    expect(ARROW_SHAPES['triangle-cross'].bbPoints[1]).to.equal(base['triangle-cross'].baseCrossLinePts[1]);
    expect(ARROW_SHAPES['circle-triangle'].convex).to.deep.equal([ base['circle-triangle'].pointsTr ]);
    expect(ARROW_SHAPES['circle-triangle'].circle).to.equal(base['circle-triangle'].radius);
    expect(ARROW_SHAPES['circle'].circle).to.equal(base['circle'].radius);
    expect(ARROW_SHAPES['triangle-backcurve'].bbPoints).to.deep.equal(base['triangle-backcurve'].points);
    [ 'tee', 'square', 'diamond' ].forEach(shape => {
      expect(ARROW_SHAPES[shape].convex).to.deep.equal([ base[shape].points ]);
    });
    [ 'vee', 'chevron' ].forEach(shape => {
      expect(ARROW_SHAPES[shape].polygon).to.deep.equal(base[shape].points);
    });
  });

  it('drawNode() fades a border thinner than a device pixel by its coverage', function(){
    // 1px border at zoom 0.25 and pixel ratio 2 covers half a device pixel
    const drawing = createSimpleShapeDrawing({ zoom: 0.25, pixelRatio: 2 });
    ElementDrawingWebGL.prototype.drawNode.call(drawing, createBorderedNode(1), 0, 'node-body');

    expect(drawing.borderColorBuffer.view[3]).to.be.closeTo(0.5, 0.000001);
    // drawn one device pixel (2 model units) wide, centred on the body edge
    expect(drawing.lineWidthBuffer.view[0]).to.be.closeTo(1, 0.000001);
    expect(drawing.lineWidthBuffer.view[1]).to.be.closeTo(-1, 0.000001);
    // the quad grows by the extra half width so the body keeps its size
    expect(drawing.setTransformMatrixCalls[0][5]).to.be.closeTo(0.5, 0.000001);
  });

  it('drawNode() keeps a border of a device pixel or more at full opacity and width', function(){
    const drawing = createSimpleShapeDrawing({ zoom: 0.5, pixelRatio: 2 });
    ElementDrawingWebGL.prototype.drawNode.call(drawing, createBorderedNode(1), 0, 'node-body');

    expect(drawing.borderColorBuffer.view[3]).to.equal(1);
    expect(drawing.lineWidthBuffer.view[0]).to.equal(0.5);
    expect(drawing.lineWidthBuffer.view[1]).to.equal(-0.5);
    expect(drawing.setTransformMatrixCalls[0][5]).to.equal(0);
  });

  it('drawNode() does not fade a thin border when picking', function(){
    const drawing = createSimpleShapeDrawing({ zoom: 0.25, pixelRatio: 2 });
    drawing.renderTarget = RENDER_TARGET.PICKING;
    ElementDrawingWebGL.prototype.drawNode.call(drawing, createBorderedNode(1), 0, 'node-body');

    expect(drawing.borderColorBuffer.view[3]).to.equal(1);
    expect(drawing.lineWidthBuffer.view[0]).to.equal(0.5);
  });

  it('drawNode() uses effective opacity for simple-shape node body and border', function(){
    const colorBuffer = createBuffer(4);
    const borderColorBuffer = createBuffer(4);
    const lineWidthBuffer = createBuffer(2);
    const vertTypeBuffer = createBuffer(1);
    const indexBuffer = createBuffer(4);
    const cornerRadiusBuffer = createBuffer(4);
    const transformMatrix = new Float32Array(9);
    const transformBuffer = {
      getMatrixView() {
        return transformMatrix;
      }
    };

    const drawing = {
      simpleShapeOptions: new Map([[
        'node-body',
        {
          shapeProps: {
            shape: 'shape',
            color: 'background-color',
            opacity: 'background-opacity',
            radius: 'corner-radius',
            border: true
          },
          getBoundingBox: () => ({ x1: 0, y1: 0, w: 10, h: 10 })
        }
      ]]),
      r: { pixelRatio: 1, cy: { zoom: () => 1 } },
      _isVisible: () => true,
      _getVertTypeForShape: () => 4,
      _getDrawnBorder: ElementDrawingWebGL.prototype._getDrawnBorder,
      colorBuffer,
      borderColorBuffer,
      lineWidthBuffer,
      vertTypeBuffer,
      indexBuffer,
      cornerRadiusBuffer,
      transformBuffer,
      renderTarget: RENDER_TARGET.SCREEN,
      instanceCount: 0,
      simpleCount: 0,
      maxInstances: 10,
      endBatch(){},
      setTransformMatrix(){}
    };

    const styles = {
      shape: { value: 'rectangle' },
      'background-color': { value: [255, 0, 0] },
      'background-opacity': { value: 0.5 },
      'corner-radius': { value: 'auto', pfValue: 0 },
      'border-width': { value: 4 },
      'border-color': { value: [0, 0, 255] },
      'border-opacity': { value: 0.25 },
      'border-position': { value: 'center' }
    };

    const node = {
      visible: () => true,
      effectiveOpacity: () => 0.4,
      pstyle: (name) => styles[name]
    };

    ElementDrawingWebGL.prototype.drawNode.call(drawing, node, 7, 'node-body');

    expect(colorBuffer.view[3]).to.be.closeTo(0.2, 0.000001);
    expect(borderColorBuffer.view[3]).to.be.closeTo(0.1, 0.000001);
    expect(lineWidthBuffer.view[0]).to.equal(2);
    expect(lineWidthBuffer.view[1]).to.equal(-2);
    expect(drawing.simpleCount).to.equal(1);
    expect(drawing.instanceCount).to.equal(1);
  });

  it('drawTexture() carries the element\'s effective opacity in the colour alpha for a node body', function(){
    const drawing = createTextureDrawing(RENDER_TARGET.SCREEN);
    ElementDrawingWebGL.prototype.drawTexture.call(drawing, createTexturedEle(0.4, 0.5), 3, 'node-body');
    expect(drawing.instanceCount).to.equal(1);
    expect(drawing.colorBuffer.view[3]).to.be.closeTo(0.4, 0.000001);
  });

  it('drawTexture() multiplies text-opacity in for a label', function(){
    const drawing = createTextureDrawing(RENDER_TARGET.SCREEN);
    ElementDrawingWebGL.prototype.drawTexture.call(drawing, createTexturedEle(0.4, 0.5), 3, 'node-label');
    expect(drawing.colorBuffer.view[3]).to.be.closeTo(0.2, 0.000001);
  });

  it('drawTexture() passes opacity 1 when picking', function(){
    const drawing = createTextureDrawing(RENDER_TARGET.PICKING);
    ElementDrawingWebGL.prototype.drawTexture.call(drawing, createTexturedEle(0.4, 0.5), 3, 'node-body');
    expect(drawing.colorBuffer.view[3]).to.equal(1);
  });

});
