import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  laterRunsNeverNotarized,
  NOTARIZE_STEP,
  PHASE_FAILED,
  PRESUBMISSION,
  readJobs,
  readRuns,
  selectRuns,
  TRUST_JOB,
  trustRestartAllowed,
} from '../scripts/classify-trust-failure.js';

let lastId = 1000;
const nid = () => ++lastId;
const fixture = (name) => new URL(`fixtures/trust-jobs/${name}.json`, import.meta.url);
const jobsOf = (name) => readJobs(fixture(name));
const TAG = 'v0.1.0-rc.47';
const step = (name, conclusion) => ({ name, status: conclusion === null ? 'in_progress' : 'completed', conclusion });
const trustJob = (steps, conclusion = 'failure', status = 'completed') => ({ id: nid(), name: TRUST_JOB, status, conclusion, steps });
const OK_TITLE = `Release Conductor resume ${TAG}`;
const runsList = (ids) => ids.map((id) => ({ id, display_title: OK_TITLE, run_attempt: 1 }));

function state(stage, failure = null) {
  return { stage, condition: failure ? 'failed' : 'ready', failure, run: { id: '100' } };
}
const presubmission = { code: PRESUBMISSION, message: 'm', retryable: true };
const phaseFailed = { code: PHASE_FAILED, message: 'm', retryable: true };
const eligible = [state('INITIALIZED'), state('TRUST_PENDING'), state('TRUST_PENDING', presubmission)];

async function restart(chain, ids, jobsByRun, extra = {}) {
  return trustRestartAllowed(chain, { runs: runsList(ids), jobsByRun, tag: TAG, currentRun: 300, ...extra });
}

test('waiting requires no possible submission in the pending attempt or a later retry', async () => {
  const pending = { ...state('TRUST_PENDING'), condition: 'waiting', run: { id: '100', attempt: 1 } };
  const safe = { ...trustJob([step(NOTARIZE_STEP, 'skipped')]), run_id: 100, run_attempt: 1 };
  const retry = { ...safe, id: nid(), run_attempt: 2 };
  const runs = [{ ...runsList([100])[0], run_attempt: 2, status: 'completed' }];
  const allowed = (jobs, prior = []) => restart([...prior, pending], [], { 100: jobs }, { runs, currentAttempt: 1 });
  assert.equal(await allowed([safe, retry]), true);
  assert.equal(await allowed([safe, retry], [{ ...state('INITIALIZED'), run: { id: '90', attempt: 1 } }]), false);
  assert.equal(await allowed([safe, retry], [state('TRUST_PENDING', phaseFailed)]), false);
  assert.equal(await allowed([{ ...safe, name: 'discover' }, retry]), false, 'pending attempt lacks its trust job');
  for (const change of [
    { run_id: 101 }, { run_attempt: 0 }, { run_attempt: 3 }, { run_attempt: null },
    { steps: [step('build', 'failure')] },
    { steps: [step(NOTARIZE_STEP, 'cancelled')] },
    { name: 'recover-trust / recover-trust', steps: [step('recover', 'failure')] },
    { name: 'another job', steps: [step(NOTARIZE_STEP, 'success')] },
  ]) {
    assert.equal(await allowed([safe, { ...retry, ...change }]), false, JSON.stringify(change));
  }
  assert.equal(await allowed([{ ...safe, steps: [step(NOTARIZE_STEP, 'failure')] }, retry]), false);
});

