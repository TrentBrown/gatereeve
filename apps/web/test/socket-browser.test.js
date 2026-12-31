import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { project } from '../../../plugin-src/shared/resources/protocol/current/core.js';
import { transitionView } from '../../../plugin-src/shared/resources/protocol/current/observer.js';
import { service } from '../server/http.js';
import { preferences } from '../server/prefs.js';
import { atlas } from './atlas.js';

const origin = 'https://observer.test';

function history(count) {
  const events = [
    { type: 'STARTED', payload: { optionalGates: [] } },
    { type: 'DECIDED', payload: { kind: 'approve-design' } },
    { type: 'SPEC_VALIDATED', payload: {} },
    { type: 'DECIDED', payload: { kind: 'authorize-implementation' } },
  ];
  if (count === 7) events.push({ type: 'MILESTONE', payload: { name: 'acceptance' } });
  const check =
    count === 7
      ? { name: 'merge', allowed: false, missing: ['explicit merge authorization'] }
      : { name: 'acceptance', allowed: false, missing: ['review'] };
  return transitionView(project(events), events, [check]);
}

// Stand in only for private ingress. The application serves the built assets,
// checks the identity, reads the synthetic snapshot and persists preferences.
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'gr-web-'));
  const socketPath = join(dir, 'web.sock');
  const state = { count: 5, peer: 'operator' };
  const server = service({
    origin,
    identity: 'operator',
    prefs: preferences(join(dir, 'prefs')),
    observe: async (id) => {
      const { summary, detail } = atlas(state.count);
      detail.model = history(state.count);
      return {
        projects: [summary],
        problems: [],
        time: summary.time,
        detail: id === summary.id ? detail : null,
      };
    },
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const unexpected = [];
  t.after(async () => {
    await browser.close();
    server.close();
    await rm(dir, { recursive: true, force: true });
    assert.deepEqual(unexpected, []);
  });
  server.listen(socketPath);
  await once(server, 'listening');

  async function open(width, colorScheme = 'light') {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: width < 800,
      colorScheme,
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', (error) => unexpected.push(error.message));
    await page.route('**/*', async (route) => {
      const incoming = route.request();
      const { origin: site, host, pathname, search } = new URL(incoming.url());
      if (site !== origin) {
        unexpected.push(site);
        return route.abort();
      }
      const headers = { host };
      for (const key of ['content-type', 'origin']) {
        const value = incoming.headers()[key];
        if (value) headers[key] = value;
      }
      if (state.peer) headers['tailscale-user-login'] = state.peer;
      const outgoing = request({ socketPath, path: pathname + search, headers, method: incoming.method() });
      const reply = once(outgoing, 'response');
      outgoing.end(incoming.postDataBuffer());
      const [response] = await reply;
      const body = await response.toArray();
      if (![200, 403].includes(response.statusCode)) unexpected.push([pathname, response.statusCode]);
      await route.fulfill({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(body),
      });
    });
    return page;
  }
  return { state, open };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
}
async function capture(page, name) {
  await fits(page);
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), fullPage: true });
}

