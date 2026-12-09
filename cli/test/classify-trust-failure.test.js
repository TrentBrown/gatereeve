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
  laterRunsNeverNotarized,
  readJobs,
  TRUST_JOB,
  trustRestartAllowed,
} from '../scripts/classify-trust-failure.js';

const fixture = (name) => new URL(`fixtures/trust-jobs/${name}.json`, import.meta.url);
const pages = async (name) => readJobs(fixture(name));
const BOTH = ['coordinated-plugin-candidate', 'coordinated-desktop-trusted'];
const PLUGIN_ONLY = ['coordinated-plugin-candidate'];
const TRUST_ONLY = ['coordinated-desktop-trusted'];

function trustJob(steps, conclusion = 'failure', status = 'completed') {
  return [{ name: TRUST_JOB, status, conclusion, steps }];
}
function stepsWithNotarize(conclusion) {
  return [
    { name: 'Build the Developer ID-signed universal DMG', conclusion: 'success' },
    { name: NOTARIZE_STEP, conclusion },
  ];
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
  const ranWithoutNotarize = trustJob([{ name: 'Build the Developer ID-signed universal DMG', conclusion: 'failure' }]);
  const twoNotarize = trustJob([...stepsWithNotarize('skipped'), { name: NOTARIZE_STEP, conclusion: 'skipped' }]);
  const twoJobs = [...trustJob([]), ...trustJob([])];
  const otherJobs = [{ name: 'prepare-trust / plugin-candidate', status: 'completed', conclusion: 'failure', steps: [] }];
  const inProgress = trustJob([], null, 'in_progress');
  const noSteps = [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure' }];
  for (const jobs of [ranWithoutNotarize, twoNotarize, twoJobs, otherJobs, [], inProgress, noSteps, null, undefined, 'x']) {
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

test('R2 the notarize step name in the prepare workflow equals the classifier constant', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/coordinated-release-prepare.yml', import.meta.url), 'utf8');
  const desktopTrust = workflow.slice(workflow.indexOf('  desktop-trust:'), workflow.indexOf('  trusted-desktop-verification:'));
  const names = [...desktopTrust.matchAll(/^ {6}- name: (.+)$/gmu)].map((match) => match[1]);
  assert.equal(names.filter((name) => name === NOTARIZE_STEP).length, 1);
  const notarize = desktopTrust.slice(desktopTrust.indexOf(`- name: ${NOTARIZE_STEP}`));
  assert.match(notarize.slice(0, notarize.indexOf('\n      - ')), /notarize-macos\.mjs/u);
  assert.equal((desktopTrust.match(/notarytool|notarize-macos/gu) ?? []).length, 1);
});

function state(stage, failure = null) {
  return { stage, condition: failure ? 'failed' : 'ready', failure, run: { id: '100' } };
}
const presubmission = { code: PRESUBMISSION, message: 'm', retryable: true };
const phaseFailed = { code: PHASE_FAILED, message: 'm', retryable: true };

test('R3 trust_restart only follows a pre-submission failure with no earlier TRUST_PHASE_FAILED', async () => {
  const runs = { 100: await pages('rc43-signing-timestamp') };
  const base = [state('INITIALIZED'), state('TRUST_PENDING')];
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', presubmission)], runs), true);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', presubmission), state('TRUST_PENDING', presubmission)], runs), true);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', phaseFailed), state('TRUST_PENDING', presubmission)], runs), false);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', phaseFailed)], runs), false);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', { ...presubmission, code: 'OTHER' })], runs), false);
  assert.equal(trustRestartAllowed(base, runs), false);
  assert.equal(trustRestartAllowed([...base, state('TRUSTED'), state('TRUSTED', { ...presubmission })], runs), false);
  assert.equal(trustRestartAllowed([], runs), false);
  assert.equal(trustRestartAllowed(null, runs), false);
});