test('R3 failed trust restarts require a pre-submission failure with no earlier TRUST_PHASE_FAILED', async () => {
  const jobs = { 100: jobsOf('rc43-signing-timestamp') };
  const base = [state('INITIALIZED'), state('TRUST_PENDING')];
  assert.equal(await restart(eligible, [300, 100], jobs), true);
  assert.equal(await restart([...eligible, state('TRUST_PENDING', presubmission)], [100], jobs), true);
  assert.equal(await restart([...base, state('TRUST_PENDING', phaseFailed), state('TRUST_PENDING', presubmission)], [100], jobs), false);
  assert.equal(await restart([...base, state('TRUST_PENDING', phaseFailed)], [100], jobs), false);
  assert.equal(await restart([...base, state('TRUST_PENDING', { ...presubmission, code: 'OTHER' })], [100], jobs), false);
  assert.equal(await restart(base, [100], jobs), false);
  assert.equal(await restart([...base, state('TRUSTED'), state('TRUSTED', presubmission)], [100], jobs), false);
  assert.equal(await restart([], [100], jobs), false);
  assert.equal(await restart(null, [100], jobs), false);
});

test('R3 a restart needs the failure\'s own run and no notarization in any attempt for the tag since then', async () => {
  const rc43 = jobsOf('rc43-signing-timestamp');
  const rc41 = jobsOf('rc41-source-acceptance');
  const allowed = (ids, jobs) => restart(eligible, ids, jobs);
  assert.equal(await allowed([300, 200, 100, 50], { 100: rc43, 200: rc41 }), true, 'older and current runs are not needed');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [...rc41, trustJob([step('build', 'failure'), step(NOTARIZE_STEP, 'skipped')])] }), true);
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [trustJob([step(NOTARIZE_STEP, 'cancelled')], 'cancelled')] }), false, 'cancelled while notarizing');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: jobsOf('rc45-trusted') }), false, 'a later run notarized');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [trustJob([], null, 'in_progress')] }), false, 'a trust job still running');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [{ id: nid(), name: 'renamed / job', status: 'completed', conclusion: 'cancelled', steps: [step(NOTARIZE_STEP, 'cancelled')] }] }), false, 'a notarize step under another job name');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: null }), false, 'an unreadable later listing');
  assert.equal(await allowed([200, 100], { 100: rc43 }), false, 'a selected run without a listing');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [{ id: nid(), name: '', status: 'completed', conclusion: 'success', steps: [] }] }), false, 'a malformed later listing');
  assert.equal(await allowed([200], { 100: rc43, 200: rc41 }), false, 'the run listing does not reach the failure run');
  assert.equal(await allowed([100], { 100: [] }), false, 'the failure run has no trust job');
  assert.equal(await restart(eligible, [100], { 100: rc43 }, { runs: null }), false, 'an unreadable run listing');
  assert.equal(await restart(eligible, [100], { 100: rc43 }, { tag: 'v0.1.0-rc.48' }), false, 'another tag');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [...rc41, rc41[0]] }), false, 'a duplicated job id');
  const recovery = (fields) => ({ id: nid(), name: 'recover-trust / recover', status: 'completed', conclusion: 'success', steps: [step('Poll the retained request and finalize exact trusted bytes', 'success')], ...fields });
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [recovery()] }), false, 'a recovery job that ran can submit');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [recovery({ name: 'recover-trust', conclusion: 'skipped', steps: [] })] }), true, 'a skipped recovery job');
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [recovery({ conclusion: 'failure' })] }), false);
  assert.equal(await allowed([200, 100], { 100: rc43, 200: [trustJob([step('build', null), step(NOTARIZE_STEP, 'skipped')])] }), false, 'a completed job with an unfinished step');
  assert.equal(laterRunsNeverNotarized([100], { 100: rc43 }, 100), true);
  assert.equal(laterRunsNeverNotarized(null, { 100: rc43 }, 100), false);
});

