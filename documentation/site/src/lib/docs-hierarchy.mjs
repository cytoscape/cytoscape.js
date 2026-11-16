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
export function buildHierarchy(narrative, memberPages, api) {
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
    const starts = [...page.html.matchAll(/<h[3-4]\b[^>]*id="([^"]+)"[^>]*>/g)];
    const parts = [
      { id: page.id, start: 0, end: starts[0]?.index ?? page.html.length },
      ...starts.map((match, index) => ({
        id: match[1],
        start: match.index,
        end: starts[index + 1]?.index ?? page.html.length,
      })),
    ];
    for (const part of parts) {
      const home = proseHomes[part.id];
      if (!byId.has(home))
        throw new Error(`Unmapped prose fragment: ${part.id} -> ${home}`);
      const fragment = {
        id: part.id,
        source: page.id,
        topic: home,
        html: `${part.id === page.id ? `<span id="${esc(page.id)}"></span>` : ''}${page.html.slice(part.start, part.end)}`,
      };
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
    for (const [, alias] of member.html.matchAll(
      /class="alias-anchor" id="([^"]+)"/g,
    ))
      anchors.set(alias, `/docs/api/${member.slug}/#${alias}`);
  }
  function focusedLinks(html) {
    return html.replace(/href="(?:\/docs\/)?#([^"]+)"/g, (whole, anchor) => {
      const target = anchors.get(anchor);
      return target
        ? `href="${target}"`
        : whole.replace('href="#', 'href="/docs/#');
    });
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
    const next = api.toc
      .slice(position + 1)
      .find((entry) =>
        memberPages.some((member) => member.name === entry.slug),
      );
    const home =
      memberPages.find((member) => member.name === next?.slug)?.topic ??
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
        const needsHeading =
          topic.parent && topic.id !== id && !/<h[2-6]\b/.test(prose);
        const heading = needsHeading
          ? `<h${Math.min(3, topic.path.length)} id="${topic.anchor}">${esc(topic.title)}</h${Math.min(3, topic.path.length)}>`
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
            html = html.replace(
              /<a\b[^>]*class="anchor"[^>]*>[\s\S]*?<\/a>/g,
              '',
            );
            const level = ['core', 'collection'].includes(id.split('/')[0])
              ? 2
              : Math.min(4, topic.path.length + 1);
            return html
              .replace(/<h5>/, `<h${level} id="member-${esc(name)}">`)
              .replace('</h5>', `</h${level}>`);
          })
          .join('\n');
        return `${heading}${prose}${contracts ? `<div data-pagefind-ignore>${contracts}</div>` : ''}`;
      })
      .join('\n');
    let finalHtml = html;
    if (['core', 'collection'].includes(id)) {
      finalHtml += `<h2 id="function-categories">Function categories</h2><ul>${root.children.map((child) => `<li><a href="${byId.get(child).url}">${esc(byId.get(child).title)}</a> — ${esc(byId.get(child).overview)}</li>`).join('')}</ul>`;
      const moved = ordered.filter((topic) => topic.id.startsWith(`${id}/`));
      finalHtml += `<details><summary>Links from earlier versions of this guide</summary>${moved.map((topic) => `<p id="${topic.anchor}"><a href="${topic.url}">${esc(topic.title)}</a></p>${topic.fragments.flatMap((f) => [...f.html.matchAll(/id="([^"]+)"/g)].map((m) => `<span id="${m[1]}"></span>`)).join('')}${topic.members.map((name) => `<p id="${name}"><span id="member-${name}"></span><a href="${topic.url.split('#')[0]}#member-${name}">${esc(name)}()</a></p>`).join('')}`).join('')}</details>`;
    }
    const headings = [
      ...finalHtml.matchAll(
        /<h([2-6])\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g,
      ),
    ].map((match) => ({
      depth: Number(match[1]),
      slug: encodeURIComponent(match[2]),
      text: match[3].replace(/<[^>]+>/g, ''),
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
        : {},
      headings,
    };
  });
  const sidebar = [
    ...roots.map((id) => {
      const root = byId.get(id);
      return ['core', 'collection'].includes(id)
        ? {
            label: root.title,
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
    { label: 'v3 archive', link: '/v3/' },
  ];
  return {
    guides,
    sidebar,
    topics: ordered,
    roots,
    fragments,
    compatibilityIds,
    continuousApiHtml: ordered
      .flatMap((topic) => topic.members.map((name) => articles.get(name)))
      .join('\n'),
  };
}
