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
      return route.fulfill({
        json: { projects: [summary], prefs: {}, problems: [], time: summary.time, detail },
      });
    }
    return route.fulfill({ path: 'public/' + (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)) });
  });
  await page.goto('https://observer.test/#id=atlas&view=Workflow');
  await page.getByRole('button', { name: /Reopened.*Duplicate chunk/ }).click();
  count = 7;
  await page.getByText(/Latest R7/).waitFor({ timeout: 9000 });
  await page.getByRole('button', { name: 'Read R12', exact: true }).click();
  assert.equal(await page.locator('article td[id]').last().textContent(), 'R12');
  assert.equal(await page.getByText(/Linked paragraph unavailable/).count(), 0);
  count = 0;
  await page.getByRole('alert').waitFor({ timeout: 9000 });
  assert.equal(await page.locator('article td[id]').last().textContent(), 'R12');
});
