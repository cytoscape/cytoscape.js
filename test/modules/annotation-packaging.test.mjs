import { expect } from 'chai';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const require = createRequire(import.meta.url);
describe('annotation helper packaging', () => {
  it('keeps UMD and CommonJS callable, with CX helpers attached to the factory', async () => {
    const umd = runInNewContext(
      readFileSync(
        new URL('../../build/cytoscape.umd.js', import.meta.url),
        'utf8',
      ) + '\n; cytoscape;',
      {
        TextEncoder,
        TextDecoder,
        performance,
        queueMicrotask,
        setTimeout,
        clearTimeout,
        console,
      },
    );
    expect(typeof umd).to.equal('function');
    expect(umd.annotationsFromCx([])).to.deep.equal([]);
    for (const file of [
      'cytoscape',
      'cytoscape-headless',
      'cytoscape-headless-gpu',
    ]) {
      const cjs = require(`../../build/${file}.cjs.js`);
      expect(typeof cjs).to.equal('function');
      expect(cjs.annotationsToCx([])).to.deep.equal([]);
      const esm = await import(`../../build/${file}.esm.mjs`);
      expect(typeof esm.default).to.equal('function');
      expect(esm.annotationsFromCx).to.equal(esm.default.annotationsFromCx);
      expect(esm.annotationsToCx([])).to.deep.equal([]);
    }
  });
});
