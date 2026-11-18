import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { generate } from '../../../../scripts/docs-generate.mjs';
import {
  conceptLinks,
  linkDocumentation,
  linkEventLanguage,
} from '../../../../scripts/status/api-links.mjs';
import { apiPage } from '../../../../scripts/status/api-page.mjs';
import {
  callName,
  memberForms,
} from '../../../../scripts/status/api-forms.mjs';
import {
  renderMarkdown,
  slugify,
} from '../../../../scripts/status/markdown.mjs';
import { esc } from '../../../../scripts/theme.mjs';
import { buildHierarchy } from './docs-hierarchy.mjs';

export function memberTitle(name, callable) {
  const displayName = [
    'data',
    'scratch',
    'style',
    'position',
    'relativePosition',
    'renderedPosition',
  ].some((member) => name === `eles.${member}`)
    ? name
    : callName(name, []);
  if (callable === undefined) {
    const member = cached?.apiModel?.sections
      .flatMap((ns) => ns.sections.flatMap((group) => group.fns))
      .find((member) => member.name === name);
    callable = member?.formats[0]?.callable;
  }
  if (callable !== undefined)
    return callable ? `${displayName}()` : displayName;
  return /^(?:event\.(?!preventDefault$|isDefaultPrevented$|stopPropagation$|isPropagationStopped$)|cy\.ready$|eles\.length$|cytoscape\.(?:CancelledError|GpuUnfitError)$)/.test(
    name,
  )
    ? displayName
    : `${displayName}()`;
}

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PAGE_IDS = [
  'intro',
  'getting-started',
  'environments',
  'notation',
  'recipes',
  'core',
  'collection',
  'loading',
  'selectors',
  'style',
  'style-properties',
  'events',
  'layouts',
  'layout-options',
  'animations',
  'exports',
  'extensions',
  'performance',
  'provisional',
  'migration',
];

function sourceRevision(root) {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0)
    throw new Error('Could not resolve documentation source revision.', {
      cause: result.error,
    });
  return result.stdout.trim();
}

/** Map authored source links into the continuous document or repository. */
function linkFor(href, source, sha) {
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(href)) return null;
  if (href.startsWith('/')) return href;

  const [path, fragment] = href.split('#', 2);
  const target =
    path === ''
      ? source
      : posix.normalize(posix.join(posix.dirname(source), path));
  if (target === 'MIGRATING.md')
    return `/docs/migration/${fragment ? `#migration/${fragment}` : ''}`;
  const page = /^documentation\/md\/([^/]+)\.md$/.exec(target);

  if (page && PAGE_IDS.includes(page[1])) {
    return `/docs/reference/#${page[1]}${fragment ? `/${fragment}` : ''}`;
  }

  if (path === '') return null;
  if (target.startsWith('../') || target.startsWith('/')) return null;

  return `https://github.com/cytoscape/cytoscape.js/blob/${sha}/${target}${fragment ? `#${fragment}` : ''}`;
}

/** Keep important notes in the reading flow with a small attention marker. */
function attentionNotes(html) {
  return html.replace(
    /<aside\b[^>]*>([\s\S]*?)<\/aside>/g,
    (_, body) =>
      `<div class="attention-note"><span class="attention-marker" aria-label="Note">*</span>${body}</div>`,
  );
}

function narrativePage(id, root, sha) {
  const source =
    id === 'migration' ? 'MIGRATING.md' : `documentation/md/${id}.md`;
  const rendered = renderMarkdown(readFileSync(join(root, source), 'utf8'), {
    root,
    sha,
    pageFor: (href) => linkFor(href, source, sha),
    sectioned: false,
  });
  const headings = [];
  // The Astro wrapper owns the title and its anchor. Other headings get a
  // document prefix so identical headings in different source files coexist.
  let html = rendered.html.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>\s*/, '');
  html = html.replace(
    /id="([^"]+)"/g,
    (_, local) => `id="${esc(id)}/${local}"`,
  );
  html = html.replace(
    /href="#([^"]+)"/g,
    (_, local) => `href="#${esc(id)}/${local}"`,
  );
  html = html.replace(
    /<h([2-5])\b([^>]*)>([\s\S]*?)<\/h\1>/g,
    (_, depth, attrs, title) => {
      const anchor = /\bid="([^"]+)"/.exec(attrs)?.[1];
      const text = title
        .replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, '')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (anchor) headings.push({ id: anchor, title: text });
      return `<h${Number(depth) + 1}${attrs}>${title}</h${Number(depth) + 1}>`;
    },
  );

  return {
    id,
    title: rendered.title ?? id,
    html: attentionNotes(html),
    headings,
  };
}

