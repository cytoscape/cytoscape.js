import { expect } from 'chai';
import ts from 'typescript-compiler-api';
import { generate } from '../../scripts/docs-generate.mjs';
import { memberForms } from '../../scripts/status/api-forms.mjs';
import { apiPage } from '../../scripts/status/api-page.mjs';
import {
  conceptLinks,
  linkDocumentation,
  linkEventLanguage,
} from '../../scripts/status/api-links.mjs';

const members = generate().sections.flatMap((ns) =>
  ns.sections.flatMap((group) => group.fns),
);

describe('beginner call contracts', () => {
  it('shows only matching parameters, and an invocation of each rendered call form', () => {
    let checked = 0;
    for (const member of members) {
      for (const form of memberForms(member, member.name)) {
        expect(
          form.variants.some((variant) => variant.format.examples?.length),
          form.call,
        ).to.equal(true);
        const bare = member.name.split('.').at(-1);
        for (const { format, params } of form.variants) {
          expect(
            format.args.map((arg) => arg.name),
            form.call,
          ).to.deep.equal(params.map((arg) => arg.name));
          if (!format.examples?.length) continue;
          if (format.callable === false) continue;
          const arities = [];
          for (const example of format.examples) {
            const source = ts.createSourceFile(
              'example.js',
              example,
              ts.ScriptTarget.Latest,
              true,
              ts.ScriptKind.JS,
            );
            const visit = (node) => {
              if (
                ts.isCallExpression(node) &&
                (node.expression.name?.text === bare ||
                  node.expression.text === bare)
              )
                arities.push(node.arguments.length);
              ts.forEachChild(node, visit);
            };
            visit(source);
          }
          const min = params.filter(
            (param) => !param.optional && !param.rest,
          ).length;
          expect(
            arities.some(
              (count) =>
                count >= min &&
                (params.some((param) => param.rest) || count <= params.length),
            ),
            form.call,
          ).to.equal(true);
        }
      }
      const rendered = apiPage(
        {
          sections: [
            {
              name: 'API',
              prefix: null,
              sections: [{ name: 'Calls', fns: [member] }],
            },
          ],
        },
        {},
      ).html;
      const sections = [
        ...rendered.matchAll(
          /<section class="call-form">([\s\S]*?)<\/section>/g,
        ),
      ];
      for (const section of sections) {
        if (!/class="call-form-label">[^<]+\(\)<\/code>/.test(section[1]))
          continue;
        const html = section[1];
        expect(html, member.name).not.to.contain(
          '<caption>Parameters</caption>',
        );
        checked++;
      }
    }
    expect(checked).to.be.greaterThan(150);
  });

  it('keeps setter-only errors off getter contracts and derives option field descriptions', () => {
    const wheel = members.find(
      (member) => member.name === 'cy.wheelSensitivity',
    );
    const forms = memberForms(wheel, wheel.name);
    expect(forms[0].variants[0].format.throws).to.deep.equal([]);
    expect(forms[1].variants[0].format.throws.length).to.be.greaterThan(0);
    const route = members.find((member) => member.name === 'eles.dijkstra');
    const fields = memberForms(route, route.name)[0].variants[0].format.args[0]
      .fields;
    expect(fields.map((field) => field.name)).to.deep.equal([
      'root',
      'weight',
      'directed',
    ]);
    expect(fields.every((field) => field.descr)).to.equal(true);
  });
});

describe('automatic prose links', () => {
  it('links unambiguous concept phrases without making a guide link to itself', () => {
    const html = linkDocumentation('<p>stylesheet and graph data</p>', {
      concepts: conceptLinks,
      page: '/docs/style/',
    });
    expect(html).not.to.contain('href="/docs/style/"');
    expect(html).to.contain('href="/docs/core/data/"');
  });
  it('links canonical names and types once, preserving self references, examples and existing anchors', () => {
    const names = new Map([
      ['cy.data', '/docs/api/cy.data/'],
      ['eles.data', '/docs/api/eles.data/'],
    ]);
    const literal =
      '<pre><code>cy.data(); ele.data(); Core</code></pre><a href="/elsewhere/">cy.data()</a>';
    const html = linkDocumentation(
      '<p>cy.data() cy.data() ele.data() Core</p>' + literal,
      { names, types: new Set(['Core']), self: 'eles.data' },
    );
    expect(html.match(/href="\/docs\/api\/cy.data\/"/g)).to.have.lengthOf(1);
    expect(html).to.contain('ele.data()');
    expect(html).to.contain('href="/docs/notation/#type-Core"');
    expect(html).to.contain(literal);
  });
  it('links plain event language without rewriting examples or existing links', () => {
    const literal =
      '<pre><code>// emits data</code></pre><a href="/elsewhere/">emits data</a>';
    const html = linkEventLanguage(
      '<p>Writes emit <code>data</code>. Emits a zoom event and a viewport event. Emitting <code>&#39;resize&#39;</code>; emits add; emits destroy; emits scrollpan.</p>' +
        literal,
    );
    expect(html.match(/href="\/docs\/events\/"/g)).to.have.lengthOf(7);
    expect(html).to.contain(
      'an <a href="/docs/events/"><code>add</code> event</a>',
    );
    expect(html).to.contain(literal);
    expect(html).not.to.contain('event event');
  });
});
