import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, human } from './helpers/lightweight-fixture.js';
import { CurrentCore, project } from '../../plugin-src/shared/resources/protocol/current/core.js';
import { currentSnapshot } from '../../plugin-src/shared/resources/protocol/current/adapter.js';
import { stopHook, STALL_LIMIT } from '../../plugin-src/shared/resources/protocol/current/stop.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';

// Issue #264: the report target in run state, the report step in `next`,
// report.record and the Stop-hook backstop, through the real core.
const snapshot = f => currentSnapshot(f.context, {}, { entryPoints: { adapter: 'adapter.js', cli: 'gatereeve' } });
const ask = (f, id = 'ask') => f.request('decision.ask', { kind: 'accept', question: 'Accept the candidate as it stands?' }, id);
async function append(f, type, payload, id) {
  const { state } = await f.core.state();
  return f.core.store.append(state.runId, state.eventCount, type, payload, { id, hash: identity(payload) });
}
const admitted = coordinatorId => ({ admissionId: 'sha256:' + 'a'.repeat(64), workflowId: 'wf-' + 'b'.repeat(32), preparationId: 'sha256:' + 'c'.repeat(64),
  ...(coordinatorId ? { coordinatorId } : {}) });

test('run.start records a validated report target and refuses a malformed one before writing', async t => {
  const f = await fixture(t, { report: { target: 't3:mcp:launch:abc123', title: 'Thread A' } });
  const { state, events } = await f.core.state();
  assert.deepEqual(events[0].payload.report, { target: 't3:mcp:launch:abc123', title: 'Thread A' });
  assert.deepEqual(state.report, { target: 't3:mcp:launch:abc123', title: 'Thread A' });
  const status = await snapshot(f);
  assert.equal(status.delivery.report.target, 't3:mcp:launch:abc123');
  assert.deepEqual(status.delivery.report.reports, [], 'nothing holds yet');
  await assert.rejects(fixture(t, { report: { target: 'slack:general' } }), /report target is t3:/u);
  await assert.rejects(fixture(t, { report: { target: 't3:x', title: '' } }), /1-120 characters/u);
  const plain = await fixture(t);
  assert.equal((await plain.core.state()).state.report, null);
  assert.equal((await snapshot(plain)).delivery.report, null, 'no target, no report');
});

test('report.target sets, replaces and clears the target, and is refused once Warren holds the run', async t => {
  const f = await fixture(t);
  await f.request('report.target', { target: 't3:thread-1' }, 'target-1');
  assert.equal((await f.core.state()).state.report.target, 't3:thread-1');
  await f.request('report.target', { target: 'warren:crd_0123456789ab', title: 'Pilot' }, 'target-2');
  assert.deepEqual((await f.core.state()).state.report, { target: 'warren:crd_0123456789ab', title: 'Pilot' });
  await f.request('report.target', { target: null }, 'target-3');
  assert.equal((await f.core.state()).state.report, null);
  await assert.rejects(f.request('report.target', { target: 't3:bad target' }, 'bad'), /report target is t3:/u);
  await f.request('report.target', { target: 't3:thread-1' }, 'target-4');
  await assert.rejects(f.request('report.target', {}, 'no-target'), /A report needs a target/u, 'no target and no clear is refused, not a silent clear');
  assert.equal((await f.core.state()).state.report.target, 't3:thread-1');
  const managed = new CurrentCore(f.context, f.core.store, { warrenCheckpoint: { flush: async () => {}, sourceBindings: [] } });
  await assert.rejects(managed.execute({ operation: 'report.target', input: { target: 't3:x' }, operationId: 'managed' }), /not available in a Warren-managed run/u);
  await append(f, 'WARREN_ADMITTED', admitted('crd_0123456789ab'), 'bound');
  await assert.rejects(f.request('report.target', { target: 't3:x' }, 'after-bind'), /not available in a Warren-managed run/u);
});

