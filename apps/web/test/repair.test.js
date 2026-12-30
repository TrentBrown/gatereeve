import test from 'node:test';
import assert from 'node:assert/strict';
import { readable, safe } from '../server/redact.js';
import { bind } from '../server/binding.js';
import { checksFor } from '../server/checks.js';
import { lane } from '../server/findings.js';
import { analyze } from '../server/history.js';
import { loopLabel } from '../client/verdict.js';
import * as rounds from '../client/rounds.js';

test('credential headers are recognized in all positions including session fields', () => {
  for (const label of [
    'Session ID',
    'Session Key',
    'session_id',
    'X-Auth',
    'Cookie',
    'Client Secret',
    'Private Key',
    'Access Token',
    'DB_PASSWORD',
    '**API Key**',
  ]) {
    for (const header of ['Account | ' + label, label + ' | Account', 'A | ' + label + ' | B']) {
      for (const mask of [readable, safe]) {
        const shown = mask(header + '\n--- | ---\noperator | canary-one\ntwo | canary-two\n\nNext paragraph');
        assert.doesNotMatch(shown, /canary/, label);
        assert.match(shown, /Next paragraph/);
      }
    }
  }
});
test('approved rubric remains readable through R12 and beyond', () => {
  const spec =
    '| ID | Coverage | Requirement | Failure | Test |\n|---|---|---|---|---|\n| R3 | AC1 Content safety | Hostile Markdown, diagrams, unsafe links, out-of-root targets and seeded sensitive trace fields are contained. Withheld detail is identified safely. | Script executes, remote content loads, an unrelated file opens or a seeded secret reaches a browser response. | Synthetic input cases, response inspection and network capture |\n| R12 | AC5 Explain R5 | The trend, duration switch, selected revision, reviewer reports and finding history reconcile to the defining journey. The reopened issue leads to the R6 verification. | R5 shows four distinct blockers, hides one report, counts a separate gate or treats a code edit as proof. | Replay, per-round count table and linked evidence |';
  const rows = spec.split('\n').filter((line) => /^\| R\d+ \|/.test(line));
  assert.ok(rows.some((x) => x.startsWith('| R12 |')));
  assert.deepEqual(
    readable(spec)
      .split('\n')
      .filter((line) => /^\| R\d+ \|/.test(line)),
    rows,
  );
});
test('ordinary credential prose does not suppress more rows or text', () => {
  const prose = [
    'Policy | Description',
    '--- | ---',
    'Example | Protect a seeded secret',
    'UX | Review credential handling',
    'Audit | Session ID policy',
    'Token lifetime -- 30 minutes',
    'Password policy requires <limits>',
    'A password is required.',
    'Avoid passing credentials in --verbose mode',
  ].join('\n');
  assert.equal(readable(prose), prose);
  assert.doesNotMatch(
    readable('Account | Address\n--- | ---\nToken | canary\nExample | public text'),
    /canary/,
  );
  assert.match(
    readable('Account | Address\n--- | ---\nToken | canary\nExample | public text'),
    /public text/,
  );
});
test('lane count is unknown when a disposition lacks its original finding', () => {
  const results = new Map([
    ['later', { outcome: 'FAIL', findings: [], dispositions: [{ id: 'absent', status: 'present' }] }],
  ]);
  const l = lane({ provider: 'peer', results: [{ hash: 'later' }] }, results, null, new Map());
  const [round] = analyze([{ lanes: [l, { status: 'PASS', items: [] }] }]);
  assert.equal(round.count, null);
  assert.equal(round.findings[0].state, 'Unknown');
  assert.match(rounds.laneCount(l), /unknown/i);
  assert.match(rounds.laneCount({ status: 'PASS', items: [] }), /0 blockers/);
  assert.match(rounds.laneCount({ status: 'FAIL', items: [{ blocking: true }] }), /1 blocker$/);
});
test('accepted review exception supersedes repair guidance without erasing failures', () => {
  const checks = checksFor(
    'c',
    new Map(),
    [{ id: 'review', required: true, exception: true, satisfied: true, outcome: 'FAIL' }],
    [],
  );
  const r = {
    qualified: true,
    checks: [...checks, { name: 'verification', status: 'PASS' }],
    count: 1,
    lanes: [{ status: 'FAIL' }, { status: 'PASS' }],
  };
  const decision = rounds.verdictFor(r);
  assert.equal(decision.verdict, 'Exception');
  assert.equal(loopLabel(r, decision.verdict), 'Accepted review exception');
  assert.ok(decision.cleared && !decision.blocked);
  assert.equal(r.count, 1);
  for (const patch of [
    { qualified: false },
    { invalidated: true },
    { pending: true },
    { checks: [...checks, { name: 'verification', status: 'FAIL' }] },
    { checks: [{ name: 'whiteboard', status: 'Accepted exception' }] },
  ]) {
    assert.ok(!rounds.verdictFor({ ...r, ...patch }).cleared);
  }
});
test('later opt-out does not change accepted obligations or impose later gates on the past', () => {
  const prior = {
    lanes: [],
    checks: checksFor(
      'a',
      new Map(),
      [{ id: 'code-health', required: true, outcome: 'PASS', result: { hash: 'receipt' } }],
      [],
    ),
  };
  const latest = { lanes: [], checks: [{ name: 'code-health', status: 'FAIL' }] };
  bind({ optionalGates: ['whiteboard'] }, [], [prior, latest]);
  assert.equal(prior.checks[0].obligation, 'Required');
  assert.ok(prior.checks[0].required);
  assert.ok(prior.required.includes('code-health') && !prior.required.includes('whiteboard'));
  assert.equal(latest.checks[0].obligation, 'Inactive');
  assert.ok(latest.required.includes('whiteboard'));
});
