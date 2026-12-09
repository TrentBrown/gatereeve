import './helpers/private-scratch.js';
// Format repair rules shared by every reviewer entry point (spec AC1, AC2,
// AC3; issues #167, #135): the mandate assessment, the planning substance
// check and the gate.execute repair plan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateFormatRepair } from '../../plugin-src/shared/resources/protocol/current/execution.js';
import { mandateAssessmentRepaired, validatePlanningRepair, planningRepairPacket, planningRepairable, PLANNING_REPAIR_RULE }
  from '../../plugin-src/shared/resources/protocol/current/review-repair.js';
import { repairPlan } from '../../plugin-src/shared/resources/protocol/current/gate-repair.js';

const verdict = (extra = {}) => ({ gate: 'review', outcome: 'PASS', summary: 'Fixture verdict.', findings: [], dispositions: [], ...extra });
const assessment = (outcome, evidence = 'Fixture mandate evidence.') => ({ outcome, evidence });
const MANDATE = /Format repair must preserve mandate assessment/;

test('R1: an omitted mandate assessment (absent or null) may be supplied with each outcome', () => {
  for (const omitted of [verdict(), verdict({ mandateAssessment: null })]) {
    for (const outcome of ['PASS', 'FAIL', 'UNAVAILABLE']) {
      assert.doesNotThrow(() => validateFormatRepair(omitted, verdict({ mandateAssessment: assessment(outcome) })), `${outcome} after ${JSON.stringify(omitted.mandateAssessment)}`);
    }
  }
});

test('R1: a stated mandate assessment may reword its evidence but keeps a valid outcome and is never removed', () => {
  const original = verdict({ mandateAssessment: assessment('PASS', 'First wording.') });
  assert.doesNotThrow(() => validateFormatRepair(original, verdict({ mandateAssessment: assessment('PASS', 'Reworded evidence.') })));
  assert.throws(() => validateFormatRepair(original, verdict({ mandateAssessment: assessment('FAIL') })), /mandateAssessment\.outcome changed from PASS to FAIL/);
  assert.throws(() => validateFormatRepair(original, verdict()), /the stated mandateAssessment was removed/);
  assert.throws(() => validateFormatRepair(original, verdict({ mandateAssessment: null })), MANDATE);
});

test('R1: a stated assessment with an invalid or missing outcome may have a valid outcome supplied', () => {
  for (const before of [{ outcome: 'pass', evidence: 'Lowercase.' }, { evidence: 'No outcome.' }, { outcome: 'PASS' }]) {
    const supplied = before.outcome === 'PASS' ? assessment('PASS') : assessment('FAIL');
    assert.doesNotThrow(() => mandateAssessmentRepaired(before, supplied), JSON.stringify(before));
  }
});

test('R1: the verdict outcome is kept; PASS to FAIL only where the contract records the original as FAIL', () => {
  const advisory = { id: 'F1', severity: 'medium', blocking: false, criterion: 'R1', path: 'app/app.js', evidence: 'Advisory.' };
  // No blocking content: a repaired FAIL would change the verdict.
  assert.throws(() => validateFormatRepair(verdict({ findings: [advisory] }), verdict({ outcome: 'FAIL', findings: [advisory] }), ['R1']),
    /Verdict changes require substantive reassessment/);
  // A PASS reporting a blocking finding is recorded FAIL by its own content (#141).
  const blocking = { ...advisory, blocking: true };
  assert.doesNotThrow(() => validateFormatRepair(verdict({ findings: [blocking] }), verdict({ outcome: 'FAIL', findings: [blocking] }), ['R1']));
  // Supplying an assessment never turns a FAIL into a PASS.
  assert.throws(() => validateFormatRepair(verdict({ outcome: 'FAIL' }), verdict({ mandateAssessment: assessment('PASS') })), /Verdict changes require/);
});

const PATHS = ['requirements/design.md', 'requirements/spec.md'];
const planningFinding = (extra = {}) => ({ id: 'P1', document: 'requirements/spec.md', evidence: 'Fixture evidence.', blocking: true, severity: 'high',
  failureScenario: 'Fixture input -> wrong output', classId: 'fixture', classStatement: 'Fixture class.', ...extra });
const planning = (extra = {}) => ({ outcome: 'FAIL', summary: 'Fixture planning review.', findings: [planningFinding()], ...extra });

