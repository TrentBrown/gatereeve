import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverReviewer, prepareReviewer } from '../../plugin-src/shared/resources/protocol/current/reviewer-runtime.js';
import { planningRejection } from '../../plugin-src/shared/resources/protocol/current/planning-rejection.js';
import { currentFixture } from './helpers/current-fixture.js';
import { fixture, evaluator, reviewConfig } from './helpers/lightweight-fixture.js';
import { prepared } from './helpers/paired-review-fixture.js';

const originalPath = process.env.PATH;
test.afterEach(() => { process.env.PATH = originalPath; });
const configuration = { ...reviewConfig, reasoningEffort: 'high' };
const review = { artifact: 'brief', configuration };
const catalog = { models: [{ slug: 'fixture', visibility: 'list', supported_reasoning_levels: [{ effort: 'high' }] }] };
const message = JSON.stringify({ type: 'error', status: 400, error: { type: 'invalid_request_error', code: 'model_not_found',
  subreason: 'model_not_in_accessible_catalog', message: "The 'fixture' model is not supported when using Codex with a ChatGPT account." } });
const rejection = [{ type: 'thread.started', thread_id: 'abc' },
  { type: 'item.completed', item: { type: 'error', message: 'Model metadata for `fixture` not found. Defaulting to fallback metadata.' } },
  { type: 'turn.started' }, { type: 'error', message }, { type: 'turn.failed', error: { message } }];
const stream = rows => rows.map(row => JSON.stringify(row)).join('\n');

