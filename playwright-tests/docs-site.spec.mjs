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
  }, current.api.html);

  expect(actual.length).toBeGreaterThan(300);
  expect(actual).toEqual(expected);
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

test('keyboard filtering finds members, reports empty results and resets', async ({
  page,
}) => {
  await page.goto('/docs/');
  await page.keyboard.press('/');
  const filter = page.locator('#docs-filter');

  await expect(filter).toBeFocused();
  await filter.fill('dijkstra');
  await expect(
    page.locator('[data-docs-link][href="#eles.dijkstra"]'),
  ).toBeVisible();
  await expect(
    page.locator('[data-docs-link][href="#cy.destroy"]'),
  ).toBeHidden();
  await filter.fill('no-such-cytoscape-member');
  await expect(page.locator('.filter-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(
    page.locator('[data-docs-link][href="#cy.destroy"]'),
  ).toBeVisible();
});

test('mobile navigation opens, navigates and closes with content focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/');
  const toggle = page.locator('.docs-menu-toggle');

  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const sidebar = await page.locator('#docs-sidebar').boundingBox();

  expect(sidebar.y).toBeGreaterThanOrEqual(0);
  expect(sidebar.y + sidebar.height).toBeLessThanOrEqual(844);
  const lastLink = page.locator('[data-docs-link]').last();

  await lastLink.scrollIntoViewIfNeeded();
  const last = await lastLink.boundingBox();

  expect(last.y).toBeGreaterThanOrEqual(sidebar.y);
  expect(last.y + last.height).toBeLessThanOrEqual(sidebar.y + sidebar.height);
  await page.locator('#docs-filter').fill('dijkstra');
  await page.locator('[data-docs-link][href="#eles.dijkstra"]').click();
  await expect(page).toHaveURL(/\/docs\/#eles\.dijkstra$/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[id="eles.dijkstra"]')).toBeFocused();
  await expect(page.locator('[id="eles.dijkstra"]')).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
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
