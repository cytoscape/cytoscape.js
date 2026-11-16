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
  await page.goto('/docs/');
  const actual = await page.locator('article.member').evaluateAll((articles) =>
    articles.map((article) => ({
      id: article.id,
      text: article.textContent.replace(/\s+/g, ' ').trim(),
      formats: article.querySelectorAll('.format').length,
    })),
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
    await page.goto('http://127.0.0.1:3336/docs/');
    await expect(page.locator('article.member')).toHaveCount(
      current.api.members,
    );
    await expect(
      page.getByRole('heading', { name: 'Getting started', exact: true }),
    ).toBeVisible();
    await page.locator('[id="cy.on"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[id="cy.on"]')).toBeVisible();
    expect(await page.locator('body').innerText()).toContain(
      'TODO_PROVISIONAL',
    );
    expect(await page.locator('[id="cy.addListener"]').count()).toBe(1);
  } finally {
    await context.close();
  }
});

test('Starlight search discovers individual API pages', async ({ page }) => {
  await page.goto('/docs/');
  await page.getByRole('button', { name: /search/i }).click();
  const search = page.getByRole('textbox');
  await search.fill('dijkstra');
  const result = page.locator(
    '.pagefind-ui__result-link[href="/docs/api/eles.dijkstra/"]',
  );
  await expect(result).toBeVisible();
  await expect(
    page.locator('.pagefind-ui__result-link[href="/docs/"]'),
  ).toHaveCount(0);
  await result.click();
  await expect(page).toHaveURL(/\/docs\/api\/eles\.dijkstra\/$/);
  await expect(page.locator('article.member')).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-member.png' });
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
        .getByRole('heading', { name: 'eles.dijkstra()', exact: true })
        .first(),
    ).toBeVisible();
    expect(await page.locator('body').innerText()).toContain('Dijkstra');
    await page.screenshot({ path: '/tmp/docs-mobile-nojs.png' });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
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
        page.locator(`starlight-toc a[href="#member-${member.name}"]`),
      ).toHaveCount(1);
    const name = id === 'core' ? 'cy.zoom' : 'eles.dijkstra';
    await page.locator(`starlight-toc a[href="#member-${name}"]`).click();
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
  await page.locator('starlight-toc a[href="#member-cy.zoom"]').click();
  await expect(page.locator('article.member[id="cy.zoom"]')).toBeInViewport();
  await page.goto('/docs/#cy.zoom');
  await expect(page.locator('[id="cy.zoom"]')).toBeVisible();
  for (const id of [
    'selectors',
    'selectors/state-structure-and-data-tests',
    'ns-core',
    'core-animation-viewport',
  ]) {
    if (!current.legacyHashMap[id]) continue;
    await page.goto(`/docs/#${id}`);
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
    page.getByRole('heading', { name: 'Notation', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-correction-mobile.png' });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test('every individual API page carries its complete current contract', async ({
  request,
}) => {
  for (const member of current.memberPages) {
    const response = await request.get(`/docs/api/${member.slug}/`);
    expect(response.ok(), member.name).toBe(true);
    const html = await response.text();
    expect(html, member.name).toContain(member.html);
    expect(html).toContain(`<title>${memberTitle(member.name)}`);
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
  await expect(page).toHaveURL(/\/docs\/#cy\.on$/);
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
  await expect(page.locator('aside.version-aside').first()).toBeVisible();
  await page.screenshot({ path: '/tmp/docs-refined-queries.png' });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Make sense of/ }),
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
