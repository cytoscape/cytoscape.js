import { esc } from '../../../../scripts/theme.mjs';
import {
  topicDefinitions,
  memberTopic,
  proseHomes,
  relatedTopics,
  validateExplicitMembers,
} from './docs-topics.mjs';

export function guideId(id) {
  const parts = id.split('/');
  return ['core', 'collection'].includes(parts[0])
    ? parts.slice(0, 2).join('/')
    : parts[0];
}

/** Assemble every reading format from the same complete topic assignments. */
export function buildHierarchy(
  narrative,
  memberPages,
  api,
  { linkProse = (html) => html } = {},
) {
  const topics = topicDefinitions.map((definition) => ({
    ...definition,
    url: `/docs/${guideId(definition.id)}/${definition.id !== guideId(definition.id) ? `#topic-${definition.id.replaceAll('/', '-')}` : ''}`,
    anchor: `topic-${definition.id.replaceAll('/', '-')}`,
    children: [],
    fragments: [],
    members: [],
    compatibilityIds: [],
  }));
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  if (byId.size !== topics.length)
    throw new Error('Duplicate documentation topic');
  for (const topic of topics) {
    if (topic.parent && !byId.has(topic.parent))
      throw new Error(`Missing topic parent: ${topic.parent}`);
    topic.related = (relatedTopics[topic.id] ?? []).map((id) => {
      if (!byId.has(id)) throw new Error(`Unknown related topic: ${id}`);
      const { title, url } = byId.get(id);
      return { id, title, url };
    });
    const visited = new Set([topic.id]);
    let parent = topic.parent;
    while (parent) {
      if (visited.has(parent)) throw new Error(`Topic cycle: ${topic.id}`);
      visited.add(parent);
      parent = byId.get(parent)?.parent;
    }
    if (topic.parent) byId.get(topic.parent).children.push(topic.id);
    topic.path = [...visited]
      .reverse()
      .map((id) => ({ id, title: byId.get(id).title, url: byId.get(id).url }));
  }
  const fragments = [];
  for (const page of narrative) {
    const starts = [...page.html.matchAll(/<h[3-6]\b[^>]*id="([^"]+)"[^>]*>/g)];
    const parts = [
      { id: page.id, start: 0, end: starts[0]?.index ?? page.html.length },
      ...starts.map((match, index) => ({
        id: match[1],
        start: match.index,
        end: starts[index + 1]?.index ?? page.html.length,
      })),
    ];
    for (const part of parts) {
      const home =
        proseHomes[part.id] ??
        (part.id.startsWith('migration/') ? 'migration' : undefined);
      if (!byId.has(home))
        throw new Error(`Unmapped prose fragment: ${part.id} -> ${home}`);
      const fragment = {
        id: part.id,
        source: page.id,
        topic: home,
        html: `${part.id === page.id ? `<span id="${esc(page.id)}"></span>` : ''}${page.html.slice(part.start, part.end)}`,
      };
      fragment.html = linkProse(
        fragment.html,
        byId.get(home).url.split('#')[0],
      );
      fragments.push(fragment);
      byId.get(home).fragments.push(fragment);
    }
  }
  for (const id of Object.keys(proseHomes)) {
    if (!fragments.some((fragment) => fragment.id === id))
      throw new Error(`Unknown prose fragment: ${id}`);
  }
  validateExplicitMembers(new Set(memberPages.map((member) => member.name)));
  for (const member of memberPages) {
    const home = memberTopic(member.namespace, member.group, member.name);
    if (!byId.has(home))
      throw new Error(`Missing member topic: ${member.name} -> ${home}`);
    member.topic = home;
    member.path = byId.get(home).path;
    byId.get(home).members.push(member.name);
  }
  const anchors = new Map(
    fragments.map((fragment) => [
      fragment.id,
      `/docs/${guideId(fragment.topic)}/#${fragment.id}`,
    ]),
  );
  for (const member of memberPages) {
    anchors.set(member.name, `/docs/api/${member.slug}/#${member.name}`);
    for (const [, anchor] of member.html.matchAll(
      /class="call-form-title" id="([^"]+)"/g,
    ))
      anchors.set(anchor, `/docs/api/${member.slug}/#${anchor}`);
    for (const [, alias] of member.html.matchAll(
      /class="alias-anchor" id="([^"]+)"/g,
    ))
      anchors.set(alias, `/docs/api/${member.slug}/#${alias}`);
  }
  function focusedLinks(html) {
    return html.replace(
      /href="(?:\/docs\/(?:reference\/)?)?#([^"]+)"/g,
      (whole, anchor) => {
        const target = anchors.get(anchor);
        return target
          ? `href="${target}"`
          : whole.replace('href="#', 'href="/docs/reference/#');
      },
    );
  }
  for (const fragment of fragments)
    fragment.focusedHtml = focusedLinks(fragment.html);
  for (const member of memberPages) member.html = focusedLinks(member.html);
  const articles = new Map(
    [
      ...api.html.matchAll(
        /<article class="member" id="([^"]+)">[\s\S]*?<\/article>/g,
      ),
    ].map(([html, name]) => [name, html]),
  );
  const compatibilityIds = [...api.html.matchAll(/\bid="([^"]+)"/g)]
    .map((match) => match[1])
    .filter(
      (id) =>
        ![...articles.values()].some((html) => html.includes(`id="${id}"`)),
    );
  for (const id of compatibilityIds) {
    const position = api.toc.findIndex((entry) => entry.slug === id);
    const matches = (member, slug) =>
      member.name === slug || member.calls?.some((call) => call.slug === slug);
    const next = api.toc
      .slice(position + 1)
      .find((entry) =>
        memberPages.some((member) => matches(member, entry.slug)),
      );
    const home =
      memberPages.find((member) => matches(member, next?.slug))?.topic ??
      topics[0].id;
    byId.get(home).compatibilityIds.push(id);
  }
  const roots = topics
    .filter((topic) => !topic.parent)
    .map((topic) => topic.id);
  const ordered = [];
  const visit = (id) => {
    const topic = byId.get(id);
    ordered.push(topic);
    topic.children.forEach(visit);
  };
  roots.forEach(visit);
  // Core and Collection have category pages; all other subjects keep their
  // sections together in long guides with native heading tables of contents.
  const pageIds = ordered
    .filter((topic) => topic.id === guideId(topic.id))
    .map((topic) => topic.id);
  const guides = pageIds.map((id) => {
    const root = byId.get(id);
    const sections = ordered.filter((topic) => guideId(topic.id) === id);
    const html = sections
      .map((topic) => {
        let prose = topic.fragments
          .map((fragment) => fragment.focusedHtml)
          .join('\n');
        prose = prose.replace(
          /<a\b[^>]*class="anchor"[^>]*>[\s\S]*?<\/a>/g,
          '',
        );
        prose = prose.replace(
          /<(\/?)[hH]([3-6])\b/g,
          (_, close, depth) => `<${close}h${Number(depth) - 1}`,
        );
        const topicLevel = Math.min(
          5,
          topic.path.length - root.path.length + 1,
        );
        // A topic's position in the manifest owns its depth. Authored source
        // headings often start at h2 even when moved into a nested topic.
        const firstHeading = /<h([2-6])\b/.exec(prose);
        if (topic.id !== id && firstHeading) {
          const offset = topicLevel - Number(firstHeading[1]);
          prose = prose.replace(
            /<(\/?)h([2-6])\b/g,
            (_, close, depth) =>
              `<${close}h${Math.min(6, Number(depth) + offset)}`,
          );
        }
        const needsHeading = topic.parent && topic.id !== id && !firstHeading;
        const heading = needsHeading
          ? `<h${topicLevel} id="${topic.anchor}">${esc(topic.title)}</h${topicLevel}>`
          : `<span id="${topic.anchor}"></span>`;
        const contracts = topic.members
          .map((name) => {
            const member = memberPages.find((member) => member.name === name);
            let html = member.html.replace(
              /href="\/docs\/api\/([^/]+)\/#([^"]+)"/g,
              (whole, target, anchor) => {
                const home = memberPages.find(
                  (member) => member.name === target,
                )?.topic;
                const page = home && guideId(home);
                return page ? `href="/docs/${page}/#${anchor}"` : whole;
              },
            );

            const level = Math.min(6, topicLevel + 1);
            return (
              `<span id="member-${esc(name)}"></span>` +
              html
                .replace(/<h6\b/g, `<h${level}`)
                .replace(/<\/h6>/g, `</h${level}>`)
            );
          })
          .join('\n');
        return `${heading}${prose}${contracts ? `<div data-pagefind-ignore>${contracts}</div>` : ''}`;
      })
      .join('\n');
    let finalHtml = html;
    const movedSources = {
      queries: 'selectors',
      style: 'style-properties',
      layouts: 'layout-options',
      animations: 'animations',
    };
    const movedFragments = fragments.filter(
      (fragment) =>
        fragment.source === movedSources[id] &&
        guideId(fragment.topic) === 'migration',
    );
    const movedTargets = Object.fromEntries(
      movedFragments.map((fragment) => [
        fragment.id,
        `/docs/migration/#${fragment.id}`,
      ]),
    );
    if (movedFragments.length)
      finalHtml += `<details><summary>Moved sections</summary>${movedFragments.map((fragment) => `<p id="${esc(fragment.id)}"><a href="/docs/migration/#${esc(fragment.id)}">Migration guide</a></p>`).join('')}</details>`;
    if (['core', 'collection'].includes(id)) {
      finalHtml += `<h2 id="function-categories">Function categories</h2><ul>${root.children.map((child) => `<li><a href="${byId.get(child).url}">${esc(byId.get(child).title)}</a> — ${esc(byId.get(child).overview)}</li>`).join('')}</ul>`;
      const moved = ordered.filter((topic) => topic.id.startsWith(`${id}/`));
      finalHtml += `<details><summary>Links from earlier versions of this guide</summary>${moved.map((topic) => `<p id="${topic.anchor}"><a href="${topic.url}">${esc(topic.title)}</a></p>${topic.fragments.flatMap((f) => [...f.html.matchAll(/id="([^"]+)"/g)].map((m) => `<span id="${m[1]}"></span>`)).join('')}${topic.members.map((name) => `<p id="${name}"><span id="member-${name}"></span><a href="${topic.url.split('#')[0]}#member-${name}">${esc(name)}()</a></p>`).join('')}`).join('')}</details>`;
    }
    const headings = [
      ...finalHtml.matchAll(
        /<h([2-6])\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g,
      ),
    ]
      .filter((match) => !match[2].startsWith('member-'))
      .map((match) => ({
        depth: Number(match[1]),
        slug: encodeURIComponent(match[2]),
        text: match[3]
          .replace(/<a\b[^>]*class="anchor"[^>]*>[\s\S]*?<\/a>/g, '')
          .replace(/<[^>]+>/g, ''),
      }));
    return {
      id,
      title: root.title,
      url: root.url,
      overview: root.overview,
      html: finalHtml,
      legacyTargets: ['core', 'collection'].includes(id)
        ? Object.fromEntries(
            ordered
              .filter((topic) => topic.id.startsWith(`${id}/`))
              .flatMap((topic) => [
                [topic.anchor, topic.url],
                ...topic.fragments.flatMap((f) =>
                  [...f.html.matchAll(/id="([^"]+)"/g)].map((m) => [
                    m[1],
                    `${topic.url.split('#')[0]}#${m[1]}`,
                  ]),
                ),
                ...topic.members.flatMap((name) => [
                  [name, `${topic.url.split('#')[0]}#${name}`],
                  [
                    `member-${name}`,
                    `${topic.url.split('#')[0]}#member-${name}`,
                  ],
                ]),
              ]),
          )
        : movedTargets,
      headings,
    };
  });
  for (const topic of ordered) {
    const level = Math.min(5, topic.path.length + 1);
    for (const fragment of topic.fragments) {
      let html = fragment.html.replace(
        /<h([3-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g,
        (whole, depth, attrs, text) =>
          text
            .replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, '')
            .replace(/<[^>]+>/g, '')
            .trim()
            .toLowerCase() === topic.title.toLowerCase()
            ? `<span${attrs}></span>`
            : whole,
      );
      const min = Math.min(
        ...[...html.matchAll(/<h([3-6])\b/g)].map((match) => Number(match[1])),
      );
      fragment.continuousHtml = html.replace(
        /<(\/?)h([3-6])\b/g,
        (_, close, depth) =>
          `<${close}h${Math.min(6, Number(depth) - min + level + 1)}`,
      );
    }
  }
  const sidebar = [
    ...roots.map((id) => {
      const root = byId.get(id);
      return ['core', 'collection'].includes(id)
        ? {
            label: root.title,
            collapsed: false,
            items: [
              { label: 'Overview', link: root.url },
              ...root.children.map((child) => ({
                label: byId.get(child).title,
                link: byId.get(child).url,
              })),
            ],
          }
        : { label: root.title, link: root.url };
    }),
    { label: 'Complete reference', link: '/docs/reference/' },
    { label: 'Archive', link: '/v3/' },
  ];
  return {
    guides,
    sidebar,
    topics: ordered,
    roots,
    fragments,
    compatibilityIds,
    continuousApiHtml: ordered
      .flatMap((topic) =>
        topic.members.map((name) =>
          articles
            .get(name)
            .replace(
              /<(\/?)h6\b/g,
              (_, close) => `<${close}h${Math.min(6, topic.path.length + 2)}`,
            ),
        ),
      )
      .join('\n'),
  };
}
