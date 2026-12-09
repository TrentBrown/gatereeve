import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
  return { stage, condition: failure ? 'failed' : 'ready', failure };
}
const presubmission = { code: PRESUBMISSION, message: 'm', retryable: true };
const phaseFailed = { code: PHASE_FAILED, message: 'm', retryable: true };

test('R3 trust_restart only follows a pre-submission failure with no earlier TRUST_PHASE_FAILED', () => {
  const base = [state('INITIALIZED'), state('TRUST_PENDING')];
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', presubmission)], []), true);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', presubmission), state('TRUST_PENDING', presubmission)], []), true);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', phaseFailed), state('TRUST_PENDING', presubmission)], []), false);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', phaseFailed)], []), false);
  assert.equal(trustRestartAllowed([...base, state('TRUST_PENDING', { ...presubmission, code: 'OTHER' })], []), false);
  assert.equal(trustRestartAllowed(base, []), false);
  assert.equal(trustRestartAllowed([...base, state('TRUSTED'), state('TRUSTED', { ...presubmission })], []), false);
  assert.equal(trustRestartAllowed([], []), false);
  assert.equal(trustRestartAllowed(null, []), false);
});

test('R2 a trust job entry with a missing or unexpected conclusion, status or step shape proves nothing', () => {
  const malformed = [
    [{ name: TRUST_JOB, status: 'completed', conclusion: null, steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'success', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'weird', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', steps: [] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [{ name: NOTARIZE_STEP }] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [null, { name: NOTARIZE_STEP, conclusion: 'skipped' }] }],
    [{ name: TRUST_JOB, status: 'completed', conclusion: 'failure', steps: [{ name: 7, conclusion: 'success' }, { name: NOTARIZE_STEP, conclusion: 'skipped' }] }],
  ];
  for (const jobs of malformed) assert.deepEqual(classify(jobs), { code: PHASE_FAILED, retryable: false }, JSON.stringify(jobs));
  assert.deepEqual(classify(trustJob([], 'cancelled')), { code: PRESUBMISSION, retryable: true });
});

test('R3 a restart is refused when any conductor attempt for the tag since the failure started notarization', async () => {
  const chain = [state('INITIALIZED'), state('TRUST_PENDING'), state('TRUST_PENDING', presubmission)];
  const rc43 = await pages('rc43-signing-timestamp');
  const rc41 = await pages('rc41-source-acceptance');
  const cancelledWhileNotarizing = trustJob(stepsWithNotarize('cancelled'), 'cancelled');
  const queued = [];
  assert.equal(trustRestartAllowed(chain, [rc43]), true);
  assert.equal(trustRestartAllowed(chain, [rc43, rc41, queued]), true);
  assert.equal(trustRestartAllowed(chain, [rc43, [...rc41, ...trustJob(stepsWithNotarize('skipped'))]]), true);
  assert.equal(trustRestartAllowed(chain, [rc43, cancelledWhileNotarizing]), false);
  assert.equal(trustRestartAllowed(chain, [rc43, await pages('rc45-trusted')]), false);
  assert.equal(trustRestartAllowed(chain, [rc43, trustJob([], null, 'in_progress')]), false);
  assert.equal(trustRestartAllowed(chain, [rc43, null]), false, 'an unreadable listing refuses');
  assert.equal(trustRestartAllowed(chain, null), false, 'no collected runs refuses');
  assert.equal(laterRunsNeverNotarized([[{ name: 'recover-trust / recover', status: 'completed', conclusion: 'success', steps: [] }]]), true);
});
