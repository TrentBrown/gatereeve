import './helpers/private-scratch.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { effectivePackage, newerVersion, repinWarrenPackage } from '../../plugin-src/shared/resources/protocol/current/warren-repin.js';
import { requireRuntimePin } from '../../plugin-src/shared/resources/protocol/current/warren-bootstrap.js';
import { bootstrapRuntimeScope } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { workflowAdmission } from '../../plugin-src/shared/resources/protocol/current/warren-lifecycle.js';
import { OLD, NEW, hash, human, workflow, grantFor, verificationFor, admissionInput, packageObservation } from './helpers/repin-fixture.js';

// #254: re-pinning moves a parked or ended workflow forward only, under an
// explicit human grant, and keeps the admission, mandate and checkpoint.

test('SemVer precedence decides newer; build metadata is ignored and nonsense refuses', () => {
  for (const [a, b] of [['0.1.0-rc.42', '0.1.0-rc.40'], ['0.1.0-rc.10', '0.1.0-rc.9'], ['0.1.0', '0.1.0-rc.42'], ['0.2.0', '0.1.9'],
    ['1.0.0', '0.9.9'], ['0.1.0-rc.1.1', '0.1.0-rc.1'], ['0.1.0-beta', '0.1.0-alpha'], ['0.1.0-alpha', '0.1.0-1'], ['0.1.0-rc.43+b1', '0.1.0-rc.42']]) {
    assert.equal(newerVersion(a, b), true, `${a} > ${b}`); assert.equal(newerVersion(b, a), false, `${b} < ${a}`);
  }
  assert.equal(newerVersion('0.1.0-rc.9', '0.1.0-rc.10'), false);
  // Beyond Number.MAX_SAFE_INTEGER the comparison stays exact.
  assert.equal(newerVersion('9007199254740993.0.0', '9007199254740992.0.0'), true);
  assert.equal(newerVersion('1.0.0-rc.9007199254740993', '1.0.0-rc.9007199254740992'), true);
  for (const [a, b] of [['0.1.0', '0.1.0'], ['0.1.0+b2', '0.1.0+b1']]) assert.equal(newerVersion(a, b), false);
  for (const bad of ['v1.0.0', '1.0', '01.0.0', '1.0.0-', '1.0.0-01', '']) assert.throws(() => newerVersion(bad, '0.1.0'), /Semantic Versioning/);
});

const unchanged = (f, before) => {
  const { admission, lifecycle } = f.ledger.status(f.id);
  assert.deepEqual(lifecycle, before.lifecycle); assert.deepEqual(admission, before.admission);
};

for (const stage of ['workload-ended', 'parked']) test(`a human grant re-pins a ${stage} workflow and keeps admission, checkpoint and allowance`, async t => {
  const f = await workflow(t, { stage }), before = f.ledger.status(f.id), grant = grantFor(f), verification = verificationFor();
  assert.equal(before.lifecycle.phase, stage);
  const result = repinWarrenPackage(f.ledger, f.id, 'repin-1', grant, verification);
  assert.equal(result.replayed, false);
  const { admission, lifecycle } = f.ledger.status(f.id);
  assert.deepEqual(admission, before.admission);
  assert.equal(admission.admissionId, workflowAdmission(f.admission).admissionId);
  assert.deepEqual(lifecycle.packagePin, NEW);
  assert.deepEqual(lifecycle.verification.package, verification.package);
  assert.deepEqual(lifecycle.verification.native, verification.native);
  assert.equal(lifecycle.verification.admissionId, before.lifecycle.verification.admissionId);
  // Every other lifecycle field is identical (phase, blocker, park and
  // continuation history, checkpoint, allowance, workloads, admissionId).
  const rest = ({ packagePin, packagePins, verification: { package: p, native, ...verification }, revision, ...other }) => ({ ...other, verification });
  assert.deepEqual(rest(lifecycle), rest({ ...before.lifecycle, packagePin: null, packagePins: null }));
  assert.equal(lifecycle.revision, before.lifecycle.revision + 1);
  const receipt = JSON.parse(f.ledger.db.prepare('SELECT body FROM operations WHERE workflow=? AND operation_id=?').get(f.id, 'repin-1').body);
  assert.deepEqual(receipt.input, { kind: 'repin-package', grant });
  assert.deepEqual(receipt.state, lifecycle);
  assert.deepEqual(lifecycle.packagePins, [{ previous: OLD, package: NEW, previousInventoryDigest: before.lifecycle.verification.package.inventoryDigest,
    inventoryDigest: verification.package.inventoryDigest, checkpointId: grant.checkpointId, authority: human }]);
  assert.deepEqual(effectivePackage(admission, lifecycle), NEW);
  // Replay of the same grant changes nothing; another grant under the same ID refuses.
  const after = f.ledger.status(f.id);
  assert.equal(repinWarrenPackage(f.ledger, f.id, 'repin-1', grant, verificationFor()).replayed, true);
  unchanged(f, after);
  const later = { version: '0.1.0-rc.44', digest: hash('package rc.44') };
  assert.throws(() => repinWarrenPackage(f.ledger, f.id, 'repin-1', { ...grant, previous: NEW, package: later }, verificationFor(later)), /reused for different input/);
  // A later re-pin chains from the effective pin, not the admission's.
  assert.throws(() => repinWarrenPackage(f.ledger, f.id, 'repin-2', { ...grant, package: later }, verificationFor(later)), /current package pin/);
  repinWarrenPackage(f.ledger, f.id, 'repin-2', { ...grant, previous: NEW, package: later }, verificationFor(later));
  const chained = f.ledger.status(f.id).lifecycle;
  assert.deepEqual(chained.packagePin, later); assert.equal(chained.packagePins.length, 2);
  assert.deepEqual(chained.packagePins[1].previous, NEW);
  assert.equal(chained.packagePins[1].previousInventoryDigest, verification.package.inventoryDigest);
});

