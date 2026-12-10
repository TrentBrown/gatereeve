// Shared steps for the #260 host finalization tests: a delivered FEATURE
// whose workload parked before the frozen handoff, park answers recorded the
// way the sweep records them, and the real host final checkpoint publication.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { identity } from '../../../plugin-src/shared/resources/protocol/current/contracts.js';
import { git } from '../../../plugin-src/shared/resources/protocol/current/evidence.js';
import { retainWarrenHostFinalCheckpoint } from '../../../plugin-src/shared/resources/protocol/current/warren-checkpoint.js';
import { recordPark, recordAnswer, recordEffect } from '../../../plugin-src/shared/resources/protocol/current/warren-park-ledger.js';
import { resumer } from '../../../plugin-src/shared/resources/protocol/current/warren-sweep-host.js';
import { recordFollowUps, followUpRecords, followUpSummary } from '../../../plugin-src/shared/resources/protocol/current/follow-ups.js';
import { fixture, branchWith, candidate } from './lightweight-fixture.js';
import { deliveredHostLedger } from './warren-host-final-fixture.js';

export const AT = '2026-12-07T17:50:00Z';
export const PARK = identity('delivered-pr-park'), LATER = identity('later-delivered-pr-park');
export const tagOf = parkId => parkId.slice(7, 23);
export const answerAuthority = { kind: 'human-confirmed', instruction: 'Retry', context: `Warren question q1 answer revision 1 at ${AT} on Warren fixture by operator; park ${PARK}` };
export const laterAuthority = { ...answerAuthority, instruction: 'Answered again', context: `Warren question q2 answer revision 1 at ${AT}; park ${LATER}` };
export const RETRY = { id: 'retry', label: 'Retry', authorizes: { kind: 'retry' } };

// `before` adds run records ahead of the frozen handoff. `rigor` and
// `verified` (a host admission verification, which a repin needs) are for
// the #277 repinned finalization tests.
export async function delivered(t, before = async () => {}, { rigor = 'light', verified = false } = {}) {
  // A canonical remote gives the run the store key a GitHub admission names;
  // each delivered run gets its own run-store root, since that key repeats.
  const previous = process.env.GATEREEVE_RUN_STORE_ROOT;
  const stores = await mkdtemp(join(tmpdir(), 'gatereeve-host-park-'));
  process.env.GATEREEVE_RUN_STORE_ROOT = join(stores, 'run-stores');
  t.after(async () => { process.env.GATEREEVE_RUN_STORE_ROOT = previous; await rm(stores, { recursive: true, force: true }); });
  const f = await fixture(t, { canonicalRemote: true, rigor });
  await git(f.repo, ['config', `url.${join(f.root, 'host.git')}.insteadOf`, 'https://github.com/fixture/project.git']);
  const head = await branchWith(f, 'feature', 'export const answer = 42;\n');
  await candidate(f, 'FEATURE', head);
  // The workload parked (goal.park left PARKED in the run).
  const { state } = await f.core.state();
  const parked = { pr: { repository: 'app', number: 12 }, blockers: ['External blocker'], evidence: ['Fixture'] };
  await f.core.append(state, 'PARKED', parked, { id: 'workload-park', hash: identity(parked) });
  await before(f);
  const fx = await deliveredHostLedger(t, f, { head, handoff: { outcomes: [] }, verified });
  return { ...fx, f, head };
}
// The sweep's answer path: record the park, the answer, and the effect the
// real resumer returns for this delivered PR, with the answer's authority.
export async function answer(fx, option, { fragment = option.authorizes, effect: given = null, authority = answerAuthority, parkId = PARK } = {}) {
  recordPark(fx.ledger, fx.workflowId, { parkId, cause: 'external', options: [option] }, AT);
  recordAnswer(fx.ledger, fx.workflowId, { parkId, key: parkId, answer: { optionId: option.id, questionId: 'q1', revision: 1 } });
  if (given === false) return;
  const effect = given ?? await resumer({ ledger: fx.ledger }, { observeBlocked: async () => null })({ workflowId: fx.workflowId, park: { parkId }, fragment,
    answer: { authority, remedy: 'Fixture remedy' } });
  recordEffect(fx.ledger, fx.workflowId, { parkId, effect: { ...effect, authority } });
}
export const lifecycleOf = fx => fx.ledger.status(fx.workflowId).lifecycle;
export const resume = (fx, operationId, authority = answerAuthority) => fx.f.core.execute({ operation: 'run.continue', operationId, input: { authority } });
export async function publish(fx, operationId) {
  return retainWarrenHostFinalCheckpoint({ ledger: fx.ledger, root: fx.root, workflowId: fx.workflowId, operationId,
    prior: lifecycleOf(fx).checkpoint.checkpointId, proof: fx.proofPin, checkpoint: await fx.exportNow() });
}

// Two pre-existing (dependency-scan) follow-ups. The answer (of `kind`) lists
// the first; finalization applies it before any policy default. New-work
// issues go to an in-memory GitHub issues double.
export async function followUpDelivered(t, kind = 'accept-risk') {
  let ids;
  const fx = await delivered(t, async f => {
    const finding = vulnId => ({ repository: 'app', manifest: 'package-lock.json', vulnId, package: 'fixture', version: '1.0.0', severity: 'high', title: 'Fixture vulnerability' });
    ids = await recordFollowUps(f.core, { origin: { kind: 'dependency-scan' }, findings: [finding('SNYK-JS-FIXTURE-1'), finding('SNYK-JS-FIXTURE-2')] });
  });
  const filed = [], previous = fx.f.core.runtime.gh;
  fx.f.core.runtime.gh = async (root, args) => {
    if (args[0] !== 'issue') return previous(root, args);
    if (args[1] === 'list') return '[]';
    filed.push(args);
    return `https://github.com/fixture/project/issues/${100 + filed.length}\n`;
  };
  const option = { id: kind, label: kind === 'accept-risk' ? 'Accept the risk' : 'File new work', authorizes: { kind, followUps: [ids[0]] } };
  return { fx, ids, option, filed };
}
export const summary = async fx => followUpSummary(await followUpRecords(fx.f.core));
