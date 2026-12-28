import Heap from '../../heap.mjs';
import * as util from '../../util/index.mjs';

const defaults = util.defaults({
  weight: null,
  directed: false
});

let elesfn = ({

  // Implemented from the algorithm in the paper "On Variants of Shortest-Path Betweenness Centrality and their Generic Computation" by Ulrik Brandes
  betweennessCentrality: function( options ){
    let { directed, weight } = defaults(options);
    let weighted = weight != null;
    let cy = this.cy();

    // starting
    let V = this.nodes();
    let n = V.length;
    let idToIdx = Object.create(null);
    let A = new Array( n );
    let AW = weighted ? new Array( n ) : null;
    let C = new Float64Array( n );
    let max = 0;

    for( let i = 0; i < n; i++ ){
      idToIdx[ V[ i ]._private.data.id ] = i;
    }

    // A contains the integer-indexed adjacency lists of every node
    // (with precomputed weights in AW when weighted)
    for( let i = 0; i < n; i++ ){
      let v = V[ i ];
      let vEdges = v._private.edges;
      let adj = [];
      let adjW = weighted ? [] : null;
      let seen = Object.create(null);

      for( let j = 0; j < vEdges.length; j++ ){
        let edge = vEdges[ j ];
        let src = edge._private.source;
        let tgt = edge._private.target;
        let isOut = src === v;

        if( directed && !isOut ){ continue; }

        let w = isOut ? tgt : src;
        if( w === v ){ continue; }

        let wi = idToIdx[ w._private.data.id ];
        if( wi === undefined ){ continue; }

        let existing = seen[ wi ];

        if( weighted ){
          if( existing === undefined ){
            let pos = adj.length;
            adj.push( wi );
            adjW.push( weight( edge ) );
            seen[ wi ] = isOut ? -1 : pos;
          } else if( !directed && isOut && existing >= 0 ){
            // preserve edgesTo(w)[0] precedence over w.edgesTo(v)[0]
            adjW[ existing ] = weight( edge );
            seen[ wi ] = -1;
          }
        } else if( existing === undefined ){
          seen[ wi ] = true;
          adj.push( wi );
        }
      }

      A[ i ] = adj;
      if( weighted ){
        AW[ i ] = adjW;
      }
    }

    let S = [];
    let P = new Array( n );
    let g = new Float64Array( n );
    let d = new Float64Array( n );
    let e = new Float64Array( n );
    let Q = weighted ? new Heap( (a, b) => d[ a ] - d[ b ] ) : new Int32Array( n );

    for( let i = 0; i < n; i++ ){
      P[ i ] = [];
    }

    for( let s = 0; s < n; s++ ){
      S.length = 0;

      for( let i = 0; i < n; i++ ){
        P[ i ].length = 0;
        g[ i ] = 0;
        d[ i ] = Infinity;
      }

      g[ s ] = 1; // sigma
      d[ s ] = 0; // distance to s

      if( weighted ){
        Q.clear();
        Q.push( s );

        while( !Q.empty() ){
          let v = Q.pop();
          let dv = d[ v ];
          let gv = g[ v ];
          let adj = A[ v ];
          let adjW = AW[ v ];

          S.push( v );

          for( let j = 0; j < adj.length; j++ ){
            let w = adj[ j ];
            let alt = dv + adjW[ j ];
            let dw = d[ w ];

            if( dw > alt ){
              d[ w ] = alt;

              if( !Q.has( w ) ){ // if w is not in Q
                Q.push( w );
              } else { // update position if w is in Q
                Q.updateItem( w );
              }

              g[ w ] = 0;
              P[ w ].length = 0;
              dw = alt;
            }

            if( dw == alt ){
              g[ w ] = g[ w ] + gv;
              P[ w ].push( v );
            }
          }
        }
      } else {
        let qHead = 0;
        let qTail = 0;
        Q[ qTail++ ] = s;

        while( qHead < qTail ){
          let v = Q[ qHead++ ];
          let dvNext = d[ v ] + 1;
          let gv = g[ v ];
          let adj = A[ v ];

          S.push( v );

          for( let j = 0; j < adj.length; j++ ){
            let w = adj[ j ];
            let dw = d[ w ];

            if( dw == Infinity ){
              Q[ qTail++ ] = w;
              d[ w ] = dvNext;
              dw = dvNext;
            }

            if( dw == dvNext ){
              g[ w ] = g[ w ] + gv;
              P[ w ].push( v );
            }
          }
        }
      }

      e.fill( 0 );

      while( S.length > 0 ){
        let w = S.pop();
        let pw = P[ w ];
        let gw = g[ w ];
        let ew = 1 + e[ w ];

        for( let j = 0; j < pw.length; j++ ){
          let v = pw[ j ];

          e[ v ] = e[ v ] + ( g[ v ] / gw ) * ew;
        }

        if( w !== s ){
          let val = C[ w ] + e[ w ];
          C[ w ] = val;
          if( val > max ){ max = val; }
        }
      }
    }

    let ret = {
      betweenness: function( node ){
        let idx = idToIdx[ cy.collection(node).id() ];

        return idx !== undefined ? C[ idx ] : undefined;
      },

      betweennessNormalized: function( node ){
        if ( max == 0 ){ return 0; }

        let idx = idToIdx[ cy.collection(node).id() ];

        return idx !== undefined ? C[ idx ] / max : undefined;
      }
    };

    // alias
    ret.betweennessNormalised = ret.betweennessNormalized;

    return ret;
  } // betweennessCentrality

}); // elesfn

// nice, short mathematical alias
elesfn.bc = elesfn.betweennessCentrality;

export default elesfn;