async function host(t, models = catalog, events = rejection, hang = false) {
  const directory = await mkdtemp(join(tmpdir(), 'reviewer-host-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  process.env.PATH = directory + ':' + process.env.PATH;
  const executable = join(directory, 'codex'), log = join(directory, 'calls');
  await writeFile(executable, `#!${process.execPath}
const fs = require('node:fs');
const command = process.argv[2];
fs.appendFileSync(${JSON.stringify(log)}, command + '\\n');
if (command === '--version') console.log('codex-cli 1.2.3');
else if (command === 'debug' && process.argv[3] === 'models') console.log(${JSON.stringify(JSON.stringify(models))});
else if (command === 'exec') {
  process.stdin.resume();
  process.stdin.on('end', () => {
    console.log(${JSON.stringify(stream(events))});
    console.error('private diagnostic');
    if (${hang}) setInterval(() => {}, 1000);
    process.exitCode = 1;
  });
} else process.exitCode = 2;
`, { mode: 0o755 });
  return { directory, executable, calls: () => readFile(log, 'utf8') };
}

test('the read-only discovery operation rejects executable overrides and sanitizes provider errors', async t => {
  const f = await currentFixture(t);
  const { executable } = await host(t, { models: 'private diagnostic' });
  const denied = await f.request('review.discover', { provider: 'codex', executable: '/other' });
  assert.equal(denied.error.code, 'CONTRACT_INVALID');
  const failure = await f.request('review.discover', { provider: 'codex' });
  assert.equal(failure.error.code, 'AGENT_PROVIDER_CONFIGURATION');
  assert.deepEqual(failure.error.details, { category: 'catalog-unavailable', provider: 'codex', executable, version: '1.2.3' });
  assert.doesNotMatch(JSON.stringify(failure), /private diagnostic/);
  assert.equal(await f.core.store.active(), null);
});

test('discovery and dispatch share the absolute executable and environment even after PATH changes', async t => {
  const first = await host(t);
  assert.deepEqual(await discoverReviewer('codex'), { provider: 'codex', version: '1.2.3', executable: first.executable,
    models: [{ model: 'fixture', visibility: 'list', reasoningEfforts: ['high'] }] });
  const adapter = await prepareReviewer({}, configuration);
  const second = await host(t, { models: [] });
  const f = await fixture(t, { authorize: false });
  f.core.runtime.evaluator = adapter;
  await assert.rejects(f.request('planning.review', review), error =>
    error.message.includes('unsupported-model') && error.message.includes('1.2.3') && error.message.includes(first.executable)
    && !error.message.includes('private diagnostic'));
  assert.match(await first.calls(), /exec\n$/u);
  await assert.rejects(second.calls(), { code: 'ENOENT' });
});

test('missing CLI, broken discovery, unknown model and unsupported effort fail before planning admission', async t => {
  const f = await fixture(t, { authorize: false });
  const { directory, calls } = await host(t);
  await assert.rejects(discoverReviewer('codex', { PATH: '.' }), /PATH/);
  await writeFile(join(directory, 'claude'), '#!/bin/sh\necho "2.1.2 (Claude Code)"\n', { mode: 0o755 });
  assert.equal((await discoverReviewer('claude-code')).models, null);
  for (const [change, expected] of [[{ model: 'missing' }, /unsupported-model/], [{ reasoningEffort: 'xhigh' }, /unsupported-effort/]]) {
    await assert.rejects(f.request('planning.review', { ...review, configuration: { ...configuration, ...change } }), expected);
  }
  assert.doesNotMatch(await calls(), /exec/);
  await host(t, { models: 'private diagnostic' });
  await assert.rejects(f.request('planning.review', review), /Cannot read the Codex model catalog/);
  assert.equal((await f.core.state()).events.filter(row => row.type === 'PLANNING_REVIEW_STARTED').length, 0);
});

test('a stale local selection cannot launch either peer or spend a pair or individual job', async t => {
  const { directory, calls } = await host(t, { models: [{ ...catalog.models[0], slug: 'different' }] });
  await writeFile(join(directory, 'claude'), '#!/bin/sh\necho "2.1.2 (Claude Code)"\n', { mode: 0o755 });
  const f = await prepared(t);
  const before = await f.core.state();
  await assert.rejects(f.request('review.execute'), /unsupported-model/);
  await assert.rejects(f.request('gate.execute', { gates: ['review'], configuration: { ...configuration,
    reviewerSelection: before.state.reviewerSelection.event } }), /unsupported-model/);
  assert.doesNotMatch(await calls(), /exec/);
  const after = await f.core.state();
  assert.equal(after.events.slice(before.events.length).filter(row => ['REVIEW_ROUND_STARTED', 'JOB_STARTED'].includes(row.type)).length, 0);
});

test('two proven catalog rejections retain both records and permit a real planning verdict on the same revision', async t => {
  const f = await fixture(t, { authorize: false });
  await host(t);
  for (const id of ['one', 'two']) await assert.rejects(f.request('planning.review', review, id), /unsupported-model/);
  const row = (await f.request('status')).rounds.scopes[0];
  assert.deepEqual(row.providerRejections, { 'unsupported-model': 2 });
  assert.equal(row.attempts.next, 0);
  assert.equal(row.prompt, null);
  const { events } = await f.core.state();
  const start = events.find(event => event.type === 'PLANNING_REVIEW_STARTED');
  const notes = events.filter(event => event.type === 'OBSERVATION');
  assert.equal(notes.length, 2);
  await checkRetainedFailures(f, notes, start);
  evaluator(f);
  await f.request('planning.review', review, 'recovered');
  const { state } = await f.core.state();
  assert.equal(state.planningReviews[0].outcome, 'PASS');
  assert.equal(state.reviewAttempts['planning:brief'][1], 1);
  assert.equal(state.reviewScopes['planning:brief'].round, 1);
});

test('a repeated operation ID with an explicit timeout keeps every rejection separate from a later PASS', async t => {
  const f = await fixture(t, { authorize: false });
  await host(t);
  const run = () => f.request('planning.review', { ...review, configuration: { ...configuration, timeoutSeconds: 60 } }, 'retry');
  await assert.rejects(run(), /unsupported-model/);
  await assert.rejects(run(), /unsupported-model/);
  evaluator(f);
  await run();
  const { state, events } = await f.core.state();
  assert.equal(events.filter(event => event.type === 'OBSERVATION').length, 2);
  assert.equal(state.providerRejections['planning:brief']['unsupported-model'], 2);
  assert.equal(state.reviewAttempts['planning:brief'][1], 1);
  assert.equal(state.planningReviews[0].outcome, 'PASS');
});

async function checkRetainedFailures(f, notes, start) {
  const hash = notes[0].payload.links[0];
  const report = JSON.parse(await f.core.store.localBytes('.gatereeve-current/objects/' + hash.slice(7)));
  // Reproduce the previous record format and observation identity.
  delete report.failure;
  report.summary = 'Evaluator unavailable: unsupported-model; check the provider configuration before retrying.';
  delete report.reasoningEffort;
  delete report.start;
  notes[0].operation.id = 'activity_' + start.payload.request;
  const activity = await f.core.store.json(report.activity);
  const check = (store, data = activity, event = notes[0]) => planningRejection(store, start, event, { report, activity: data }, report.featureId);
  assert.equal(await check(f.core.store), 'unsupported-model');
  assert.equal(await check(f.core.store, activity, notes[1]), null);
  assert.equal(await check(f.core.store, { ...activity, output: {} }), null);
  assert.equal(await check(f.core.store, { ...activity, receipt: {} }), null);
  assert.equal(await planningRejection(f.core.store, start, notes[0],
    { report: { ...report, attempt: 'repair' }, activity }, report.featureId), null);
  const auth = JSON.stringify({ type: 'error', status: 401, error: { code: 'invalid_api_key' } });
  const denied = [rejection[0], rejection[2], { type: 'error', message: auth }, { type: 'turn.failed', error: { message: auth } }];
  const authReport = { ...report, summary: 'Evaluator unavailable: authentication; check the provider configuration before retrying.' };
  assert.equal(await planningRejection({ get: async () => Buffer.from(stream(denied)) }, start, notes[0],
    { report: authReport, activity }, report.featureId), 'authentication');
  assert.equal(await check({ get: async () => { throw new Error('lost'); } }), null);
  for (const contents of [stream(rejection.slice(0, -1)), 'bad\n' + stream(rejection),
    stream([...rejection.slice(0, 3), { type: 'item.completed', item: { type: 'agent_message' } }, ...rejection.slice(3)]),
    stream(rejection).replaceAll('model_not_in_accessible_catalog', 'unknown')]) {
    assert.equal(await check({ get: async () => Buffer.from(contents) }), null);
  }
}

test('a process that reports a rejection then times out keeps the attempt charged', async t => {
  const f = await fixture(t, { authorize: false });
  await host(t, catalog, rejection, true);
  await assert.rejects(f.request('planning.review', { ...review, configuration: { ...configuration, timeoutSeconds: 2 } }), /timed out/);
  const { state, events } = await f.core.state();
  const hash = events.find(row => row.type === 'OBSERVATION').payload.links[0];
  const record = JSON.parse(await f.core.store.localBytes('.gatereeve-current/objects/' + hash.slice(7)));
  assert.equal(record.failure.code, 'AGENT_PROVIDER_TIMEOUT');
  assert.ok((await f.core.store.json(record.activity)).eventBytes > 0);
  assert.equal(state.reviewAttempts['planning:brief'][1], 1);
  assert.equal(state.providerRejections, undefined);
});
