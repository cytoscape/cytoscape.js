import { expect } from 'chai';
import Heap from '../../src/heap.mjs';

describe('Heap (indexed)', function(){
  it('pops items in ascending order with default comparator', function(){
    const h = new Heap();
    const input = [5, 1, 9, 3, 7, 2, 8, 4, 6, 0];

    for( const x of input ){
      h.push(x);
    }

    expect(h.size()).to.equal(10);
    expect(h.peek()).to.equal(0);
    expect(h.top()).to.equal(0);
    expect(h.front()).to.equal(0);

    const out = [];
    while( !h.empty() ){
      out.push(h.pop());
    }

    expect(out).to.deep.equal([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(h.pop()).to.equal(undefined);
  });

  it('tracks membership with has()/contains() in O(1)', function(){
    const h = new Heap();
    const a = { id: 'a' };
    const b = { id: 'b' };

    expect(h.has(a)).to.equal(false);
    expect(h.contains(a)).to.equal(false);

    h.insert(a);
    h.push(b);

    expect(h.has(a)).to.equal(true);
    expect(h.contains(b)).to.equal(true);

    h.pop();
    expect(h.size()).to.equal(1);
    expect(h.has(a) !== h.has(b)).to.equal(true);

    h.clear();
    expect(h.empty()).to.equal(true);
    expect(h.has(a)).to.equal(false);
    expect(h.has(b)).to.equal(false);
  });

  it('re-orders items on updateItem() for both decrease and increase', function(){
    const items = [];
    const h = new Heap((a, b) => a.p - b.p);

    for( let i = 0; i < 100; i++ ){
      const item = { id: i, p: i * 10 };
      items.push(item);
      h.push(item);
    }

    // Decrease priority of an element near the bottom to become minimum
    items[99].p = -5;
    h.updateItem(items[99]);
    expect(h.peek()).to.equal(items[99]);

    // Increase priority of the minimum element to become maximum
    items[99].p = 10000;
    h.updateItem(items[99]);
    expect(h.peek()).to.equal(items[0]);

    // Absent item is a no-op
    h.updateItem({ id: -1, p: -999 });
    expect(h.size()).to.equal(100);
    expect(h.peek()).to.equal(items[0]);

    // Deterministic scramble of all priorities
    for( let i = 0; i < items.length; i++ ){
      items[i].p = (i * 37) % 100;
      h.updateItem(items[i]);
    }

    const popped = [];
    while( !h.empty() ){
      const item = h.pop();
      expect(h.has(item)).to.equal(false);
      popped.push(item.p);
    }

    const expected = items.map(it => it.p).sort((a, b) => a - b);
    expect(popped).to.deep.equal(expected);
  });

  it('supports updateItem() and contains() without Array.prototype.indexOf', function(){
    const h = new Heap((a, b) => a.p - b.p);
    const items = Array.from({ length: 200 }, (_, i) => ({ id: i, p: 200 - i }));

    for( const item of items ){
      h.push(item);
    }

    const origIndexOf = h.nodes.indexOf;
    let indexOfCalls = 0;
    h.nodes.indexOf = function(){
      indexOfCalls++;
      return origIndexOf.apply(this, arguments);
    };

    expect(h.contains(items[0])).to.equal(true);
    items[0].p = -10;
    h.updateItem(items[0]);
    expect(h.peek()).to.equal(items[0]);
    expect(indexOfCalls).to.equal(0);
  });

  it('supports replace(), pushpop(), heapify(), clone(), and toArray()', function(){
    const h = new Heap();
    h.push(10);
    h.push(4);
    h.push(7);

    expect(h.replace(20)).to.equal(4);
    expect(h.peek()).to.equal(7);
    expect(h.has(4)).to.equal(false);
    expect(h.has(20)).to.equal(true);

    expect(h.pushpop(1)).to.equal(1);
    expect(h.peek()).to.equal(7);
    expect(h.pushpop(15)).to.equal(7);
    expect(h.peek()).to.equal(10);
    expect(h.has(7)).to.equal(false);
    expect(h.has(15)).to.equal(true);

    const copy = h.clone();
    expect(copy.toArray()).to.deep.equal(h.toArray());
    expect(copy.pop()).to.equal(10);
    expect(h.size()).to.equal(3);
    expect(h.has(10)).to.equal(true);

    h.nodes = [9, 3, 6, 1];
    h.heapify();
    expect(h.has(1)).to.equal(true);
    expect(h.pop()).to.equal(1);
    expect(h.pop()).to.equal(3);
    expect(h.pop()).to.equal(6);
    expect(h.pop()).to.equal(9);
  });

  it('handles prototype-property string keys safely', function(){
    const scores = Object.create(null);
    scores['__proto__'] = 3;
    scores['constructor'] = 1;
    scores['toString'] = 2;

    const h = new Heap((a, b) => scores[a] - scores[b]);
    h.push('__proto__');
    h.push('constructor');
    h.push('toString');

    expect(h.has('__proto__')).to.equal(true);
    expect(h.has('constructor')).to.equal(true);
    expect(h.has('toString')).to.equal(true);

    scores['__proto__'] = 0;
    h.updateItem('__proto__');

    expect(h.pop()).to.equal('__proto__');
    expect(h.pop()).to.equal('constructor');
    expect(h.pop()).to.equal('toString');
  });
});