test('private service carries R5 through live R7 and clears evidence on revocation', async (t) => {
  const { state, open } = await fixture(t);
  const page = await open(1260);
  state.peer = null;
  assert.equal((await page.goto(origin)).status(), 403);
  assert.equal(await page.locator('body').innerText(), 'Unavailable');
  state.peer = 'operator';
  await page.goto(origin);
  await page.getByText('Worth watching').waitFor();
  await page.getByRole('heading', { name: 'No pending requests' }).waitFor();
  assert.match(await page.locator('main').innerText(), /6 · 4 · 2 · 2 · 3/);
  for (const width of [1260, 1020]) {
    await page.setViewportSize({ width, height: 844 });
    const toggle = button(page, 'Projects');
    for (const expanded of [false, true]) {
      await toggle.press('Enter');
      assert.equal(await toggle.getAttribute('aria-expanded'), String(expanded));
      assert.equal(await page.locator('aside').isVisible(), expanded);
    }
  }
  await page.locator('.story').click();
  await button(page, 'Round 5 · 3 blockers · increase').click();
  await page.getByRole('button', { name: /Reopened.*Duplicate chunk/ }).click();
  await button(page, 'Read AC2').click();
  await page.getByText('Do not repeat chunks.').waitFor();
  state.count = 7;
  await page.getByText(/Latest R7/).waitFor({ timeout: 12000 });
  assert.match(await page.locator('.current').innerText(), /R5.*81b3a75.*R7.*ce68e20/);
  await page.getByText('Do not repeat chunks.').waitFor();
  await button(page, 'Return to live').click();
  await page.getByText('Round 7', { exact: true }).waitFor();
  assert.doesNotMatch(page.url(), /round=|heading=|finding=|file=/);
  assert.equal(await page.locator('article').count(), 0);
  await button(page, 'Gates').click();
  for (const [cell, evidence] of [
    ['R5 FAIL', /DEMO-37/],
    ['R6 PASS', /2\.4\.3 verified/],
    ['R7 Reused', /Source proof/],
  ]) {
    await button(page, 'Dependencies ' + cell).click();
    assert.match(await page.locator('article').innerText(), evidence);
  }
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/preferences') &&
      response.request().postDataJSON().value.view === 'State machine',
  );
  await button(page, 'State machine').click();
  assert.equal((await saved).status(), 200);
  await page.getByText(/PLANNING → IMPLEMENTING → ACCEPTING/).waitFor();
  await page.getByText('Required · explicit merge authorization').waitFor();
  await capture(page, 'state-history');
  const denied = page.waitForResponse(
    (response) => response.url().includes('/observe') && response.status() === 403,
    { timeout: 12000 },
  );
  state.peer = 'other';
  await denied;
  await page.getByRole('alert').waitFor({ timeout: 12000 });
  assert.doesNotMatch(await page.locator('body').innerText(), /Recover interrupted|PLANNING|Atlas|PR #42/);
  await page.close();
  const fresh = await open(1260);
  state.peer = 'operator';
  await fresh.goto(origin);
  await fresh.getByRole('heading', { name: 'One project needs you' }).waitFor();
  assert.match(await fresh.locator('main').innerText(), /Review PR #42/);
  await capture(fresh, 'attention');
});

test('drawer, keyboard focus, touch investigation and trace return on narrow screens', async (t) => {
  const { open } = await fixture(t);
  for (const width of [728, 390, 320]) {
    const page = await open(width, width === 390 ? 'dark' : 'light');
    await page.goto(origin);
    await page.getByText('Worth watching').waitFor();
    await capture(page, 'overview-' + width);
    const toggle = button(page, 'Projects');
    await button(page, 'Gate catalog').focus();
    await page.keyboard.press('Tab');
    assert.ok(
      await toggle.evaluate(
        (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid',
      ),
    );
    await page.keyboard.press('Enter');
    await page.locator('aside .proj').waitFor();
    await toggle.tap();
    await page.locator('.story').tap();
    await button(page, 'Round 5 · 3 blockers · increase').tap();
    await capture(page, 'setback-' + width);
    await button(page, 'Read AC2').tap();
    await button(page, 'Compare with Working').tap();
    await page.locator('.diff:not(.pair)').waitFor();
    assert.match(await page.locator('.diff').innerText(), /Store the chunk identity/);
    await capture(page, 'unified-' + width);
    await button(page, 'State machine').tap();
    await page.getByText(/DESIGNING → SPECIFYING → PLANNING → IMPLEMENTING/).waitFor();
    await fits(page);
    await button(page, 'Gates').tap();
    await button(page, 'Dependencies R5 FAIL').tap();
    await button(page, 'Inspect attempt').tap();
    await page.getByText('Read evidence').waitFor();
    await page.goBack();
    await page.getByText(/DEMO-37/).waitFor();
    await capture(page, 'gates-' + width);
    await page.close();
  }
});