test('R3 selectRuns picks this tag\'s runs from the failure run on, except the current one, and needs the failure run', () => {
  const runs = [
    { id: 400, display_title: `Release Conductor resume ${TAG}`, run_attempt: 1 },
    { id: 350, display_title: 'Release Conductor resume v0.1.0-rc.470', run_attempt: 1 },
    { id: 300, display_title: `Release Conductor resume ${TAG}`, run_attempt: 1 },
    { id: 100, display_title: `Release Conductor start ${TAG}`, run_attempt: 1 },
    { id: 90, display_title: `Release Conductor start ${TAG}`, run_attempt: 1 },
    { id: 80, display_title: `Release Conductor resume ${TAG}`, run_attempt: 2 },
  ];
  assert.deepEqual(selectRuns(runs, { tag: TAG, since: 100, currentRun: 300 }), [400, 100, 80], 'a re-run of an older run is selected');
  assert.equal(selectRuns(runs.filter((run) => run.id !== 100), { tag: TAG, since: 100, currentRun: 300 }), null);
  assert.equal(selectRuns(null, { tag: TAG, since: 100, currentRun: 300 }), null);
  assert.equal(selectRuns(runs, { tag: TAG, since: Number.NaN, currentRun: 300 }), null);
});

test('R3 a paged listing must match GitHub\'s total_count on every page', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'trust-pages-'));
  const path = join(directory, 'listing.json');
  const [page] = JSON.parse(await readFile(fixture('rc43-signing-timestamp'), 'utf8'));
  const half = Math.floor(page.jobs.length / 2);
  const two = [{ total_count: page.total_count, jobs: page.jobs.slice(0, half) }, { total_count: page.total_count, jobs: page.jobs.slice(half) }];
  for (const [value, ok] of [
    [[page], true],
    [two, true],
    [[{ ...page, total_count: page.total_count + 1 }], false],
    [[two[0], { ...two[1], total_count: page.total_count + 5 }], false],
    [[two[0], { jobs: two[1].jobs }], false],
    [[{ jobs: page.jobs }], false],
    [[], false],
    [{ jobs: page.jobs }, false],
  ]) {
    await writeFile(path, JSON.stringify(value));
    assert.equal(readJobs(path) !== null, ok, JSON.stringify(value).slice(0, 80));
  }
  await writeFile(path, 'unreadable\n');
  assert.equal(readJobs(path), null);
});

test('conductor run listings reject invalid identities and incomplete pages', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'trust-runs-'));
  const path = join(directory, 'listing.json');
  await writeFile(path, JSON.stringify([{ total_count: 2, workflow_runs: runsList([2, 1]) }]));
  assert.deepEqual(readRuns(path).map((run) => run.id), [2, 1]);
  await writeFile(path, JSON.stringify([{ total_count: 2, workflow_runs: [{ id: '2', display_title: OK_TITLE, run_attempt: 1 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }] }]));
  assert.equal(readRuns(path), null);
  await writeFile(path, JSON.stringify([{ total_count: 3, workflow_runs: runsList([2, 1]) }]));
  assert.equal(readRuns(path), null);
  for (const workflowRuns of [
    [{ id: 2, display_title: '  ', run_attempt: 1 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }],
    [{ id: 2, display_title: OK_TITLE, run_attempt: 1 }, { id: 2, display_title: OK_TITLE, run_attempt: 1 }],
    [{ id: 0, display_title: OK_TITLE, run_attempt: 1 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }],
    [{ id: -2, display_title: OK_TITLE, run_attempt: 1 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }],
    [{ id: 2, display_title: OK_TITLE, run_attempt: 0 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }],
    [{ id: 2, display_title: OK_TITLE }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }],
    ...['Release Conductor', 'Release Conductor resume', 'Release Conductor publish v0.1.0-rc.47', 'Other Workflow resume v0.1.0-rc.47',
      'Release Conductor resume v0.1.0-rc.47 extra', ' Release Conductor resume v0.1.0-rc.47', 'Release Conductor resume  v0.1.0-rc.47']
      .map((title) => [{ id: 2, display_title: title, run_attempt: 1 }, { id: 1, display_title: OK_TITLE, run_attempt: 1 }]),
  ]) {
    await writeFile(path, JSON.stringify([{ total_count: 2, workflow_runs: workflowRuns }]));
    assert.equal(readRuns(path), null, JSON.stringify(workflowRuns));
  }
});
