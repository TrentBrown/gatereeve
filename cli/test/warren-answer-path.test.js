import './helpers/private-scratch.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { applyParkAnswer } from '../../plugin-src/shared/resources/protocol/current/warren-bootstrap.js';
import { parkFollowUpAnswer } from '../../plugin-src/shared/resources/protocol/current/warren-finalize.js';
import { withHumanAmendments, humanAnswerAmendments, SUMMARY_END } from '../../plugin-src/shared/resources/protocol/current/publication.js';
import { answerRemedy } from '../../plugin-src/shared/resources/protocol/current/warren-answer.js';
import { managedWarrenBootstrap } from '../../plugin-src/shared/resources/protocol/current/warren-controller.js';
import { sweepWarren } from '../../plugin-src/shared/resources/protocol/current/warren-sweep.js';
import { currentPark } from '../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { ledgerFixture, fakeQuestions, fakeGithub, fakeSlack, human, simulateResume } from './helpers/warren-park-fixture.js';

const authority = { kind: 'human-confirmed', instruction: 'Accept the risk', context: 'Warren question q1 answer revision 1 at t on Warren w by operator' };
const answer = (fragment, extra = {}) => ({ parkId: 'sha256:' + 'a'.repeat(64), questionId: 'q1', optionId: fragment.kind, fragment, note: null, authority, remedy: 'r', ...extra });

test('the continuation bootstrap records the answer as human authority in its own checkpoint (spec R5)', async () => {
  const calls = [];
  const core = { execute: async request => { calls.push(request); return {}; } };
  assert.equal(await applyParkAnswer(core, null), null);
  await applyParkAnswer(core, answer({ kind: 'retry' }));
  assert.deepEqual(calls.map(call => call.operation), ['run.continue']);
  assert.deepEqual(calls[0].input.authority, authority);
  calls.length = 0;
  await applyParkAnswer(core, answer({ kind: 'accept-risk', followUps: ['F-1', 'F-2'] }));
  assert.deepEqual(calls.map(call => call.operation), ['run.continue', 'followup.decide']);
  assert.deepEqual(calls[1].input.followUps, ['F-1', 'F-2']);
  assert.equal(calls[1].input.decision, 'accept-risk');
  assert.equal(calls[1].input.authority.kind, 'human-confirmed');
  await assert.rejects(applyParkAnswer(core, { ...answer({ kind: 'retry' }), authority: { kind: 'policy-default' } }), /human/);
});

test('a park answer bypasses the repeated-failure park, but never the allowance (spec R5)', async t => {
  const fx = await ledgerFixture(t, { allowance: 2, parked: false });
  const failure = { failure: identity('f'), progress: identity('p'), remedy: 'Same remedy', remediable: true };
  fx.ledger.reserve(fx.workflowId, 'c1', failure);
  fx.ledger.observe(fx.workflowId, 'o2', 'c1', { instanceId: 'playpen-fixture', projectId: 'prj_fixture', runId: 'run_2' });
  fx.ledger.ended(fx.workflowId, 'e2', 'run_2', 'failed');
  assert.equal(fx.ledger.reserve(fx.workflowId, 'c2', failure).state.blocker, 'repeated failure without retained progress');
  const withAnswer = fx.ledger.reserve(fx.workflowId, 'c3', { ...failure, answer: answer({ kind: 'direction' }, { note: 'Try the other API' }) });
  assert.equal(withAnswer.state.phase, 'dispatch-pending');
  assert.equal(withAnswer.state.pending.continuation.answer.note, 'Try the other API');
  assert.throws(() => fx.ledger.reserve(fx.workflowId, 'c4', { ...failure, answer: { ...answer({ kind: 'retry' }), authority: human, parkId: 'bad' } }), /park, option/);
});

test('finalization reads the answered follow-up decision with its human authority (spec R5)', () => {
  const lifecycle = { parks: [{ parkId: 'sha256:' + 'b'.repeat(64), answer: { optionId: 'accept-risk', questionId: 'q9' }, effect: { kind: 'accept-risk', authority },
    record: { options: [{ id: 'accept-risk', authorizes: { kind: 'accept-risk', followUps: ['F-1'] } }] } }] };
  assert.deepEqual(parkFollowUpAnswer(lifecycle), { parkId: lifecycle.parks[0].parkId, questionId: 'q9', fragment: { kind: 'accept-risk', followUps: ['F-1'] }, authority });
  assert.equal(parkFollowUpAnswer({ parks: [] }), null);
});