test('a due t3 report displaces next until report.record confirms it; a new target receives it again', async t => {
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const before = (await snapshot(f)).delivery.next;
  const asked = (await ask(f)).event;
  const status = await snapshot(f);
  const due = status.delivery.report.reports.find(item => item.state === 'question');
  assert.equal(due.key, `question:${asked.hash}`);
  assert.equal(due.due, true);
  assert.match(due.message, /^feature\nSTATE: question\n/u);
  assert.match(due.message, /\nNEEDS: Accept the candidate as it stands\?\nPR: none recorded$/u);
  const next = status.delivery.next;
  assert.equal(next.step, 'report');
  assert.equal(next.report.threadId, 'thread-1');
  assert.equal(next.report.message, due.message);
  assert.deepEqual(next.input, { key: due.key });
  assert.equal(next.then.step, before.step, 'the displaced step is kept');
  await assert.rejects(f.request('report.record', { key: 'question:sha256:nope' }, 'wrong'), /is not due/u);
  await assert.rejects(f.request('report.record', { key: due.key, extra: 1 }, 'extra'), /exactly the due report key/u);
  const recorded = await f.request('report.record', { key: due.key }, 'record');
  assert.deepEqual(recorded.event.payload, { key: due.key, state: 'question', target: 't3:thread-1', messageDigest: due.messageDigest });
  const replay = await f.request('report.record', { key: due.key }, 'record');
  assert.equal(replay.event.hash, recorded.event.hash, 'an exact replay returns the recorded event');
  const after = await snapshot(f);
  assert.equal(after.delivery.next.step, before.step, 'next returns to the displaced step');
  assert.equal(after.delivery.report.reports[0].sent, true);
  await assert.rejects(f.request('report.record', { key: due.key }, 'again'), /is not due/u);
  await f.request('report.target', { target: 't3:thread-2' }, 'retarget');
  const moved = await snapshot(f);
  assert.equal(moved.delivery.next.step, 'report', 'the new target has not received it');
  assert.equal(moved.delivery.next.report.threadId, 'thread-2');
});

test('a human decision with authorize-merge as an action clears the unsent question and restores next', async t => {
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const before = (await snapshot(f)).delivery.next;
  const subject = identity({ candidate: 'test candidate' });
  const { event } = await f.request('decision.ask', {
    kind: 'authorize-merge', subject, question: 'Authorize the merge?',
  }, 'ask-merge');
  const key = `question:${event.hash}`;
  const pending = (await snapshot(f)).delivery;
  assert.equal(pending.report.reports.find(item => item.key === key)?.due, true);
  assert.equal(pending.next.step, 'report');
  assert.equal(pending.next.report.key, key);
  assert.deepEqual(pending.next.then, before);

  await append(f, 'DECIDED', {
    kind: 'accept', subject, actions: ['authorize-merge'], authority: human,
    reason: 'The candidate is ready.', consequences: 'Accept and authorize merge.',
  }, 'accept-and-authorize');

  const answered = (await snapshot(f)).delivery;
  assert.deepEqual(answered.report.reports, [], 'the unsent question stops holding');
  assert.deepEqual(answered.next, before);
  await assert.rejects(f.request('report.record', { key }, 'stale-question'), /is not due/u);
});

test('a warren target is never sent: before binding it confirms held false, after a matching binding held true, and a mismatch stops for the human', async t => {
  const f = await fixture(t, { report: { target: 'warren:crd_0123456789ab' } });
  const before = (await snapshot(f)).delivery.next.step;
  const asked = (await ask(f)).event;
  const unbound = await snapshot(f);
  assert.equal(unbound.delivery.next.step, before, 'nothing is displaced before binding');
  assert.equal(unbound.delivery.next.report.held, false);
  assert.equal(unbound.delivery.next.report.action, 'none');
  assert.match(unbound.delivery.report.reason, /from its dispatch on/u);
  assert.equal(unbound.delivery.report.reports[0].due, false);
  await assert.rejects(f.request('report.record', { key: `question:${asked.hash}` }, 'record'), /warren: target is never sent/u);
  await append(f, 'WARREN_ADMITTED', admitted('crd_0123456789ab'), 'bound');
  const held = await snapshot(f);
  assert.equal(held.delivery.next.report.held, true);
  assert.match(held.delivery.next.report.reason, /warren runs --parent crd_0123456789ab and warren wait --parent crd_0123456789ab/u);
  assert.ok(!(await f.core.state()).state.reports.length, 'nothing was recorded');

  const g = await fixture(t, { report: { target: 'warren:crd_0123456789ab' } });
  await ask(g);
  await append(g, 'WARREN_ADMITTED', admitted('crd_zzzzzzzzzzzz'), 'bound-other');
  const stopped = (await snapshot(g)).delivery.next;
  assert.equal(stopped.step, 'report');
  assert.equal(stopped.actor, 'human');
  assert.equal(stopped.report.action, 'stop');
});

