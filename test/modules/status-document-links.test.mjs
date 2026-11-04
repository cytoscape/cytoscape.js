import { expect } from 'chai';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { documentLinks } from '../../scripts/status/document-links.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const source = 'docs/agents/testing.md';
const link = documentLinks(ROOT, [], 'test-commit');

describe('status site: links from technical documents', function () {
  it('maps relative debug sources to the mirrored harness', function () {
    expect(link('../../debug/arrow-gallery.html', source)).to.equal(
      'debug/arrow-gallery.html',
    );
    expect(link('../../debug/networks.js', source)).to.equal(
      'debug/networks.js',
    );
  });

  it('leaves the retired feature inventory as text', function () {
    expect(link('../../docs/features.csv', source)).to.equal(false);
  });

  it('links unpublished source files to the pinned repository revision', function () {
    expect(link('../../playwright-tests/visual.spec.js', source)).to.equal(
      'https://github.com/cytoscape/cytoscape.js/blob/test-commit/playwright-tests/visual.spec.js',
    );
  });

  it('does not turn a traversal outside the checkout into a repository link', function () {
    expect(link('../../../../etc/passwd', source)).to.equal(null);
    expect(link('..\\..\\etc\\passwd', source)).to.equal(null);
  });
});
