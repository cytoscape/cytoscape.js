import { expect } from 'chai';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

import { generate } from '../../scripts/docs-generate.mjs';
import { getDocsModel } from '../../documentation/site/src/lib/docs-model.mjs';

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
    markdown.parse(String(prose).replace(/\{@link\s+([^}]+)\}/g, '$1')),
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
      expect(
        [...article.matchAll(/\bclass="[^"]*\bformat\b/g)].length,
        `${member.name} lost an overload`,
      ).to.equal(member.formats.length);
      const signatures = [
        ...article.matchAll(/\bclass="signature"[^>]*>([\s\S]*?)<\/p>/g),
      ].map((match) => textContent(match[1]).replace(/\s+/g, ''));

      expect(signatures, `${member.name} lost its parameter signatures`).to.eql(
        member.formats.map((format) =>
          format.args.length
            ? `${member.name}(${format.args.map((arg) => arg.name).join(',')})`.replace(
                /\s+/g,
                '',
              )
            : member.name,
        ),
      );

      const text = textContent(article);

      for (const format of member.formats) {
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

      for (const field of ['returns', 'throws', 'see', 'pureAliases']) {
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
      expect(page.html).to.equal(
        article.replace(/href="#([^\"]+)"/g, 'href="/docs/#$1"'),
      );
      expect(page.slug).to.match(/^[a-zA-Z0-9_.-]+$/);
    }
  });

  it('renders every authored page and keeps provisional notices visible', () => {
    const authored = readdirSync(join(ROOT, 'documentation/md')).filter(
      (name) => name.endsWith('.md'),
    );

    expect(authored.length).to.be.at.least(18);
    expect(site.narrative.length).to.equal(authored.length);
    const html = site.narrative.map((page) => page.html).join('\n');
    const expectedNotices = authored.reduce(
      (count, name) =>
        count +
        (
          readFileSync(join(ROOT, 'documentation/md', name), 'utf8').match(
            /TODO_PROVISIONAL/g,
          ) ?? []
        ).length,
      0,
    );

    expect(expectedNotices).to.be.greaterThan(5);
    expect(
      (textContent(html).match(/TODO_PROVISIONAL/g) ?? []).length,
    ).to.equal(expectedNotices);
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
      if (href.startsWith('#') || href.startsWith('/docs/#')) {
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

        expect(href, `no legacy mapping for ${name}`).to.match(/^\/docs\/#.+/);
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
