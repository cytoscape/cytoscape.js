import * as util from './webgl-util.mjs';
import * as cyutil from '../../../../util/index.mjs';

// A "texture atlas" is a big canvas, and sections of it are used as textures for nodes/labels.

/**
 * A single square texture atlas (also known as a "sprite sheet").
 */
export class Atlas {

  constructor(r, texSize, texRows, createTextureCanvas) {
    this.debugID = Math.floor(Math.random() * 10000);
    this.r = r;

    this.texSize = texSize;
    this.texRows = texRows;
    this.texHeight = Math.floor(texSize / texRows);

    this.enableWrapping = true; // hardcoded for now, can be made an option

    this.locked = false; // once an atlas is locked it can no longer be drawn to
    this.texture = null; // WebGLTexture object
    this.needsBuffer = true;
    
    // a "location" is an pointer into the atlas with a 'row' and 'x' fields
    this.freePointer = { x: 0, row: 0 };

    // map from the style key to the row/x where the texture starts
    // if the texture wraps then there's a second location
    this.keyToLocation = new Map(); // styleKey -> [ location, location ]

    this.canvas  = createTextureCanvas(r, texSize, texSize);
    this.scratch = createTextureCanvas(r, texSize, this.texHeight, 'scratch');
  }

  lock() {
    this.locked = true;
  }

  getKeys() {
    return new Set(this.keyToLocation.keys());
  }

  getScale({ w, h }) {
    const { texHeight, texSize: maxTexWidth } = this;
    // try to fit to the height of a row (AtlasManager picks a taller row level when zoomed in)
    let scale = texHeight / h;
    let texW = w * scale;
    let texH = h * scale;
    // if the scaled width is too wide then scale to fit max width instead
    if(texW > maxTexWidth) {
      scale = maxTexWidth / w;
      texW = w * scale;
      texH = h * scale;
    }
    return { scale, texW, texH };
  }


  draw(key, bb, doDrawing) {
    if(this.locked)
      throw new Error('can\'t draw, atlas is locked');

    const { texSize, texRows, texHeight } = this;
    const { scale, texW, texH } = this.getScale(bb);

    const drawAt = (location, canvas) => {
      if(doDrawing && canvas) {
        const { context } = canvas;
        const { x, row } = location;
        const xOffset = x;
        const yOffset = texHeight * row;

        context.save();
        context.translate(xOffset, yOffset);
        context.scale(scale, scale);
        doDrawing(context, bb);
        context.restore();
      }
    };

    const locations = [ null, null ];

    const drawNormal = () => {
      // don't need to wrap, draw directly on the canvas
      drawAt(this.freePointer, this.canvas);
            
      locations[0] = {
        x: this.freePointer.x,
        y: this.freePointer.row * texHeight,
        w: texW,
        h: texH
      };
      locations[1] = {  // create a second location with a width of 0, for convenience
        x: this.freePointer.x + texW,
        y: this.freePointer.row * texHeight,
        w: 0,
        h: texH
      }; 

      // move the pointer to the end of the texture
      this.freePointer.x += texW;
      if(this.freePointer.x == texSize) {
        this.freePointer.x = 0;
        this.freePointer.row++;
      }
    };

    const drawWrapped = () => {
      const { scratch, canvas } = this;

      // Draw to the scratch canvas
      scratch.clear();
      drawAt({ x:0, row:0 }, scratch);

      const firstTexW = texSize - this.freePointer.x;
      const secondTexW = texW - firstTexW;
      const h = texHeight;

      { // copy first part of scratch to the first texture
        const dx = this.freePointer.x;
        const dy = this.freePointer.row * texHeight;
        const w = firstTexW;
        
        canvas.context.drawImage(scratch, 
          0,  0,  w, h, 
          dx, dy, w, h
        );
        
        locations[0] = { 
          x: dx, 
          y: dy, 
          w: w, 
          h: texH 
        };
      }
      { // copy second part of scratch to the second texture
        const sx = firstTexW;
        const dy = (this.freePointer.row + 1) * texHeight;
        const w = secondTexW;

        if(canvas) {
          canvas.context.drawImage(scratch, 
            sx, 0, w, h, 
            0, dy, w, h
          );
        }

        locations[1] = { 
          x: 0, 
          y: dy,
          w: w,  
          h: texH 
        };
      }

      this.freePointer.x = secondTexW;
      this.freePointer.row++;
    };

    const moveToStartOfNextRow = () => {
      this.freePointer.x = 0;
      this.freePointer.row++;
    };

    if(this.freePointer.x + texW <= texSize) { // There's enough space in the current row
      drawNormal();
    } else if(this.freePointer.row >= texRows-1) { // Need to move to the next row, but there are no more rows, atlas is full.
      return false;
    } else if(this.freePointer.x === texSize) { // happen to be right at end of current row
      moveToStartOfNextRow();
      drawNormal();
    } else if(this.enableWrapping) { // draw part of the texture to the end of the curent row, then wrap to the next row
      drawWrapped();
    } else { // move to the start of the next row, then draw normally
      moveToStartOfNextRow();
      drawNormal();
    }

    this.keyToLocation.set(key, locations);
    this.needsBuffer = true;
    return locations;
  }