function apiDocument(model, root, sha) {
  const rendered = apiPage(model, {
    typeLinks: {
      FilterLike: '/docs/queries/',
      EleFilterFn: '/docs/queries/',
      ElePredicate: '/docs/queries/',
      GroupName: '/docs/notation/#notation/nodes-edges-and-compounds',
      Stylesheet: '/docs/style/',
      LayoutOptions: '/docs/layouts/',
    },
    typeNames: new Set([
      'Core',
      'Collection',
      ...model.types.map((type) => type.name),
    ]),
    root,
    sha,
    pageFor: (href) => linkFor(href, 'documentation/md/core.md', sha),
  });
  const memberIds = new Map();
  const aliases = new Map();
  const slugs = new Map();
  const toc = [];
  const namespaceSlugs = new Map();
  const occupied = new Set(
    model.sections.flatMap((ns) =>
      ns.sections.flatMap((g) => g.fns.map((fn) => fn.name)),
    ),
  );

  for (const ns of model.sections) {
    const namespaceId = slugify(`ns-${ns.name}`, namespaceSlugs);
    toc.push({ depth: 2, text: ns.name, slug: namespaceId });
    for (const group of ns.sections) {
      const groupId = slugify(`${ns.name}-${group.name}`, namespaceSlugs);
      toc.push({ depth: 3, text: group.name, slug: groupId });
      for (const fn of group.fns) {
        memberIds.set(slugify(`${ns.prefix}-${fn.name}`, slugs), fn.name);
        const title = memberTitle(fn.name, fn.formats[0]?.callable);

        toc.push(
          ...memberForms(fn, fn.name).map((form, index) => ({
            depth: 4,
            text: form.call,
            slug: `${fn.name}-call-${index + 1}`,
          })),
        );
        const unique = [];
        for (const alias of fn.pureAliases ?? []) {
          if (occupied.has(alias)) continue;
          occupied.add(alias);
          unique.push(alias);
          toc.push({ depth: 4, text: `${alias} (alias)`, slug: alias });
        }
        aliases.set(fn.name, unique);
      }
    }
  }

  // Share the status renderer, including full overload prose and tags. Only
  // the site shell/heading levels and public anchor spellings differ.
  let html = rendered.html.slice(rendered.html.indexOf('<h1 class="ns"'));
  html = html.replace(
    /\b(id|href)="(#?)([^"]+)"/g,
    (whole, attr, hash, value) => {
      const target = memberIds.get(value);
      return target == null ? whole : `${attr}="${hash}${esc(target)}"`;
    },
  );
  html = html.replace(
    /<article class="member" id="([^"]+)">([\s\S]*?)<\/article>/g,
    (_, id, body) => {
      const aliasAnchors = (aliases.get(id) ?? [])
        .map((alias) => `<span class="alias-anchor" id="${esc(alias)}"></span>`)
        .join('');
      let format = 0;
      const contract = attentionNotes(body).replace(
        /class="format"/g,
        () => `class="format" id="${esc(id)}-format-${++format}"`,
      );
      return `<article class="member" id="${id}">${aliasAnchors}${contract}</article>`;
    },
  );
  html = html.replace(/<h1\b/g, '<h3').replace(/<\/h1>/g, '</h3>');
  html = html.replace(/<h2\b/g, '<h4').replace(/<\/h2>/g, '</h4>');

  return { html, toc, members: rendered.members };
}

/**
 * Read current authored prose and API at build time. Astro consumes the same
 * precomputed JSON so bundling never changes the generator's source root.
 */
