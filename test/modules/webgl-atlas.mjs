import { describe } from 'mocha';
import { expect } from 'chai';
import { Atlas, AtlasCollection, AtlasManager } from '../../src/extensions/renderer/canvas/webgl/atlas.mjs';


function createTextureCanvas(r, width, height) {
  const canvas = {};
  canvas.context = {
    drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
      if(sw !== dw || sh !== dh) {
        throw new Error("assuming width and height should be the same when drawing");
      }
    },
    save() { },
    translate(xOffset, yOffset) { },
    scale(xScale, yScale) { },
    restore() { },
  };
  canvas.clear = () => {};

  return canvas;
}

function createAtlas(webglTexSize = 100, webglTexRows = 10) {
  return new Atlas(
    null,
    webglTexSize, 
    webglTexRows, 
    createTextureCanvas
  );
}

function createAtlasCollection(webglTexSize = 100, webglTexRows = 10) {
  return new AtlasCollection(
    null, 
    webglTexSize, 
    webglTexRows, 
    createTextureCanvas
  );
}

function createAtlasManager(webglTexSize = 100, webglTexPerBatch = 16) {
  return new AtlasManager(
    null, 
    {
      webglTexSize,
      webglTexPerBatch,
      createTextureCanvas
    }
  );
}


// A canvas whose pixels remember what was drawn where, so a copy can be checked for content.
// Only what Atlas and AtlasCollection call: save/restore/translate/scale, fillRect and
// drawImage with the nine-argument form (and scale 1, which is what a row-high texture gets).
function createPixelCanvas(r, width, height) {
  const canvas = { width, height, pixels: new Map() };
  const at = (x, y) => `${x},${y}`;
  const stack = [];
  let tx = 0, ty = 0;

  canvas.clear = () => canvas.pixels.clear();
  canvas.context = {
    fillStyle: null,
    save() { stack.push([ tx, ty ]); },
    restore() { [ tx, ty ] = stack.pop(); },
    translate(x, y) { tx += x; ty += y; },
    scale(sx, sy) {
      if(sx !== 1 || sy !== 1) {
        throw new Error('this canvas only models scale 1');
      }
    },
    fillRect(x, y, w, h) {
      for(let i = 0; i < w; i++) {
        for(let j = 0; j < h; j++) {
          canvas.pixels.set(at(tx + x + i, ty + y + j), this.fillStyle);
        }
      }
    },
    drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
      if(sw !== dw || sh !== dh) {
        throw new Error('assuming width and height should be the same when drawing');
      }
      for(let i = 0; i < sw; i++) {
        for(let j = 0; j < sh; j++) {
          const p = image.pixels.get(at(sx + i, sy + j));
          if(p !== undefined) {
            canvas.pixels.set(at(tx + dx + i, ty + dy + j), p);
          }
        }
      }
    }
  };
  return canvas;
}


