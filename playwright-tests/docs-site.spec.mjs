import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getDocsModel,
  memberTitle,
} from '../documentation/site/src/lib/docs-model.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = join(ROOT, 'site');
// This reads the current sources independently of the build's precomputed
// JSON. Comparing full member text catches stale output with unchanged counts.
const current = getDocsModel();

// Reproduce a build that dropped the client initializers (the package's
// sideEffects:false once caused precisely this). Actual browser interaction,
// not the presence of script source text, must make the gate fail.
test.beforeEach(async ({ page }) => {
  const control = process.env.DOCS_SITE_BROWSER_CONTROL;
  if (!['disable-initializers', 'fragment-notation'].includes(control)) return;
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const original = await response.text();
    const body =
      control === 'fragment-notation'
        ? original.replace(
            /<h2\b[^>]*id="notation\/[^"]+"[^>]*>[\s\S]*?<\/h2>/g,
            '',
          )
        : original.replace(
            /<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/g,
            '',
          );

    await route.fulfill({ response, body });
  });
});

test('the built reference contains every current API contract', async ({
  page,
}) => {
  await page.goto('/docs/reference/');
  const actual = await page.locator('article.member').evaluateAll((articles) =>
    articles.map((article) => {
      const copy = article.cloneNode(true);
      copy
        .querySelectorAll('button, script, style')
        .forEach((node) => node.remove());
      copy
        .querySelectorAll('.ec-line .code')
        .forEach((line) => line.append('\n'));
      return {
        id: article.id,
        text: copy.textContent.replace(/\s+/g, ' ').trim(),
        formats: article.querySelectorAll('.format').length,
      };
    }),
  );
  const expected = await page.evaluate((html) => {
    const document = new DOMParser().parseFromString(html, 'text/html');

    return [...document.querySelectorAll('article.member')].map((article) => ({
      id: article.id,
      text: article.textContent.replace(/\s+/g, ' ').trim(),
      formats: article.querySelectorAll('.format').length,
    }));
  }, current.continuousApiHtml);

  expect(actual.length).toBeGreaterThan(300);
  expect(actual).toEqual(expected);
  await page.screenshot({ path: '/tmp/docs-desktop.png' });
});

test('the complete reference remains readable without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();

  try {
    await page.goto('http://127.0.0.1:3336/docs/reference/');
    await expect(page.locator('article.member')).toHaveCount(
      current.api.members,
    );
    await expect(
      page.getByRole('heading', { name: 'Getting started', exact: true }),
    ).toBeVisible();
    await page.locator('[id="cy.on"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[id="cy.on"]')).toBeVisible();
    expect(await page.locator('body').innerText()).toContain(
      'SVG export and export resource-warning reports are not available',
    );
    expect(await page.locator('[id="cy.addListener"]').count()).toBe(1);
  } finally {
    await context.close();
  }
});

test('Starlight search discovers individual API pages', async ({ page }) => {
  await page.goto('/docs/reference/');
  await page.getByRole('button', { name: /search/i }).click();
  const search = page.getByRole('textbox');
  await search.fill('dijkstra');
  const result = page.locator(
    '.pagefind-ui__result-link[href="/docs/api/eles.dijkstra/"]',
  );
  await expect(result).toBeVisible({ timeout: 15_000 });
  await expect(
    page.locator('.pagefind-ui__result-link[href="/docs/"]'),
  ).toHaveCount(0);
  await result.click();
  await expect(page).toHaveURL(/\/docs\/api\/eles\.dijkstra\/$/);
  await expect(page.locator('article.member')).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-member.png' });
});