test('every refusal condition leaves the ledger unchanged', async t => {
  const f = await workflow(t), grant = grantFor(f), before = f.ledger.status(f.id);
  const refuse = (input, verification, pattern, id) => {
    assert.throws(() => repinWarrenPackage(f.ledger, f.id, id, input, verification), pattern, id);
    unchanged(f, before);
  };
  const { authority, ...noAuthority } = grant;
  refuse(noAuthority, verificationFor(), /exactly a human authority/, 'missing-key');
  refuse({ ...grant, reason: 'extra' }, verificationFor(), /exactly a human authority/, 'extra-key');
  refuse({ ...grant, authority: { ...authority, kind: 'autonomous-evaluator' } }, verificationFor(), /human instruction/, 'agent');
  refuse({ ...grant, checkpointId: hash('stale') }, verificationFor(), /retained checkpoint/, 'checkpoint');
  refuse({ ...grant, previous: { version: '0.1.0-rc.39', digest: hash('package rc.39') } }, verificationFor(), /current package pin/, 'previous');
  refuse({ ...grant, package: { ...NEW, digest: OLD.digest } }, verificationFor(), /distinct previous and new/, 'same-digest');
  const older = { version: '0.1.0-rc.39', digest: hash('package rc.39') };
  refuse({ ...grant, package: older }, verificationFor(older), /only to a newer package/, 'older');
  const equal = { version: OLD.version, digest: hash('rebuilt rc.40') };
  refuse({ ...grant, package: equal }, verificationFor(equal), /only to a newer package/, 'equal');
  const odd = { version: 'latest', digest: hash('latest') };
  refuse({ ...grant, package: odd }, verificationFor(odd), /Semantic Versioning/, 'unparseable');
  refuse(grant, verificationFor({ ...NEW, digest: hash('other build') }), /does not observe the granted package/, 'observed-other');
  refuse(grant, { ...verificationFor(), native: { ...verificationFor().native, packageDigest: OLD.digest } }, /does not observe/, 'native-other-package');
  refuse(grant, { package: verificationFor().package }, /does not observe/, 'no-native');
  refuse(grant, verificationFor(NEW, 'another-model'), /different reviewer pair/, 'models');
});