describe('webgl-atlas', function() {

  it('Atlas draws and wraps', function() {
    const atlas = createAtlas();
    expect(atlas.isEmpty()).to.be.true;

    const offsets1 = atlas.draw(1, { h:10, w:100 });
    expect(offsets1).to.eql([ { x: 0, y: 0, w: 100, h: 10 }, { x: 100, y: 0, w: 0, h: 10 } ]);
    
    const offsets2 = atlas.draw(2, { h:10, w:50 });
    expect(offsets2).to.eql([ { x: 0, y: 10, w: 50, h: 10 }, { x: 50, y: 10, w: 0, h: 10 } ]);

    const offsets3 = atlas.draw(3, { h:10, w:100 });
    expect(offsets3).to.eql([ { x: 50, y: 10, w: 50, h: 10 }, { x: 0, y: 20, w: 50, h: 10 } ]);

    expect(atlas.isEmpty()).to.be.false;
    expect([...atlas.getKeys()]).to.have.members([1, 2, 3]);
  });


  it('AtlasCollection draws and wraps', function() {
    const atlasCollection = createAtlasCollection();
    let atlas;

    atlas = atlasCollection.draw(1, { h:10, w:100 });
    expect(atlas.getOffsets(1)).to.eql([ { x: 0, y: 0, w: 100, h: 10 }, { x: 100, y: 0, w: 0, h: 10 } ]);
    
    atlas = atlasCollection.draw(2, { h:10, w:50 });
    expect(atlas.getOffsets(2)).to.eql([ { x: 0, y: 10, w: 50, h: 10 }, { x: 50, y: 10, w: 0, h: 10 } ]);

    atlas = atlasCollection.draw(3, { h:10, w:100 });
    expect(atlas.getOffsets(3)).to.eql([ { x: 50, y: 10, w: 50, h: 10 }, { x: 0, y: 20, w: 50, h: 10 } ]);
  });


  it('AtlasCollection garbage collects (easy)', function() {
    const ac = createAtlasCollection();
    ac.draw(1, { h:10, w:100 });
    ac.draw(2, { h:10, w:50  });
    ac.draw(3, { h:10, w:100 });
    expect(ac.getCounts().keyCount).to.equal(3);

    ac.markKeyForGC(2);
    ac.gc();

    expect(ac.getCounts().keyCount).to.equal(2);
    expect(ac.getAtlas(1).getOffsets(1)).to.eql([ { x: 0, y: 0, w: 100, h: 10 }, { x: 100, y: 0, w: 0, h: 10 } ]);
    expect(ac.getAtlas(2)).to.be.undefined;
    expect(ac.getAtlas(3).getOffsets(3)).to.eql([ { x: 0, y: 10, w: 100, h: 10 }, { x: 100, y: 10, w: 0, h: 10 } ]);
  });


  it('AtlasCollection garbage collects (hard)', function() {
    const ac = createAtlasCollection(100, 4); // height is 25
    ac.draw(1, { h:25, w:100 });
    ac.draw(2, { h:25, w:75  });
    ac.draw(3, { h:25, w:50  });
    ac.draw(4, { h:25, w:100 });
    ac.draw(5, { h:25, w:50  });
    ac.draw(6, { h:25, w:75  });
    ac.draw(7, { h:25, w:75  });

    expect(ac.getCounts().keyCount).to.equal(7);
    expect(ac.getCounts().atlasCount).to.equal(2);

    ac.markKeyForGC(2);
    ac.markKeyForGC(5); 
    ac.markKeyForGC(7); 
    ac.gc();

    expect(ac.getCounts().keyCount).to.equal(4);
    expect(ac.getCounts().atlasCount).to.equal(1);
    expect(ac.getAtlas(1).getOffsets(1)).to.eql([ { x: 0,  y: 0,  w: 100, h: 25 }, { x: 100, y: 0,  w: 0,  h: 25 } ]);
    expect(ac.getAtlas(3).getOffsets(3)).to.eql([ { x: 0,  y: 25, w: 50,  h: 25 }, { x: 50,  y: 25, w: 0,  h: 25 } ]);
    expect(ac.getAtlas(4).getOffsets(4)).to.eql([ { x: 50, y: 25, w: 50,  h: 25 }, { x: 0,   y: 50, w: 50, h: 25 } ]);
    expect(ac.getAtlas(6).getOffsets(6)).to.eql([ { x: 50, y: 50, w: 50,  h: 25 }, { x: 0,   y: 75, w: 25, h: 25 } ]);

    ac.draw(11, { h:25, w:100 });

    expect(ac.getCounts().keyCount).to.equal(5);
    expect(ac.getCounts().atlasCount).to.equal(2);
    expect(ac.getAtlas(11).getOffsets(11)).to.eql([ { x: 0, y: 0, w: 100,  h: 25 }, { x: 100, y: 0,  w: 0,  h: 25 } ]);
  });


  it('AtlasManager draws and garbage collects', function() {
    const am = createAtlasManager(100, 2);
    expect(am.getAtlasSize()).to.equal(100);

    // Configure the AtlasManager
    am.addAtlasCollection('node',  { texRows: 4  }); // texture height 25
    am.addAtlasCollection('label', { texRows: 10 }); // texture height 10

    let styleKeySuffix = 0;
    am.addRenderType('node-body', { 
      collection: 'node',
      getBoundingBox: () => ({ h:50, w:50 }),
      getKey: x => `node-body-${x}-${styleKeySuffix}`,
      getID: x => x,
      drawElement: () => null
    });
    am.addRenderType('node-underlay', { 
      collection: 'node',
      getBoundingBox: () => ({ h:50, w:50 }),
      getKey: x => `node-underlay-${x}-${styleKeySuffix}`,
      getID: x => x,
      drawElement: () => null
    });
    am.addRenderType('node-label', { 
      collection: 'label',
      getBoundingBox: () => ({ h:25, w:100 }),
      getKey: x => `node-label-${x}-${styleKeySuffix}`,
      getID: x => x,
      drawElement: () => null
    });
    am.addRenderType('bogus', { 
      collection: 'label',
      getKey: x => `bogus-${x}`,
      getID: x => x,
      drawElement: () => null
    });

    const getOrCreateAtlas = (id, type) => {
      const opts = am.getRenderTypeOpts(type);
      return am.getOrCreateAtlas(id, type, opts.getBoundingBox(id), opts.getKey(id));
    };

    expect(() => am.addRenderType('blah', { collection: 'blah' }))
      .to.throw(`invalid atlas collection name 'blah'`);

    expect(am.getAtlasCollection('node')).to.be.an.instanceof(AtlasCollection);
    expect(am.getAtlasCollection('label')).to.be.an.instanceof(AtlasCollection);
    expect(am.getAtlasCollection('blah')).to.be.an('undefined');

    // "Draw" some stuff (the drawElement functions above are no-ops)
    const atlasUnderlay = getOrCreateAtlas('n1', 'node-underlay');
    const atlasBody = getOrCreateAtlas('n1', 'node-body');
    const atlasLabel = getOrCreateAtlas('n1', 'node-label');

    expect(atlasUnderlay).to.be.an.instanceof(Atlas);
    expect(atlasBody).to.be.an.instanceof(Atlas);
    expect(atlasLabel).to.be.an.instanceof(Atlas);
   
    expect(atlasUnderlay).to.equal(atlasBody);
    expect(atlasLabel).to.not.equal(atlasUnderlay);
    expect(atlasLabel).to.not.equal(atlasBody);
    
    // Check things are correct
    const aiArr = am.getAtlasInfo('n1', 'node-body');
    expect(aiArr).to.be.an('array');
    expect(aiArr.length).to.equal(1);
    const ai = aiArr[0];
    expect(ai.atlas).to.not.be.undefined;
    expect(ai.bb).to.eql({ h:50, w:50 });
    expect(ai.tex1).to.eql({ x: 25, y: 0, w: 25, h: 25 });
    expect(ai.tex2).to.eql({ x: 50, y: 0, w: 0,  h: 25 });

    // draw some more stuff
    const atlasN2 = getOrCreateAtlas('n2', 'node-body');
    const atlasN3 = getOrCreateAtlas('n3', 'node-body');
    expect(atlasBody).to.equal(atlasN2);
    expect(atlasBody).to.equal(atlasN3);

    const ai2 = am.getAtlasInfo('n2', 'node-body')[0];
    expect(ai2.tex1).to.eql({ x: 50, y: 0, w: 25, h: 25 });
    expect(ai2.tex2).to.eql({ x: 75, y: 0, w: 0,  h: 25 });

    expect([...atlasLabel.getKeys()])
      .to.have.members(['node-label-n1-0']);
    expect([...atlasBody.getKeys()])
      .to.have.members(['node-underlay-n1-0', 'node-body-n1-0', 'node-body-n2-0', 'node-body-n3-0']);

    // invalidate some elements
    styleKeySuffix = 1; // change the style key, models the case where elements style changes

    const needGC = am.invalidate(['n1']);
    expect(needGC).to.be.true;

    // garbage collect
    am.gc();

    // Draw the elements again
    const atlasUnderlay2 = getOrCreateAtlas('n1', 'node-underlay');
    const atlasBody2 = getOrCreateAtlas('n1', 'node-body');
    const atlasLabel2 = getOrCreateAtlas('n1', 'node-label');
    expect(atlasUnderlay2).to.equal(atlasBody2);

    expect([...atlasLabel2.getKeys()])
      .to.have.members(['node-label-n1-1']);
    expect([...atlasBody2.getKeys()])
      .to.have.members(['node-underlay-n1-1', 'node-body-n1-1', 'node-body-n2-0', 'node-body-n3-0']);
  });

  it('AtlasManager supports array keys', function() {
    const am = createAtlasManager(100, 2);
    expect(am.getAtlasSize()).to.equal(100);

    // Configure the AtlasManager
    am.addAtlasCollection('label', { texRows: 10 }); // texture height 10

    // so we can change the keys
    const keyMap = new Map([
      ['a', 'a-0'], ['b', 'b-1'], ['c', 'c-2'],
      ['d', 'd-0'], ['e', 'e-1'], ['f', 'f-2']
    ]);

    am.addRenderType('label', { 
      collection: 'label',
      getID: line => line,
      drawElement: () => null,
      // Split labels with newlines so that each line has its own key/texture
      getKey: label => label.split('\n').map((line) => keyMap.get(line)), 

      getBoundingBox: (label, key) => {
        const lines = label.split('\n');
        const i = Number(key.substring(key.indexOf('-')+1));
        const bb = { x1: 0, y1: 0, w: 30, h: 30 }
        const h = bb.h / lines.length;
        const yOffset = h * i;
        const y1 = bb.y1 + yOffset;
        return { x1: bb.x1, w: bb.w, y1, h };
      },
    });

    // test the setup
    const opts = am.getRenderTypeOpts('label');
    expect(opts.getKey('a\nb\nc')).to.eql(['a-0','b-1','c-2']);
    expect(opts.getBoundingBox('a\nb\nc', 'b-1')).to.eql({ x1: 0, w: 30, y1: 10, h: 10 });
    expect(opts.getBoundingBox('blah', 'blah-0')).to.eql({ x1: 0, w: 30, y1: 0, h: 30 });

    const expectSameAtlases = (atlasInfoArray, expectedLength) => {
      expect(atlasInfoArray).to.be.an('array');
      expect(atlasInfoArray.length).to.equal(expectedLength);
      if(atlasInfoArray.length > 0) {
        const ai0 = atlasInfoArray[0];
        for(const ai of atlasInfoArray) {
          expect(ai.atlas).to.not.be.undefined;
          expect(ai.atlas).to.equal(ai0.atlas);
        }
      }
    };

    // add 'a\nb\nc'
    {
      const infoArray = am.getAtlasInfo('a\nb\nc', 'label');
      expectSameAtlases(infoArray, 3);
      const ai0 = infoArray[0];
      expect(ai0.bb).to.eql({ x1: 0, y1: 0, h:10, w:30 });
      expect(ai0.tex1).to.eql({ x: 0, y: 0, w: 30, h: 10 });
      expect(ai0.tex2).to.eql({ x: 30, y: 0, w: 0, h: 10 });
      const ai1 = infoArray[1];
      expect(ai1.bb).to.eql({ x1: 0, y1: 10, h:10, w:30 });
      expect(ai1.tex1).to.eql({ x: 30, y: 0, w: 30, h: 10 });
      expect(ai1.tex2).to.eql({ x: 60, y: 0, w: 0, h: 10 });
      const ai2 = infoArray[2];
      expect(ai2.bb).to.eql({ x1: 0, y1: 20, h:10, w:30 });
      expect(ai2.tex1).to.eql({ x: 60, y: 0, w: 30, h: 10 });
      expect(ai2.tex2).to.eql({ x: 90, y: 0, w: 0, h: 10 });
    }

    // add 'd\ne\nf', d should wrap to the next row
    {
      const infoArray = am.getAtlasInfo('d\ne\nf', 'label');
      expectSameAtlases(infoArray, 3);
      const ai0 = infoArray[0];
      expect(ai0.bb).to.eql({ x1: 0, y1: 0, h:10, w:30 });
      expect(ai0.tex1).to.eql({ x: 90, y: 0, w: 10, h: 10 });
      expect(ai0.tex2).to.eql({ x: 0,  y: 10, w: 20, h: 10 }); // wraps to next line
      const ai1 = infoArray[1];
      expect(ai1.bb).to.eql({ x1: 0, y1: 10, h:10, w:30 });
      expect(ai1.tex1).to.eql({ x: 20, y: 10, w: 30, h: 10 });
      expect(ai1.tex2).to.eql({ x: 50, y: 10, w: 0, h: 10 });
      const ai2 = infoArray[2];
      expect(ai2.bb).to.eql({ x1: 0, y1: 20, h:10, w:30 });
      expect(ai2.tex1).to.eql({ x: 50, y: 10, w: 30, h: 10 });
      expect(ai2.tex2).to.eql({ x: 80, y: 10, w: 0, h: 10 });
    }

    // invalidate 'a\nb\nc' and run garbage collection
    keyMap.set('a', 'changed_a-0');
    keyMap.set('b', 'changed_b-1');
    keyMap.set('c', 'changed_c-2');
    const needGC = am.invalidate(['a\nb\nc']);
    expect(needGC).to.be.true;
    am.gc();

    // 'de\ne\nf' should be moved to the front
    {
      const infoArray = am.getAtlasInfo('d\ne\nf', 'label');
      expectSameAtlases(infoArray, 3);
      const ai0 = infoArray[0];
      expect(ai0.bb).to.eql({ x1: 0, y1: 0, h:10, w:30 });
      expect(ai0.tex1).to.eql({ x: 0, y: 0, w: 30, h: 10 });
      expect(ai0.tex2).to.eql({ x: 30, y: 0, w: 0, h: 10 });
      const ai1 = infoArray[1];
      expect(ai1.bb).to.eql({ x1: 0, y1: 10, h:10, w:30 });
      expect(ai1.tex1).to.eql({ x: 30, y: 0, w: 30, h: 10 });
      expect(ai1.tex2).to.eql({ x: 60, y: 0, w: 0, h: 10 });
      const ai2 = infoArray[2];
      expect(ai2.bb).to.eql({ x1: 0, y1: 20, h:10, w:30 });
      expect(ai2.tex1).to.eql({ x: 60, y: 0, w: 30, h: 10 });
      expect(ai2.tex2).to. eql({ x: 90, y: 0, w: 0, h: 10 });
    }
  });

  describe('texture levels', function() {
    // the default webglTexSize, webglTexRowsNodes and webglTexRows
    const createManager = () => {
      const am = createAtlasManager(2048, 16);
      am.addAtlasCollection('node',  { texRows: 18 }); // row height 113
      am.addAtlasCollection('label', { texRows: 36 }); // row height 56
      am.addRenderType('node-body', {
        collection: 'node',
        getBoundingBox: () => ({ x1: -41, y1: -41, w: 82, h: 82 }),
        getKey: x => `body-${x}`,
        getID: x => x,
        drawElement: () => null
      });
      am.addRenderType('label', {
        collection: 'label',
        getBoundingBox: () => ({ x1: -40, y1: 45, w: 80, h: 16 }),
        getKey: x => `label-${x}`,
        getID: x => x,
        drawElement: () => null
      });
      return am;
    };
    const extent = { x1: -100, y1: -100, x2: 100, y2: 100 };

    it('draws a node body at zoom 2.5, pixelRatio 2 with one texel per device pixel', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 2.5 * 2, extent });

      const [ ai ] = am.getAtlasInfo('n1', 'node-body');
      expect(ai.level).to.equal(2);
      expect(ai.atlas.texHeight).to.be.at.least(82 * 5);
      expect(ai.tex1.h).to.be.at.least(82 * 5);
    });

    it('draws a label at zoom 2.5, pixelRatio 2 with one texel per device pixel', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 2.5 * 2, extent });

      const [ ai ] = am.getAtlasInfo('n1', 'label');
      expect(ai.level).to.equal(1);
      expect(ai.tex1.h).to.be.at.least(16 * 5);
    });

    it('keeps the bare style key and row height at zoom 1, pixelRatio 1', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 1, extent });

      const [ ai ] = am.getAtlasInfo('n1', 'node-body');
      expect(ai.level).to.equal(0);
      expect(ai.atlas).to.equal(am.getAtlasCollection('node').getAtlas('body-n1'));
      expect(ai.tex1.h).to.be.closeTo(113, 1e-6);
    });

    it('uses level 0 for elements outside the viewport', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 5, extent: { x1: 500, y1: 500, x2: 600, y2: 600 } });

      expect(am.getAtlasInfo('n1', 'node-body')[0].level).to.equal(0);
    });

    it('uses the highest resident level while the viewport changes', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 5, extent });
      expect(am.getAtlasInfo('n1', 'node-body')[0].level).to.equal(2);

      am.setViewport({ effectiveZoom: 10, extent, settled: false });
      expect(am.getAtlasInfo('n1', 'node-body')[0].level).to.equal(2); // level 3 is not drawn yet
      expect(am.getAtlasInfo('n2', 'node-body')[0].level).to.equal(0); // nothing resident above 0

      am.setViewport({ effectiveZoom: 10, extent });
      expect(am.getAtlasInfo('n1', 'node-body')[0].level).to.equal(3);
    });

    it('collects level textures that were not used since the viewport last settled', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 5, extent });
      am.getAtlasInfo('n1', 'node-body');
      am.getAtlasInfo('n2', 'node-body');
      am.gcLevels();

      am.getAtlasInfo('n1', 'node-body');
      am.gcLevels();

      const level2 = am.getAtlasCollection('node@2');
      expect(level2.hasAtlas('body-n1@2')).to.be.true;
      expect(level2.hasAtlas('body-n2@2')).to.be.false;
    });

    it('redraws every level when a background image loads', function() {
      const am = createManager();
      am.setViewport({ effectiveZoom: 5, extent });
      am.getAtlasInfo('n1', 'node-body');

      am.setViewport({ effectiveZoom: 1, extent });
      am.getAtlasInfo('n1', 'node-body');

      am.invalidate([ 'n1' ], { forceRedraw: true });
      expect(am.getAtlasCollection('node').hasAtlas('body-n1')).to.be.false;
      expect(am.getAtlasCollection('node@2').hasAtlas('body-n1@2')).to.be.false;
    });
  });

  it('AtlasCollection garbage collection keeps the content of a wrapped texture that wraps again', function() {
    // the manager hands every Atlas of a collection the same 'scratch' canvas
    const sharedScratch = AtlasManager.prototype._cacheScratchCanvas(createPixelCanvas);
    const ac = new AtlasCollection(null, 100, 4, sharedScratch); // row height 25
    const fillWith = key => (context, bb) => {
      context.fillStyle = key;
      context.fillRect(0, 0, bb.w, bb.h);
    };
    const draw = (key, w) => ac.draw(key, { h: 25, w }, fillWith(key));

    draw(1, 100);
    draw(2, 75);
    draw(3, 50);
    draw(4, 100); // wraps: row 2 from x 25, then row 3 to x 25
    draw(5, 50);
    draw(6, 75);
    draw(7, 75);
    expect(ac.getAtlas(4).getOffsets(4)).to.eql([ { x: 25, y: 50, w: 75, h: 25 }, { x: 0, y: 75, w: 25, h: 25 } ]);

    ac.markKeyForGC(2);
    ac.markKeyForGC(5);
    ac.markKeyForGC(7);
    ac.gc();

    const atlas = ac.getAtlas(4);
    const [ s1, s2 ] = atlas.getOffsets(4); // wraps again in the new atlas
    expect([ s1, s2 ]).to.eql([ { x: 50, y: 25, w: 50, h: 25 }, { x: 0, y: 50, w: 50, h: 25 } ]);

    const px = atlas.canvas.pixels;
    expect(px.get(`${s1.x},${s1.y}`)).to.equal(4);
    expect(px.get(`${s1.x + s1.w - 1},${s1.y + s1.h - 1}`)).to.equal(4);
    expect(px.get(`${s2.x},${s2.y}`)).to.equal(4);
    expect(px.get(`${s2.x + s2.w - 1},${s2.y + s2.h - 1}`)).to.equal(4);

    const [ t1 ] = atlas.getOffsets(3); // wrapped before, not after: copied through the scratch canvas too
    expect(px.get(`${t1.x},${t1.y}`)).to.equal(3);
    expect(px.get(`${t1.x + t1.w - 1},${t1.y + t1.h - 1}`)).to.equal(3);
  });

});