test('the Stop hook blocks any run while a t3 report is due, releases after report.record, and keeps the stall valve', async t => {
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const runtime = { contextFor: async () => f.context, core: { gh: f.core.runtime.gh }, stallDirectory: await mkdtemp(join(tmpdir(), 'gatereeve-report-stop-')) };
  assert.deepEqual(await stopHook({ cwd: '/unused' }, runtime), {}, 'nothing due, a supervised run may stop');
  await ask(f);
  const blocked = await stopHook({ cwd: '/unused' }, runtime);
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /GateReeve report due: Send this question report to T3 thread thread-1/u);
  assert.match(blocked.reason, /STATE: question/u);
  const due = (await snapshot(f)).delivery.next.report.key;
  assert.ok(blocked.reason.includes(`Record it with report.record {"key":"${due}"}`), 'the operation and exact input are named whatever is installed');
  for (let count = 2; count <= STALL_LIMIT; count += 1) assert.equal((await stopHook({ cwd: '/unused' }, runtime)).decision, 'block');
  assert.deepEqual(await stopHook({ cwd: '/unused' }, runtime), {}, 'the stall valve still admits the stop');
  const key = (await snapshot(f)).delivery.next.report.key;
  await f.request('report.record', { key }, 'record');
  assert.deepEqual(await stopHook({ cwd: '/unused' }, runtime), {}, 'a recorded report releases the hook');
});

test('REPORTED and REPORT_TARGET_SET leave a published goal summary current; steer records make it stale', async t => {
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const ready = { candidate: 'sha256:' + 'd'.repeat(64), repository: 'app', number: 9, head: 'e'.repeat(40), review: null, decisions: 'sha256:' + 'f'.repeat(64) };
  await append(f, 'REVIEW_PUBLISHED', { ...ready, receiptDigest: identity(ready) }, 'published');
  await append(f, 'GOAL_READY', ready, 'ready');
  await append(f, 'REPORTED', { key: 'ready-pr:x', state: 'ready-pr', target: 't3:thread-1', messageDigest: 'sha256:' + '0'.repeat(64) }, 'reported');
  await append(f, 'REPORT_TARGET_SET', { target: 't3:thread-2' }, 'retarget');
  const { events } = await f.core.state();
  assert.ok(project(events).goalReady, 'still current after report events');
  await append(f, 'STEERS_OBSERVED', { runId: 'run_1', steers: [] }, 'observed');
  assert.equal(project((await f.core.state()).events).goalReady, null, 'a steer record needs a republish');
});

