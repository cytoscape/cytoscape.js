import Map from './map.mjs';

const defaultCmp = (a, b) => {
  if (a < b) { return -1; }
  if (a > b) { return 1; }
  return 0;
};

/**
 * Indexed binary min-heap supporting O(1) membership checks (`has`/`contains`)
 * and O(log n) priority updates (`updateItem`).
 *
 * Assumes each item currently stored in the heap is unique by Map key equality
 * (SameValueZero). Duplicate active entries overwrite the tracked index.
 */
class Heap {
  constructor(cmp){
    this.cmp = cmp != null ? cmp : defaultCmp;
    this.nodes = [];
    this._indices = new Map();
  }

  _siftDown(startPos, pos){
    const nodes = this.nodes;
    const indices = this._indices;
    const cmp = this.cmp;
    const newItem = nodes[pos];

    while( pos > startPos ){
      const parentPos = (pos - 1) >> 1;
      const parent = nodes[parentPos];

      if( cmp(newItem, parent) < 0 ){
        nodes[pos] = parent;
        indices.set(parent, pos);
        pos = parentPos;
        continue;
      }

      break;
    }

    nodes[pos] = newItem;
    indices.set(newItem, pos);

    return pos;
  }

  _siftUp(pos){
    const nodes = this.nodes;
    const indices = this._indices;
    const cmp = this.cmp;
    const endPos = nodes.length;
    const newItem = nodes[pos];
    let childPos = 2 * pos + 1;

    while( childPos < endPos ){
      const rightPos = childPos + 1;

      if( rightPos < endPos && !(cmp(nodes[childPos], nodes[rightPos]) < 0) ){
        childPos = rightPos;
      }

      const child = nodes[childPos];

      if( !(cmp(child, newItem) < 0) ){
        break;
      }

      nodes[pos] = child;
      indices.set(child, pos);
      pos = childPos;
      childPos = 2 * pos + 1;
    }

    nodes[pos] = newItem;
    indices.set(newItem, pos);
  }

  push(x){
    const pos = this.nodes.length;
    this.nodes.push(x);
    this._indices.set(x, pos);
    this._siftDown(0, pos);
  }

  pop(){
    const nodes = this.nodes;

    if( nodes.length === 0 ){
      return undefined;
    }

    const lastElt = nodes.pop();

    if( nodes.length > 0 ){
      const returnItem = nodes[0];
      this._indices.delete(returnItem);
      nodes[0] = lastElt;
      this._indices.set(lastElt, 0);
      this._siftUp(0);
      return returnItem;
    }

    this._indices.delete(lastElt);
    return lastElt;
  }

  peek(){
    return this.nodes[0];
  }

  contains(x){
    return this._indices.has(x);
  }

  replace(x){
    const nodes = this.nodes;
    const returnItem = nodes[0];

    if( nodes.length > 0 ){
      this._indices.delete(returnItem);
      nodes[0] = x;
      this._indices.set(x, 0);
      this._siftUp(0);
    } else {
      nodes[0] = x;
      this._indices.set(x, 0);
    }

    return returnItem;
  }

  pushpop(x){
    const nodes = this.nodes;

    if( nodes.length > 0 && this.cmp(nodes[0], x) < 0 ){
      const returnItem = nodes[0];
      this._indices.delete(returnItem);
      nodes[0] = x;
      this._indices.set(x, 0);
      this._siftUp(0);
      return returnItem;
    }

    return x;
  }

  heapify(){
    const nodes = this.nodes;
    const indices = this._indices;

    indices.clear();
    for( let i = 0; i < nodes.length; i++ ){
      indices.set(nodes[i], i);
    }

    for( let i = Math.floor(nodes.length / 2) - 1; i >= 0; i-- ){
      this._siftUp(i);
    }
  }

  updateItem(x){
    const pos = this._indices.get(x);

    if( pos === undefined ){
      return;
    }

    if( this._siftDown(0, pos) === pos ){
      this._siftUp(pos);
    }
  }

  clear(){
    this.nodes = [];
    this._indices.clear();
  }

  empty(){
    return this.nodes.length === 0;
  }

  size(){
    return this.nodes.length;
  }

  clone(){
    const heap = new Heap(this.cmp);
    heap.nodes = this.nodes.slice(0);
    for( let i = 0; i < heap.nodes.length; i++ ){
      heap._indices.set(heap.nodes[i], i);
    }
    return heap;
  }

  toArray(){
    return this.nodes.slice(0);
  }
}

Heap.prototype.insert = Heap.prototype.push;
Heap.prototype.top = Heap.prototype.peek;
Heap.prototype.front = Heap.prototype.peek;
Heap.prototype.has = Heap.prototype.contains;
Heap.prototype.copy = Heap.prototype.clone;

export default Heap;
