import { esc } from '../../../../scripts/theme.mjs';
import {
  topicDefinitions,
  memberTopic,
  proseHomes,
  relatedTopics,
  validateExplicitMembers,
} from './docs-topics.mjs';

/** Assemble every reading format from the same complete topic assignments. */
export function buildHierarchy(narrative, memberPages, api) {
  const topics = topicDefinitions.map((definition) => ({
    ...definition,
    url: `/docs/${definition.id}/`,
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
      `${byId.get(fragment.topic).url}#${fragment.id}`,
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
  return {
    topics: ordered,
    roots,
    fragments,
    compatibilityIds,
    continuousApiHtml: ordered
      .flatMap((topic) => topic.members.map((name) => articles.get(name)))
      .join('\n'),
  };
}
