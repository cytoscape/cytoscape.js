import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getDocsModel } from '../documentation/site/src/lib/docs-model.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = join(ROOT, 'site');
// This reads the current sources independently of the build's precomputed
// JSON. Comparing full member text catches stale output with unchanged counts.
const current = getDocsModel();

// Reproduce a build that dropped the client initializers (the package's
// sideEffects:false once caused precisely this). Actual browser interaction,
// not the presence of script source text, must make the gate fail.
test.beforeEach(async ({ page }) => {
  if (process.env.DOCS_SITE_BROWSER_CONTROL !== 'disable-initializers') return;
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const body = (await response.text()).replace(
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
    await page.locator('.docs-browse > summary').click();
    for (const title of [
      'Collection',
      'Algorithms',
      'Search and shortest paths',
    ])
      await page
        .locator('.docs-browse summary')
        .filter({ hasText: new RegExp(`^${title}$`) })
        .click();
    await page
      .locator('.docs-browse a[href="/docs/api/eles.dijkstra/"]')
      .click();
    await expect(page).toHaveURL(/\/docs\/api\/eles\.dijkstra\/$/);
    await expect(page.locator('article.member')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'eles.dijkstra', exact: true }).first(),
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
    const sidebar = page.locator('#starlight__sidebar .docs-navigation');
    await expect(
      sidebar.locator(`a[aria-current="page"][href="/docs/api/${member}/"]`),
    ).toBeVisible();
    const expanded = await sidebar
      .locator(`a[aria-current="page"][href="/docs/api/${member}/"]`)
      .evaluate((link) => {
        const result = [];
        for (let node = link.parentElement; node; node = node.parentElement)
          if (node.tagName === 'DETAILS')
            result.unshift({
              title: node.querySelector(':scope > summary').textContent,
              open: node.open,
            });
        return result;
      });
    expect(expanded).toEqual(path.map((title) => ({ title, open: true })));
  }
});

test('topic pages, legacy anchors and continuous navigation share the hierarchy', async ({
  page,
}) => {
  await page.goto('/docs/core/viewport/');
  await expect(
    page.getByRole('heading', { name: 'Viewport manipulation', exact: true }),
  ).toBeVisible();
  await page
    .locator('.topic-children a[href="/docs/core/viewport/bounds/"]')
    .click();
  await page.locator('.topic-members a[href="/docs/api/cy.zoom/"]').click();
  await expect(page.locator('article.member')).toBeVisible();
  await page.goto('/docs/');
  const sidebar = page.locator('#starlight__sidebar .docs-navigation');
  await sidebar
    .locator('summary')
    .filter({ hasText: /^Core$/ })
    .click();
  await sidebar
    .locator('summary')
    .filter({ hasText: /^Viewport manipulation$/ })
    .click();
  await sidebar
    .locator('summary')
    .filter({ hasText: /^Pan, zoom, fit and bounds$/ })
    .click();
  await sidebar.locator('a[href="#cy.zoom"]').click();
  await expect(page).toHaveURL(/\/docs\/#cy.zoom$/);
  await expect(page.locator('[id="cy.zoom"]')).toBeVisible();
  for (const id of [
    'selectors',
    'selectors/state-structure-and-data-tests',
    'ns-core',
    'core-animation-viewport',
  ]) {
    // The baseline gate separately checks every actual slug, including collisions.
    if (!current.legacyHashMap[id]) continue;
    await page.goto(`/docs/#${id}`);
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
});

test('mobile topic navigation is keyboard-operable with JavaScript', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/queries/');
  const menu = page.locator('.docs-browse');
  await menu.locator(':scope > summary').focus();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('open', '');
  await expect(menu.locator('a[aria-current="page"]')).toBeVisible();
  await menu.locator('a[href="/docs/queries/migration/"]').click();
  await expect(
    page
      .getByRole('heading', { name: 'Migrating selector strings', exact: true })
      .first(),
  ).toBeVisible();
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
    expect(html).toContain(`<title>${member.name}`);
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