test('typed contracts have working permalinks, expanded groups and narrow tables', async ({
  browser,
}) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({
      javaScriptEnabled,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    try {
      await page.goto('http://127.0.0.1:3336/docs/core/viewport/');
      const pan = page.locator('article[id="cy.pan"]');
      await expect(pan.locator('.call-form-label').first()).toHaveText(
        'cy.pan()',
      );
      await expect(pan.locator('.call-form-label').nth(1)).toHaveText(
        'cy.pan(pan)',
      );
      const permalink = pan.getByRole('link', {
        name: 'Permalink to cy.pan()',
        exact: true,
      });
      await permalink.click();
      await expect(page).toHaveURL(/#cy\.pan-call-1$/);
      await expect(pan.locator('table').first()).toContainText('Position');
      await expect(
        pan.getByRole('link', { name: 'Position', exact: true }).first(),
      ).toHaveAttribute('href', '/docs/notation/#type-Position');
      expect(
        await page.locator('body').evaluate((element) => element.scrollWidth),
      ).toBeLessThanOrEqual(390);
      await page.screenshot({
        path: `/tmp/reference-mobile-${javaScriptEnabled ? 'js' : 'nojs'}.png`,
      });
      await page.goto('http://127.0.0.1:3336/docs/style/');
      const grouped = page.locator('td').filter({ has: page.locator('br') });
      expect(await grouped.count()).toBeGreaterThan(10);
      await expect(grouped.first().locator('code').first()).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test('native Core and Collection groups are expanded and keyboard collapsible', async ({
  page,
}) => {
  await page.goto('/docs/core/viewport/');
  for (const title of ['Core', 'Collection']) {
    const details = page
      .locator('nav.sidebar details')
      .filter({ has: page.locator('summary', { hasText: title }) })
      .first();
    await expect(details).toHaveAttribute('open', '');
    await details.locator('summary').press('Enter');
    await expect(details).not.toHaveAttribute('open', '');
    await details.locator('summary').press('Enter');
    await expect(details).toHaveAttribute('open', '');
  }
});

test('browser-only source examples mount and export real images', async ({
  page,
}) => {
  await page.goto('/');
  await page.addScriptTag({ path: join(ROOT, 'build/cytoscape.umd.js') });
  const members = current.apiModel.sections.flatMap((ns) =>
    ns.sections.flatMap((group) => group.fns),
  );
  const snippets = Object.fromEntries(
    ['cy.mount', 'cy.png', 'cy.jpg'].map((name) => [
      name,
      members.find((member) => member.name === name).formats[0].examples[0],
    ]),
  );
  const result = await page.evaluate(async (snippets) => {
    const container = document.createElement('div');
    container.id = 'graph';
    container.style.cssText = 'width:400px;height:300px';
    document.body.append(container);
    const cy = window.cytoscape({
      headless: true,
      renderer: { backend: 'webgpu' },
      elements: [{ data: { id: 'a' } }],
    });
    const outputs = [];
    const AsyncFunction = Object.getPrototypeOf(
      async function () {},
    ).constructor;
    try {
      for (const name of ['cy.mount', 'cy.png', 'cy.jpg'])
        await new AsyncFunction('cy', 'console', snippets[name])(cy, {
          log: (value) => outputs.push(value),
        });
      return { mounted: cy.container() === container, outputs };
    } finally {
      cy.destroy();
      container.remove();
    }
  }, snippets);
  expect(result).toEqual({
    mounted: true,
    outputs: ['image/png', 'image/jpeg'],
  });
});

test('mobile static navigation works without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:3336/docs/introduction/');
    await page.locator('main a[href="/docs/api/"]').first().click();
    await page.locator('main a[href="/docs/api/eles.dijkstra/"]').click();
    await expect(page).toHaveURL(/\/docs\/api\/eles\.dijkstra\/$/);
    await expect(page.locator('article.member')).toBeVisible();
    await expect(
      page
        .getByRole('heading', { name: 'eles.dijkstra(options)', exact: true })
        .first(),
    ).toBeVisible();
    expect(await page.locator('body').innerText()).toContain('Dijkstra');
    await page.screenshot({ path: '/tmp/docs-mobile-nojs.png' });
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((element) => element.getBoundingClientRect().right > 391)
        .slice(-8)
        .map(
          (element) =>
            `${element.tagName}.${element.className}: ${element.getBoundingClientRect().width}`,
        ),
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      overflow.join('\n'),
    ).toBeLessThanOrEqual(390);
  } finally {
    await context.close();
  }
});

test('focused pages show topic ancestors and static active context', async ({
  page,
}) => {
  const examples = [
    ['cy.zoom', ['Core', 'Viewport manipulation', 'Pan, zoom, fit and bounds']],
    [
      'eles.neighborhood',
      ['Collection', 'Traversing', 'Incidence and neighbourhood'],
    ],
    [
      'ctx.finish',
      ['Extensions', 'Layout context', 'Writing positions and finishing'],
    ],
    ['event.type', ['Events', 'Event object', 'Payload and state']],
    ['ani.play', ['Animations', 'Animation handle']],
    ['layout.run', ['Layouts', 'Layout handle']],
  ];
  for (const [member, path] of examples) {
    await page.goto(`/docs/api/${member}/`);
    const breadcrumbs = page.getByRole('navigation', {
      name: 'Breadcrumb',
      exact: true,
    });
    for (const part of path) await expect(breadcrumbs).toContainText(part);
    await expect(breadcrumbs.locator('[aria-current="page"]')).toHaveText(
      member,
    );
    await expect(breadcrumbs.locator('a').first()).toHaveAttribute(
      'href',
      `/docs/${current.memberPages.find((entry) => entry.name === member).topic.split('/')[0]}/`,
    );
  }
});

test('long guides contain their prose and native RHS headings', async ({
  page,
}) => {
  for (const id of [
    'notation',
    'getting-started',
    'queries',
    'style',
    'events',
    'layouts',
    'animations',
    'extensions',
    'performance',
    'provisional',
  ]) {
    const guide = current.guides.find((guide) => guide.id === id);
    await page.goto(guide.url);
    const article = page.locator('.sl-markdown-content');
    for (const heading of guide.headings.filter(
      (heading) => heading.depth <= 4,
    )) {
      await expect(
        article.locator(`[id="${decodeURIComponent(heading.slug)}"]`),
      ).toHaveCount(1);
      await expect(
        page.locator(`starlight-toc a[href="#${heading.slug}"]`),
      ).toHaveCount(1);
    }
    const late = guide.headings.filter((heading) => heading.depth <= 4).at(-1);
    await page.locator(`starlight-toc a[href="#${late.slug}"]`).click();
    await expect(page).toHaveURL(
      `${guide.url === '' ? '' : 'http://127.0.0.1:3336'}${guide.url}#${late.slug}`,
    );
    await expect(
      article.locator(`[id="${decodeURIComponent(late.slug)}"]`),
    ).toBeInViewport();
  }
  await page.goto('/docs/notation/');
  await page.screenshot({ path: '/tmp/docs-correction-notation-viewport.png' });
  await page.screenshot({
    path: '/tmp/docs-correction-notation-full.png',
    fullPage: true,
  });
  const source = current.narrative.find(
    (narrative) => narrative.id === 'notation',
  );
  await expect(page.locator('.sl-markdown-content h2')).toHaveCount(
    source.headings.length,
  );
  // A short viewport allows the final heading to reach Starlight's native
  // intersection band; a tall viewport reaches the document bottom first.
  await page.setViewportSize({ width: 1280, height: 500 });
  await page
    .locator('starlight-toc a[href="#notation%2Fjson-schemas"]')
    .click();
  await expect(page.locator('h2[id="notation/json-schemas"]')).toBeInViewport();
  await expect(
    page.locator('starlight-toc a[href="#notation%2Fjson-schemas"]'),
  ).toHaveAttribute('aria-current', 'true');
  await page.screenshot({
    path: '/tmp/docs-correction-notation-late-heading.png',
  });
  const sidebar = page.locator('#starlight__sidebar');
  for (const entry of current.sidebar) {
    if (entry.items) {
      for (const item of entry.items)
        await expect(sidebar.locator(`a[href="${item.link}"]`)).toBeVisible();
    } else
      await expect(sidebar.locator(`a[href="${entry.link}"]`)).toBeVisible();
  }
  await expect(sidebar.locator('a[href^="/docs/api/"]')).toHaveCount(0);
  await expect(
    page.locator('.docs-navigation, .docs-tree, .docs-browse'),
  ).toHaveCount(0);
});

test('Core and Collection expose full contracts and member links in the native RHS', async ({
  page,
}) => {
  for (const id of ['core', 'collection']) {
    const category = id === 'core' ? 'core/viewport' : 'collection/algorithms';
    await page.goto(`/docs/${category}/`);
    const expected = current.memberPages.filter(
      (member) =>
        member.topic === category || member.topic.startsWith(`${category}/`),
    );
    await expect(page.locator('article.member')).toHaveCount(expected.length);
    for (const member of expected)
      await expect(
        page.locator(`starlight-toc a[href="#${member.calls[0].slug}"]`),
      ).toHaveCount(1);
    const name = id === 'core' ? 'cy.zoom' : 'eles.dijkstra';
    await page.locator(`starlight-toc a[href="#${name}-call-1"]`).click();
    await expect(page.locator(`article.member[id="${name}"]`)).toBeInViewport();
    await expect(
      page.locator(`article.member[id="${name}"] .format`).first(),
    ).toBeVisible();
    await page.screenshot({ path: `/tmp/docs-correction-${id}.png` });
  }
});

test('guide anchors, member links and continuous compatibility remain reachable', async ({
  page,
}) => {
  await page.goto('/docs/core/viewport/');
  await page
    .locator('starlight-toc a[href="#core%2Fpan-zoom-fit-and-bounds"]')
    .click();
  await expect(
    page.locator('h2[id="core/pan-zoom-fit-and-bounds"]'),
  ).toBeInViewport();
  await page.locator('starlight-toc a[href="#cy.zoom-call-1"]').click();
  await expect(page.locator('article.member[id="cy.zoom"]')).toBeInViewport();
  await page.goto('/docs/reference/#cy.zoom');
  await expect(page.locator('[id="cy.zoom"]')).toBeVisible();
  for (const id of [
    'selectors',
    'selectors/state-structure-and-data-tests',
    'ns-core',
    'core-animation-viewport',
  ]) {
    if (!current.legacyHashMap[id]) continue;
    await page.goto(`/docs/reference/#${id}`);
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
});

test('native mobile navigation and heading links work with JavaScript', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/queries/');
  const menu = page.getByRole('button', { name: /menu/i });
  await menu.focus();
  await page.keyboard.press('Enter');
  const sidebar = page.locator('#starlight__sidebar');
  await expect(sidebar).toBeVisible();
  await sidebar.locator('a[href="/docs/notation/"]').click();
  await expect(
    page.getByRole('heading', { name: 'Notation & glossary', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-correction-mobile.png' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('every individual API page carries its complete current contract', async ({
  request,
  page,
}) => {
  for (const member of current.memberPages) {
    const response = await request.get(`/docs/api/${member.slug}/`);
    expect(response.ok(), member.name).toBe(true);
    const html = await response.text();
    const comparison = await page.evaluate(
      ({ html, expected }) => {
        const text = (source) => {
          const doc = new DOMParser().parseFromString(source, 'text/html');
          const article = doc.querySelector('article.member');
          article
            .querySelectorAll('.call-form-title')
            .forEach((node) => node.remove());
          for (const node of article.querySelectorAll('button, script, style'))
            node.remove();
          const code = [...article.querySelectorAll('pre')].map(
            (pre, index) => {
              const lines = [...pre.querySelectorAll('.ec-line .code')];
              const source = lines.length
                ? lines.map((line) => line.textContent).join('\n')
                : pre.textContent;
              pre.textContent = `CODE_BLOCK_${index}`;
              return source.replace(/\r\n/g, '\n').trim();
            },
          );
          return {
            prose: article.textContent.replace(/\s+/g, ' ').trim(),
            code,
          };
        };
        return { actual: text(html), expected: text(expected) };
      },
      { html, expected: member.html },
    );
    expect(comparison.actual, member.name).toEqual(comparison.expected);
    expect(html).toContain(`<title>${member.name} — Cytoscape.js API</title>`);
    expect(html).toContain('name="description"');
  }
});

test('discovery outputs retain the API model and link every member', async ({
  request,
}) => {
  const json = await (await request.get('/docs/api.json')).json();
  expect(json.sections).toEqual(current.apiModel.sections);
  expect(json.sourceRevision).toEqual(current.sourceRevision);
  const index = await (await request.get('/docs/llms.txt')).text();
  for (const member of current.memberPages) {
    expect(json.pages).toContainEqual({
      name: member.name,
      url: `/docs/api/${member.slug}/`,
      topicPath: member.path.map((part) => part.title),
    });
    expect(index).toContain(`[${member.name}](api/${member.slug}/)`);
  }
});

test('legacy root links keep current aliases and v3-only contracts reachable', async ({
  page,
}) => {
  await page.goto('/#cy.addListener');
  await expect(page).toHaveURL(/\/docs\/reference\/#cy\.on$/);
  await expect(page.locator('[id="cy.on"]')).toBeVisible();
  await page.goto('/#cy.delay');
  await expect(page).toHaveURL(/\/v3\/#cy\.delay$/);
  expect(await page.locator('[id="cy.delay"]').count()).toBeGreaterThan(0);
});

test('every local HTML and CSS asset is present in the complete artifact', () => {
  const missing = [];
  let checked = 0;

  for (const file of readdirSync(OUTPUT, { recursive: true })) {
    if (!/\.(?:html|css)$/.test(file)) continue;
    const source = readFileSync(join(OUTPUT, file), 'utf8');
    const references = [];

    if (file.endsWith('.html')) {
      // Parse real tags, not the escaped <img src="..."> code examples.
      for (const [tag] of source.matchAll(/<[a-z][^>]*>/gi)) {
        for (const [, href] of tag.matchAll(
          /\b(?:href|src)\s*=\s*["']([^"']+)["']/g,
        ))
          references.push(href);
        for (const [, style] of tag.matchAll(/\bstyle\s*=\s*"([^"]+)"/g))
          for (const [, href] of style.matchAll(
            /url\(\s*["']?([^"')\s]+)["']?\s*\)/g,
          ))
            references.push(href);
      }
    } else {
      for (const [, href] of source.matchAll(
        /url\(\s*["']?([^"')\s]+)["']?\s*\)/g,
      ))
        references.push(href);
    }

    for (const href of references) {
      if (/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(href)) continue;
      const pathname = decodeURIComponent(href.split(/[?#]/)[0]).replace(
        /&amp;/g,
        '&',
      );
      if (!pathname) continue;
      checked++;
      const target = pathname.startsWith('/')
        ? join(OUTPUT, pathname)
        : resolve(dirname(join(OUTPUT, file)), pathname);

      if (!existsSync(target) && !existsSync(join(target, 'index.html')))
        missing.push(`${file}: ${href}`);
    }
  }

  expect(checked).toBeGreaterThan(200);
  expect(missing).toEqual([]);
  const bundle = readFileSync(
    join(ROOT, 'v3/documentation/js/cytoscape.min.js'),
  );

  for (const alias of [
    'v3/demos/cytoscape.js/build/cytoscape.js',
    'build/cytoscape.umd.js',
  ]) {
    expect(readFileSync(join(OUTPUT, alias)).equals(bundle)).toBe(true);
  }
});

test('Queries and landing page share usable neutral styling', async ({
  page,
}) => {
  await page.goto('/docs/queries/');
  await expect(page.locator('.sl-markdown-content table')).toHaveCount(2);
  await expect(page.locator('main aside')).toHaveCount(0);
  await page.screenshot({ path: '/tmp/docs-refined-queries.png' });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Lorem ipsum dolor sit amet/ }),
  ).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-refined-home-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/docs-refined-home-mobile.png' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('old Core and Collection guide hashes lead to current contracts', async ({
  page,
  browser,
}) => {
  for (const [root, name, category] of [
    ['core', 'cy.zoom', 'core/viewport'],
    ['collection', 'eles.dijkstra', 'collection/algorithms'],
  ]) {
    await page.goto(`/docs/${root}/#member-${name}`);
    await expect(page).toHaveURL(
      new RegExp(`/docs/${category}/#member-${name.replaceAll('.', '\\.')}$`),
    );
    await expect(page.locator(`article.member[id="${name}"]`)).toBeVisible();
  }
  const context = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await context.newPage();
  try {
    await staticPage.goto('http://127.0.0.1:3336/docs/core/#member-cy.zoom');
    const details = staticPage
      .locator('details')
      .filter({ hasText: 'Links from earlier versions of this guide' });
    if ((await details.getAttribute('open')) === null)
      await details.locator('summary').click();
    await expect(
      details.locator('a[href="/docs/core/viewport/#member-cy.zoom"]'),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('search finds a spelling alias and a task concept', async ({ page }) => {
  for (const [query, href] of [
    ['cy.centre', '/docs/api/cy.center/'],
    ['weighted route', '/docs/recipes/'],
  ]) {
    await page.goto('/docs/introduction/');
    await page.getByRole('button', { name: /search/i }).click();
    await page.getByRole('textbox').fill(query);
    await expect(
      page.locator(`.pagefind-ui__result-link[href="${href}"]`),
    ).toBeVisible();
    await page.getByRole('textbox').press('Escape');
  }
});

test('root groups match top-level links and only children are indented', async ({
  browser,
}) => {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    const page = await context.newPage();
    try {
      await page.goto('http://127.0.0.1:3336/docs/introduction/');
      if (width < 800)
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
      if (process.env.DOCS_SITE_BROWSER_CONTROL === 'sidebar-group-inset')
        await page.addStyleTag({
          content:
            'nav.sidebar .top-level > li > details { padding: 8px !important; } nav.sidebar summary.entry-title { font-size: .75rem !important; color: #888 !important; }',
        });
      const measured = await page
        .locator('nav.sidebar .top-level')
        .evaluate((ul) => {
          const keys = [
            'fontFamily',
            'fontSize',
            'fontWeight',
            'lineHeight',
            'color',
            'paddingTop',
            'paddingRight',
            'paddingBottom',
            'paddingLeft',
            'marginTop',
            'marginRight',
            'marginBottom',
            'marginLeft',
            'height',
          ];
          const sample = (el) => ({
            styles: Object.fromEntries(
              keys.map((key) => [key, getComputedStyle(el)[key]]),
            ),
            x: el.getBoundingClientRect().x,
            y: el.getBoundingClientRect().y,
          });
          const normal = ul.querySelector(
            ':scope > li > a[href="/docs/getting-started/"]',
          );
          const normalGap =
            normal.parentElement.getBoundingClientRect().top -
            normal.parentElement.previousElementSibling.getBoundingClientRect()
              .bottom;
          return {
            normal: sample(normal),
            normalGap,
            groups: [...ul.querySelectorAll(':scope > li > details')].map(
              (details) => {
                const summary = details.querySelector('summary');
                const li = details.parentElement;
                return {
                  ...sample(summary),
                  open: details.open,
                  label: summary.textContent.trim(),
                  childX: details.querySelector('a').getBoundingClientRect().x,
                  gap:
                    li.getBoundingClientRect().top -
                    li.previousElementSibling.getBoundingClientRect().bottom,
                  summaryInset:
                    summary.getBoundingClientRect().top -
                    li.getBoundingClientRect().top,
                };
              },
            ),
          };
        });
      expect(measured.groups.map((group) => group.label)).toEqual([
        'Core',
        'Collection',
      ]);
      for (const group of measured.groups) {
        expect(group.styles, `${width}px ${group.label}`).toEqual(
          measured.normal.styles,
        );
        expect(group.x).toBe(measured.normal.x);
        expect(group.gap).toBe(measured.normalGap);
        expect(group.summaryInset).toBe(0);
        expect(group.childX - group.x).toBe(16);
        expect(group.open).toBe(true);
      }
      await expect(
        page
          .locator('header')
          .getByRole('link', { name: 'GitHub', exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('header').getByRole('link', { name: 'npm', exact: true }),
      ).toBeVisible();
      await expect(
        page
          .locator('header')
          .getByRole('link', { name: 'GitHub', exact: true }),
      ).toHaveAttribute('href', 'https://github.com/cytoscape/cytoscape.js');
      await expect(
        page.locator('header').getByRole('link', { name: 'npm', exact: true }),
      ).toHaveAttribute('href', 'https://www.npmjs.com/package/cytoscape');
      await page.screenshot({
        path: `/tmp/review-sidebar-${width === 390 ? 'mobile' : 'desktop'}.png`,
      });
    } finally {
      await context.close();
    }
  }
});

test('introduction has project context and consistent public headings across formats', async ({
  page,
}) => {
  await page.goto('/docs/introduction/');
  for (const title of [
    'Factsheet',
    'Who uses Cytoscape.js',
    'About',
    'Packages',
    'Releases',
    'Citation',
    'Publications',
    'Funding',
    'Cytoscape Consortium',
    'License',
  ]) {
    await expect(
      page.locator('main').getByRole('heading', { name: title, exact: true }),
    ).toHaveCount(1);
    await expect(
      page.locator('starlight-toc a').filter({ hasText: title }).first(),
    ).toHaveAttribute('href', /^#/);
  }
  await expect(
    page.locator('main a[href="https://cytoscapeconsortium.org/"]'),
  ).toHaveCount(1);
  await expect(page.locator('main a[href="/docs/migration/"]')).toHaveCount(2);
  await expect(
    page.locator('main a[href="https://pubmed.ncbi.nlm.nih.gov/26415722/"]'),
  ).toHaveCount(3);
  await expect(
    page.locator('main a[href="https://pubmed.ncbi.nlm.nih.gov/36645249/"]'),
  ).toHaveCount(1);
  for (const [member, title] of [
    ['ctx.cy', 'ctx.cy'],
    ['ctx.nodes', 'ctx.nodes'],
    ['layout.options', 'layout.options'],
    ['cy.pan', 'API reference'],
    ['event.isDefaultPrevented', 'event.isDefaultPrevented()'],
  ]) {
    await page.goto(`/docs/api/${member}/`);
    await expect(
      page.getByRole('heading', { level: 1, name: title, exact: true }),
    ).toBeVisible();
    await expect(
      page.locator('article.member .expressive-code'),
    ).not.toHaveCount(0);
  }
  await page.goto('/docs/reference/');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Complete reference',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('article.member')).toHaveCount(395);
  expect(
    await page.locator('article.member .expressive-code').count(),
  ).toBeGreaterThanOrEqual(395);
  await page.goto('/docs/core/annotations/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Authored annotations' }),
  ).toBeVisible();
  await expect(
    page.locator('article.member[id="annotations.attachment"]'),
  ).toContainText('targetPoint');
});

test('reviewed navigation, compact call forms and section hierarchy work on desktop and mobile', async ({
  browser,
}) => {
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    try {
      await page.goto('/docs/collection/traversing/');
      for (const [name, href] of [
        ['Zenodo', 'https://doi.org/10.5281/zenodo.831800'],
        ['Cloudflare', 'https://www.cloudflare.com/'],
      ]) {
        await expect(
          page.getByRole('link', { name, exact: true }),
        ).toHaveAttribute('href', href);
      }
      const edge = page.locator('h2[id="topic-collection-traversing-edges"]');
      await expect(edge).toBeVisible();
      await expect(
        edge.getByRole('link', { name: 'Permalink to Edge relations' }),
      ).toHaveAttribute('href', '#topic-collection-traversing-edges');
      await expect(
        page.locator('article[id="eles.edgesWith"] .call-form-title'),
      ).toBeVisible();
      const table = page.locator('article[id="eles.edgesWith"] table').first();
      await expect(table.locator('thead th')).toHaveText([
        'Name',
        'Description',
      ]);
      await expect(
        page
          .locator('article[id="eles.connectedEdges"] table')
          .getByRole('link', { name: 'FilterLike', exact: true }),
      ).toHaveAttribute('href', '/docs/queries/');
      if (width === 1280) {
        const parent = page.locator(
          'starlight-toc a[href="#topic-collection-traversing-edges"]',
        );
        const child = page.locator(
          'starlight-toc a[href="#eles.edgesWith-call-1"]',
        );
        expect((await child.locator('span').boundingBox()).x).toBeGreaterThan(
          (await parent.locator('span').boundingBox()).x,
        );
      }
      const pane = page.locator('#starlight__sidebar');
      const open = async () => {
        if (width < 800)
          await page.getByRole('button', { name: 'Menu', exact: true }).click();
      };
      await open();
      const link = pane.locator('a[href="/docs/collection/iteration/"]');
      await link.scrollIntoViewIfNeeded();
      const before = await pane.evaluate((element) => element.scrollTop);
      expect(before).toBeGreaterThan(100);
      if (process.env.DOCS_SITE_BROWSER_CONTROL === 'sidebar-scroll') {
        await page.addInitScript(() => sessionStorage.clear());
        await page.evaluate(() => sessionStorage.clear());
      }
      await page.screenshot({ path: `/tmp/docs-scroll-probe-${width}.png` });
      await link.click({ timeout: 3000 });
      await expect(page).toHaveURL(/\/docs\/collection\/iteration\/$/);
      await open();
      await expect
        .poll(() => pane.evaluate((element) => element.scrollTop))
        .toBeCloseTo(before, 0);
      if (width < 800)
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.goBack();
      await open();
      await expect
        .poll(() => pane.evaluate((element) => element.scrollTop))
        .toBeCloseTo(before, 0);
      if (width < 800)
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.goForward();
      await open();
      await expect
        .poll(() => pane.evaluate((element) => element.scrollTop))
        .toBeCloseTo(before, 0);
      if (width < 800)
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.goto('/docs/api/eles.data/');
      const member = page.locator('article.member');
      await expect(member.locator('.call-form-label')).toHaveText([
        'ele.data()',
        'ele.data(key)',
        'eles.data(key, value)',
        'eles.data(patch)',
      ]);
      await expect(member.locator('.contract-signature').first()).toContainText(
        '// Get all data',
      );
      await expect(member.locator('.contract-signature').first()).toContainText(
        'ele.data()',
      );
      await page.screenshot({ path: `/tmp/docs-review3-${width}.png` });
      if (width === 390) {
        await page.addInitScript(() => {
          Storage.prototype.getItem = () => {
            throw new Error('Storage disabled');
          };
          Storage.prototype.setItem = () => {
            throw new Error('Storage disabled');
          };
        });
        await page.goto('/docs/collection/traversing/');
        await open();
        await pane.locator('a[href="/docs/collection/iteration/"]').click();
        await expect(page).toHaveURL(/\/docs\/collection\/iteration\/$/);
      }
    } finally {
      await context.close();
    }
  }
});

test('section permalinks and compact typed contracts remain available without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('/docs/collection/traversing/');
    await page
      .getByRole('link', { name: 'Permalink to Edge relations', exact: true })
      .click();
    await expect(page).toHaveURL(/#topic-collection-traversing-edges$/);
    await expect(
      page.locator('article[id="eles.edgesWith"] .call-form-label'),
    ).toHaveText('eles.edgesWith(others)');
    await expect(
      page.locator('article[id="eles.connectedEdges"] .contract-signature pre'),
    ).toContainText('FilterLike');
  } finally {
    await context.close();
  }
});

// Controls intentionally remove the actual behavior under test, in the browser.
test('theme button changes colors and persists across navigation and reload', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/docs/collection/compound/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const toggle = page.locator('docs-theme-toggle button');
  if (process.env.DOCS_SITE_BROWSER_CONTROL === 'theme-button')
    await page
      .locator('docs-theme-toggle button')
      .evaluate((el) => el.replaceWith(el.cloneNode(true)));
  const dark = await page
    .locator('body')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(
    await page
      .locator('body')
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).not.toBe(dark);
  await page
    .locator('#starlight__sidebar a[href="/docs/collection/iteration/"]')
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('sidebar rows fill the viewport and inline types inherit their code size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/docs/collection/compound/');
  const sidebar = page.locator('#starlight__sidebar');
  expect(
    (await sidebar.boundingBox()).y + (await sidebar.boundingBox()).height,
  ).toBeCloseTo(900, 0);
  const summary = sidebar.locator('summary').filter({ hasText: 'Core' });
  const before = await summary.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await summary.hover();
  expect(
    await summary.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).not.toBe(before);
  for (const link of await page
    .locator('article[id="eles.parent"] code a')
    .all()) {
    expect(await link.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
      await link.evaluate((el) => getComputedStyle(el.parentElement).fontSize),
    );
  }
  await page.screenshot({ path: '/tmp/docs-review4-compound.png' });
});

test('call signatures have syntax colors, descriptive comments and RHS permalinks on every reference surface', async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const calls = [
    'ele.data()',
    'ele.data(key)',
    'eles.data(key, value)',
    'eles.data(patch)',
  ];
  try {
    for (const path of [
      '/docs/api/eles.data/',
      '/docs/collection/data/',
      '/docs/reference/',
    ]) {
      await page.goto(path);
      const article = page.locator('article[id="eles.data"]');
      if (process.env.DOCS_SITE_BROWSER_CONTROL === 'signature-titles')
        await article.locator('.call-form-label').evaluateAll((elements) =>
          elements.forEach((el) => {
            el.textContent = 'Get all data';
          }),
        );
      await expect(article.locator('.call-form-label')).toHaveText(calls);
      for (const [index, call] of calls.entries()) {
        const anchor = `eles.data-call-${index + 1}`;
        if (process.env.DOCS_SITE_BROWSER_CONTROL === 'signature-toc')
          await page
            .locator(`starlight-toc a[href="#${anchor}"]`)
            .evaluateAll((elements) => elements.forEach((el) => el.remove()));
        const link =
          path === '/docs/reference/'
            ? article.locator(`a[href="#${anchor}"]`)
            : page.locator(`starlight-toc a[href="#${anchor}"]`);
        if (path !== '/docs/reference/') await expect(link).toHaveText(call);
        await link.click();
        await expect(page).toHaveURL(
          new RegExp(`#eles\\.data-call-${index + 1}$`),
        );
        await expect(
          article.locator('.call-form-title').nth(index),
        ).toBeInViewport();
      }
      const first = article.locator('.contract-signature').first();
      await expect(first).toContainText('// Get all data\nele.data(): IfTyped');
      const byKey = article.locator('.contract-signature').nth(1);
      await expect(byKey).toContainText('Get data by key — Built-in field');
      await expect(byKey).toContainText('Get data by key — Application field');
      if (process.env.DOCS_SITE_BROWSER_CONTROL === 'signature-colors')
        await first.locator('pre').evaluate((el) => {
          el.textContent = el.textContent;
        });
      for (const theme of ['light', 'dark']) {
        await page.locator('html').evaluate((el, theme) => {
          el.dataset.theme = theme;
        }, theme);
        // Inspect rendered token colors, not just a language class or wrapper.
        expect(
          await first
            .locator('code span')
            .evaluateAll(
              (elements) =>
                new Set(elements.map((el) => getComputedStyle(el).color)).size,
            ),
        ).toBeGreaterThan(2);
      }
      await first.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `/tmp/docs-signatures-${path === '/docs/reference/' ? 'continuous' : path.includes('/api/') ? 'member' : 'topic'}.png`,
      });
    }
    // A subject guide and a single-call member exercise the same presentation.
    for (const path of [
      '/docs/events/',
      '/docs/api/eles.id/',
      '/docs/api/cy.pan/',
    ]) {
      await page.goto(path);
      const article = page.locator(
        `article[id="${path.includes('events') ? 'event.target' : path.includes('cy.pan') ? 'cy.pan' : 'eles.id'}"]`,
      );
      expect(
        await article.locator('.contract-signature code span').count(),
      ).toBeGreaterThan(0);
      if (path.includes('cy.pan'))
        await expect(
          article
            .locator('.contract-signature')
            .first()
            .getByRole('link', { name: 'Position', exact: true }),
        ).toHaveAttribute('href', '/docs/notation/#type-Position');
      if (path.includes('eles.id'))
        await expect(
          page.locator('starlight-toc a').filter({ hasText: /^ele\.id\(\)$/ }),
        ).toHaveCount(0);
      for (const heading of await article.locator('.call-form-title').all()) {
        const anchor = await heading.getAttribute('id');
        await expect(
          page.locator(`starlight-toc a[href="#${anchor}"]`),
        ).toHaveText(await heading.locator('.call-form-label').innerText());
      }
    }
  } finally {
    await context.close();
  }
});

test('slash opens native search, preserves editable text and restores focus', async ({
  page,
}) => {
  await page.goto('/docs/introduction/');
  const button = page.getByRole('button', { name: /search/i });
  await expect(button).toBeEnabled();
  const link = page.locator('main a').first();
  await link.focus();
  if (process.env.DOCS_SITE_BROWSER_CONTROL === 'slash-search')
    await page.evaluate(() =>
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.key === '/') event.stopImmediatePropagation();
        },
        true,
      ),
    );
  await page.keyboard.press('/');
  const input = page.locator('site-search input');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(link).toBeFocused();
  await page.evaluate(() => {
    const editor = document.createElement('div');
    editor.contentEditable = 'true';
    editor.id = 'example-editor';
    document.querySelector('main').prepend(editor);
    editor.focus();
  });
  await page.keyboard.press('/');
  await expect(page.locator('#example-editor')).toHaveText('/');
  await expect(page.locator('site-search dialog')).not.toBeVisible();
  await link.focus();
  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  await input.press('Escape');
});