let cached;
export function getDocsModel() {
  if (cached) return cached;
  if (process.env.CYTOSCAPE_DOCS_MODEL) {
    return (cached = JSON.parse(
      readFileSync(process.env.CYTOSCAPE_DOCS_MODEL, 'utf8'),
    ));
  }

  const root = ROOT;
  const sha = sourceRevision(root);
  const narrative = PAGE_IDS.map((id) => narrativePage(id, root, sha));
  const model = generate();
  const glossary = narrative.find((page) => page.id === 'notation');
  const entries = [
    {
      name: 'Core',
      descr: 'One graph instance, including its viewport and lifecycle.',
    },
    {
      name: 'Collection',
      descr: 'An ordered set of element handles owned by one core.',
    },
    ...model.types.filter(
      (type) => !['Core', 'Collection'].includes(type.name),
    ),
  ];
  glossary.html += `<dl class="type-glossary">${entries
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(
      (type) =>
        `<dt id="type-${esc(type.name)}"><code>${esc(type.name)}</code> <a href="#type-${esc(type.name)}" aria-label="Permalink to type ${esc(type.name)}">#</a></dt><dd>${esc(type.descr?.split('\n\n')[0] || 'Public type used by the API; see the linked function contract for its fields and behavior.')}</dd>`,
    )
    .join('')}</dl>`;
  const recipeMembers = {
    'add-and-style-a-neighbourhood': [
      'cy.add',
      'cy.batch',
      'eles.data',
      'cy.style',
    ],
    'trace-a-weighted-route': [
      'eles.dijkstra',
      'cy.getElementById',
      'eles.map',
    ],
    'attach-and-remove-a-delegated-listener': [
      'cy.on',
      'cy.off',
      'eles.emit',
      'event.target',
    ],
    'save-graph-data-and-recreate-a-core': [
      'cy.serialize',
      'cytoscape',
      'cy.data',
    ],
  };
  for (const ns of model.sections)
    for (const group of ns.sections)
      for (const fn of group.fns) {
        fn.recipes = Object.entries(recipeMembers)
          .filter(([, members]) => members.includes(fn.name))
          .map(([id]) => ({
            title: id.replaceAll('-', ' '),
            url: `/docs/recipes/#recipes/${id}`,
          }));
      }
  const api = apiDocument(model, root, sha);
  const legacyHashMap = {};
  for (const page of narrative) {
    legacyHashMap[page.id] = `/docs/reference/#${page.id}`;
    if (page.id === 'intro')
      legacyHashMap.introduction = '/docs/reference/#intro';
    // Include retained anchors when a heading has been renamed or removed.
    for (const [, id] of page.html.matchAll(/\bid="([^"]+)"/g))
      legacyHashMap[id] = `/docs/reference/#${id}`;
  }
  for (const entry of api.toc)
    legacyHashMap[entry.slug] = `/docs/reference/#${entry.slug}`;
  for (const ns of model.sections) {
    for (const group of ns.sections) {
      for (const fn of group.fns) {
        legacyHashMap[fn.name] = `/docs/reference/#${fn.name}`;
        for (const alias of fn.pureAliases ?? [])
          legacyHashMap[alias] = `/docs/reference/#${fn.name}`;
      }
    }
  }

  // v3-only anchors keep their versioned meaning rather than silently
  // landing on a different v4 contract. The checked-in archive is unchanged.
  const archive = readFileSync(
    join(root, 'v3/documentation/index.html'),
    'utf8',
  );
  for (const match of archive.matchAll(/\bid="([^"]+)"/g)) {
    const id = match[1];
    legacyHashMap[id] ??= `/v3/#${id}`;
  }

  const articles = new Map(
    [
      ...api.html.matchAll(
        /<article class="member" id="([^"]+)">[\s\S]*?<\/article>/g,
      ),
    ].map(([html, name]) => [name, html]),
  );
  const memberPages = model.sections.flatMap((ns) =>
    ns.sections.flatMap((group) =>
      group.fns.map((fn) => {
        const article = articles.get(fn.name);
        if (!article)
          throw new Error(`Missing rendered API contract: ${fn.name}`);
        return {
          name: fn.name,
          calls: memberForms(fn, fn.name).map((form, index) => ({
            text: form.call,
            slug: `${fn.name}-call-${index + 1}`,
          })),
          summary:
            fn.formats[0]?.descr
              ?.replace(/<[^>]+>/g, '')
              .replace(/\{@link\s+([^}]+)\}/g, '$1')
              .replace(/\s+/g, ' ')
              .trim() ?? '',
          namespace: ns.name,
          group: group.name,
          slug: fn.name,
          html: article.replace(
            /href="#([^"]+)"/g,
            'href="/docs/reference/#$1"',
          ),
        };
      }),
    ),
  );

  const names = new Map(
    memberPages.map((member) => [member.name, `/docs/api/${member.slug}/`]),
  );
  const types = new Set([
    'Core',
    'Collection',
    ...model.types.map((type) => type.name),
  ]);
  const hierarchy = buildHierarchy(narrative, memberPages, api, {
    linkProse: (html, page) =>
      linkDocumentation(
        page === '/docs/events/' ? html : linkEventLanguage(html),
        { names, types, concepts: conceptLinks, page },
      ),
  });

  return (cached = {
    ...hierarchy,
    narrative,
    api,
    apiModel: model,
    memberPages,
    legacyHashMap,
    version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      .version,
    sourceRevision: sha,
  });
}