  getOffsets(key) {
    return this.keyToLocation.get(key);
  }

  isEmpty() {
    return this.freePointer.x === 0 && this.freePointer.row === 0;
  }

  canFit(bb) {
    if(this.locked)
      return false;

    const { texSize, texRows } = this;
    const { texW } = this.getScale(bb);
    if(this.freePointer.x + texW > texSize) { // need to wrap
      return this.freePointer.row < texRows - 1; // return true if there's a row to wrap to
    }
    return true;
  }

  // called on every frame
  bufferIfNeeded(gl) {
    if(!this.texture) {
      this.texture = util.createTexture(gl, this.debugID);
    }
    if(this.needsBuffer) {
      this.texture.buffer(this.canvas);
      this.needsBuffer = false;

      if(this.locked) {
        this.canvas = null;
        this.scratch = null;
      }
    }
  }

  dispose() {
    if(this.texture) {
      this.texture.deleteTexture();
      this.texture = null;
    }
    this.canvas = null;
    this.scratch = null;
    this.locked = true;
  }

}

/**
 * A collection of texture atlases, all of the same "render type". 
 * ('node-body' is an example of a render type.)
 * An AtlasCollection can also be notified when a texture is no longer needed, 
 * and it can garbage collect the unused textures.
 */
export class AtlasCollection {

  constructor(r, texSize, texRows, createTextureCanvas) {
    this.r = r;

    this.texSize = texSize;
    this.texRows = texRows;
    this.createTextureCanvas = createTextureCanvas;

    this.atlases = [];
    this.styleKeyToAtlas = new Map();
    this.markedKeys = new Set(); // marked for garbage collection
  }

  getKeys() {
    return new Set(this.styleKeyToAtlas.keys());
  }

  _createAtlas() {
    const { r, texSize, texRows, createTextureCanvas } = this;
    return new Atlas(r, texSize, texRows, createTextureCanvas);
  }

  _getScratchCanvas() {
    if(!this.scratch) {
      const { r, texSize, texRows, createTextureCanvas } = this;
      const texHeight = Math.floor(texSize / texRows);
      // Not the shared 'scratch' canvas: every Atlas in this collection draws wrapped
      // textures through that one and clears it first (Atlas.draw -> drawWrapped), and
      // _copyTextureToNewAtlas reads the source parts from this canvas while the target
      // Atlas may be drawing a wrapped texture at the same time. Sharing left every
      // wrapped-to-wrapped copy blank during garbage collection.
      this.scratch = createTextureCanvas(r, texSize, texHeight);
    }
    return this.scratch;
  }

  draw(key, bb, doDrawing) {
    let atlas = this.styleKeyToAtlas.get(key);
    if(!atlas) {
      // check for space at the end of the last atlas
      atlas = this.atlases[this.atlases.length - 1];
      if(!atlas || !atlas.canFit(bb)) {
        if(atlas)
          atlas.lock();
        // create a new atlas
        atlas = this._createAtlas();
        this.atlases.push(atlas);
      }

      atlas.draw(key, bb, doDrawing);

      this.styleKeyToAtlas.set(key, atlas);
    }
    return atlas;
  }