test('docs root, old hashes and continuous navigation have distinct destinations', async ({
  page,
}) => {
  await page.goto('/docs/');
  await expect(page).toHaveURL(/\/docs\/introduction\/$/);
  await page.goto('/docs/#cy.data');
  await expect(page).toHaveURL(/\/docs\/reference\/#cy\.data$/);
  await expect(page.locator('article[id="cy.data"]')).toBeVisible();
  await expect(page.locator('starlight-toc')).toHaveCount(0);
  const entries = page.locator('#starlight__sidebar a[href^="#topic-"]');
  expect(await entries.count()).toBe(current.roots.length);
  for (const entry of await entries.all()) {
    const hash = await entry.getAttribute('href');
    expect(
      await page
        .locator('[id]')
        .evaluateAll(
          (elements, id) => elements.some((element) => element.id === id),
          hash.slice(1),
        ),
    ).toBe(true);
  }
  await page.goto('/docs/api/cy.data/');
  await expect(page).toHaveTitle('cy.data — Cytoscape.js API');
  await expect(page.locator('article.member h2')).toHaveText([
    '#cy.data()',
    '#cy.data(key)',
    '#cy.data(key, value)',
    '#cy.data(patch)',
  ]);
  await expect(page.locator('h1')).toHaveText('API reference');
  await page.goto('/docs/api/eles.id/');
  await expect(page.locator('h1')).toHaveText('ele.id()');
  await expect(page.locator('article.member h2')).toHaveCount(0);
});

test('task searches lead to practical current reference pages', async ({
  page,
}) => {
  for (const [query, href] of [
    ['cy.data', '/docs/api/cy.data/'],
    ['store data on a graph', '/docs/api/cy.data/'],
    ['shortest path', '/docs/api/eles.dijkstra/'],
  ]) {
    await page.goto('/docs/introduction/');
    await page.getByRole('button', { name: /search/i }).click();
    await page.getByRole('textbox').fill(query);
    await expect(
      page.locator(`.pagefind-ui__result-link[href="${href}"]`),
    ).toBeVisible();
    await expect(
      page.locator('.pagefind-ui__result-link').first(),
    ).toHaveAttribute('href', href);
    await page.getByRole('textbox').press('Escape');
  }
});

test('the complete first-graph example renders its labelled nodes and sized container', async ({
  page,
}, testInfo) => {
  const markdown = readFileSync(
    join(ROOT, 'documentation/md/getting-started.md'),
    'utf8',
  );
  const html = /```html\n([\s\S]*?)```/.exec(markdown)[1];
  const script = /<script type="module">([\s\S]*?)<\/script>/
    .exec(html)[1]
    .replace(
      /import cytoscape from 'cytoscape';/,
      'const cytoscape = window.cytoscape;',
    );
  await page.goto('/docs/getting-started/');
  await page.addScriptTag({ path: join(ROOT, 'build/cytoscape.umd.js') });
  const result = await page.evaluate(
    async ({ html, script }) => {
      const container = document.createElement('div');
      container.innerHTML = html.replace(/<script[\s\S]*?<\/script>/, '');
      document.querySelector('main').prepend(container);
      const body = script.replace(
        'await cy.ready;',
        'await cy.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); return { nodes: cy.nodes().map(node => node.label()), edges: cy.edges().length, width: cy.width(), height: cy.height() };',
      );
      return await new (Object.getPrototypeOf(
        async function () {},
      ).constructor)(body)();
    },
    { html, script },
  );
  expect(result.nodes).toEqual(['Alpha', 'Beta']);
  expect(result.edges).toBe(1);
  expect(result.width).toBeGreaterThan(0);
  expect(result.height).toBe(600);
  await page.locator('#graph').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('first-graph.png') });
});

test('all generated current-document links resolve to real pages and anchors', () => {
  const targets = new Map();
  const targetIds = (path) => {
    if (!targets.has(path)) {
      const file = join(OUTPUT, path, path.endsWith('/') ? 'index.html' : '');
      expect(existsSync(file), path).toBe(true);
      targets.set(
        path,
        new Set(
          [...readFileSync(file, 'utf8').matchAll(/\bid="([^"]+)"/g)].map(
            (match) => match[1],
          ),
        ),
      );
    }
    return targets.get(path);
  };
  let checked = 0;
  for (const file of readdirSync(join(OUTPUT, 'docs'), {
    recursive: true,
  }).filter((file) => file.endsWith('.html'))) {
    const html = readFileSync(join(OUTPUT, 'docs', file), 'utf8');
    for (const [, href] of html.matchAll(/\bhref="(\/docs\/[^"?]*)"/g)) {
      const [path, hash] = href.split('#');
      if (!path.endsWith('/')) continue;
      const ids = targetIds(path);
      if (hash)
        expect(ids.has(decodeURIComponent(hash)), `${file}: ${href}`).toBe(
          true,
        );
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(10000);
});