test('R2 a trust job entry or listing with a missing or unexpected conclusion, status or shape proves nothing', () => {
  const skippedNotarize = stepsWithNotarize('skipped');
  const malformed = [
    [{ name: TRUST_JOB, status: 'completed', conclusion: null, steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'success', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'weird', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [{ name: NOTARIZE_STEP }] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [null, { name: NOTARIZE_STEP, conclusion: 'skipped' }] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [{ name: 7, conclusion: 'success' }, { name: NOTARIZE_STEP, conclusion: 'skipped' }] }],
    trustJob(skippedNotarize, 'weird'),
    trustJob(skippedNotarize, ''),
    trustJob(skippedNotarize, 'success'),
    trustJob([{ name: 'Build the Developer ID-signed universal DMG', conclusion: 'odd' }, { name: NOTARIZE_STEP, conclusion: 'skipped' }]),
    [...trustJob([]), { name: 'prepare-trust / plugin-candidate', status: 'completed', conclusion: 'weird', steps: [] }],
    [...trustJob([]), null],
    [...trustJob([]), { status: 'completed', conclusion: 'success', steps: [] }],
  ];
  for (const jobs of malformed) assert.deepEqual(classify(jobs), { code: PHASE_FAILED, retryable: false }, JSON.stringify(jobs));
  assert.deepEqual(classify(trustJob([], 'cancelled')), { code: PRESUBMISSION, retryable: true });
  assert.deepEqual(classify(trustJob(skippedNotarize, 'cancelled')), { code: PRESUBMISSION, retryable: true });
});

test('R3 a job listing shorter than GitHub\'s total_count reads as no listing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'trust-jobs-'));
  const path = join(directory, '1.json');
  const pagesOf = JSON.parse(await readFile(fixture('rc43-signing-timestamp'), 'utf8'));
  await writeFile(path, JSON.stringify(pagesOf));
  assert.equal(readJobs(path).length, pagesOf[0].total_count);
  await writeFile(path, JSON.stringify([{ ...pagesOf[0], total_count: pagesOf[0].total_count + 1 }]));
  assert.equal(readJobs(path), null);
  await writeFile(path, JSON.stringify([{ jobs: pagesOf[0].jobs }]));
  assert.equal(readJobs(path), null);
});

test('R3 a restart needs the failure\'s own run and no notarization in any attempt for the tag since then', async () => {
  const chain = [state('INITIALIZED'), state('TRUST_PENDING'), state('TRUST_PENDING', presubmission)];
  const rc43 = await pages('rc43-signing-timestamp');
  const rc41 = await pages('rc41-source-acceptance');
  const allowed = (runs) => trustRestartAllowed(chain, runs);
  assert.equal(allowed({ 100: rc43 }), true);
  assert.equal(allowed({ 100: rc43, 200: rc41 }), true);
  assert.equal(allowed({ 100: rc43, 200: [...rc41, ...trustJob(stepsWithNotarize('skipped'))] }), true);
  assert.equal(allowed({ 100: rc43, 200: trustJob(stepsWithNotarize('cancelled'), 'cancelled') }), false, 'cancelled while notarizing');
  assert.equal(allowed({ 100: rc43, 200: await pages('rc45-trusted') }), false, 'a later run notarized');
  assert.equal(allowed({ 100: rc43, 200: trustJob([], null, 'in_progress') }), false, 'a trust job still running');
  assert.equal(allowed({ 100: rc43, 200: null }), false, 'an unreadable later listing');
  assert.equal(allowed({ 100: rc43, 'invalid:missing-latest-state-run.json': null }), false, 'the run listing missed the failure run');
  assert.equal(allowed({ 200: rc41 }), false, 'the failure\'s own run is missing');
  assert.equal(allowed({ 100: [] }), false, 'the failure\'s own run has no trust job');
  assert.equal(allowed({ 100: rc43, 200: [null] }), false, 'a malformed later listing');
  assert.equal(allowed({}), false);
  assert.equal(allowed(null), false);
  assert.equal(laterRunsNeverNotarized({ 100: [...rc43, { name: 'recover-trust / recover', status: 'completed', conclusion: 'success', steps: [] }] }, '100'), true);
});
