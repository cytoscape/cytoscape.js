import { readFileSync } from 'node:fs';
import { expect } from 'chai';
import cytoscape from '../src/index.mjs';
import { generate } from '../scripts/docs-generate.mjs';

const recipes = [
  ...readFileSync(
    new URL('../documentation/md/recipes.md', import.meta.url),
    'utf8',
  ).matchAll(/```js\n([\s\S]*?)```/g),
].map((match) => match[1]);

// Execute the published fixture, so copied recipes and short examples share it.
export function exampleGraph() {
  return new Function(
    'cytoscape',
    recipes[0].replace(/^import[^\n]+\n/m, '') + '\nreturn cy;',
  )(cytoscape);
}

function checkOutputs(example, logs, name) {
  const calls = [
    ...example.matchAll(/console\.log\([^\n]+\);(?: \/\/ (.+))?/g),
  ];
  let assertions = 0;
  for (let index = 0; index < calls.length; index++) {
    const literal = calls[index][1];
    if (!literal) continue;
    const value = new Function(`return (${literal});`)();
    expect(logs[index]?.[0], `${name}: ${literal}`).to.deep.equal(value);
    assertions++;
  }
  expect(assertions, `${name} needs an expected output`).to.be.greaterThan(0);
}

const browserOnly = {
  'cy.mount': 'Requires an existing sized DOM container and a renderer.',
  'cy.png':
    'Requires a rendered canvas; exercised by the image-export browser suite.',
  'cy.jpg':
    'Requires a rendered canvas; exercised by the image-export browser suite.',
};
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

describe('source documentation examples', () => {
  it('covers every canonical member and executes every headless example', async () => {
    const members = generate().sections.flatMap((ns) =>
      ns.sections.flatMap((group) => group.fns),
    );
    const failures = [];
    let executed = 0;
    for (const member of members) {
      if (process.env.DOCS_EXAMPLE_TRACE)
        process.stderr.write(`${member.name}\n`);
      const examples = member.formats.flatMap(
        (format) => format.examples ?? [],
      );
      expect(
        examples.length,
        `${member.name} needs an example`,
      ).to.be.greaterThan(0);
      if (browserOnly[member.name]) continue;
      for (const example of examples) {
        const bare = member.name.split('.').at(-1);
        expect(
          example.includes(`${bare}(`) || example.includes(`.${bare}`),
          `${member.name} example must exercise its member`,
        ).to.equal(true);
        const cy = exampleGraph();
        const logs = [];
        let event;
        cy.one('example', (value) => {
          event = value;
        });
        cy.emit('example');
        const ani = cy.animation({ pan: { x: 10, y: 10 }, duration: 1 });
        const layout = cy.layout({
          impl: {
            run(ctx) {
              ctx.layoutPositions((node, i) => ({ x: i * 40, y: 0 }), {
                fit: false,
              });
            },
          },
        });
        let timer;
        try {
          const code =
            process.env.DOCS_EXAMPLE_CONTROL === 'wrong-pan' &&
            member.name === 'cy.pan'
              ? example.replace('x: 40', 'x: 41')
              : example;
          await Promise.race([
            new AsyncFunction(
              'cytoscape',
              'cy',
              'eles',
              'ani',
              'layout',
              'event',
              'console',
              code,
            )(cytoscape, cy, cy.elements(), ani, layout, event, {
              log: (...args) => logs.push(args),
            }),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error('example did not settle')),
                1500,
              );
            }),
          ]);
          checkOutputs(example, logs, member.name);
          executed++;
        } catch (error) {
          failures.push(`${member.name}: ${error.message}`);
        } finally {
          clearTimeout(timer);
          cy.destroy();
        }
      }
    }
    expect(failures, failures.join('\n')).to.deep.equal([]);
    expect(
      executed,
      'the example enumerator must not silently stop',
    ).to.be.greaterThan(340);
  });
  it('executes all four task recipes with their printed outcomes', async () => {
    expect(recipes).to.have.lengthOf(5);
    for (const [index, code] of recipes.slice(1).entries()) {
      const cy = exampleGraph();
      const logs = [];
      try {
        await new AsyncFunction('cytoscape', 'cy', 'eles', 'console', code)(
          cytoscape,
          cy,
          cy.elements(),
          { log: (...args) => logs.push(args) },
        );
        checkOutputs(code, logs, `recipe ${index + 1}`);
      } finally {
        cy.destroy();
      }
    }
  });
});
