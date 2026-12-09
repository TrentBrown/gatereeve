import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  classifyTrustFailure,
  NOTARIZE_STEP,
  PHASE_FAILED,
  PRESUBMISSION,
  readJobs,
  TRUST_JOB,
} from '../scripts/classify-trust-failure.js';

let lastId = 1000;
const nid = () => ++lastId;
const fixture = (name) => new URL(`fixtures/trust-jobs/${name}.json`, import.meta.url);
const pages = async (name) => readJobs(fixture(name));
const BOTH = ['coordinated-plugin-candidate', 'coordinated-desktop-trusted'];
const PLUGIN_ONLY = ['coordinated-plugin-candidate'];
const TRUST_ONLY = ['coordinated-desktop-trusted'];

const step = (name, conclusion) => ({ name, status: conclusion === null ? 'in_progress' : 'completed', conclusion });
function trustJob(steps, conclusion = 'failure', status = 'completed') {
  return [{ id: nid(), name: TRUST_JOB, status, conclusion, steps }];
}
function stepsWithNotarize(conclusion) {
  return [step('Build the Developer ID-signed universal DMG', 'success'), step(NOTARIZE_STEP, conclusion)];
}
const classify = (jobs, extra = {}) => classifyTrustFailure({
  phase: 'prepare', attempt: 1, jobs, artifacts: [], ...extra,
});

test('R2 the rc.43 shape (signing failed, notarize skipped) is pre-submission', async () => {
  const jobs = await pages('rc43-signing-timestamp');
  assert.deepEqual(classify(jobs), { code: PRESUBMISSION, retryable: true });
  assert.deepEqual(classify(jobs, { artifacts: PLUGIN_ONLY }), { code: PRESUBMISSION, retryable: true });
});

test('R2 the rc.41 shape (desktop-trust skipped, no steps) is pre-submission', async () => {
  const jobs = await pages('rc41-source-acceptance');
  assert.equal(jobs.find((job) => job.name === TRUST_JOB).conclusion, 'skipped');
  assert.deepEqual(classify(jobs), { code: PRESUBMISSION, retryable: true });
});

test('R2 a rejected deployment (desktop-trust failed, no steps) is pre-submission', () => {
  assert.deepEqual(classify(trustJob([])), { code: PRESUBMISSION, retryable: true });
});

test('R2 a notarize step that ran, failed or was cancelled keeps TRUST_PHASE_FAILED with today\'s rule', async () => {
  const real = await pages('rc45-trusted');
  for (const jobs of [
    real,
    trustJob(stepsWithNotarize('failure')),
    trustJob(stepsWithNotarize('cancelled')),
    trustJob(stepsWithNotarize('success')),
  ]) {
    assert.deepEqual(classify(jobs, { artifacts: BOTH }), { code: PHASE_FAILED, retryable: true });
    assert.deepEqual(classify(jobs, { artifacts: TRUST_ONLY }), { code: PHASE_FAILED, retryable: false });
    assert.deepEqual(classify(jobs, { artifacts: PLUGIN_ONLY }), { code: PHASE_FAILED, retryable: false });
  }
});

test('R2 missing, duplicate or unexpected evidence is never pre-submission', () => {
  const ranWithoutNotarize = trustJob([step('Build the Developer ID-signed universal DMG', 'failure')]);
  const twoNotarize = trustJob([...stepsWithNotarize('skipped'), step(NOTARIZE_STEP, 'skipped')]);
  const twoJobs = [...trustJob([]), ...trustJob([])];
  const otherJobs = [{ id: nid(), name: 'prepare-trust / plugin-candidate', status: 'completed', conclusion: 'failure', steps: [] }];
  const inProgress = trustJob([], null, 'in_progress');
  const notarizeRunningElsewhere = [...trustJob([]), { id: nid(), name: 'prepare-trust / desktop-trust (rerun)', status: 'in_progress', conclusion: null, steps: [step(NOTARIZE_STEP, null)] }];
  const noSteps = [{ id: nid(), name: TRUST_JOB, status: 'completed', conclusion: 'failure' }];
  for (const jobs of [ranWithoutNotarize, twoNotarize, twoJobs, otherJobs, [], inProgress, noSteps, notarizeRunningElsewhere, null, undefined, 'x']) {
    assert.deepEqual(classify(jobs, { artifacts: BOTH }), { code: PHASE_FAILED, retryable: true });
    assert.deepEqual(classify(jobs, { artifacts: [] }), { code: PHASE_FAILED, retryable: false });
  }
});

test('R2 a later run attempt or the recover phase is never pre-submission', async () => {
  const jobs = await pages('rc43-signing-timestamp');
  assert.deepEqual(classify(jobs, { attempt: 2, artifacts: BOTH }), { code: PHASE_FAILED, retryable: true });
  assert.deepEqual(classify(jobs, { attempt: 2 }), { code: PHASE_FAILED, retryable: false });
  for (const [artifacts, retryable] of [[TRUST_ONLY, true], [BOTH, true], [PLUGIN_ONLY, false], [[], false]]) {
    assert.deepEqual(classify(jobs, { phase: 'recover', artifacts }), { code: PHASE_FAILED, retryable });
  }
  assert.throws(() => classify(jobs, { phase: 'publish' }), /Unknown trust phase/u);
});