  getAtlas(key) {
    return this.styleKeyToAtlas.get(key);
  }

  hasAtlas(key) {
    return this.styleKeyToAtlas.has(key);
  }

  markKeyForGC(key) {
    this.markedKeys.add(key);
  }

  gc() {
    const { markedKeys } = this;
    if(markedKeys.size === 0) {
      console.log('nothing to garbage collect');
      return;
    }

    const newAtlases = [];
    const newStyleKeyToAtlas = new Map();

    let newAtlas = null;

    for(const atlas of this.atlases) {
      const keys = atlas.getKeys();
      const keysToCollect = intersection(markedKeys, keys);

      if(keysToCollect.size === 0) {
        // this atlas can still be used
        newAtlases.push(atlas);
        keys.forEach(k => newStyleKeyToAtlas.set(k, atlas));
        continue;
      } 

      if(!newAtlas) {
        newAtlas = this._createAtlas();
        newAtlases.push(newAtlas);
      }

      for(const key of keys) {
        if(!keysToCollect.has(key)) {
          const [ s1, s2 ] = atlas.getOffsets(key);
          if(!newAtlas.canFit({ w: s1.w + s2.w, h: s1.h })) {
            newAtlas.lock();
            newAtlas = this._createAtlas();
            newAtlases.push(newAtlas);
          }
          if(atlas.canvas) {
            // if the texture can't be copied then it will have to be redrawn on the next frame
            this._copyTextureToNewAtlas(key, atlas, newAtlas);
            newStyleKeyToAtlas.set(key, newAtlas);
          }
        }
      }

      atlas.dispose();
    }

    this.atlases = newAtlases;
    this.styleKeyToAtlas = newStyleKeyToAtlas;
    this.markedKeys = new Set();
  }


  _copyTextureToNewAtlas(key, oldAtlas, newAtlas) {
    const [ s1, s2 ] = oldAtlas.getOffsets(key);

    if(s2.w === 0) { // the texture does not wrap, draw directly to new atlas
      newAtlas.draw(key, s1, context => {
        context.drawImage(oldAtlas.canvas, 
          s1.x, s1.y, s1.w, s1.h, 
          0,    0,    s1.w, s1.h
        );
      });
    } else {
      // the texture wraps, first draw both parts to a scratch canvas
      const scratch = this._getScratchCanvas();
      scratch.clear();
      scratch.context.drawImage(oldAtlas.canvas, 
        s1.x, s1.y, s1.w, s1.h,
        0,    0,    s1.w, s1.h
      );
      scratch.context.drawImage(oldAtlas.canvas, 
        s2.x, s2.y, s2.w, s2.h,
        s1.w, 0,    s2.w, s2.h
      );

      // now draw the scratch to the new atlas
      const w = s1.w + s2.w;
      const h = s1.h;
      newAtlas.draw(key, { w, h }, context => {
        context.drawImage(scratch, 
          0, 0, w, h,
          0, 0, w, h   // the destination context has already been translated to the correct position
        );
      });
    }
  }

  getCounts() {
    return { 
      keyCount: this.styleKeyToAtlas.size,
      atlasCount: new Set(this.styleKeyToAtlas.values()).size
    };
  }

}


/** Highest texture level; level L rows are 2^L times as tall as level 0 rows. */
export const MAX_TEXTURE_LEVEL = 3;

/**
 * Returns the texture level that gives a texture of model height h at least
 * one texel per device pixel at the given effective zoom (zoom × pixelRatio).
 * texHeight is the row height of level 0.
 */
export function getTextureLevel(h, effectiveZoom, texHeight) {
  if(!(h > 0) || !(effectiveZoom > 0) || !(texHeight > 0)) {
    return 0;
  }
  const level = Math.ceil(Math.log2(h * effectiveZoom / texHeight) - 1e-9);
  return Math.max(0, Math.min(MAX_TEXTURE_LEVEL, level));
}

