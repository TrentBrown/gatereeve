import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { atlas } from './atlas.js';
test('investigate R5 while R7 arrives, then inspect checks and proof', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1260, height: 910 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e);
  });
  let count = 5,
    chapter;
  await page.route('**/*', async (request) => {
    const url = new URL(request.request().url());
    if (url.pathname === '/preferences') return request.fulfill({ json: {} });
    if (url.pathname === '/observe') {
      const { summary, detail } = atlas(count);
      if (chapter === 'amended') {
        detail.rounds.at(-1).invalidated = true;
        for (const item of [summary, detail])
          Object.assign(item, {
            phase: 'IMPLEMENTING',
            ready: false,
            requests: [],
            next: 'Requirements amended · recheck current revision',
          });
      }
      if (chapter === 'early') {
        for (const item of [detail, summary])
          Object.assign(item, {
            phase: 'SPECIFYING',
            next: 'Review the specification',
            rounds: [],
            advice: [],
            trend: [],
            requests: [],
          });
        detail.decisions = [
          'Design approved · Preserve the last verified offset',
          'Specification · Awaiting validation',
        ];
      }
      if (chapter === 'terminal')
        detail.handoff = [
          'Independent review published and qualified',
          'No confirmed current merge authority',
          'Final merge unconfirmed',
          'Closure pending',
        ];
      return request.fulfill({
        json: {
          projects: [summary],
          prefs: {},
          problems: [],
          time: summary.time,
          detail: url.search ? detail : null,
        },
      });
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!['index.html', 'app.js', 'app.css'].includes(name)) return request.abort();
    return request.fulfill({ path: 'public/' + name });
  });
  const shot = async (name) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true });
  };
  const click = (name) => page.getByRole('button', { name }).first().click();
  await page.goto('http://observer/');
  await page.getByText('Worth watching').waitFor();
  await shot('overview');
  await click('Recover interrupted uploads');
  await page.locator('.loop').waitFor();
  await shot('workflow');
  chapter = 'early';
  await page.reload();
  await page.getByRole('heading', { name: 'Definition' }).waitFor();
  await shot('definition');
  chapter = 'terminal';
  count = 7;
  await page.reload();
  await page.getByText('Final merge unconfirmed').waitFor();
  await shot('handoff');
  chapter = 'amended';
  await page.reload();
  await page.getByText('Superseded proof').first().waitFor();
  await shot('amended');
  count = 5;
  chapter = null;
  await page.reload();
  await page.locator('.loop').waitFor();
  await click('Overview');
  await click('Review blockers');
  await click(/Round 5 · 3 blockers · increase/);
  await page.getByText('3 distinct blockers').waitFor();
  count = 7;
  await page.waitForSelector('text=Latest R7', { timeout: 8000 });
  assert.match(await page.locator('.current').innerText(), /R5.*81b3a75.*R7.*ce68e20/);
  await shot('convergence');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('convergence-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await click('Read AC2');
  await page.locator('article').waitFor();
  await click('Compare with');
  await page.locator('.diff').waitFor();
  await click('Gates');
  await click('Dependencies R5');
  await page.getByText(/DEMO-37/).waitFor();
  await shot('gates');
  await click('Inspect attempt');
  await page.getByText('Read evidence').waitFor();
  await click('Convergence');
  await click('R6 · Verified');
  for (const width of [1020, 728, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (width === 1020) await page.emulateMedia({ colorScheme: 'dark' });
    else await page.emulateMedia({ colorScheme: 'light' });
    await shot('round-' + width);
    const contrast = await page
      .locator('.judge small')
      .first()
      .evaluate((node) => {
        const parse = (color) => color.match(/[0-9.]+/g).map(Number);
        const lum = (color) =>
          parse(color)
            .slice(0, 3)
            .reduce((sum, x, i) => {
              const v = x / (color.startsWith('color(') ? 1 : 255);
              return (
                sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
              );
            }, 0);
        const a = lum(getComputedStyle(node).color),
          b = lum(getComputedStyle(node.parentElement).backgroundColor);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
    assert.ok(contrast >= 4.5, width + ' contrast ' + contrast);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width));
  }
  await click('Return to live');
  await page.getByText('Round 7', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('two devices share pins and reading context while history and narrow tabs stay independent', async (t) => {
  const { change } = await import('../server/prefs.js');
  const prefs = { projects: {}, order: [] };
  const { summary, detail } = atlas();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const unexpected = [];
  const contexts = [];
  for (const width of [1260, 320]) {
    const device = await browser.newContext({
      viewport: { width, height: 844 },
      hasTouch: width === 320,
      reducedMotion: 'reduce',
    });
    device.setDefaultTimeout(5000);
    contexts.push(device);
    await device.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://observer.test') {
        unexpected.push(url.origin);
        return route.abort();
      }
      if (url.pathname === '/preferences')
        return route.fulfill({ json: change(prefs, [summary], route.request().postDataJSON()) });
      if (url.pathname === '/observe')
        return route.fulfill({
          json: {
            projects: [summary],
            prefs,
            problems: [],
            time: summary.time,
            detail: url.search ? detail : null,
          },
        });
      return route.fulfill({
        path: 'public/' + (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)),
      });
    });
  }
  const home = 'https://observer.test/';
  const a = await contexts[0].newPage();
  const button = (p, name) => p.getByRole('button', { name, exact: true }).first();
  await a.goto(home);
  await button(a, 'Edit').focus();
  await a.keyboard.press('Enter');
  await button(a, 'Pin').press('Enter');
  await button(a, 'Unpin').waitFor();
  await button(a, 'Hide').press('Enter');
  await button(a, 'Reveal').press('Enter');
  await button(a, 'Archive').press('Enter');
  await button(a, 'Restore').press('Enter');
  await button(a, 'Archive').waitFor();
  await button(a, 'Done').click();
  await a.locator('.proj').click();
  await button(a, 'Convergence').click();
  const saved = a.waitForResponse(
    (r) => r.url().endsWith('preferences') && r.request().postDataJSON().value.round === 'r5',
  );
  await button(a, 'Round 5 · 3 blockers · increase').click();
  await saved;
  const b = await contexts[1].newPage();
  await b.goto(home);
  await b.getByRole('heading', { name: 'One project needs you' }).waitFor();
  await button(b, 'Projects').tap();
  await b.getByText('Pins', { exact: true }).waitFor();
  await b.locator('.proj').tap();
  await b.getByText('Round 5', { exact: true }).waitFor();
  await button(b, 'Gates').tap();
  await button(b, 'Dependencies R5 FAIL').tap();
  await b.getByRole('button', { name: 'Inspect attempt' }).tap();
  await b.getByText('Read evidence').waitFor();
  await b.goBack();
  await b.getByText(/DEMO-37/).waitFor();
  const c = await contexts[0].newPage();
  await c.goto(home + '#id=atlas&view=Files&file=approved');
  await c.locator('article').waitFor();
  await c.reload();
  await c.locator('article').waitFor();
  assert.match(a.url(), /round=r5/);
  assert.match(b.url(), /view=Gates/);
  assert.equal(await c.locator('article code.hljs').count(), 1);
  assert.match(await a.locator('main').ariaSnapshot(), /3 blockers · increase/);
  assert.equal(
    await a
      .locator('.point')
      .first()
      .evaluate((x) => getComputedStyle(x).transitionDuration),
    '0s',
  );
  assert.deepEqual(unexpected, []);
});

