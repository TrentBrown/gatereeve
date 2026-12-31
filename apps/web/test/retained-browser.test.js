import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { retained } from './retained.js';
test('Core-shaped records lead from a reopened blocker to the exact table cell across a phase change and dropped response', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(4000);
  let count = 5;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/preferences') return route.fulfill({ json: {} });
    if (url.pathname === '/observe') {
      if (count === 0) return route.fulfill({ status: 500 });
      const { summary, detail } = await retained(count);
      detail.files[0].body += '\n\n' + 'Text of retained requirements.\n\n'.repeat(90);
      return route.fulfill({
        json: { projects: [summary], prefs: {}, problems: [], time: summary.time, detail },
      });
    }
    return route.fulfill({ path: 'public/' + (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)) });
  });
  await page.goto('https://observer.test/#id=atlas&view=Workflow');
  await page.getByRole('button', { name: /Reopened.*Duplicate chunk/ }).click();
  await page.getByRole('button', { name: 'Read R12', exact: true }).click();
  await page.locator('article td[id]').last().waitFor();
  await page.getByRole('button', { name: 'Focus reading' }).click();
  await page.getByText(/Inspecting R5/).waitFor();
  const offset = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.scrollTo(0, 840);
    return window.scrollY;
  });
  assert.ok(offset > 500);
  count = 7;
  await page
    .getByText(/Latest R7/)
    .first()
    .waitFor({ timeout: 9000 });
  assert.match(await page.locator('main').innerText(), /Review PR #42/);
  assert.equal(await page.evaluate(() => window.scrollY), offset);
  assert.equal(await page.locator('article td[id]').last().textContent(), 'R12');
  assert.equal(await page.getByText(/Linked paragraph unavailable/).count(), 0);
  await page.getByRole('button', { name: 'Return to live', exact: true }).click();
  await page.getByText('Round 7', { exact: true }).waitFor();
  assert.match(await page.locator('main').innerText(), /Review PR #42/);
  assert.equal(await page.locator('article td[id]').count(), 0);
  assert.doesNotMatch(page.url(), /round=|file=|heading=|finding=|compare=/);
  await page.goBack();
  await page
    .getByText(/Inspecting R5/)
    .first()
    .waitFor();
  await page.locator('article td[id]').last().waitFor();
  count = 0;
  await page.getByRole('alert').waitFor({ timeout: 9000 });
  assert.equal(await page.locator('article td[id]').last().textContent(), 'R12');
});

test('a delayed reply cannot restore an old inspection after the project gets a new run', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const first = Promise.withResolvers(),
    release = Promise.withResolvers();
  let turn = 0;
  await page.route('**/*', async (request) => {
    const url = new URL(request.request().url());
    if (url.pathname === '/preferences') return request.fulfill({ json: {} });
    if (url.pathname !== '/observe')
      return request.fulfill({
        path: 'public/' + (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)),
      });
    const stale = ++turn === 1;
    const { summary, detail } = await retained(stale ? 5 : 7);
    if (stale) {
      first.resolve();
      await release.promise;
    } else {
      for (const row of [summary, detail]) {
        row.run = 'newrun';
        row.title = 'New effort';
      }
    }
    return request.fulfill({
      json: { projects: [summary], detail, problems: [], prefs: {}, time: summary.time },
    });
  });
  await page.goto('https://observer.test/#id=atlas&run=alternate&view=Activity&round=boundary4&trace=retry');
  await first.promise;
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await page.getByText(/different run/).waitFor();
  const late = page.waitForResponse((r) => r.url().includes('/observe'));
  release.resolve();
  await (await late).finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.match(page.url(), /run=newrun&view=Workflow/);
  assert.doesNotMatch(page.url(), /trace|round=/);
  assert.match(await page.locator('main').innerText(), /New effort/);
});

test('missing follow-up evidence prevents an all-clear even with zero known requests', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const { summary, detail } = await retained(5);
  for (const item of [summary, detail])
    Object.assign(item, { requests: [], incomplete: 'Follow-up records unavailable' });
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/observe')
      return route.fulfill({
        json: { projects: [summary], detail: null, prefs: {}, problems: [], time: summary.time },
      });
    return route.fulfill({ path: 'public/' + (pathname === '/' ? 'index.html' : pathname.slice(1)) });
  });
  await page.goto('https://observer.test/');
  await page.getByText('Partial coverage').waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(), /No pending requests/);
  await page.getByText('Follow-up records unavailable').first().waitFor();
});