function intersects(bb, extent) {
  if(!extent || bb.x1 === undefined || bb.y1 === undefined) {
    return true;
  }
  const x2 = bb.x1 + bb.w;
  const y2 = bb.y1 + bb.h;
  return bb.x1 <= extent.x2 && x2 >= extent.x1 && bb.y1 <= extent.y2 && y2 >= extent.y1;
}

function intersection(set1, set2) {
  // TODO why no Set.intersection in node 16???
  if(set1.intersection)
    return set1.intersection(set2);
  else
    return new Set([...set1].filter(x => set2.has(x)));
}


/**
 * Used to manage batches of Atlases for drawing nodes and labels.
 * Supports different types of AtlasCollections for different render types,
 * for example 'node-body' and 'node-label' would be different render types.
 * Render types are kept separate because they will likely need to be garbage collected
 * separately and its not entierly guaranteed that their style keys won't collide.
 */
export class AtlasManager {

  constructor(r, globalOptions) {
    this.r = r;

    this.globalOptions = globalOptions;
    this.atlasSize = globalOptions.webglTexSize;
    this.maxAtlasesPerBatch = globalOptions.webglTexPerBatch;

    this.renderTypes = new Map(); // renderType:string -> renderTypeOptions
    this.collections = new Map(); // collectionName:string -> AtlasCollection

    this.typeAndIdToKey = new Map(); // [renderType,id] => Array<style key>

    // Textures for elements in the viewport are drawn at a higher level when zoomed in.
    // Level 0 is the base collection; level L > 0 lives in the collection `${name}@${L}`.
    this.effectiveZoom = 0; // zoom × pixelRatio, 0 until setViewport() is called: level 0 only
    this.extent = null; // viewport in model coordinates, null means everything is visible
    this.viewportSettled = true; // false while panning or zooming
    this.usedLevelKeys = new Map(); // level collection name -> Set<key> used since the last gcLevels()
  }

  /**
   * Sets the viewport used to pick texture levels.
   * While the viewport is not settled, missing level textures are not drawn: the highest
   * level already resident is used instead.
   */
  setViewport({ effectiveZoom = 0, extent = null, settled = true } = {}) {
    this.effectiveZoom = effectiveZoom;
    this.extent = extent;
    this.viewportSettled = settled;
  }

  _levelCollectionName(collectionName, level) {
    return level === 0 ? collectionName : `${collectionName}@${level}`;
  }

  _levelKey(styleKey, level) {
    return level === 0 ? styleKey : `${styleKey}@${level}`;
  }

  _getLevelCollection(collectionName, level, create = false) {
    const name = this._levelCollectionName(collectionName, level);
    let atlasCollection = this.collections.get(name);
    if(!atlasCollection && create) {
      const base = this.collections.get(collectionName);
      const texRows = Math.max(1, Math.floor(base.texRows / Math.pow(2, level)));
      atlasCollection = this._createAtlasCollection(texRows);
      this.collections.set(name, atlasCollection);
    }
    return atlasCollection;
  }

  /** Marks the style keys for garbage collection at every texture level. */
  _markKeysForGC(collectionName, keys) {
    for(let level = 0; level <= MAX_TEXTURE_LEVEL; level++) {
      const atlasCollection = this._getLevelCollection(collectionName, level);
      if(atlasCollection) {
        keys.forEach(key => atlasCollection.markKeyForGC(this._levelKey(key, level)));
      }
    }
  }

  /**
   * Garbage collects level > 0 textures that were not used since the last call,
   * for example elements that left the viewport or now need a different level.
   */
  gcLevels() {
    for(const [ name, atlasCollection ] of this.collections) {
      if(name.indexOf('@') < 0) {
        continue;
      }
      const used = this.usedLevelKeys.get(name) || new Set();
      let marked = false;
      for(const key of atlasCollection.getKeys()) {
        if(!used.has(key)) {
          atlasCollection.markKeyForGC(key);
          marked = true;
        }
      }
      if(marked) {
        atlasCollection.gc();
      }
    }
    this.usedLevelKeys = new Map();
  }

