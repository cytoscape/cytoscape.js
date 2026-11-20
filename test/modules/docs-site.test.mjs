import { expect } from 'chai';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

import { generate } from '../../scripts/docs-generate.mjs';
import { linkEventLanguage } from '../../scripts/status/api-links.mjs';
import { memberForms } from '../../scripts/status/api-forms.mjs';
import { apiPage } from '../../scripts/status/api-page.mjs';
import {
  buildHierarchy,
  guideId,
} from '../../documentation/site/src/lib/docs-hierarchy.mjs';
import {
  getDocsModel,
  memberTitle,
} from '../../documentation/site/src/lib/docs-model.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const markdown = new Marked();
const api = generate();
const members = api.sections.flatMap((ns) =>
  ns.sections.flatMap((group) => group.fns),
);
const site = getDocsModel();

// Reproducible negative control: the coverage assertions must notice a
// missing rendered member even though the generator and its census are intact.
// DOCS_SITE_CONTROL=omit-member npm run -s test:js:one -- test/modules/docs-site.test.mjs
if (process.env.DOCS_SITE_CONTROL === 'omit-member') {
  site.api.html = site.api.html.replace(
    /<article\b[^>]*>[\s\S]*?<\/article>/,
    '',
  );
}

if (process.env.DOCS_SITE_CONTROL === 'fragment-notation') {
  const notation = site.guides.find((guide) => guide.id === 'notation');
  notation.html = site.fragments.find(
    (fragment) => fragment.id === 'notation',
  ).focusedHtml;
  notation.headings = [];
}

function decode(text) {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([a-f\d]+);/gi, (_, code) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function textContent(html) {
  return decode(
    html
      .replace(
        /<\/?(?:p|div|section|article|h[1-6]|li|dt|dd|pre|br|ul|ol|dl|table|tr|td|th)\b[^>]*>/g,
        ' ',
      )
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function proseText(prose) {
  return textContent(
    linkEventLanguage(
      markdown.parse(String(prose).replace(/\{@link\s+([^}]+)\}/g, '$1')),
    ),
  );
}

function ids(html) {
  return [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => decode(m[1]));
}

function links(html) {
  return [...html.matchAll(/\bhref="([^"]+)"/g)].map((m) => decode(m[1]));
}

function memberArticles(html) {
  return [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)]
    .map((m) => m[0])
    .filter((article) => /\bclass="[^"]*\bmember\b/.test(article));
}

