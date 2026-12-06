import './helpers/private-scratch.js';
// Recorded CI-plan coverage (#226-#228): a local alternative Verification that
// declares ciRequiredChecks records how CI qualification will cover each
// receipt, the evaluator instruction names the same-tree route, and the
// recorded routes agree with what qualifyCi actually refuses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { git } from '../../plugin-src/shared/resources/protocol/current/evidence.js';
import { plannedCiCoverage, CI_QUALIFICATION } from '../../plugin-src/shared/resources/protocol/current/ci-qualification.js';
import { validationScope } from '../../plugin-src/shared/resources/protocol/current/validation-scope.js';
import { evaluatorInstructions } from '../../plugin-src/shared/resources/protocol/current/execution.js';
import { fixture } from './helpers/lightweight-fixture.js';
import { selection } from './helpers/paired-review-fixture.js';
import { revise, reviewers, focusedCheck, localVerification } from './helpers/round-fixture.js';

const receipt = (repository, purpose, extra = {}) => ({ repository, purpose, command: 'node', args: ['--test', `${purpose}.js`], ...extra });
const routes = coverage => Object.fromEntries(['hostedJob', 'unplannedJob', 'sameTreeRerun', 'codeHealth'].map(key => [key, coverage[key].map(row => `${row.repository}:${row.purpose}`)]));

test('plannedCiCoverage classifies each receipt by the qualification rules', () => {
  const receipts = [receipt('app', 'Unit tests', { ciCheck: 'test' }), receipt('app', 'test'), receipt('app', 'Warren contract'),
    receipt('app', 'E2E', { ciCheck: 'e2e' }), receipt('lib', 'Unit tests', { ciCheck: 'test' }), receipt('app', 'code-health')];
  const listed = plannedCiCoverage(receipts, ['test'], ['app', 'lib']);
  assert.equal(listed.policy, CI_QUALIFICATION);
  assert.deepEqual(routes(listed), {
    hostedJob: ['app:Unit tests', 'app:test', 'lib:Unit tests'],
    unplannedJob: ['app:E2E'],
    sameTreeRerun: ['app:Warren contract'],
    codeHealth: ['app:code-health'] });
  assert.equal(listed.hostedJob[0].job, 'test');
  assert.equal(listed.hostedJob[1].job, 'test', 'without ciCheck the purpose names the job');
  assert.equal(listed.sameTreeRerun[0].command, 'node --test Warren contract.js');
  assert.equal(listed.unplannedJob[0].job, 'e2e', 'a ciCheck outside the plan names its job');
  assert.match(listed.rule, /identical tree in the final ci Verification/);
  // A per-alias plan applies only to its repository.
  const perAlias = plannedCiCoverage(receipts, { app: ['test'], lib: ['lint'] }, ['app', 'lib']);
  assert.deepEqual(routes(perAlias).hostedJob, ['app:Unit tests', 'app:test']);
  assert.ok(routes(perAlias).unplannedJob.includes('lib:Unit tests'), 'one repository\'s plan never covers another\'s receipt');
  assert.deepEqual(routes(plannedCiCoverage([], ['test'], ['app'])), { hostedJob: [], unplannedJob: [], sameTreeRerun: [], codeHealth: [] });
});

test('the alternative assurance names the enforced route only when a plan is declared', async () => {
  const candidate = { repositories: [{ alias: 'app' }] };
  const planned = await validationScope({ validation: { kind: 'alternative', reason: 'r', scope: 's', ciRequiredChecks: ['test'] } }, candidate);
  assert.match(planned.assurance, /^Proposed by implementer; .* CI qualification after convergence enforces the plan: ciCoverage names each receipt a planned hosted job covers, each one whose ciCheck names an unplanned job \(covered only if the final run requires and passes that job, or by a rerun\) and each one the final ci Verification must rerun on the identical tree\.$/);
  const bare = await validationScope({ validation: { kind: 'alternative', reason: 'r', scope: 's' } }, candidate);
  assert.equal(bare.assurance, 'Proposed by implementer; actual local receipts and sufficiency require independent assessment.');
});