  getAtlasSize() {
    return this.atlasSize;
  }

  addAtlasCollection(collectionName, atlasCollectionOptions) {
    const { texRows } = atlasCollectionOptions;
    this.collections.set(collectionName, this._createAtlasCollection(texRows));
  }

  _createAtlasCollection(texRows) {
    const { webglTexSize, createTextureCanvas } = this.globalOptions;
    const cachedCreateTextureCanvas = this._cacheScratchCanvas(createTextureCanvas);
    return new AtlasCollection(this.r, webglTexSize, texRows, cachedCreateTextureCanvas);
  }

  addRenderType(type, renderTypeOptions) {
    const { collection } = renderTypeOptions;
    if(!this.collections.has(collection))
      throw new Error(`invalid atlas collection name '${collection}'`);
    const atlasCollection = this.collections.get(collection);
    const opts = cyutil.extend({ type, atlasCollection }, renderTypeOptions);
    this.renderTypes.set(type, opts);
  }

  getRenderTypeOpts(type) {
    return this.renderTypes.get(type);
  }

  getAtlasCollection(name) {
    return this.collections.get(name);
  }

  _cacheScratchCanvas(createTextureCanvas) {
    // all scratch canvases for the same render type will have the same width and height (ie webglTexRows option)
    // but we'll keep track of the width and height just to be safe
    let prevW = -1;
    let prevH = -1;
    let scratchCanvas = null;

    return (r, w, h, scratch) => {
      if(scratch) {
        if(!scratchCanvas || w != prevW || h != prevH) {
          prevW = w;
          prevH = h;
          scratchCanvas = createTextureCanvas(r, w, h);
        }
        return scratchCanvas;
      } else {
        return createTextureCanvas(r, w, h);
      }
    };
  }

  _key(renderType, id) {
    return `${renderType}-${id}`; // TODO not very efficient
  }

  /** Marks textues associated with the element for garbage collection. */
  invalidate(eles, { forceRedraw=false, filterEle=()=>true, filterType=()=>true } = {}) {
    let needGC = false;
    let runGCNow = false;

    for(const ele of eles) {
      if(filterEle(ele)) {
        
        for(const opts of this.renderTypes.values()) {
          const renderType = opts.type;
          if(filterType(renderType)) {
            const key = opts.getKey(ele);
            const keyArray = Array.isArray(key) ? key : [key];

            // when a node's background image finishes loading, the style key doesn't change but still needs to be redrawn
            if(forceRedraw) {
              this._markKeysForGC(opts.collection, keyArray);
              runGCNow = true; // run GC to remove the old texture right now, that way we don't need to remember for the next gc
            } else {
              const id = opts.getID ? opts.getID(ele) : ele.id();
              const mapKey = this._key(renderType, id);
              const oldKeyArray = this.typeAndIdToKey.get(mapKey);

              if(oldKeyArray !== undefined && !util.arrayEqual(keyArray, oldKeyArray)) {
                // conservative approach, if any of the keys don't match then throw them all away
                needGC = true;
                this.typeAndIdToKey.delete(mapKey);
                this._markKeysForGC(opts.collection, oldKeyArray);
              }
            }
          }
        }
      }
    }

    if(runGCNow) {
      this.gc();
      needGC = false;
    }
    return needGC;
  }

  /** Garbage collect */
  gc() {
    for(const collection of this.collections.values()) {
      collection.gc();
    }
  }