test('R2 a malformed or unreadable listing reads as no listing', async () => {
  assert.equal(readJobs(new URL('fixtures/trust-jobs/absent.json', import.meta.url)), null);
  assert.equal(readJobs(new URL('../package.json', import.meta.url)), null);
  assert.equal((await pages('rc43-signing-timestamp')).length > 0, true);
});

test('R2 only the prepare notarize step and trust recovery can submit to Apple', async () => {
  const { readdir } = await import('node:fs/promises');
  const directory = new URL('../../.github/workflows/', import.meta.url);
  const submitting = [];
  for (const name of await readdir(directory)) {
    if ((await readFile(new URL(name, directory), 'utf8')).match(/notarize-macos\.mjs|notarytool submit/u)) submitting.push(name);
  }
  assert.deepEqual(submitting.sort(), ['coordinated-release-prepare.yml', 'coordinated-release-trust-recover.yml']);
  const conductor = await readFile(new URL('release-conductor.yml', directory), 'utf8');
  assert.deepEqual([...conductor.matchAll(/^ {2}([\w-]+):\n(?:.*\n){0,20}? {4}uses: \.\/\.github\/workflows\/coordinated-release-(prepare|trust-recover)\.yml/gmu)].map((match) => match[1]), ['prepare-trust', 'recover-trust']);
});

test('R2 the notarize step name in the prepare workflow equals the classifier constant', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/coordinated-release-prepare.yml', import.meta.url), 'utf8');
  const desktopTrust = workflow.slice(workflow.indexOf('  desktop-trust:'), workflow.indexOf('  trusted-desktop-verification:'));
  const names = [...desktopTrust.matchAll(/^ {6}- name: (.+)$/gmu)].map((match) => match[1]);
  assert.equal(names.filter((name) => name === NOTARIZE_STEP).length, 1);
  const notarize = desktopTrust.slice(desktopTrust.indexOf(`- name: ${NOTARIZE_STEP}`));
  assert.match(notarize.slice(0, notarize.indexOf('\n      - ')), /notarize-macos\.mjs/u);
  assert.equal((desktopTrust.match(/notarytool|notarize-macos/gu) ?? []).length, 1);
});

test('R2 a job entry or listing with a missing or unexpected name, status, conclusion or shape proves nothing', () => {
  const skippedNotarize = stepsWithNotarize('skipped');
  const other = (fields) => [...trustJob([]), { id: nid(), name: 'prepare-trust / plugin-candidate', status: 'completed', conclusion: 'success', steps: [], ...fields }];
  const malformed = [
    [{ id: nid(), name: TRUST_JOB, status: 'completed', conclusion: null, steps: [] }],
    [{ id: nid(), name: TRUST_JOB, status: 'completed', conclusion: 'success', steps: [] }],
    [{ id: nid(), name: TRUST_JOB, status: 'completed', conclusion: 'weird', steps: [] }],
    [{ id: nid(), name: TRUST_JOB, status: 'completed', steps: [] }],
    trustJob([{ name: NOTARIZE_STEP, status: 'completed' }]),
    trustJob([null, step(NOTARIZE_STEP, 'skipped')]),
    trustJob([{ ...step('x', 'success'), name: 7 }, step(NOTARIZE_STEP, 'skipped')]),
    trustJob([{ ...step('x', 'success'), name: '' }, step(NOTARIZE_STEP, 'skipped')]),
    trustJob([{ ...step('x', 'success'), status: 'odd' }, step(NOTARIZE_STEP, 'skipped')]),
    trustJob([{ name: 'x', status: 'completed', conclusion: 'odd' }, step(NOTARIZE_STEP, 'skipped')]),
    trustJob([{ name: 'x', status: 'in_progress', conclusion: 'success' }, step(NOTARIZE_STEP, 'skipped')]),
    trustJob(skippedNotarize, 'weird'),
    trustJob(skippedNotarize, ''),
    trustJob(skippedNotarize, 'success'),
    other({ conclusion: 'weird' }),
    other({ status: 'odd' }),
    other({ status: '' }),
    other({ name: '' }),
    other({ name: '   ' }),
    other({ status: 'in_progress', conclusion: 'success' }),
    other({ steps: undefined }),
    other({ id: undefined }),
    other({ id: 0 }),
    other({ id: '5' }),
    [...trustJob([]), ...trustJob([]).map((job) => ({ ...job, name: 'prepare-trust / other' }))].map((job) => ({ ...job, id: 7 })),
    trustJob([step('Build the Developer ID-signed universal DMG', null), step(NOTARIZE_STEP, 'skipped')]),
    [...trustJob([]), null],
  ];
  for (const jobs of malformed) assert.deepEqual(classify(jobs), { code: PHASE_FAILED, retryable: false }, JSON.stringify(jobs));
  assert.deepEqual(classify(trustJob([], 'cancelled')), { code: PRESUBMISSION, retryable: true });
  assert.deepEqual(classify(trustJob(skippedNotarize, 'cancelled')), { code: PRESUBMISSION, retryable: true });
  assert.deepEqual(classify(trustJob(skippedNotarize, 'timed_out')), { code: PRESUBMISSION, retryable: true });
  assert.deepEqual(classify(other({ status: 'in_progress', conclusion: null, steps: [step('Run classify', null)] })), { code: PRESUBMISSION, retryable: true }, 'the running record-failure job is well formed');
});
