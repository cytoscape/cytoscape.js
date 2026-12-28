import * as is from '../../is.mjs';
import Heap from '../../heap.mjs';
import { defaults } from '../../util/index.mjs';

const dijkstraDefaults = defaults({
  root: null,
  weight: edge => 1,
  directed: false
});

let elesfn = ({

  dijkstra: function( options ){
    if( !is.plainObject(options) ){
      let args = arguments;

      options = { root: args[0], weight: args[1], directed: args[2] };
    }

    let { root, weight, directed } = dijkstraDefaults(options);

    let eles = this;
    let weightFn = weight;
    let source = is.string( root ) ? this.filter( root )[0] : root[0];
    let dist = Object.create(null);
    let prev = Object.create(null);
    let knownDist = Object.create(null);

    let { nodes, edges } = this.byGroup();
    edges.unmergeBy( ele => ele.isLoop() );

    let Q = new Heap( (a, b) => dist[ a._private.data.id ] - dist[ b._private.data.id ] );

    for( let i = 0; i < nodes.length; i++ ){
      let node = nodes[ i ];
      let nid = node._private.data.id;

      dist[ nid ] = Infinity;
      knownDist[ nid ] = Infinity;
    }

    if( source != null ){
      let sid = source._private.data.id;

      dist[ sid ] = 0;
      Q.push( source );
    }

    while( Q.size() > 0 ){
      let u = Q.pop();
      let uid = u._private.data.id;
      let smallestDist = dist[ uid ];

      knownDist[ uid ] = smallestDist;

      if( smallestDist === Infinity ){
        break;
      }

      let uEdges = u._private.edges;
      for( let i = 0; i < uEdges.length; i++ ){
        let edge = uEdges[ i ];
        let edgeData = edge._private.data;

        if( !edges.hasElementWithId( edgeData.id ) ){ continue; }

        let src = edge._private.source;
        let isOut = src === u;

        if( directed && !isOut ){ continue; }

        let v = isOut ? edge._private.target : src;
        let vid = v._private.data.id;

        if( vid === uid || !nodes.hasElementWithId( vid ) ){ continue; }

        let alt = smallestDist + weightFn( edge );

        if( alt < dist[ vid ] ){
          dist[ vid ] = alt;

          if( Q.has( v ) ){
            Q.updateItem( v );
          } else {
            Q.push( v );
          }

          prev[ vid ] = {
            node: u,
            edge: edge
          };
        }
      } // for
    } // while

    return {
      distanceTo: function( node ){
        let target = is.string( node ) ? nodes.filter( node )[0] : node[0];

        return knownDist[ target.id() ];
      },

      pathTo: function( node ){
        let target = is.string( node ) ? nodes.filter( node )[0] : node[0];
        let S = [];
        let u = target;
        let uid = u.id();

        if( target.length > 0 ){
          S.push( target );

          while( prev[ uid ] ){
            let p = prev[ uid ];

            S.push( p.edge );
            S.push( p.node );

            u = p.node;
            uid = u.id();
          }

          S.reverse();
        }

        return eles.spawn( S );
      }
    };
  }
});

export default elesfn;