  getOrCreateAtlas(ele, type, bb, styleKey, level = 0) {
    // styleKey is not an array here
    const opts = this.renderTypes.get(type);
    const atlasCollection = this._getLevelCollection(opts.collection, level, true);
    const key = this._levelKey(styleKey, level);

    // draws the texture only if needed
    let drawn = false;
    const atlas = atlasCollection.draw(key, bb, context => {
      if(opts.drawClipped) {
        context.save();
        context.beginPath();
        context.rect(0, 0, bb.w, bb.h);
        context.clip();
        opts.drawElement(context, ele, bb, true, false); // opacity 1: the shader applies the live opacity
        context.restore();
      } else {
        opts.drawElement(context, ele, bb, true, false); // opacity 1: the shader applies the live opacity
      }
      drawn = true;
    });

    if(drawn) {
      const id = opts.getID ? opts.getID(ele) : ele.id(); // for testing
      const mapKey = this._key(type, id);
      const keys = this.typeAndIdToKey.get(mapKey);
      if(!keys) {
        this.typeAndIdToKey.set(mapKey, [styleKey]);
      } else if(level === 0 || !keys.includes(styleKey)) { // the same style key at another level
        keys.push(styleKey);
      }
    }

    if(level > 0) {
      const name = this._levelCollectionName(opts.collection, level);
      if(!this.usedLevelKeys.has(name)) {
        this.usedLevelKeys.set(name, new Set());
      }
      this.usedLevelKeys.get(name).add(key);
    }
    return atlas;
  }

  /**
   * Returns the texture level to draw from for one texture of an element.
   * Elements outside the viewport use level 0. While the viewport is changing,
   * a level that is not resident yet is replaced by the highest resident level.
   */
  _getLevelForTexture(collectionName, bb, styleKey) {
    const base = this.collections.get(collectionName);
    const texHeight = Math.floor(base.texSize / base.texRows);
    let level = getTextureLevel(bb.h, this.effectiveZoom, texHeight);

    if(level === 0 || !intersects(bb, this.extent)) {
      return 0;
    }
    if(this.viewportSettled) {
      return level;
    }
    for(let l = MAX_TEXTURE_LEVEL; l > 0; l--) {
      const atlasCollection = this._getLevelCollection(collectionName, l);
      if(atlasCollection && atlasCollection.hasAtlas(this._levelKey(styleKey, l))) {
        return l;
      }
    }
    return 0;
  }

  getAtlasInfo(ele, type) {
    const opts = this.renderTypes.get(type);
    const key = opts.getKey(ele);
    const keyArray = Array.isArray(key) ? key : [key];

    return keyArray.map(styleKey => {
      const bb = opts.getBoundingBox(ele, styleKey); // pass the key back to the getBoundingBox method
      const level = this._getLevelForTexture(opts.collection, bb, styleKey);
      const atlas = this.getOrCreateAtlas(ele, type, bb, styleKey, level);
      const [ tex1, tex2 ] = atlas.getOffsets(this._levelKey(styleKey, level));
      return { atlas, tex:tex1, tex1, tex2, bb, level };
    });
  }

  getDebugInfo() {
    const debugInfo = [];
    for(let [ name, collection ] of this.collections) {
      const { keyCount, atlasCount } = collection.getCounts();
      debugInfo.push({ type: name, keyCount, atlasCount });
    }
    return debugInfo;
  }

}


export class AtlasBatchManager {

  constructor(globalOptions) {
    this.globalOptions = globalOptions;
    this.atlasSize = globalOptions.webglTexSize;
    this.maxAtlasesPerBatch = globalOptions.webglTexPerBatch;
    this.batchAtlases = [];
  }

  getMaxAtlasesPerBatch() {
    return this.maxAtlasesPerBatch;
  }

  getAtlasSize() {
    return this.atlasSize;
  }

  getIndexArray() {
    return Array.from({ length: this.maxAtlasesPerBatch }, (v,i) => i);
  }

  startBatch() {
    this.batchAtlases = [];
  }

  getAtlasCount() {
    return this.batchAtlases.length;
  }

  getAtlases() {
    return this.batchAtlases;
  }

  canAddToCurrentBatch(atlas) {
    if(this.batchAtlases.length === this.maxAtlasesPerBatch) { 
      return this.batchAtlases.includes(atlas);
    }
    return true; // not full
  }

  getAtlasIndexForBatch(atlas) {
    let atlasID = this.batchAtlases.indexOf(atlas);
    if(atlasID < 0) {
      if(this.batchAtlases.length === this.maxAtlasesPerBatch) {
        throw new Error('cannot add more atlases to batch');
      }
      this.batchAtlases.push(atlas);
      atlasID = this.batchAtlases.length - 1;
    }
    return atlasID;
  }

}