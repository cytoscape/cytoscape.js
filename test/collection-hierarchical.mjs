import { expect } from 'chai';
import cytoscape from '../src/test.mjs';

// Expected results generated from the numerical example found at:
// http://people.revoledu.com/kardi/tutorial/Clustering/Numerical%20Example.htm

// TODO re-enable the tests if we support building dendrograms
var apiSupportsDendrogram = true;

describe('Algorithms', function(){
  describe('eles.hierarchicalClustering()', function() {

    var cy;
    var nodes;
    var options;
    var clusters;

    before(function() {
      cy = cytoscape({
        elements: {
          nodes: [
            { data: { id: 'A', X1: 1, X2: 1 } },
            { data: { id: 'B', X1: 1.5, X2: 1.5 } },
            { data: { id: 'C', X1: 5, X2: 5 } },
            { data: { id: 'D', X1: 3, X2: 4 } },
            { data: { id: 'E', X1: 4, X2: 4 } },
            { data: { id: 'F', X1: 3, X2: 3.5 } }
          ]
        }
      });

      nodes = cy.nodes();

      options = {
        distance: 'euclidean',
        linkage: 'min',
        attributes: [
          function(node) {
            return node.data('X1');
          },
          function(node) {
            return node.data('X2');
          }
        ],
        mode: 'dendrogram',
        dendrogramDepth: 2,
        addDendrogram: false
      };

      clusters = cy.elements().hierarchicalClustering( options );
    });

    function classify(node, clusters) {
      var found = null;

      for (var c = 0; clusters.length; c++) {
        var cluster = clusters[c];
        for (var e = 0; e < cluster.length; e++) {
          if (node === cluster[e]) {
            found = c;
            return found;
          }
        }
      }
    }

    function found(node, cluster) {
      for (var n = 0; n < cluster.length; n++) {
        if (node === cluster[n]) {
          return true;
        }
      }
      return false;
    }


    it('mean linkage merges every node at an unlimited threshold', function() {
      const result = nodes.hierarchicalClustering({
        linkage: 'mean',
        attributes: options.attributes,
        threshold: Infinity
      });
      expect(result.length).to.equal(1);
      expect(result[0].same(nodes)).to.be.true;
    });

    it('mean linkage builds a complete dendrogram', function() {
      const result = nodes.hierarchicalClustering({
        linkage: 'mean',
        attributes: options.attributes,
        mode: 'dendrogram',
        dendrogramDepth: 0
      });
      expect(result.length).to.equal(1);
      expect(result[0].same(nodes)).to.be.true;
    });

    it('mean linkage weights merged distances by cluster size', function() {
      const graph = cytoscape({
        elements: [0, 1, 3, 10].map((score, i) => ({ data: { id: String(i), score } }))
      });
      const result = graph.nodes().hierarchicalClustering({
        linkage: 'mean',
        attributes: [node => node.data('score')],
        threshold: 8.5
      });
      // The final distance is (10 + 9 + 7) / 3, not an unweighted 8.25.
      expect(result.map(cluster => cluster.map(node => node.data('score')).sort((a, b) => a - b)))
        .to.have.deep.members([[0, 1, 3], [10]]);
      graph.destroy();
    });

    it('clusters should be returned in an array', function() {
      expect(clusters).to.exist;
      expect(clusters.constructor === Array).to.be.true;
    });

    it('all nodes should be assigned to a cluster', function() {
      var total = 0;
      for (var i = 0; i < clusters.length; i++) {
        total += clusters[i].length;
      }
      expect(total).to.equal(nodes.length);
    });

    it('nodes cannot be assigned to more than one cluster', function() {
      for (var n = 0; n < nodes.length; n++) {
        var node = nodes[n];

        // Find which cluster the node belongs to.
        var cluster = classify(node, clusters);
        expect(cluster).to.exist;

        // Iterate through all other clusters to make sure the node
        // is not found in any other cluster.
        for (var c = 0; c < clusters.length; c++) {
          if (cluster !== c) {
            var duplicate = found(node, clusters[c]);
            expect(duplicate).to.be.false;
          }
        }
      }
    });

    it('should return the same clusters if we run the algorithm multiple times', function() {
      for (var i = 0; i < 10; i++) {
        var clusters2 = cy.elements().hierarchicalClustering( options );

        expect(clusters2).to.exist;
        expect(clusters2.length).to.equal(clusters.length);

        for( var j = 0; j < clusters2.length; j++ ){
          var cluster = clusters[j];
          var cluster2 = clusters2[j];

          expect( cluster.equals( cluster2 ) ).to.be.true;
        }
      }
    });

    if( apiSupportsDendrogram ){
      it('Check level 0 of dendrogram: should return the numerically correct clusters (expected results)', function() {
        // Set algorithm to cut the dendrogram tree at level 0
        options.dendrogramDepth = 0;
        var clustersAtLevel0 = cy.elements().hierarchicalClustering( options );

        // At level 0, we expect the algorithm (for this exmaple) to return all nodes in one single cluster
        expect(clustersAtLevel0.length).to.equal(1);
      });

      it('Check level 1 of dendrogram: should return the numerically correct clusters (expected results)', function() {
        // Set algorithm to cut the dendrogram tree at level 1
        options.dendrogramDepth = 1;
        var clustersAtLevel1 = cy.elements().hierarchicalClustering( options );

        // At level 1, we expect the algorithm (for this example) to return 2 clusters
        expect(clustersAtLevel1.length).to.equal(2);

        expect(clustersAtLevel1[0][0].id()).to.equal('B');
        expect(clustersAtLevel1[0][1].id()).to.equal('A');

        expect(clustersAtLevel1[1][0].id()).to.equal('C');
        expect(clustersAtLevel1[1][1].id()).to.equal('E');
        expect(clustersAtLevel1[1][2].id()).to.equal('F');
        expect(clustersAtLevel1[1][3].id()).to.equal('D');
      });

      it('Check level 2 of dendrogram: should return the numerically correct clusters (expected results)', function() {
        // Set algorithm to cut the dendrogram tree at level 2
        options.dendrogramDepth = 2;
        var clustersAtLevel2 = cy.elements().hierarchicalClustering( options );

        // At level 2, we expect the algorithm (for this example) to return 4 clusters
        expect(clustersAtLevel2.length).to.equal(4);

        expect(clustersAtLevel2[0][0].id()).to.equal('B');
        expect(clustersAtLevel2[1][0].id()).to.equal('A');
        expect(clustersAtLevel2[2][0].id()).to.equal('C');
        expect(clustersAtLevel2[3][0].id()).to.equal('E');
        expect(clustersAtLevel2[3][1].id()).to.equal('F');
        expect(clustersAtLevel2[3][2].id()).to.equal('D');
      });

      it('Check level 3 of dendrogram: should return the numerically correct clusters (expected results)', function() {
        // Set algorithm to cut the dendrogram tree at level 3
        options.dendrogramDepth = 3;
        var clustersAtLevel3 = cy.elements().hierarchicalClustering( options );

        // At level 3, we expect the algorithm (for this example) to return 5 clusters
        expect(clustersAtLevel3.length).to.equal(5);

        expect(clustersAtLevel3[0][0].id()).to.equal('B');
        expect(clustersAtLevel3[1][0].id()).to.equal('A');
        expect(clustersAtLevel3[2][0].id()).to.equal('C');
        expect(clustersAtLevel3[3][0].id()).to.equal('E');
        expect(clustersAtLevel3[4][0].id()).to.equal('F');
        expect(clustersAtLevel3[4][1].id()).to.equal('D');

      });

      it('Check level 4 of dendrogram: should have 1 node per cluster (expected results)', function() {
        // Set algorithm to cut the dendrogram tree at level 4
        options.dendrogramDepth = 4;
        var clustersAtLevel4 = cy.elements().hierarchicalClustering( options );

        // At level 4, we expect the algorithm (for this example) to return 6 clusters
        expect(clustersAtLevel4.length).to.equal(6);

        expect(clustersAtLevel4[0][0].id()).to.equal('B');
        expect(clustersAtLevel4[1][0].id()).to.equal('A');
        expect(clustersAtLevel4[2][0].id()).to.equal('C');
        expect(clustersAtLevel4[3][0].id()).to.equal('E');
        expect(clustersAtLevel4[4][0].id()).to.equal('F');
        expect(clustersAtLevel4[5][0].id()).to.equal('D');

      });

      it('Check level 5+ of dendrogram: should have 1 node per cluster (fail safely)', function() {
        // Set algorithm to cut the dendrogram tree at level 5
        options.dendrogramDepth = 5;
        var clustersAtLevel5 = cy.elements().hierarchicalClustering( options );

        // At level 5, we expect the algorithm (for this example) to return 6 clusters
        expect(clustersAtLevel5.length).to.equal(6);

        expect(clustersAtLevel5[0][0].id()).to.equal('B');
        expect(clustersAtLevel5[1][0].id()).to.equal('A');
        expect(clustersAtLevel5[2][0].id()).to.equal('C');
        expect(clustersAtLevel5[3][0].id()).to.equal('E');
        expect(clustersAtLevel5[4][0].id()).to.equal('F');
        expect(clustersAtLevel5[5][0].id()).to.equal('D');

        // Set algorithm to cut the dendrogram tree at level 10
        options.dendrogramDepth = 10;
        var clustersAtLevel10 = cy.elements().hierarchicalClustering( options );

        // At level 10, we expect the algorithm (for this example) to return 6 clusters
        expect(clustersAtLevel10.length).to.equal(6);

        expect(clustersAtLevel10[0][0].id()).to.equal('B');
        expect(clustersAtLevel10[1][0].id()).to.equal('A');
        expect(clustersAtLevel10[2][0].id()).to.equal('C');
        expect(clustersAtLevel10[3][0].id()).to.equal('E');
        expect(clustersAtLevel10[4][0].id()).to.equal('F');
        expect(clustersAtLevel10[5][0].id()).to.equal('D');
      });

      it('allows a custom 2-arg distance function', function(){
        var clustersAtLevel2 = cy.elements().hierarchicalClustering({
          linkage: 'min',
          distance: function(nodeP, nodeQ){
            expect(nodeP).to.exist;
            expect(nodeQ).to.exist;

            // are the args collection-like?
            expect(nodeP.id()).to.exist;
            expect(nodeQ.id()).to.exist;

            var x1p = nodeP.data('X1');
            var x1q = nodeQ.data('X1');
            var x2p = nodeP.data('X2');
            var x2q = nodeQ.data('X2');

            var dx1 = (x1p - x1q);
            var dx2 = (x2p - x2q);

            return Math.sqrt( (dx1 * dx1) + (dx2 * dx2) );
          },
          mode: 'dendrogram',
          dendrogramDepth: 2,
          addDendrogram: false
        });

        expect(clustersAtLevel2).to.exist;

        // expect same result as 'Check level 2 of dendrogram'

        // At level 2, we expect the algorithm (for this example) to return 4 clusters
        expect(clustersAtLevel2.length).to.equal(4);

        expect(clustersAtLevel2[0][0].id()).to.equal('B');
        expect(clustersAtLevel2[1][0].id()).to.equal('A');
        expect(clustersAtLevel2[2][0].id()).to.equal('C');
        expect(clustersAtLevel2[3][0].id()).to.equal('E');
        expect(clustersAtLevel2[3][1].id()).to.equal('F');
        expect(clustersAtLevel2[3][2].id()).to.equal('D');
      });

      it('addDendrogram adds a new node and edges', function(){
        var dendroCy = cytoscape({
          elements: {
            nodes: [
              { data: { id: 'A', X1: 0, X2: 0 } },
              { data: { id: 'B', X1: 1, X2: 1 } }
            ]
          }
        });

        var opts = {
          distance: 'euclidean',
          linkage: 'min',
          attributes: [
            function(node){
              return node.data('X1');
            },
            function(node){
              return node.data('X2');
            }
          ],
          mode: 'dendrogram',
          dendrogramDepth: 0,
          addDendrogram: true
        };

        var originalIds = dendroCy.nodes().map(function(node){
          return node.id();
        });
        var originalEdgeCount = dendroCy.edges().length;

        dendroCy.elements().hierarchicalClustering( opts );

        var newNodes = dendroCy.nodes().filter(function(node){
          return originalIds.indexOf(node.id()) === -1;
        });

        expect(newNodes.length).to.equal(1);

        var dendroNode = newNodes[0];
        var incoming = dendroCy.edges().filter(function(edge){
          return edge.target().id() === dendroNode.id();
        });

        expect(incoming.length).to.equal(2);
        incoming.forEach(function(edge){
          expect(originalIds.indexOf(edge.source().id()) !== -1).to.be.true;
        });
        expect(dendroCy.edges().length).to.equal(originalEdgeCount + 2);
      });

      it('keeps the only node in the cluster at the default dendrogram depth', function(){
        const clusters = cy.$('#A').hierarchicalClustering({ mode: 'dendrogram' });

        expect(clusters.length).to.equal(1);
        expect(clusters[0].map(node => node.id())).to.deep.equal(['A']);
      });

      // Shared base for the empty-collection cases; tests override addDendrogram.
      function emptyDendrogramOpts( overrides ){
        return Object.assign({
          distance: 'euclidean',
          linkage: 'min',
          attributes: [
            function(node){ return node.data('X1'); },
            function(node){ return node.data('X2'); }
          ],
          mode: 'dendrogram',
          dendrogramDepth: 0,
          addDendrogram: false
        }, overrides);
      }

      it('returns an empty array for an empty collection (dendrogram mode)', function(){
        var emptyCy = cytoscape({ elements: { nodes: [] } });

        // Regression: previously threw `TypeError: Cannot read properties of
        // undefined (reading 'key')` on an empty collection, while threshold
        // mode returned []. Dendrogram mode should be consistent.
        var clusters = emptyCy.elements().hierarchicalClustering( emptyDendrogramOpts() );

        expect(clusters).to.exist;
        expect(Array.isArray(clusters)).to.be.true;
        expect(clusters.length).to.equal(0);
      });

      it('does not add dendrogram nodes/edges for an empty collection', function(){
        var emptyCy = cytoscape({ elements: { nodes: [] } });

        var clusters = emptyCy.elements().hierarchicalClustering( emptyDendrogramOpts({ addDendrogram: true }) );

        expect(clusters.length).to.equal(0);
        expect(emptyCy.nodes().length).to.equal(0);
        expect(emptyCy.edges().length).to.equal(0);
      });
    }

  });
});