describe('the documentation site model', () => {
  it('renders every current generated member and every overload contract', () => {
    expect(members.length).to.be.greaterThan(300);
    const articles = memberArticles(site.api.html);

    expect(articles.length).to.equal(members.length);
    expect(site.api.members).to.equal(members.length);

    for (const member of members) {
      const article = articles.find((html) => ids(html)[0] === member.name);

      expect(article, `${member.name} has no rendered article`).to.be.a(
        'string',
      );
      const signatures = [
        ...article.matchAll(
          /class="typescript-signature">([\s\S]*?)<\/span>(?=\n|<\/code>)/g,
        ),
      ].map((match) =>
        textContent(match[1])
          .replace(/^ele\./, 'eles.')
          .replace(/\s+/g, ''),
      );
      const forms = memberForms(member, member.name);
      const expected = forms.flatMap((form) =>
        form.variants.map((variant) =>
          variant.signature.replace(/^ele\./, 'eles.').replace(/\s+/g, ''),
        ),
      );
      expect([...new Set(signatures)], member.name).to.have.members([
        ...new Set(expected),
      ]);
      const calls = [...article.matchAll(/class="call-form"/g)].length;
      expect([...article.matchAll(/class="call-form-title"/g)].length).to.equal(
        calls,
      );

      const text = textContent(article);

      for (const { format } of forms.flatMap((form) => form.variants)) {
        expect(text, `${member.name} lost its overload description`).to.contain(
          proseText(format.descr),
        );

        for (const arg of format.args) {
          expect(text, `${member.name} lost argument ${arg.name}`).to.contain(
            arg.name,
          );
          expect(
            text,
            `${member.name}.${arg.name} lost its description`,
          ).to.contain(proseText(arg.descr));
        }
      }
    }
  });

  it('preserves returns, errors, cross-references and aliases', () => {
    const articles = memberArticles(site.api.html);

    for (const member of members) {
      const article = articles.find((html) => ids(html)[0] === member.name);
      const text = textContent(article ?? '');

      for (const field of ['returns', 'see', 'pureAliases']) {
        const values = Array.isArray(member[field])
          ? member[field]
          : member[field] == null
            ? []
            : [member[field]];

        for (const value of values) {
          expect(text, `${member.name} lost ${field}`).to.contain(
            proseText(value),
          );
        }
      }
    }
  });

  it('gives every member a unique page with the full shared contract', () => {
    const pages = site.memberPages;
    expect(pages.length).to.equal(members.length);
    expect(new Set(pages.map((page) => page.slug)).size).to.equal(
      members.length,
    );
    const articles = memberArticles(site.api.html);
    for (const page of pages) {
      const article = articles.find((html) => ids(html)[0] === page.name);
      // Topic-aware hrefs differ, but no contract markup may be lost.
      expect(page.html.replace(/href="[^"]+"/g, '')).to.equal(
        article.replace(/href="[^"]+"/g, ''),
      );
      expect(page.slug).to.match(/^[a-zA-Z0-9_.-]+$/);
    }
  });

  it('assigns every prose fragment, canonical member and alias one primary home', () => {
    const assigned = site.topics.flatMap((topic) => topic.members);
    expect(assigned).to.have.members(members.map((member) => member.name));
    expect(new Set(assigned).size).to.equal(members.length);
    const fragmentIds = site.topics.flatMap((topic) =>
      topic.fragments.map((fragment) => fragment.id),
    );
    expect(new Set(fragmentIds).size).to.equal(fragmentIds.length);
    expect(fragmentIds).to.have.members(
      site.narrative.flatMap((page) => [
        page.id,
        ...page.headings.map((heading) => heading.id),
      ]),
    );
    for (const member of site.memberPages) {
      expect(
        site.topics.find((topic) => topic.id === member.topic).members,
      ).to.include(member.name);
      for (const alias of members.find((fn) => fn.name === member.name)
        .pureAliases ?? []) {
        expect(assigned).not.to.include(alias);
        expect(ids(member.html)).to.include(alias);
      }
    }
  });

  it('places split generator groups under their approved reader tasks', () => {
    const homes = {
      'cy.zoom': 'core/viewport/bounds',
      'cy.pick': 'core/viewport/picking',
      'cy.animate': 'core/animation',
      'cy.stats': 'performance/diagnostics',
      'cytoscape.GpuUnfitError': 'getting-started/errors',
      'eles.data': 'collection/data',
      'eles.width': 'collection/position',
      'eles.midpoint': 'collection/edge-points',
      'eles.lock': 'collection/interaction',
      'eles.neighborhood': 'collection/traversing/incidence',
      'eles.dijkstra': 'collection/algorithms/search',
      'eles.degree': 'collection/algorithms/structural',
      'ctx.finish': 'extensions/context/writing',
      'event.type': 'events/object/payload',
      'ani.play': 'animations/handle',
      'layout.run': 'layouts/handle',
    };
    for (const [name, home] of Object.entries(homes))
      expect(
        site.memberPages.find((member) => member.name === name)?.topic,
        name,
      ).to.equal(home);
    expect(site.roots).to.include('queries');
    expect(site.roots).not.to.include('selectors');
    expect(site.roots).to.include('migration');
    expect(
      site.topics.find((topic) => topic.id === 'provisional').overview,
    ).to.contain('unsupported operations');
  });

  it('fails closed when new prose or members have no complete assignment', () => {
    expect(() =>
      buildHierarchy(
        [...site.narrative, { id: 'unmapped-guide', html: '', headings: [] }],
        structuredClone(site.memberPages),
        site.api,
      ),
    ).to.throw('Unmapped prose fragment');
    expect(() =>
      buildHierarchy(
        site.narrative,
        [
          ...structuredClone(site.memberPages),
          { name: 'cy.future', namespace: 'Core', group: 'New group' },
        ],
        site.api,
      ),
    ).to.throw('Unmapped API group');
  });

  it('preserves the pre-hierarchy anchor, member URL and legacy mapping inventory', () => {
    const baseline = JSON.parse(
      readFileSync(join(ROOT, 'documentation/site/compatibility.json'), 'utf8'),
    );
    const anchors = new Set([
      'api-reference',
      ...site.fragments.flatMap((fragment) => ids(fragment.html)),
      ...ids(site.api.html),
    ]);
    for (const id of baseline.ids)
      expect(anchors.has(id), `missing old anchor ${id}`).to.equal(true);
    expect(
      site.memberPages.map((member) => `/docs/api/${member.slug}/`),
    ).to.have.members([...baseline.urls, '/docs/api/cy.svg/']);
    for (const [id, href] of Object.entries(baseline.legacy))
      expect(site.legacyHashMap[id], id).to.equal(
        href.replace('/docs/#', '/docs/reference/#'),
      );
    for (const topic of site.topics)
      for (const id of topic.compatibilityIds)
        expect(site.compatibilityIds).to.include(id);
  });

  it('leaves callable labels literal and reuses linked narrative in both reading formats', () => {
    for (const html of [
      site.api.html,
      ...site.guides.map((guide) => guide.html),
    ])
      for (const [, label] of html.matchAll(
        /class="call-form-label">([\s\S]*?)<\/code>/g,
      ))
        expect(label).not.to.contain('<a ');
    const fragment = site.fragments.find((fragment) =>
      fragment.html.includes('href="/docs/api/'),
    );
    expect(fragment.continuousHtml).to.contain('/docs/');
    for (const fragment of site.fragments)
      expect(
        links(fragment.continuousHtml).filter((href) =>
          href.startsWith('/docs/'),
        ),
      ).to.deep.equal(
        links(fragment.html).filter((href) => href.startsWith('/docs/')),
      );
  });

  it('keeps legacy section anchors beside their first callable contract', () => {
    for (const [index, entry] of site.api.toc.entries()) {
      if (!site.compatibilityIds.includes(entry.slug)) continue;
      const next = site.api.toc
        .slice(index + 1)
        .find((entry) =>
          site.memberPages.some((member) =>
            member.calls.some((call) => call.slug === entry.slug),
          ),
        );
      const member = site.memberPages.find((member) =>
        member.calls.some((call) => call.slug === next?.slug),
      );
      if (member)
        expect(
          site.topics.find((topic) =>
            topic.compatibilityIds.includes(entry.slug),
          )?.id,
          entry.slug,
        ).to.equal(member.topic);
    }
  });

  it('keeps contextual focused links resolvable', () => {
    const pages = new Map(site.guides.map((guide) => [guide.url, guide.html]));
    for (const member of site.memberPages)
      pages.set(`/docs/api/${member.slug}/`, member.html);
    for (const html of pages.values())
      for (const href of links(html)) {
        if (!href.startsWith('/docs/') || href.startsWith('/docs/reference/#'))
          continue;
        const [url, hash] = href.split('#');
        expect(pages.has(url), `unknown focused page ${href}`).to.equal(true);
        if (hash)
          expect(
            ids(pages.get(url)),
            `missing focused anchor ${href}`,
          ).to.include(hash);
      }
  });

  it('keeps long guides and gives Core and Collection one Overview-first category level', () => {
    expect(site.guides.map((guide) => guide.id)).to.have.members(
      site.topics
        .filter((topic) => topic.id === guideId(topic.id))
        .map((topic) => topic.id),
    );
    for (const root of site.roots) {
      const entry = site.sidebar.find(
        (entry) =>
          entry.label === site.topics.find((topic) => topic.id === root).title,
      );
      if (['core', 'collection'].includes(root)) {
        expect(entry.items[0]).to.eql({
          label: 'Overview',
          link: `/docs/${root}/`,
        });
        expect(entry.items.slice(1).map((item) => item.link)).to.eql(
          site.topics
            .filter((topic) => topic.parent === root)
            .map((topic) => topic.url),
        );
        expect(entry.items.every((item) => !item.items)).to.equal(true);
      } else expect(entry.items).to.equal(undefined);
    }
    const notation = site.guides.find((guide) => guide.id === 'notation');
    const source = site.narrative.find((page) => page.id === 'notation');
    expect(
      notation.headings.map((heading) => decodeURIComponent(heading.slug)),
    ).to.have.members(source.headings.map((heading) => heading.id));
    for (const heading of source.headings)
      expect(ids(notation.html)).to.include(heading.id);
    for (const guide of site.guides) {
      expect(guide.url).to.equal(`/docs/${guide.id}/`);
      for (const fragment of site.fragments.filter(
        (fragment) => guideId(fragment.topic) === guide.id,
      )) {
        expect(ids(guide.html), `${guide.id} lost ${fragment.id}`).to.include(
          fragment.id,
        );
        expect(textContent(guide.html)).to.contain(
          textContent(linkEventLanguage(fragment.html))
            .replace(/^#/, '')
            .trim(),
        );
      }
      for (const heading of guide.headings)
        expect(ids(guide.html)).to.include(decodeURIComponent(heading.slug));
    }
    for (const topic of site.topics.filter((topic) => topic.parent))
      expect(topic.url).to.equal(
        `/docs/${guideId(topic.id)}/${topic.id === guideId(topic.id) ? '' : `#${topic.anchor}`}`,
      );
  });

  it('includes each full contract in its category or subject guide and RHS headings', () => {
    const articles = site.guides.flatMap((guide) => memberArticles(guide.html));
    expect(articles.length).to.equal(members.length);
    for (const member of site.memberPages) {
      const guide = site.guides.find(
        (guide) => guide.id === guideId(member.topic),
      );
      const article = memberArticles(guide.html).find(
        (article) => ids(article)[0] === member.name,
      );
      expect(textContent(article), member.name).to.equal(
        textContent(member.html),
      );
      expect(
        guide.headings.some(
          (heading) => decode(heading.slug) === member.calls[0].slug,
        ),
        member.name,
      ).to.equal(true);
    }
  });

  it('shows callable headings with parentheses and keeps property headings literal', () => {
    expect(site.memberPages.find((m) => m.name === 'cy.add').html).to.contain(
      '>cy.add()<',
    );
    expect(
      site.memberPages.find((m) => m.name === 'event.type').html,
    ).not.to.contain('event.type()');
    expect(
      site.guides
        .find((g) => g.id === 'core/graph-manipulation')
        .headings.some((h) => h.text === 'cy.add(input)'),
    ).to.equal(true);
  });

  it('renders every authored page and explains unavailable features', () => {
    const authored = readdirSync(join(ROOT, 'documentation/md')).filter(
      (name) => name.endsWith('.md'),
    );

    expect(authored.length).to.be.at.least(18);
    expect(site.narrative.length).to.equal(authored.length + 1);
    const availability = site.guides.find(
      (guide) => guide.id === 'provisional',
    );
    const text = textContent(availability.html);

    expect(availability.title).to.equal('Feature availability');
    expect(text).to.contain('A node can have at most one compound parent');
    expect(text).to.contain('Core annotations now provide separate shapes');
    expect(text).to.contain('Persistent edge bundles are not supported');
    expect(text).to.contain(
      'Completion does not include a constraint assessment report',
    );
    expect(text).to.contain(
      'Figure export supports SVG on mounted and headless cores',
    );
    expect(text).to.contain('Deno is not supported');
    expect(text).not.to.contain('TODO_PROVISIONAL');
  });

  it('uses unique anchors and resolves generated documentation links', () => {
    const html =
      site.narrative.map((page) => page.html).join('\n') + site.api.html;
    const allIds = [...site.narrative.map((page) => page.id), ...ids(html)];

    expect(new Set(allIds).size, 'duplicate documentation anchors').to.equal(
      allIds.length,
    );
    const targets = new Set(allIds);

    for (const href of links(html)) {
      expect(href, 'source Markdown URL leaked into the site').to.not.match(
        /^(?!https?:).*\.md(?:#|$)/,
      );
      if (href.startsWith('#') || href.startsWith('/docs/reference/#')) {
        const hash = decodeURIComponent(href.slice(href.indexOf('#') + 1));

        expect(targets.has(hash), `missing anchor ${href}`).to.equal(true);
      }
    }
  });

  it('maps legacy members and their aliases to real documentation targets', () => {
    const targets = new Set(ids(site.api.html));

    for (const member of members) {
      for (const name of [member.name, ...(member.pureAliases ?? [])]) {
        const href = site.legacyHashMap[name];

        expect(href, `no legacy mapping for ${name}`).to.match(
          /^\/docs\/reference\/#.+/,
        );
        expect(
          targets.has(decodeURIComponent(href.slice(href.indexOf('#') + 1))),
          `${name} maps to an absent anchor: ${href}`,
        ).to.equal(true);
        expect(targets.has(name), `no direct anchor for ${name}`).to.equal(
          true,
        );
      }
    }
  });
});

describe('reviewed introduction and complete reference presentation', () => {
  it('keeps project context in one introduction with sourced links', () => {
    const intro = site.guides.find((guide) => guide.id === 'introduction');
    for (const id of [
      'factsheet',
      'who-uses-cytoscapejs',
      'about',
      'packages',
      'releases',
      'citation',
      'publications',
      'funding',
      'cytoscape-consortium',
      'license',
    ])
      expect(ids(intro.html)).to.include(`intro/${id}`);
    expect(links(intro.html)).to.include('/docs/migration/');
    expect(links(intro.html)).to.include('https://cytoscapeconsortium.org/');
    expect(links(intro.html)).to.include(
      'https://pubmed.ncbi.nlm.nih.gov/26415722/',
    );
    expect(links(intro.html)).to.include(
      'https://pubmed.ncbi.nlm.nih.gov/36645249/',
    );
    expect(intro.html).to.contain('historical');
  });
  it('uses actual callability for every member heading', () => {
    for (const member of members) {
      const page = site.memberPages.find((page) => page.name === member.name);
      for (const call of page.calls)
        expect(textContent(page.html), member.name).to.contain(call.text);
    }
    const recipes = site.guides.find((guide) => guide.id === 'recipes');
    expect(links(recipes.html)).to.include('/docs/api/cy.add/');
  });
});

// Compare every emitted guide rather than a hand-picked set of examples.
describe('reviewed reference layout and current contracts', () => {
  it('contains version comparisons in the migration guide only', () => {
    for (const guide of site.guides.filter(
      (guide) => guide.id !== 'migration',
    )) {
      const text = textContent(guide.html);
      expect(text, guide.id).not.to.match(/\bv[34]\b/);
      expect(guide.html, guide.id).not.to.contain('<aside');
    }
    expect(
      site.guides.find((guide) => guide.id === 'migration').html,
    ).to.contain('v3');
  });
  it('never skips a heading level in a guide table of contents', () => {
    for (const guide of site.guides) {
      let previous = 1;
      for (const heading of guide.headings) {
        expect(heading.depth, `${guide.id}: ${heading.text}`).to.be.at.most(
          previous + 1,
        );
        previous = heading.depth;
      }
    }
  });
});

describe('distinct call forms', () => {
  it('exposes every call in the status preview navigation with a real fragment target', () => {
    const preview = apiPage(api, { root: ROOT });
    if (process.env.DOCS_SITE_CONTROL === 'omit-status-call') preview.toc.pop();
    const anchors = new Set(ids(preview.html));
    const actual = preview.toc.filter((entry) => entry.depth === 4);
    const expected = site.memberPages.flatMap((member) => member.calls);
    expect(actual.map(({ text, slug }) => ({ text, slug }))).to.eql(expected);
    for (const entry of actual)
      expect(anchors.has(entry.slug), entry.slug).to.equal(true);
    expect(actual.filter((entry) => entry.text === 'ele.id()')).to.have.length(
      1,
    );
  });
  it('includes every call signature in guide and continuous reference navigation', () => {
    for (const member of site.memberPages) {
      const forms = [
        ...member.html.matchAll(
          /class="call-form-title" id="([^"]+)"[\s\S]*?<code class="call-form-label">([^<]+)<\/code>/g,
        ),
      ];
      const guide = site.guides.find(
        (guide) => guide.id === guideId(member.topic),
      );
      for (const [, anchor, label] of forms) {
        expect(
          guide.headings.find((heading) => decode(heading.slug) === anchor)
            ?.text,
          `${member.name}: guide call link`,
        ).to.equal(decode(label));
        expect(
          site.api.toc.find((heading) => heading.slug === anchor)?.text,
          `${member.name}: reference call link`,
        ).to.equal(decode(label));
      }
    }
  });
  const calls = (name) =>
    [
      ...site.memberPages
        .find((page) => page.name === name)
        .html.matchAll(/<code class="call-form-label">([^<]*?)<\/code>/g),
    ].map((match) => decode(match[1]));
  it('groups built-in and application keys under one single-element data read', () => {
    expect(calls('eles.data')).to.eql([
      'ele.data()',
      'ele.data(key)',
      'eles.data(key, value)',
      'eles.data(patch)',
    ]);
    const html = site.memberPages.find(
      (page) => page.name === 'eles.data',
    ).html;
    expect(html).to.contain('— Built-in field');
    expect(html).to.contain('— Application field');
    expect(
      [...html.matchAll(/class="call-form-title" id="([^"]+)"/g)].length,
    ).to.equal(4);
  });
  it('keeps collection operations plural and distinguishes first-element reads', () => {
    expect(calls('eles.parent')).to.eql(['eles.parent(criterion?)']);
    expect(calls('eles.totalDegree')).to.eql([
      'eles.totalDegree(includeLoops?)',
    ]);
    expect(calls('eles.degree')).to.eql(['ele.degree(includeLoops?)']);
    expect(calls('eles.position')).to.eql([
      'ele.position()',
      'ele.position(dim)',
      'eles.position(position)',
      'eles.position(dim, value)',
    ]);
    expect(calls('eles.removeScratch')).to.eql([
      'eles.removeScratch()',
      'eles.removeScratch(namespace)',
    ]);
    expect(calls('cy.fit')).to.eql(['cy.fit(eles?, padding?, options?)']);
  });
});