test('hosted and FEATURE evaluator instructions name the same-tree route; the local SLICE instruction does not change', () => {
  const hosted = evaluatorInstructions({ scope: 'FEATURE' });
  assert.match(hosted, /must cover the approved scope that a hosted job can run; an absent or too narrow plan is an evidence finding/);
  for (const route of [/hostedJob \(a planned hosted job covers it\)/, /unplannedJob \(its ciCheck names a hosted job the plan omits; covered only if the final run requires and passes that job, or by a rerun\)/,
    /sameTreeRerun \(the final ci Verification must rerun it on the identical tree\)/, /codeHealth \(code-health coverage rules\)/, /qualification fails any receipt left uncovered/]) assert.match(hosted, route);
  assert.match(hosted, /cross-repository contract check that needs a sibling checkout\) listed under sameTreeRerun is therefore not a gap in the plan/);
  assert.equal(hosted.match(/runner\.validation\.ciCoverage sorts each receipt/g).length, 1, 'the hosted sentence appears once in the rules');
  const local = evaluatorInstructions({ scope: 'SLICE', sliceDelivery: 'local' });
  assert.doesNotMatch(local, /sameTreeRerun|ciCoverage/);
  assert.match(local, /Do not require runner\.validation\.ciRequiredChecks or a hosted run at this slice/);
});

const job = name => ({ id: name.length, name, status: 'completed', conclusion: 'success', started_at: '2026-12-06T00:00:00Z', completed_at: '2026-12-06T00:01:00Z', html_url: `https://github.com/fixture/project/actions/runs/7/job/${name}` });
const missing = check => check.missing.filter(item => item.startsWith('verification'));

test('the recorded routes match what CI qualification covers and refuses', async t => {
  const checks = [focusedCheck('Unit tests', { ciCheck: 'test' }), focusedCheck('Warren contract'), focusedCheck('E2E', { ciCheck: 'e2e' })];
  const f = await fixture(t, { rigor: 'light' });
  const head = await revise(f, { 'app.js': 'export const answer = 42;\n' }, 'r1', checks);
  const local = await localVerification(f, 'verify-r1-coverage', checks);
  // Rerunning the same checks on the same tree reuses the Verification revise recorded.
  assert.equal(local.reused, true);
  const result = await f.core.store.json(local.results[0]);
  const { validation } = await f.core.store.json(result.runner);
  assert.equal(validation.kind, 'alternative');
  assert.deepEqual(routes(validation.ciCoverage), { hostedJob: ['app:Unit tests'], unplannedJob: ['app:E2E'], sameTreeRerun: ['app:Warren contract'], codeHealth: [] });
  assert.match(validation.assurance, /enforces the plan/);

  await f.request('review.select', selection(), 'select');
  reviewers(f);
  await f.request('review.execute', {}, 'round-1');
  await git(f.repo, ['push', 'origin', 'HEAD:refs/heads/topic']);
  const treeId = (await git(f.repo, ['rev-parse', `${head}^{tree}`])).trim();
  f.core.runtime.fetchValidationRun = async () => ({ head_sha: head, status: 'completed', head_commit: { id: head, tree_id: treeId }, jobs: [job('test'), job('e2e')] });
  const ci = (operationId, reruns, requiredChecks = ['test']) => f.request('gate.execute', { gates: ['verification'], configuration: {
    validation: { kind: 'ci', runs: [{ alias: 'app', repository: 'fixture/project', run: 7, attempt: 1, requiredChecks }] }, checks: reruns } }, operationId);

  const bare = await ci('verify-ci-bare', []);
  const ciRunner = await f.core.store.json((await f.core.store.json(bare.event.payload.results[0])).runner);
  assert.equal(ciRunner.validation.ciCoverage, undefined, 'a ci Verification records no planned coverage');
  let check = await f.request('milestone.check', { name: 'acceptance' });
  const uncovered = [...missing(check).join('\n').matchAll(/consumed local receipt app: ([^(]+) \(/g)].map(match => `app:${match[1].trim()}`);
  const { unplannedJob, sameTreeRerun } = routes(validation.ciCoverage);
  assert.deepEqual(uncovered.sort(), [...unplannedJob, ...sameTreeRerun].sort(), 'without the unplanned job in the run, qualification refuses exactly the unplannedJob and sameTreeRerun receipts');

  // The sameTreeRerun receipt is rerun; the unplannedJob receipt is covered by
  // its hosted job once the final run requires and passes it.
  await ci('verify-ci-reruns', [focusedCheck('Warren contract')], ['test', 'e2e']);
  check = await f.request('milestone.check', { name: 'acceptance' });
  assert.deepEqual(missing(check), [], check.missing.join('; '));
  const qualification = check.outcomes.find(row => row.id === 'verification').ciQualification;
  assert.deepEqual(qualification.covered.map(row => `${row.receipt.split(' (')[0]}=${row.by}`).sort(),
    ['app: E2E=ci-required-check', 'app: Unit tests=ci-required-check', 'app: Warren contract=same-tree-receipt']);
});