test('the PR line names the GitHub URL and head, or the number without a GitHub remote', async t => {
  const f = await fixture(t, { report: { target: 't3:thread-1', title: 'Coordinator A' } });
  const head = '1'.repeat(40);
  await append(f, 'PARKED', { pr: { repository: 'app', number: 12, head, isDraft: false }, blockers: ['Needs a secret.'], evidence: ['e'], managed: false, record: null }, 'park');
  const parked = (await snapshot(f)).delivery.report.reports.find(item => item.state === 'parked');
  assert.equal(parked.message, `Coordinator A\nSTATE: parked\nParked: Needs a secret.\nNEEDS: The human's answer to the park, then run.continue.\nPR: https://github.com/fixture/project/pull/12 head ${head}`);
  // A remote that is not a GitHub URL (the core's git seam answers the remote lookup).
  const { reportStatus } = await import('../../plugin-src/shared/resources/protocol/current/report.js');
  const elsewhere = { context: f.context, runtime: { git: async () => 'https://git.example.test/fixture/project.git\n' } };
  const { state, events } = await f.core.state();
  const local = (await reportStatus(elsewhere, state, { events, next: null, candidate: null, goal: null })).reports.find(item => item.state === 'parked');
  assert.match(local.message, /\nPR: #12 \(no GitHub remote\) head 1{40}$/u);
});

test('an outside-merge closure (COMPLETE without a completion milestone) reports merged then done, and both can be recorded', async t => {
  const { outsideRun, mergeOnHost, mergedPr, publish, NUMBER } = await import('./helpers/outside-merge-fixture.js');
  const f = await outsideRun(t, { report: { target: 't3:thread-1' } });
  const merge = await mergeOnHost(f.repo, { base: f.release, head: f.head, number: NUMBER });
  publish(f.host, mergedPr({ repo: f.repo, head: f.head, merge, base: f.release, number: NUMBER }));
  await f.reconcile({ repository: 'app', number: NUMBER }, 'reconcile');
  assert.equal((await f.core.state()).state.phase, 'COMPLETE');
  const status = await snapshot(f);
  assert.deepEqual(status.delivery.report.reports.map(item => item.state), ['merged', 'done']);
  assert.equal(status.delivery.next.step, 'report');
  assert.equal(status.delivery.next.report.state, 'merged');
  await f.request('report.record', { key: status.delivery.next.report.key }, 'record-merged');
  const next = (await snapshot(f)).delivery.next;
  assert.equal(next.report.state, 'done');
  await f.request('report.record', { key: next.report.key }, 'record-done');
  assert.equal((await snapshot(f)).delivery.next.step, 'closed', 'every report sent; next is the closure again');
});

test('report.record is refused without a target and once Warren holds the run (bound or inside the managed workload)', async t => {
  const none = await fixture(t);
  const askedNone = (await ask(none)).event;
  await assert.rejects(none.request('report.record', { key: `question:${askedNone.hash}` }, 'record'), /this run has no t3: target/u);
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const key = `question:${(await ask(f)).event.hash}`;
  const managed = new CurrentCore(f.context, f.core.store, { warrenCheckpoint: { flush: async () => {}, sourceBindings: [] } });
  await assert.rejects(managed.execute({ operation: 'report.record', input: { key }, operationId: 'managed' }), /not available in a Warren-managed run/u);
  await append(f, 'WARREN_ADMITTED', admitted('crd_0123456789ab'), 'bound');
  await assert.rejects(f.request('report.record', { key }, 'bound-record'), /not available in a Warren-managed run/u);
  assert.equal((await f.core.state()).state.reports.length, 0, 'nothing was recorded');
});

test('the Stop hook blocks a goal run with a due t3 report, even once the goal is terminal (parked)', async t => {
  const { openPr } = await import('./helpers/lightweight-fixture.js');
  const f = await fixture(t, { report: { target: 't3:thread-1' } });
  const runtime = { contextFor: async () => f.context, core: { gh: f.core.runtime.gh }, stallDirectory: await mkdtemp(join(tmpdir(), 'gatereeve-report-goal-')) };
  await f.request('run.set-dial', { dial: 'autonomy', value: 'goal', actor: 'human', runId: 'run-one', authority: { ...human, instruction: 'Goal mode for run-one.' },
    reason: 'Unattended', mandate: { goal: 'Export the constant answer.', constraints: [] } }, 'goal');
  openPr(f, 'topic', f.release, f.base, 'Blocked: Needs credentials.');
  const question = { question: 'Which secret store?', reasonClass: 'external', options: [{ id: 'retry', label: 'Retry', consequences: 'Retries.', authorizes: { kind: 'retry' } }], recommended: { option: 'retry', reason: 'Transient.' } };
  await f.request('goal.park', { pr: { repository: 'app', number: 12 }, blockers: ['Needs credentials.'], evidence: ['A secret is missing.'], question }, 'park');
  const status = await snapshot(f);
  assert.equal(status.goal.terminal, 'parked');
  assert.equal(status.delivery.next.report.state, 'parked');
  const blocked = await stopHook({ cwd: '/unused' }, runtime);
  assert.equal(blocked.decision, 'block', 'a terminal goal no longer ends the turn while its report is due');
  assert.match(blocked.reason, /Send this parked report to T3 thread thread-1/u);
  await f.request('report.record', { key: status.delivery.next.report.key }, 'record');
  assert.deepEqual(await stopHook({ cwd: '/unused' }, runtime), {}, 'reported and parked: the turn may end');
});