test('R3: a planning repair keeps every valid stated field and may supply omitted or invalid ones', () => {
  const original = planning({ findings: [planningFinding({ evidence: '', classId: undefined, document: 'requirements/other.md' }), planningFinding({ id: 'P2', severity: 'urgent', blocking: 'yes' })] });
  const corrected = planning({ findings: [planningFinding({ evidence: 'Supplied evidence.' }), planningFinding({ id: 'P2', severity: 'medium' })], summary: 'Reworded.' });
  assert.doesNotThrow(() => validatePlanningRepair(structuredClone(original), corrected, PATHS));
  const kept = planning();
  for (const [key, value] of [['id', 'P9'], ['document', 'requirements/design.md'], ['evidence', 'Other evidence.'], ['blocking', false], ['severity', 'medium'],
    ['failureScenario', 'Other -> other'], ['classId', 'other'], ['classStatement', 'Other class.']]) {
    assert.throws(() => validatePlanningRepair(kept, planning({ findings: [planningFinding({ [key]: value })] }), PATHS), new RegExp(`findings\\[0\\] changed ${key}`), key);
  }
});

test('R3: a planning repair keeps the outcome and the finding count, with no PASS-to-FAIL exception', () => {
  assert.throws(() => validatePlanningRepair(planning(), planning({ outcome: 'PASS', findings: [planningFinding({ blocking: false })] }), PATHS), /outcome changed from FAIL to PASS/);
  assert.throws(() => validatePlanningRepair(planning({ outcome: 'PASS' }), planning(), PATHS), /outcome changed from PASS to FAIL/);
  assert.throws(() => validatePlanningRepair(planning(), planning({ findings: [] }), PATHS), /findings has 0 entries; the original had 1/);
  assert.doesNotThrow(() => validatePlanningRepair(planning({ outcome: 'Fail' }), planning(), PATHS), 'an invalid outcome may be supplied');
});

test('R3: the planning mandate assessment follows the R1 rule, and an unparseable original has nothing to preserve', () => {
  assert.doesNotThrow(() => validatePlanningRepair(planning({ mandateAssessment: null }), planning({ mandateAssessment: assessment('FAIL') }), PATHS));
  assert.throws(() => validatePlanningRepair(planning({ mandateAssessment: assessment('FAIL') }), planning({ mandateAssessment: assessment('PASS') }), PATHS), MANDATE);
  assert.doesNotThrow(() => validatePlanningRepair(null, planning({ outcome: 'PASS', findings: [] }), PATHS));
});

test('R3: the repair packet is the first packet plus repair {original, diagnostic, rule}; only contract and parse failures repair', () => {
  const packet = { artifact: 'spec', documents: [{ path: 'requirements/spec.md', hash: 'sha256:x' }] };
  assert.deepEqual(planningRepairPacket(packet, { outcome: 'PASS' }, 'Planning finding evidence must be nonempty text'),
    { ...packet, repair: { original: { outcome: 'PASS' }, diagnostic: 'Planning finding evidence must be nonempty text', rule: PLANNING_REPAIR_RULE } });
  assert.equal(planningRepairPacket(packet, undefined, 'x').repair.original, null);
  assert.equal(planningRepairable({ planningContract: true }), true);
  assert.equal(planningRepairable({ providerFailure: { category: 'malformed-output' } }), true);
  for (const error of [{ code: 'AGENT_PROVIDER_TIMEOUT' }, { providerFailure: { category: 'transient' } }, new Error('receipt mismatch')]) assert.equal(planningRepairable(error), false);
});

test('R2: the gate.execute repair plan repairs each invalid verdict once', () => {
  const input = { gates: ['code', 'spec'], configuration: { provider: 'codex' }, consumed: [{ hash: 'sha256:v' }] };
  const row = (gate, extra = {}) => ({ ref: { hash: `sha256:${gate}` }, verdict: { gate, outcome: 'UNAVAILABLE', invalidVerdictContract: true, ...extra } });
  assert.deepEqual(repairPlan(input, [{ ref: { hash: 'sha256:a' }, verdict: { gate: 'code', outcome: 'PASS' } }]), []);
  // Retained originals: one single-gate repair input each.
  assert.deepEqual(repairPlan(input, [row('code', { unvalidatedVerdict: {} }), { ref: { hash: 'sha256:s' }, verdict: { gate: 'spec', outcome: 'PASS' } }]).map(plan => plan.request),
    [{ ...input, gates: ['code'], repair: { hash: 'sha256:code' } }]);
  // Nothing parseable: the whole request once.
  assert.deepEqual(repairPlan(input, [row('code'), row('spec')]).map(plan => [plan.gates, plan.request]), [[['code', 'spec'], input]]);
  // An unparseable gate beside a parseable invalid peer: that gate alone, the peer with repair.
  assert.deepEqual(repairPlan(input, [row('code'), row('spec', { unvalidatedVerdict: {} })]).map(plan => plan.request),
    [{ ...input, gates: ['code'] }, { ...input, gates: ['spec'], repair: { hash: 'sha256:spec' } }]);
});
