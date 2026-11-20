import { expect } from 'chai';
import cytoscape from '../src/headless.mjs';

const a = { data: { id: 'a' }, position: { x: 60, y: 60 } };
const b = { data: { id: 'b' }, position: { x: 210, y: 60 } };
const edge = { data: { id: 'ab', source: 'a', target: 'b' } };
const fixture = (options = {}) =>
  cytoscape({
    elements: [a, b, edge],
    headlessWidth: 300,
    headlessHeight: 180,
    ...options,
  });
const pixel =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

describe('SVG export', () => {
  let cy;
  afterEach(() => cy?.destroy());

  it('keeps model coordinates in the viewport and fits an empty full figure', async () => {
    cy = fixture({ pan: { x: 20, y: 10 }, zoom: 2 });
    const { output } = await cy.svg({ maxWidth: 150 });
    expect(output).to.include('width="150" height="90"');
    expect(output).to.include('viewBox="-10 -5 150 90"');

    cy.destroy();
    cy = fixture({ elements: [], headlessWidth: 0, headlessHeight: 0 });
    expect((await cy.svg({ full: true })).output).to.include(
      'width="1" height="1"',
    );
    expect((await cy.svg({ full: true, maxHeight: 20 })).output).to.include(
      'width="20" height="20"',
    );
  });

  it('supports typed blob and the two base64 encodings without losing Unicode', async () => {
    cy = fixture({ style: { nodes: { label: 'TNF-α & <Müller> β₂' } } });
    const { output, warnings } = await cy.svg();
    expect(output.match(/@font-face/g)).to.have.length(1);
    expect(output).to.include('TNF-α &amp; &lt;Müller&gt; β₂');
    expect(warnings).to.deep.include({
      code: 'font-estimated',
      resource: 'normal normal cy-sans-serif',
      characters: ['₂'],
      elementIds: ['a', 'b'],
      message: 'Estimated advances for ₂ in normal normal cy-sans-serif',
    });
    const blob = (await cy.svg({ output: 'blob' })).output;
    const raw = (await cy.svg({ output: 'base64' })).output;
    const uri = (await cy.svg({ output: 'base64uri' })).output;
    expect(blob.type).to.equal('image/svg+xml');
    expect(await blob.text()).to.equal(output);
    expect(Buffer.from(raw, 'base64').toString('utf8')).to.equal(output);
    expect(uri).to.equal(`data:image/svg+xml;base64,${raw}`);
    expect((await cy.svg({ fontMode: 'reference' })).output).not.to.include(
      '@font-face',
    );
  });

  it('uses custom headless advances with model-pixel units and pins line starts', async () => {
    cy = fixture({
      style: {
        nodes: {
          label: 'WW\nii',
          'font-family': 'Test Sans, sans-serif',
          'font-size': 20,
          'text-wrap': 'wrap',
          'text-max-width': 100,
          'text-justification': 'center',
        },
      },
    });
    const seen = [];
    const { output, warnings } = await cy.svg({
      advanceOf: (ch, font) => {
        seen.push([ch, font]);
        return ch === 'W' ? 16 : 4;
      },
    });
    expect(seen[0][1]).to.deep.equal({
      family: 'Test Sans, sans-serif',
      style: 'normal',
      weight: 'normal',
      size: 20,
    });
    expect(output).to.match(
      /<text x="-16"[^>]+>WW<\/text><text x="-4"[^>]+>ii<\/text>/,
    );
    expect(warnings).to.have.length(0);
  });

  it('fits full exports to the supplied headless label advances', async () => {
    cy = fixture({
      elements: [a],
      style: {
        nodes: { label: 'wide', 'font-size': 20, 'text-valign': 'center' },
      },
    });
    const previousBounds = cy.boundingBox();
    const result = await cy.svg({ full: true, advanceOf: () => 50 });
    expect(result.output).to.include('width="200"');
    expect(cy.boundingBox()).to.deep.equal(previousBounds);
  });

  it('follows edge line ends and target tangent and preserves annotations', async () => {
    cy = fixture({
      style: {
        edges: {
          'curve-style': 'straight',
          'target-arrow-shape': 'tee',
          width: 5,
          'line-style': 'dashed',
          'line-dash-pattern': [8, 3],
          'line-opacity': 0.5,
        },
      },
      annotations: [
        {
          data: { id: 'lead' },
          kind: 'arrow',
          start: { x: 130, y: 92 },
          end: { x: 111, y: 130 },
        },
      ],
    });
    const { output } = await cy.svg();
    const match = output.match(
      /data-arrow="target" transform="matrix\(([^)]+)\)/,
    );
    const matrix = match[1].split(' ').map(Number);
    const endpoint = cy.$id('ab').targetEndpoint();
    if (process.env.SVG_EXPORT_CONTROL === 'arrow') matrix[4] += 5;
    expect(matrix.slice(0, 4)).to.deep.equal([0, 1, 1, 0]);
    expect(matrix.slice(4)).to.deep.equal([endpoint.x, endpoint.y]);
    expect(output).to.include('stroke-dasharray="8 3"');
    expect(output).to.match(/stroke="rgba\(153,153,153,0\.50[0-9]+\)"/);
    expect(output).to.include('data-annotation-id="lead"');
    expect(output).to.include('M130 92 L111 130');
  });

  it('evaluates selected appearance by default and can omit it without a live state change', async () => {
    cy = fixture({
      elements: [{ ...a, selected: true, selectable: false }, b, edge],
      style: {
        nodes: {
          'background-color': {
            case: [{ when: { selected: true }, then: '#f00' }],
            else: '#00f',
          },
        },
      },
    });
    cy.$id('b').hide();
    expect((await cy.svg()).output).to.include('rgba(255,0,0,1)');
    const { output } = await cy.svg({ includeSelection: false });
    expect(output).to.include('rgba(0,0,255,1)');
    expect(output).not.to.include('data-element-id="b"');
    expect(cy.$id('a').selected()).to.be.true;
  });

  it('embeds ready images, passes references through, and reports omitted sources by URL', async () => {
    cy = fixture({
      style: {
        nodes: { 'background-image': 'https://images.invalid/unready.png' },
        bypasses: { a: { 'background-image': pixel } },
      },
    });
    const { output, warnings } = await cy.svg({ resourceTimeout: 0 });
    expect(output).to.include(pixel);
    expect(output).not.to.include('https://images.invalid/');
    expect(warnings).to.have.length(1);
    expect(warnings[0]).to.include({
      code: 'image-unavailable',
      resource: 'https://images.invalid/unready.png',
    });
    expect(warnings[0].elementIds).to.deep.equal(['b']);
    const linked = await cy.svg({ resourceTimeout: 0, imageMode: 'href' });
    expect(linked.output).to.include(
      'href="https://images.invalid/unready.png"',
    );
    expect(linked.warnings).to.have.length(0);
  });

  it('waits concurrently, takes a fresh scene and cancels pending resources', async () => {
    cy = fixture({
      style: {
        nodes: { 'background-image': 'https://images.invalid/one.gif' },
        bypasses: {
          b: { 'background-image': 'https://images.invalid/two.gif' },
        },
      },
    });
    const fetch = globalThis.fetch;
    try {
      const requests = [];
      globalThis.fetch = (url, { signal }) =>
        new Promise((resolve, reject) => {
          requests.push({ url, resolve });
          signal.addEventListener('abort', () => reject(new Error('abort')), {
            once: true,
          });
        });
      const pending = cy.svg({ resourceTimeout: 3000 });
      expect(requests).to.have.length(2);
      cy.$id('a').position({ x: 95, y: 51 });
      for (const { resolve } of requests) {
        resolve(
          new Response(new Uint8Array([1, 2, 3]), {
            headers: { 'content-type': 'image/gif' },
          }),
        );
      }
      const { output } = await pending;
      expect(output).to.include('translate(95 51)');
      expect(output).to.include('data:image/gif;base64,AQID');

      const controller = new AbortController();
      const abortable = cy.svg({ signal: controller.signal });
      controller.abort();
      expect(await abortable.catch((error) => error)).to.be.instanceof(
        cytoscape.CancelledError,
      );
    } finally {
      globalThis.fetch = fetch;
    }
  });

  it('rejects invalid output, image, font and metric options', async () => {
    cy = fixture();
    for (const [options, message] of [
      [{ output: 'wrong' }, 'Invalid SVG export output'],
      [{ imageMode: 'wrong' }, 'Invalid SVG imageMode'],
      [{ fontMode: 'wrong' }, 'Invalid SVG fontMode'],
      [{ advanceOf: true }, 'SVG advanceOf must be a function'],
      [{ resourceTimeout: -1 }, 'resourceTimeout must be'],
      [{ scale: 0 }, 'Invalid image export scale'],
      [{ bg: 'badcol' }, 'is not a valid colour'],
    ]) {
      expect(await cy.svg(options).catch((error) => error.message)).to.include(
        message,
      );
    }
    cy.destroy();
    expect(await cy.svg().catch((error) => error.message)).to.include(
      'destroyed instance',
    );
  });
});