for (const stage of ['admitted', 'active', 'pending', 'cancelled']) test(`a workflow that is ${stage} is not re-pinned`, async t => {
  const f = await workflow(t, { stage: ['cancelled', 'pending'].includes(stage) ? 'workload-ended' : stage, issueId: 'issue-' + stage });
  if (stage === 'cancelled') f.ledger.cancel(f.id, 'cancel', human);
  if (stage === 'pending') f.ledger.reserve(f.id, 'continue', { failure: hash('failure'), progress: hash('progress'), remedy: 'Retry', remediable: true });
  const before = f.ledger.status(f.id);
  const expected = { admitted: ['phase', 'admitted'], active: ['phase', 'running'], pending: ['phase', 'dispatch-pending'], cancelled: ['cancelled', true] }[stage];
  assert.equal(before.lifecycle[expected[0]], expected[1]);
  if (stage === 'pending') assert.ok(before.lifecycle.pending);
  assert.throws(() => repinWarrenPackage(f.ledger, f.id, 'repin', grantFor(f), verificationFor()), /reconciled ended or parked workflow/);
  unchanged(f, before);
});

test('the runtime pin, bootstrap scope and bootstrap check follow the effective package', async t => {
  const f = await workflow(t), writer = id => ({ runId: id, requestId: 'continue-' + id });
  const pin = (p, extra = {}) => ({ ...packageObservation(p), packageRoot: '/opt/gatereeve/package', nodePath: '/opt/node/bin/node', ...extra });
  const strip = ({ fileDigests, ...rest }) => rest;
  // Unpinned: the admission governs, as before.
  let scope = await bootstrapRuntimeScope(f.ledger.status(f.id).lifecycle, {});
  assert.equal(scope.packagePin, undefined); assert.equal(scope.runtime.digest, OLD.digest);
  const { admission } = f.ledger.status(f.id);
  assert.deepEqual(requireRuntimePin(admission, { runtime: scope.runtime }), OLD);
  repinWarrenPackage(f.ledger, f.id, 'repin', grantFor(f), verificationFor());
  scope = await bootstrapRuntimeScope(f.ledger.status(f.id).lifecycle, {});
  assert.deepEqual(scope.packagePin, NEW); assert.equal(scope.runtime.inventoryDigest, packageObservation(NEW).inventoryDigest);
  assert.deepEqual(requireRuntimePin(admission, scope), NEW);
  assert.throws(() => requireRuntimePin(admission, { runtime: scope.runtime }), /differs from admission pin/);
  assert.throws(() => requireRuntimePin(admission, { packagePin: NEW }), /differs from admission pin/, 'a re-pin without a runtime record refuses');
  assert.throws(() => requireRuntimePin(admission, { ...scope, runtime: { ...scope.runtime, ...OLD } }), /differs from admission pin/);
  for (const bad of [{ version: NEW.version }, { ...NEW, extra: 1 }, { ...NEW, digest: 'sha256:short' }, { ...NEW, version: '' }])
    assert.throws(() => requireRuntimePin(admission, { ...scope, packagePin: bad }), /Invalid host package re-pin/);
  // A continuation under the re-pinned package records only the re-pinned runtime.
  const w = writer('run_2');
  f.ledger.reserve(f.id, w.requestId, { failure: hash('failure'), progress: hash('progress'), remedy: 'Run on the fixed package', remediable: true });
  f.ledger.observe(f.id, 'observe-2', w.requestId, { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: w.runId });
  assert.throws(() => f.ledger.recordRuntimePin(f.id, 'old-pin', w, strip(pin(OLD))), /differs from admitted package/);
  f.ledger.recordRuntimePin(f.id, 'new-pin', w, strip(pin(NEW)));
  assert.equal(f.ledger.status(f.id).lifecycle.workloads.at(-1).runtimePin.digest, NEW.digest);
});

test('an unpinned workflow keeps the admitted runtime pin, and a different package is still a different admission', async t => {
  const f = await workflow(t, { stage: 'active', issueId: 'issue-unpinned' });
  const strip = ({ fileDigests, ...rest }) => rest, w = { runId: 'run_1', requestId: 'initial' };
  const runtime = p => strip({ ...packageObservation(p), packageRoot: '/opt/p', nodePath: '/opt/node' });
  assert.throws(() => f.ledger.recordRuntimePin(f.id, 'new-pin', w, runtime(NEW)), /differs from admitted package/);
  f.ledger.recordRuntimePin(f.id, 'old-pin', w, runtime(OLD));
  // Dispatch registers the admission it is given: another package is refused.
  assert.throws(() => f.ledger.registerVerified({ ...admissionInput({ issueId: 'issue-unpinned' }), package: NEW }), /different logical workflow/);
  assert.equal(identity(f.ledger.status(f.id).admission.package), identity(OLD));
});