test('hostile documents, dark keyboard reading and access loss', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'dark', viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const outbound = [];
  let allowed = true;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://observer.test') {
      outbound.push(url.origin);
      return route.abort();
    }
    if (url.pathname === '/preferences') return route.fulfill({ json: {} });
    if (url.pathname === '/observe') {
      if (!allowed) return route.fulfill({ status: 403 });
      const { summary, detail } = atlas();
      detail.files[0].body += [
        '',
        '<img src="https://invalid.test/o" onerror="alert(1)">',
        '<script>alert(1)</script>',
        '<a class="node" href="javascript:alert()">unsafe</a>',
        '',
        '~~~mermaid',
        'graph TD',
        'A --> B',
        'click A "https://invalid.test"',
        '~~~',
        '',
        '|State|Count|',
        '|---|---|',
        '|Open|2|',
      ].join('\n');
      return route.fulfill({
        json: { projects: [summary], prefs: {}, problems: [], time: summary.time, detail },
      });
    }
    return route.fulfill({ path: 'public/' + (url.pathname === '/' ? 'index.html' : url.pathname.slice(1)) });
  });
  await page.goto('https://observer.test/#id=atlas&view=Files&file=approved');
  await page.locator('article table').waitFor();
  assert.equal(await page.locator('article img,article script,article [href],article .node').count(), 0);
  assert.equal(await page.locator('article figure').innerText(), 'A → B');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
  await page.getByRole('button', { name: 'Focus reading' }).press('Enter');
  await page.getByRole('button', { name: 'Compare with Working' }).press('Enter');
  await page.locator('.diff').waitFor();
  await page.getByRole('button', { name: 'Side by side' }).press('Enter');
  await page.locator('.diff.pair').waitFor();
  assert.deepEqual(outbound, []);
  allowed = false;
  await page.getByRole('alert').waitFor({ timeout: 10000 });
  assert.equal(await page.getByText('Retry uploads').count(), 0);
});