test('amendments from park answers are listed in the published summary with note, link and spec change (spec R8)', () => {
  const end = SUMMARY_END;
  const state = { decisions: [
    { kind: 'amend', authority: { kind: 'human-confirmed', instruction: 'Also support CSV export.', context: 'Warren question q1 (https://warren.example/questions/q1) answer revision 2' },
      previousDocuments: { 'spec.md': { hash: 'sha256:' + '1'.repeat(64) } }, documents: { 'spec.md': { hash: 'sha256:' + '2'.repeat(64) } } },
    { kind: 'amend', authority: { kind: 'autonomous-evaluator' } }] };
  assert.equal(humanAnswerAmendments(state).length, 1);
  const section = withHumanAmendments(`summary\n${end}`, state);
  assert.match(section, /\*\*Requirements changed mid-run by human answer\*\*/u);
  assert.match(section, /"Also support CSV export\." \(https:\/\/warren\.example\/questions\/q1; spec\.md 111111111111 → 222222222222\)/u);
  assert.equal(withHumanAmendments(`summary\n${end}`, { decisions: [] }), `summary\n${end}`);
});

test('the amendment continuation carries the verbatim note, IDs and the clarity-first instruction (spec R8)', () => {
  const text = answerRemedy({ note: 'Use "v2" only', questionId: 'q1', questionUrl: 'https://warren.example/questions/q1', revision: '2' },
    { label: 'Amend the requirements', authorizes: { kind: 'amend' } });
  assert.match(text, /Human note \(verbatim\): """Use "v2" only"""/u);
  assert.match(text, /Question q1 \(https:\/\/warren\.example\/questions\/q1\) answer revision 2/u);
  assert.match(text, /First check the amendment is clear enough/u);
  assert.match(text, /goal\.park with a clarification question \(reasonClass clarification, context\.followsQuestion/u);
  const prompt = managedWarrenBootstrap({ nodePath: '/usr/bin/node', packageRoot: '/opt/gatereeve', leaseDirectory: '/srv/leases' });
  assert.match(prompt, /run park <file> with blockers, evidence and a structured question \(no pr/u);
});

test('the sweep posts one amendment-recorded comment and outcome once the amend is checkpointed (spec R8)', async t => {
  const fx = await ledgerFixture(t);
  const questions = fakeQuestions(), github = fakeGithub();
  let amend = null;
  const deps = { questions, github, slack: fakeSlack(), cancel: async () => {}, resume: async args => { simulateResume(fx.ledger, args.workflowId, 'a'); return { kind: args.fragment.kind, summary: 'continued', coordinate: false }; },
    controllerLive: async () => true, spawnCoordinator: async () => {}, checkpointPark: async () => null, amendmentFor: async () => amend };
  const now = () => Date.parse('2026-12-05T09:00:00Z');
  await sweepWarren({ ledger: fx.ledger, deps, now });
  await questions.answer('q1', { optionId: 'amend', note: 'Also export CSV.' });
  await sweepWarren({ ledger: fx.ledger, deps, now });
  assert.equal(github.comments.filter(row => row.body.includes(':amendment -->')).length, 0, 'nothing before the amend exists');
  amend = { event: 'sha256:' + 'e'.repeat(64), diff: '+ AC9. Export CSV.' };
  await sweepWarren({ ledger: fx.ledger, deps, now }); await sweepWarren({ ledger: fx.ledger, deps, now });
  const comments = github.comments.filter(row => row.body.includes(':amendment -->'));
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /> Also export CSV\.[\s\S]*\+ AC9\. Export CSV\./u);
  assert.equal(questions.rows.get('q1').outcomes.filter(item => item.key === 'amendment').length, 1);
  assert.equal(currentPark(fx.ledger.status(fx.workflowId).lifecycle).answer.optionId, 'amend');
});
