import './helpers/private-scratch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryStatus, selectMode, recordedWarren, workflowIdFor, PROCEDURES, BOOTSTRAP_GRANT_PREFIX } from '../../plugin-src/shared/resources/protocol/current/delivery-guidance.js';
import { identity } from '../../plugin-src/shared/resources/protocol/current/contracts.js';
import { goalStatus, everyRepositoryPublished } from '../../plugin-src/shared/resources/protocol/current/goal.js';

// Delivery guidance chosen by recorded run state (issue #220). These tests
// drive the pure progress function with recorded state and a local Git double.
const HEAD = 'a'.repeat(40), HEAD2 = 'b'.repeat(40), CANDIDATE = `sha256:${'c'.repeat(64)}`;
const ENTRY = { cli: '/usr/local/bin/gatereeve', adapter: '/plugin/resources/protocol/plugin-adapter.js' };
const HOSTED_CI = 'verification: this repository has hosted CI (.github/workflows); acceptance needs a passing ci Verification on the exact candidate head; local evidence alone never satisfies acceptance (interview D35)';

function fakeCore({ scope = 'FEATURE', repositories = ['app'], tracking = {}, runtime = {}, results = {} } = {}) {
  const heads = { app: HEAD, lib: HEAD2 };
  const candidate = { scope, repositories: repositories.map(alias => ({ alias, head: heads[alias] })) };
  const objects = { [CANDIDATE]: candidate, ...results };
  const configured = repositories.map(alias => ({ alias, path: `/work/${alias}`, remote: 'origin', integrationBranch: 'topic-int', releaseBranch: 'main' }));
  return {
    runtime: { ...runtime, git: async (path, args) => {
      const alias = path.split('/').at(-1);
      if (args[0] === 'symbolic-ref') return `topic-${alias}\n`;
      if (args[0] === 'config') return `https://github.com/fixture/${alias}.git\n`;
      if (args[0] === 'rev-parse') { if (tracking[alias]) return `${tracking[alias]}\n`; throw new Error('unknown ref'); }
      throw new Error(`unexpected git ${args.join(' ')}`);
    } },
    store: { json: async ref => { if (!(ref.hash in objects)) throw new Error('missing'); return objects[ref.hash]; } },
    context: { repositories: configured },
  };
}
function recorded({ sliceDelivery = 'local', candidate = true, autonomy = 'supervised', acceptance = { allowed: false, missing: [] }, ...rest } = {}) {
  return { sliceDelivery, candidate: candidate ? { hash: CANDIDATE } : null, decisions: [], localSlices: [], publications: [], integrations: {},
    goalReady: null, warren: null, dials: { rigor: { value: 'full' }, autonomy: { value: autonomy } }, milestones: [{ name: 'acceptance', outcomes: [], ...acceptance }],
    followUps: { undecided: [] }, ...rest };
}
const status = (core, data, events = []) => deliveryStatus(core, data, { events, entry: ENTRY, cwd: '/work/app' });

test('selection uses the recorded policy, scope and Warren admission only', () => {
  assert.equal(selectMode({ scope: null, sliceDelivery: 'local', managed: false }).mode, null);
  assert.equal(selectMode({ scope: 'SLICE', sliceDelivery: 'local', managed: false }).mode, 'local-slice');
  assert.equal(selectMode({ scope: 'SLICE', sliceDelivery: 'local', managed: true }).mode, 'local-slice');
  assert.equal(selectMode({ scope: 'SLICE', sliceDelivery: 'hosted', managed: false }).mode, 'hosted');
  assert.equal(selectMode({ scope: 'FEATURE', sliceDelivery: 'local', managed: false }).mode, 'hosted');
  assert.equal(selectMode({ scope: 'FEATURE', sliceDelivery: 'local', managed: true }).mode, 'warren-managed');
  assert.match(selectMode({ scope: 'SLICE', sliceDelivery: 'hosted', managed: true }).reason, /cannot push or open slice PRs/);
  assert.equal(selectMode({ scope: 'FEATURE', sliceDelivery: 'local', managed: true, repositories: 2 }).mode, 'unsupported');
});

test('no run reports null; no candidate names each scope procedure and the prepare step', async () => {
  assert.equal(await status(fakeCore(), null), null);
  const result = await status(fakeCore(), recorded({ candidate: false }));
  assert.equal(result.mode, null);
  assert.deepEqual(result.procedures, { SLICE: PROCEDURES['local-slice'], FEATURE: PROCEDURES.hosted });
  assert.match(result.reason, /No candidate is pinned/);
  assert.equal(result.next.step, 'prepare');
  assert.deepEqual(result.basis, { sliceDelivery: 'local', managed: false, managedBy: null, executable: false });
  assert.equal(result.requirements.path, 'resources/commands/pr-boundary.md');
  assert.match(result.requirements.absolutePath, /resources\/commands\/pr-boundary\.md$/);
  // Historical runs without the selector replay as hosted (core.js project).
  assert.equal((await status(fakeCore(), recorded({ candidate: false, sliceDelivery: 'hosted' }))).procedures.SLICE, PROCEDURES.hosted);
  assert.equal((await status(fakeCore(), recorded({ candidate: false, sliceDelivery: null }))).procedures.SLICE, PROCEDURES.hosted);
});

test('requirements step lists what acceptance misses and names the operation for the first item', async () => {
  const core = fakeCore({ scope: 'SLICE' });
  const ready = await status(core, recorded({ acceptance: { allowed: false, missing: ['candidate readiness declaration', 'review: missing evidence'] } }));
  assert.equal(ready.mode, 'local-slice');
  assert.equal(ready.procedure.path, 'resources/commands/delivery-local-slice.md');
  assert.equal(ready.next.step, 'requirements');
  assert.equal(ready.next.operation, 'candidate.ready');
  assert.equal(ready.next.command, 'gatereeve ready');
  assert.deepEqual(ready.next.missing, ['candidate readiness declaration', 'review: missing evidence']);
  assert.equal((await status(core, recorded({ acceptance: { allowed: false, missing: ['review: missing evidence'] } }))).next.command, 'gatereeve review-boundary');
  // The protocol's order: Verification (with code health) before reviewer selection and review.
  const ordered = await status(core, recorded({ acceptance: { allowed: false, missing: ['review: Two boundary reviewers must be selected (review.select)', 'verification: missing evidence', 'code-health: UNAVAILABLE', 'dependency-scan: missing evidence'] } }));
  assert.deepEqual([ordered.next.operation, ordered.next.input], ['gate.execute', { gates: ['verification'] }]);
  const select = await status(core, recorded({ acceptance: { allowed: false, missing: ['dependency-scan: missing evidence', 'review: Two boundary reviewers must be selected (review.select)'] } }));
  assert.equal(select.next.operation, 'review.select');
  // A tripwire hit is a human decision, never a gate; other non-gate items point at status.
  const tripwire = await status(core, recorded({ acceptance: { allowed: false, missing: ['tripwire: auth-security in app/login.js'] } }));
  assert.deepEqual([tripwire.next.operation, tripwire.next.actor], ['human.decide', 'human']);
  assert.match(tripwire.next.label, /raise rigor to full .* stay-light/);
  const source = await status(core, recorded({ acceptance: { allowed: false, missing: ['Source changed: repository'] } }));
  assert.deepEqual([source.next.operation, source.next.command], ['milestone.check', 'gatereeve status --json']);
  const scan = await status(core, recorded({ acceptance: { allowed: false, missing: ['dependency-scan: missing evidence'] } }));
  assert.deepEqual([scan.next.operation, scan.next.command, scan.next.input], ['gate.execute', 'gatereeve evaluate dependency-scan', { gates: ['dependency-scan'] }]);
  // Without the CLI the same step renders the bundled adapter request.
  const adapter = await deliveryStatus(core, recorded({ acceptance: { allowed: false, missing: ['dependency-scan: missing evidence'] } }), { entry: { cli: null, adapter: ENTRY.adapter }, cwd: '/work/app' });
  assert.equal(adapter.next.entryPoint, 'adapter');
  assert.deepEqual(adapter.next.request, { operation: 'gate.execute', cwd: '/work/app', input: { gates: ['dependency-scan'] } });
});

test('local slice: supervised accept, integrate, then next slice', async () => {
  const core = fakeCore({ scope: 'SLICE' });
  const qualified = { acceptance: { allowed: true, missing: [] } };
  const accept = await status(core, recorded(qualified));
  assert.deepEqual([accept.next.step, accept.next.actor], ['accept', 'human']);
  assert.equal(accept.next.command, `gatereeve decide accept --subject ${CANDIDATE} --instruction '<their exact words>' --context '<where they said it>' --reason '<why>' --consequences '<what follows>'`);
  assert.deepEqual(accept.next.humanInput, ['authority.instruction', 'authority.context', 'reason', 'consequences']);
  assert.equal(accept.next.input.subject, CANDIDATE);
  const accepted = await status(core, recorded({ ...qualified, decisions: [{ kind: 'accept', subject: CANDIDATE }] }));
  assert.deepEqual([accepted.next.step, accepted.next.command], ['integrate', `gatereeve slice integrate --candidate ${CANDIDATE}`]);
  const unattended = await status(core, recorded({ ...qualified, autonomy: 'goal' }));
  assert.equal(unattended.next.step, 'integrate');
  const done = await status(core, recorded({ autonomy: 'goal', acceptance: { allowed: false, missing: ['current candidate'] }, localSlices: [{ candidate: { hash: CANDIDATE } }] }));
  assert.equal(done.next.step, 'next-slice');
});

test('hosted: push records the tracking ref, then candidate-wide ci with an idempotent ensure-PR command', async () => {
  const onlyCi = { sliceDelivery: 'local', acceptance: { allowed: false, missing: [HOSTED_CI] } };
  const push = await status(fakeCore(), recorded(onlyCi));
  assert.equal(push.mode, 'hosted');
  assert.equal(push.procedure.path, 'resources/commands/delivery-hosted.md');
  assert.equal(push.next.step, 'push');
  assert.equal(push.next.command, `git -C '/work/app' push 'origin' '${HEAD}:refs/heads/topic-app' && git -C '/work/app' update-ref 'refs/remotes/origin/topic-app' ${HEAD}`);
  const ci = await status(fakeCore({ tracking: { app: HEAD } }), recorded(onlyCi));
  assert.equal(ci.next.step, 'ci');
  assert.equal(ci.next.commands[0], "test \"$(gh pr list --repo 'fixture/app' --head 'topic-app' --base 'main' --state open --json number --jq length)\" != 0 || gh pr create --repo 'fixture/app' --base 'main' --head 'topic-app' --fill");
  assert.match(ci.next.commands.at(-1), /^gatereeve evaluate verification --configuration/);
  assert.deepEqual(ci.next.verification.input, { gates: ['verification'] });
  // A SLICE under hosted delivery targets the integration branch.
  const slice = await status(fakeCore({ scope: 'SLICE', tracking: { app: HEAD } }), recorded({ ...onlyCi, sliceDelivery: 'hosted' }));
  assert.match(slice.next.commands[0], /--base 'topic-int'/);
});

test('hosted multi-repository progress takes the earliest unfinished step and lists every repository', async () => {
  const onlyCi = { acceptance: { allowed: false, missing: [HOSTED_CI] } };
  const both = await status(fakeCore({ repositories: ['app', 'lib'] }), recorded(onlyCi));
  assert.equal(both.next.step, 'push');
  assert.deepEqual(both.next.repositories.map(row => [row.alias, row.step, row.commands.length]), [['app', 'push', 1], ['lib', 'push', 1]]);
  assert.equal(both.next.commands.length, 2);
  const one = await status(fakeCore({ repositories: ['app', 'lib'], tracking: { app: HEAD } }), recorded(onlyCi));
  assert.equal(one.next.step, 'push');
  // Every repository is listed with its own step and commands; only lib acts at the overall step.
  assert.deepEqual(one.next.repositories.map(row => [row.alias, row.step, row.commands.length]), [['app', 'ci', 1], ['lib', 'push', 1]]);
  assert.match(one.next.repositories[0].commands[0], /gh pr create --repo 'fixture\/app'/);
  assert.equal(one.next.commands.length, 1);
});

// Issue #199 (tb-lifecycle-gaps AC2, AC3; R2, R3): a repository merged outside
// GateReeve for the current candidate is done; the rest keep their own steps.
test('hosted: a repository merged outside GateReeve is done; the others keep their own step; a closed run reports closed', async () => {
  const outside = (repository, candidate = { hash: CANDIDATE }) => ({ repository, number: 7, candidate, baseBranch: 'main', governed: false });
  const onlyCi = { acceptance: { allowed: false, missing: [HOSTED_CI] } };
  for (const tracking of [{}, { app: HEAD }]) {
    const result = await status(fakeCore({ repositories: ['app', 'lib'], tracking }), recorded({ ...onlyCi, outsideMerges: [outside('lib')] }));
    assert.equal(result.next.step, tracking.app ? 'ci' : 'push');
    assert.deepEqual(result.next.repositories.map(row => [row.alias, row.step, row.commands.length]), [['app', tracking.app ? 'ci' : 'push', 1], ['lib', 'done', 0]]);
    assert.ok(result.next.commands.every(command => !command.includes('/work/lib') && !command.includes('fixture/lib')), 'no delivery action for the merged repository');
  }
  // After acceptance the merged repository needs no publication, authorization or merge.
  const accepted = { acceptance: { allowed: true, missing: [] }, sliceDelivery: 'hosted' };
  const publishing = await status(fakeCore({ repositories: ['app', 'lib'], tracking: { app: HEAD, lib: HEAD2 } }), recorded({ ...accepted, outsideMerges: [outside('lib')] }));
  assert.deepEqual(publishing.next.repositories.map(row => [row.alias, row.step]), [['app', 'publish'], ['lib', 'done']]);
  // An outside record of another candidate does not count.
  const stale = await status(fakeCore({ repositories: ['app', 'lib'] }), recorded({ ...onlyCi, outsideMerges: [outside('lib', { hash: 'sha256:other' })] }));
  assert.deepEqual(stale.next.repositories.map(row => row.step), ['push', 'push']);
  // A SLICE whose repositories are all merged outside moves on to the next slice.
  const slice = await status(fakeCore({ scope: 'SLICE', tracking: { app: HEAD } }), recorded({ ...accepted, outsideMerges: [outside('app')] }));
  assert.equal(slice.next.step, 'next-slice');
  // A closed run reports closed, with or without a candidate.
  const closure = { kind: 'outside-merge', governed: false, event: 'sha256:x', merges: [{ repository: 'app', number: 7 }] };
  for (const candidate of [true, false]) {
    const closed = await status(fakeCore(), recorded({ candidate, closure, outsideMerges: [outside('app', candidate ? { hash: CANDIDATE } : null)] }));
    assert.deepEqual([closed.next.step, closed.next.label], ['closed', 'Closed by an outside, ungoverned merge (app PR #7); no governed completion is recorded.']);
  }
});

test('hosted after acceptance: publish, then authorize and merge from recorded steps, then complete', async () => {
  const core = fakeCore({ tracking: { app: HEAD } });
  const qualified = { acceptance: { allowed: true, missing: [] } };
  const publish = await status(core, recorded(qualified));
  assert.equal(publish.next.step, 'publish');
  assert.deepEqual(publish.next.repositories[0].commands.slice(1), ['gatereeve publish-review --source-repository app']);
  const published = { ...qualified, publications: [{ repository: 'app', candidate: CANDIDATE, number: 7 }] };
  const authorize = await status(core, recorded(published));
  assert.deepEqual([authorize.next.step, authorize.next.command], ['authorize', 'gatereeve merge prepare --number 7 --source-repository app']);
  const authorized = { ...published, decisions: [{ kind: 'authorize-merge', subject: CANDIDATE, action: { repository: 'app', number: 7, method: 'squash' } }] };
  // accept carrying authorize-merge (standing grant, delegation or one human instruction) counts too.
  const combined = await status(core, recorded({ ...published, decisions: [{ kind: 'accept', actions: ['authorize-merge'], subject: CANDIDATE, action: { repository: 'app', number: 7, method: 'merge' } }] }));
  assert.equal(combined.next.step, 'merge');
  // A publication made stale after the authorization must be repeated before the merge.
  const stale = await status(core, recorded({ ...authorized, publications: [], publicationHistory: [{ repository: 'app', candidate: CANDIDATE, number: 7 }] }));
  assert.equal(stale.next.step, 'publish');
  // A standing grant that was revoked or has expired no longer authorizes; no remote is observed.
  const grant = { kind: 'authorize-standing', event: 'sha256:grant', scope: { expiresAt: null } };
  const applied = { kind: 'accept', actions: ['authorize-merge'], subject: CANDIDATE, standingGrant: 'sha256:grant', action: { repository: 'app', number: 7, method: 'merge' } };
  assert.equal((await status(core, recorded({ ...published, decisions: [grant, applied] }))).next.step, 'merge');
  assert.equal((await status(core, recorded({ ...published, decisions: [grant, applied, { kind: 'revoke-standing', subject: 'sha256:grant' }] }))).next.step, 'authorize');
  assert.equal((await status(core, recorded({ ...published, decisions: [{ ...grant, scope: { expiresAt: '2020-01-01T00:00:00Z' } }, applied] }))).next.step, 'authorize');
  // Authority recorded for another PR does not cover the PR now published.
  const otherPr = await status(core, recorded({ ...published, publications: [{ repository: 'app', candidate: CANDIDATE, number: 8 }],
    decisions: [{ kind: 'authorize-merge', subject: CANDIDATE, action: { repository: 'app', number: 7, method: 'merge' } }] }));
  assert.deepEqual([otherPr.next.step, otherPr.next.command], ['authorize', 'gatereeve merge prepare --number 8 --source-repository app']);
  const merge = await status(core, recorded(authorized));
  // The selector names the authorized action exactly, including its method.
  assert.equal(merge.next.command, 'gatereeve merge execute --number 7 --source-repository app --method squash');
  assert.deepEqual(merge.next.input, { repository: 'app', number: 7, method: 'squash' });
  const adapterOnly = await deliveryStatus(core, recorded(authorized), { entry: { cli: null, adapter: ENTRY.adapter }, cwd: '/work/app' });
  assert.deepEqual(adapterOnly.next.request, { operation: 'merge.execute', cwd: '/work/app', input: { repository: 'app', number: 7, method: 'squash' } });
  assert.deepEqual(adapterOnly.next.repositories[0].request, adapterOnly.next.request);
  const integrated = { ...authorized, integrations: { app: { candidate: { hash: CANDIDATE } } }, followUps: { undecided: ['F1'] } };
  assert.equal((await status(core, recorded(integrated))).next.step, 'follow-ups');
  assert.deepEqual((await status(core, recorded({ ...integrated, followUps: { undecided: [] } }))).next.command, 'gatereeve milestone pass completion');
  const slice = await status(fakeCore({ scope: 'SLICE', tracking: { app: HEAD } }), recorded({ ...integrated, sliceDelivery: 'hosted' }));
  assert.equal(slice.next.step, 'next-slice');
});

test('a later recorded step supersedes earlier ones, even after the branch was deleted and pruned', async () => {
  const core = fakeCore(); // No remote-tracking ref at all.
  const qualified = { acceptance: { allowed: true, missing: [] } };
  // Published and authorized before the upgrade: no REVIEW_PUBLISHED record.
  const legacy = await status(core, recorded({ ...qualified, decisions: [{ kind: 'authorize-merge', subject: CANDIDATE, action: { repository: 'app', number: 9 } }] }));
  assert.deepEqual([legacy.next.step, legacy.next.command], ['merge', 'gatereeve merge execute --number 9 --source-repository app --method merge']);
  const integrated = await status(core, recorded({ ...qualified, integrations: { app: { candidate: { hash: CANDIDATE } } } }));
  assert.equal(integrated.next.step, 'complete');
  // After integration the live source check (merged branch checked out) no longer sends it back.
  const moved = await status(core, recorded({ acceptance: { allowed: false, missing: ['Source changed: repository'] }, integrations: { app: { candidate: { hash: CANDIDATE } } } }));
  assert.equal(moved.next.step, 'complete');
});

test('goal FEATURE decides follow-ups before publishing, then ends at ready', async () => {
  const core = fakeCore({ tracking: { app: HEAD } });
  const goal = { autonomy: 'goal', acceptance: { allowed: true, missing: [] } };
  const followUps = await status(core, recorded({ ...goal, followUps: { undecided: ['F1'] } }));
  assert.equal(followUps.next.step, 'follow-ups');
  assert.deepEqual(followUps.next.input, { select: { status: 'undecided' }, defaults: true, reason: 'Goal run policy defaults', authority: { kind: 'policy-default' } });
  assert.equal((await status(core, recorded(goal))).next.step, 'publish');
  // An open high has no default: the goal run parks behind its PR instead.
  const high = await status(core, recorded({ ...goal, followUps: { undecided: ['F1', 'F2'], openHigh: ['F2'] } }));
  assert.deepEqual([high.next.step, high.next.operation, high.next.command], ['park', 'goal.park', 'gatereeve run park <file holding pr, blockers, evidence and question>']);
  assert.match(high.next.label, /F2/);
  const published = { ...goal, publications: [{ repository: 'app', candidate: CANDIDATE, number: 3 }], goalReady: { candidate: CANDIDATE, repository: 'app', number: 3 } };
  // ready is the core's own goal terminal, not an inference from the records.
  const ready = await status(core, recorded({ ...published, goal: { terminal: 'ready-pr' } }));
  assert.deepEqual([ready.next.step, ready.next.command], ['ready', null]);
  const notTerminal = await status(core, recorded({ ...published, goal: { terminal: null, reason: 'Follow-ups are unavailable' } }));
  assert.equal(notTerminal.next.step, 'publish');
  assert.match(notTerminal.next.label, /Follow-ups are unavailable/);
});

test('a failed hosted ci Verification reports ci-failed', async () => {
  const report = { hash: `sha256:${'d'.repeat(64)}` }, runner = { hash: `sha256:${'e'.repeat(64)}` };
  const core = fakeCore({ tracking: { app: HEAD }, results: { [report.hash]: { outcome: 'FAIL', runner }, [runner.hash]: { validation: { kind: 'ci', runs: [{ alias: 'app' }] } } } });
  const failed = await status(core, recorded({ acceptance: { allowed: false, missing: ['verification: FAIL'], outcomes: [{ id: 'verification', result: report }] } }));
  assert.equal(failed.next.step, 'ci-failed');
  assert.match(failed.next.label, /one paired delta round/);
});

// Issue #199 round 1 (F3, F4): progression and closure share one merge rule,
// and a merged slice is past a historical CI failure.
test('hosted: an observed-only repository next to an outside merge is reconciled, not done; a merged slice is past failed CI', async () => {
  const outside = repository => ({ repository, number: 7, candidate: { hash: CANDIDATE }, baseBranch: 'main', governed: false });
  const accepted = { acceptance: { allowed: true, missing: [] }, sliceDelivery: 'hosted' };
  const integration = extra => ({ app: { candidate: { hash: CANDIDATE }, repository: 'app', branch: 'main', ...extra } });
  const core = fakeCore({ repositories: ['app', 'lib'], tracking: { app: HEAD, lib: HEAD2 } });
  const observed = await status(core, recorded({ ...accepted, outsideMerges: [outside('lib')], integrations: integration({}),
    publications: [{ repository: 'app', candidate: CANDIDATE, number: 12 }] }));
  assert.equal(observed.next.step, 'reconcile');
  assert.deepEqual(observed.next.repositories.map(row => [row.alias, row.step]), [['app', 'reconcile'], ['lib', 'done']]);
  assert.equal(observed.next.command, "gatereeve reconcile-merge --number 12 --source-repository app --reason '<why it was merged outside GateReeve>'");
  // Every required input is present; the ones only a person supplies are named (review round 2).
  assert.deepEqual([observed.next.input, observed.next.humanInput], [{ repository: 'app', number: 12, reason: '<why it was merged outside GateReeve>' }, ['reason']]);
  const unknownPr = await status(core, recorded({ ...accepted, outsideMerges: [outside('lib')], integrations: integration({}) }));
  assert.deepEqual(unknownPr.next.humanInput, ['number', 'reason']);
  assert.match(unknownPr.next.command, /--number '<merged PR number>'/);
  const adapterOnly = await deliveryStatus(core, recorded({ ...accepted, outsideMerges: [outside('lib')], integrations: integration({}) }), { entry: { cli: null, adapter: ENTRY.adapter }, cwd: '/work/app' });
  assert.deepEqual(adapterOnly.next.request.input, { repository: 'app', number: '<merged PR number>', reason: '<why it was merged outside GateReeve>' });
  assert.deepEqual(adapterOnly.next.repositories[0].humanInput, ['number', 'reason']);
  // A goal FEATURE publishes on the repository still open, not the one merged outside.
  const goal = await status(core, recorded({ ...accepted, autonomy: 'goal', outsideMerges: [outside('app')], goal: { terminal: null, reason: 'Not yet ready' },
    publications: [{ repository: 'lib', candidate: CANDIDATE, number: 13 }] }));
  assert.equal(goal.next.step, 'publish');
  assert.match(goal.next.command, /--source-repository lib/);
  const governed = await status(core, recorded({ ...accepted, outsideMerges: [outside('lib')], integrations: integration({ hostedChecks: { checks: 'none' } }) }));
  assert.equal(governed.next.step, 'complete', 'both repositories are merged (one outside, one by the protected merge)');
  // Without any outside merge an observation still counts, as before.
  const plain = await status(core, recorded({ ...accepted, integrations: { ...integration({}), lib: { candidate: { hash: CANDIDATE }, repository: 'lib', branch: 'main' } } }));
  assert.equal(plain.next.step, 'complete');
  // A slice merged outside after a failed ci Verification moves on (F4).
  const report = { hash: `sha256:${'d'.repeat(64)}` }, runner = { hash: `sha256:${'e'.repeat(64)}` };
  const failing = fakeCore({ scope: 'SLICE', tracking: { app: HEAD }, results: { [report.hash]: { outcome: 'FAIL', runner }, [runner.hash]: { validation: { kind: 'ci', runs: [{ alias: 'app' }] } } } });
  const acceptance = { allowed: false, missing: ['verification: FAIL'], outcomes: [{ id: 'verification', result: report }] };
  assert.equal((await status(failing, recorded({ acceptance, sliceDelivery: 'hosted' }))).next.step, 'ci-failed');
  assert.equal((await status(failing, recorded({ acceptance, sliceDelivery: 'hosted', outsideMerges: [outside('app')] }))).next.step, 'next-slice');
});

test('Warren-managed: recorded binding selects the managed procedure; handoff, await-delivery and host', async () => {
  const warren = { admissionId: `sha256:${'1'.repeat(64)}`, workflowId: `wf-${'2'.repeat(32)}` };
  const workload = { warrenCheckpoint: {}, warrenReview: {} };
  const onlyCi = { autonomy: 'goal', warren, acceptance: { allowed: false, missing: [HOSTED_CI] } };
  const handoff = await status(fakeCore({ runtime: workload }), recorded(onlyCi));
  assert.equal(handoff.mode, 'warren-managed');
  assert.equal(handoff.procedure.path, 'resources/commands/delivery-warren-managed.md');
  assert.deepEqual(handoff.basis, { sliceDelivery: 'local', managed: true, managedBy: 'binding', executable: true, workflowId: warren.workflowId });
  assert.deepEqual([handoff.next.step, handoff.next.command], ['handoff', "gatereeve warren handoff --cwd '/work/app'"]);
  const handedOff = { ...onlyCi, warrenHandoff: { candidate: { hash: CANDIDATE }, event: 'sha256:handoff', commit: HEAD } };
  const wait = await status(fakeCore({ runtime: workload }), recorded(handedOff));
  assert.equal(wait.next.command, `gatereeve warren await-delivery --lease-file "$GATEREEVE_WARREN_CHECKPOINT_LEASE" --event sha256:handoff --commit ${HEAD}`);
  // Outside the workload without a CLI on PATH: no unrunnable command is advertised.
  const noCli = await deliveryStatus(fakeCore(), recorded(onlyCi), { entry: { cli: null, adapter: ENTRY.adapter }, cwd: '/work/app' });
  assert.deepEqual([noCli.next.step, noCli.next.command], ['host', null]);
  assert.match(noCli.next.reason, /No gatereeve CLI is on PATH/);
  const outside = await status(fakeCore(), recorded(onlyCi));
  assert.deepEqual([outside.mode, outside.basis.executable, outside.next.step, outside.next.command], ['warren-managed', false, 'host', `gatereeve warren status ${warren.workflowId}`]);
  const delivered = await status(fakeCore({ runtime: workload }), recorded({ ...onlyCi, goalReady: { candidate: CANDIDATE, repository: 'app' } }));
  assert.equal(delivered.next.step, 'ready');
  // A local SLICE in a managed run still integrates locally; a hosted SLICE
  // or a multi-repository FEATURE is unsupported, with no command.
  assert.equal((await status(fakeCore({ scope: 'SLICE', runtime: workload }), recorded({ ...onlyCi, acceptance: { allowed: true, missing: [] } }))).next.step, 'integrate');
  for (const [core, data] of [[fakeCore({ scope: 'SLICE', runtime: workload }), recorded({ ...onlyCi, sliceDelivery: 'hosted' })],
    [fakeCore({ repositories: ['app', 'lib'], runtime: workload }), recorded(onlyCi)]]) {
    const unsupported = await status(core, data);
    assert.deepEqual([unsupported.mode, unsupported.next.step, unsupported.next.command], ['unsupported', 'unsupported', null]);
    assert.ok(unsupported.reason);
  }
});

test('runs admitted before the binding are recognised from the bootstrap Goal grant', async () => {
  const issue = { stable: { tracker: 'github', repositoryId: 42, issueId: 7 } };
  const expected = `wf-${identity({ tracker: 'github', repositoryId: 42, issueId: 7 }).slice(7, 39)}`;
  assert.equal(workflowIdFor(issue), expected);
  assert.equal(workflowIdFor({}), null);
  const grant = { type: 'DIAL_SET', hash: 'sha256:grant', operation: { id: `${BOOTSTRAP_GRANT_PREFIX}abc` }, payload: { dial: 'autonomy', value: 'goal' } };
  const ordinary = { ...grant, operation: { id: 'goal' } };
  assert.equal(recordedWarren(recorded(), [ordinary]), null);
  assert.equal(recordedWarren(recorded(), [grant]).managedBy, 'bootstrap-grant');
  const result = await deliveryStatus(fakeCore(), recorded({ autonomy: 'goal', acceptance: { allowed: false, missing: [HOSTED_CI] } }),
    { events: [grant], entry: ENTRY, cwd: '/work/app', issue });
  assert.deepEqual([result.mode, result.basis.managedBy, result.next.command], ['warren-managed', 'bootstrap-grant', `gatereeve warren status ${expected}`]);
});

// End to end through the real core and snapshot.
test('warren.bind records the admission only inside the scoped workload, idempotently; status then reports managed delivery', async t => {
  const { fixture } = await import('./helpers/lightweight-fixture.js');
  const { currentSnapshot } = await import('../../plugin-src/shared/resources/protocol/current/adapter.js');
  const f = await fixture(t, { rigor: 'full', sliceDelivery: 'local' });
  const binding = { admissionId: `sha256:${'1'.repeat(64)}`, workflowId: `wf-${'2'.repeat(32)}`, preparationId: `sha256:${'3'.repeat(64)}` };
  await assert.rejects(f.request('warren.bind', binding, 'outside'), /scoped admitted workload/);
  f.core.runtime.warrenCheckpoint = { flush: async () => {} }; f.core.runtime.warrenReview = {}; // Policy fixture, not a transport.
  await assert.rejects(f.request('warren.bind', { ...binding, extra: true }, 'extra'), /exactly admissionId, workflowId, preparationId and an optional coordinatorId/);
  await assert.rejects(f.request('warren.bind', { ...binding, workflowId: 'wf-short' }, 'invalid'), /Invalid Warren admission identity/);
  const bound = await f.request('warren.bind', binding, 'bind');
  assert.equal(bound.event.type, 'WARREN_ADMITTED');
  assert.equal((await f.request('warren.bind', binding, 'bind-again')).replayed, true);
  await assert.rejects(f.request('warren.bind', { ...binding, admissionId: `sha256:${'4'.repeat(64)}` }, 'other'), /already bound to another Warren admission/);
  const { events } = await f.core.state();
  assert.equal(events.filter(event => event.type === 'WARREN_ADMITTED').length, 1);
  // A replay outside the workload is refused like a new binding.
  const { warrenCheckpoint, warrenReview } = f.core.runtime;
  delete f.core.runtime.warrenCheckpoint; delete f.core.runtime.warrenReview;
  await assert.rejects(f.request('warren.bind', binding, 'bind'), /scoped admitted workload/);
  Object.assign(f.core.runtime, { warrenCheckpoint, warrenReview });
  const entryPoints = { adapter: '/plugin/resources/protocol/plugin-adapter.js', cli: null };
  const inside = await currentSnapshot(f.context, {}, { ...f.core.runtime, entryPoints });
  assert.deepEqual([inside.delivery.basis.managed, inside.delivery.basis.managedBy, inside.delivery.basis.executable], [true, 'binding', true]);
  assert.equal(inside.delivery.procedures.FEATURE, 'delivery-warren-managed.md');
  const outside = await currentSnapshot(f.context, {}, { entryPoints });
  assert.deepEqual([outside.delivery.basis.managed, outside.delivery.basis.executable], [true, false]);
});

test('status and next carry the same delivery field through the bundled adapter; no run reports null', async t => {
  const { mkdtemp, realpath, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const adapter = fileURLToPath(new URL('../../plugin-src/shared/resources/protocol/plugin-adapter.js', import.meta.url));
  const scratch = await realpath(await mkdtemp(join(tmpdir(), 'gatereeve-delivery-')));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  // The run-store root must lie outside every checkout.
  const root = join(scratch, 'repo');
  await (await import('node:fs/promises')).mkdir(root);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GATEREEVE_RUN_STORE_ROOT: join(scratch, 'stores') };
  const git = (...args) => execFileSync('git', args, { cwd: root, env });
  git('init', '-q', '-b', 'tb-delivery'); git('config', 'user.email', 'f@example.test'); git('config', 'user.name', 'F');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  const call = request => JSON.parse(execFileSync(process.execPath, [adapter], { cwd: root, env, input: JSON.stringify({ cwd: root, ...request }) }).toString());
  assert.equal(call({ operation: 'status' }).data.delivery, null);
  assert.equal(call({ operation: 'run.start', input: { implementers: ['delivery-test'] }, operationId: 'start' }).ok, true);
  const status = call({ operation: 'status' }).data.delivery, next = call({ operation: 'next' }).data.delivery;
  assert.deepEqual(next, status);
  assert.deepEqual([status.basis.sliceDelivery, status.next.step, status.procedures.SLICE], ['local', 'prepare', 'delivery-local-slice.md']);
});

test('an installation without commands/ (the Desktop projection) reports no absolute procedure path', async t => {
  const { mkdtemp, cp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const source = fileURLToPath(new URL('../../plugin-src/shared/resources/', import.meta.url));
  const root = await mkdtemp(join(tmpdir(), 'gatereeve-no-commands-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  // Like the Desktop projection: protocol resources without commands/.
  await cp(source, join(root, 'resources'), { recursive: true, filter: path => !path.includes('/resources/commands') });
  const projected = await import(pathToFileURL(join(root, 'resources/protocol/current/delivery-guidance.js')).href);
  const result = await projected.deliveryStatus(fakeCore(), recorded({ candidate: false }), { entry: ENTRY, cwd: '/work/app' });
  assert.equal(result.requirements.path, 'resources/commands/pr-boundary.md');
  assert.equal(result.requirements.absolutePath, null);
});

test('closed-PR retirement keeps recorded identities and refuses an admitted closed policy', async () => {
  const { repositoryIdentity } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const { retiredClosedPolicyAbsent } = await import('../../plugin-src/shared/resources/protocol/current/warren-bootstrap.js');
  const repository = { alias: 'app', path: '/work/app', remote: 'origin', integrationBranch: 'main', releaseBranch: 'main', featureBaseSha: HEAD };
  // A candidate recorded before the retirement carried keepPullRequestsClosed: false.
  const recordedBefore = { ...repositoryIdentity(repository), keepPullRequestsClosed: false };
  for (const value of [undefined, false, true]) {
    assert.deepEqual(repositoryIdentity(value === undefined ? repository : { ...repository, keepPullRequestsClosed: value }), recordedBefore);
  }
  assert.equal(retiredClosedPolicyAbsent({}), true);
  assert.equal(retiredClosedPolicyAbsent({ keepPullRequestsClosed: false }), true);
  assert.equal(retiredClosedPolicyAbsent({ keepPullRequestsClosed: true }), false);
  assert.equal(retiredClosedPolicyAbsent({ keepPullRequestsClosed: 'false' }), false);
});

test('prepare names the exact candidate input: checkpoint or feature base, checked-out head and the boundary rubric rows', async () => {
  const spec = '# Spec\n\n## Acceptance Criteria\n\n- **AC1.** One.\n- **AC2.** Two.\n\n## Rubric\n\n| # | Criterion | Pass | Fail | Evidence |\n|---|---|---|---|---|\n| R1 | AC1 | a | b | c |\n| R2 | After merge: AC2 | a | b | c |\n';
  const core = fakeCore({ tracking: { app: 'd'.repeat(40) } });
  core.context.repositories[0].featureBaseSha = HEAD2;
  core.store.localBytes = async name => { if (name !== 'spec.md') throw new Error('missing'); return Buffer.from(spec); };
  const git = core.runtime.git;
  core.runtime.git = async (path, args) => args[0] === 'rev-parse' && args[1] === 'HEAD' ? `${HEAD}\n` : git(path, args);
  const autonomy = { autonomy: 'goal' };
  const first = await status(core, recorded({ ...autonomy, candidate: false }));
  assert.equal(first.next.command, `gatereeve candidate --scope SLICE --pin app=${HEAD2}..${HEAD} --criterion R1`);
  assert.deepEqual(first.next.variants.FEATURE.input, { repositories: [{ alias: 'app', base: HEAD2, head: HEAD, target: 'd'.repeat(40) }], scope: 'FEATURE', criteria: ['R1'] });
  // A managed run recording hosted slice delivery is offered only the FEATURE it can hand off.
  const warren = { admissionId: `sha256:${'1'.repeat(64)}`, workflowId: `wf-${'2'.repeat(32)}` };
  const managed = await status(core, recorded({ ...autonomy, candidate: false, sliceDelivery: 'hosted', warren }));
  assert.equal(managed.next.command, `gatereeve candidate --scope FEATURE --pin app=${HEAD2}..${HEAD} --target app=${'d'.repeat(40)} --criterion R1`);
  assert.equal(managed.next.variants, undefined);
  // Without a locally known release target the FEATURE variant is not offered (never left to default).
  const untracked = fakeCore();
  Object.assign(untracked.context.repositories[0], { featureBaseSha: HEAD2 });
  untracked.store.localBytes = core.store.localBytes;
  const untrackedGit = untracked.runtime.git;
  untracked.runtime.git = async (path, args) => args[0] === 'rev-parse' && args[1] === 'HEAD' ? `${HEAD}\n` : untrackedGit(path, args);
  const noTarget = await status(untracked, recorded({ ...autonomy, candidate: false }));
  assert.deepEqual(Object.keys(noTarget.next.variants), ['SLICE']);
  // After a local checkpoint the next slice starts from its head.
  const checkpoint = recorded({ ...autonomy, localSlices: [{ candidate: { hash: CANDIDATE }, repositories: [{ alias: 'app', base: HEAD2, head: 'c'.repeat(40) }] }],
    acceptance: { allowed: true, missing: [] } });
  const next = await status(fakeCore({ scope: 'SLICE' }), checkpoint);
  assert.equal(next.next.step, 'next-slice');
  const coreSlice = fakeCore({ scope: 'SLICE', tracking: { app: 'd'.repeat(40) } });
  coreSlice.context.repositories[0].featureBaseSha = HEAD2;
  coreSlice.store.localBytes = core.store.localBytes;
  const sliceGit = coreSlice.runtime.git;
  coreSlice.runtime.git = async (path, args) => args[0] === 'rev-parse' && args[1] === 'HEAD' ? `${HEAD}\n` : sliceGit(path, args);
  const after = (await status(coreSlice, checkpoint)).next;
  // The next SLICE starts from the checkpoint; the FEATURE always reviews from the
  // feature base, against the release branch as last seen locally.
  assert.match(after.command, new RegExp(`--pin app=${'c'.repeat(40)}\\.\\.${HEAD}`));
  assert.deepEqual(after.variants.FEATURE.input.repositories, [{ alias: 'app', base: HEAD2, head: HEAD, target: 'd'.repeat(40) }]);
  assert.match(after.variants.FEATURE.command, new RegExp(`--target app=${'d'.repeat(40)}`));
});

test('after a hosted slice merges, the next SLICE starts from the integration commit against the integration branch', async () => {
  const spec = '# Spec\n\n## Acceptance Criteria\n\n- **AC1.** One.\n\n## Rubric\n\n| # | Criterion | Pass | Fail | Evidence |\n|---|---|---|---|---|\n| R1 | AC1 | a | b | c |\n';
  const core = fakeCore({ scope: 'SLICE', tracking: { app: 'e'.repeat(40) } });
  core.context.repositories[0].featureBaseSha = HEAD2;
  core.store.localBytes = async () => Buffer.from(spec);
  const git = core.runtime.git;
  core.runtime.git = async (path, args) => args[0] === 'rev-parse' && args[1] === 'HEAD' ? `${HEAD}\n` : git(path, args);
  const merged = recorded({ sliceDelivery: 'hosted', acceptance: { allowed: true, missing: [] }, integrations: { app: { candidate: { hash: CANDIDATE }, integrationSha: 'f'.repeat(40) } } });
  const next = (await status(core, merged)).next;
  assert.equal(next.step, 'next-slice');
  assert.deepEqual(next.input.repositories, [{ alias: 'app', base: 'f'.repeat(40), head: HEAD, target: 'e'.repeat(40) }]);
  assert.match(next.command, new RegExp(`--target app=${'e'.repeat(40)}`));
});

test('a repair after failed hosted CI keeps the failed candidate selection and moves only the head', async () => {
  const report = { hash: `sha256:${'d'.repeat(64)}` }, runner = { hash: `sha256:${'e'.repeat(64)}` };
  const core = fakeCore({ scope: 'SLICE', repositories: ['app', 'lib'], tracking: { app: HEAD },
    results: { [report.hash]: { outcome: 'FAIL', runner }, [runner.hash]: { validation: { kind: 'ci', runs: [{ alias: 'app' }] } } } });
  // The failed slice selected only app, from slice 1's integration, against the integration branch, for R2.
  core.store.json = (json => async ref => ref.hash === CANDIDATE
    ? { scope: 'SLICE', criteria: ['R2'], repositories: [{ alias: 'app', base: 'f'.repeat(40), head: HEAD2, target: 'e'.repeat(40) }] } : json(ref))(core.store.json);
  const git = core.runtime.git;
  core.runtime.git = async (path, args) => args[0] === 'rev-parse' && args[1] === 'HEAD' ? `${HEAD}\n` : git(path, args);
  const failed = await status(core, recorded({ sliceDelivery: 'hosted', acceptance: { allowed: false, missing: ['verification: FAIL'], outcomes: [{ id: 'verification', result: report }] } }));
  assert.equal(failed.next.step, 'ci-failed');
  assert.deepEqual(failed.next.input, { repositories: [{ alias: 'app', base: 'f'.repeat(40), head: HEAD, target: 'e'.repeat(40) }], scope: 'SLICE', criteria: ['R2'] });
  assert.equal(failed.next.command, `gatereeve candidate --scope SLICE --pin app=${'f'.repeat(40)}..${HEAD} --target app=${'e'.repeat(40)} --criterion R2`);
});

test('a ci Verification counts as pushed only for the exact candidate head', async () => {
  const report = { hash: `sha256:${'d'.repeat(64)}` }, runner = { hash: `sha256:${'e'.repeat(64)}` };
  const results = head => ({ [report.hash]: { outcome: 'PASS', runner }, [runner.hash]: { validation: { kind: 'ci', runs: [{ alias: 'app', head }] } } });
  const data = recorded({ acceptance: { allowed: false, missing: [HOSTED_CI], outcomes: [{ id: 'verification', result: report }] } });
  // Content-equivalent proof from an earlier head: this head still needs its own push.
  assert.equal((await status(fakeCore({ results: results(HEAD2) }), data)).next.step, 'push');
  assert.equal((await status(fakeCore({ results: results(HEAD) }), data)).next.step, 'ci');
});

test('the goal condition and open-high reason follow the recorded delivery mode', () => {
  const goal = { runId: 'run-1', dials: { autonomy: { value: 'goal' } }, park: null, goalReady: null, candidate: null };
  const hosted = goalStatus({ ...goal, warren: null }, [], [], { openHigh: ['F1'], undecided: ['F1'], unavailable: [] });
  assert.match(hosted.condition, /an open PR lists the recorded blockers/);
  assert.match(hosted.reason, /record goal\.park with the PR listing them/);
  const managed = goalStatus({ ...goal, warren: { workflowId: 'wf-1' } }, [], [], { openHigh: ['F1'], undecided: ['F1'], unavailable: [] });
  assert.match(managed.condition, /goal\.park recorded without a PR; the host asks the human/);
  assert.doesNotMatch(managed.condition, /open PR|question tool/);
  assert.match(managed.reason, /record goal\.park without a PR/);
  // Defaultable follow-ups in a managed run are the host's to decide at finalization.
  const undecided = goalStatus({ ...goal, warren: { workflowId: 'wf-1' } }, [], [], { openHigh: [], undecided: ['F2'], unavailable: [] });
  assert.match(undecided.reason, /Warren host applies the policy defaults during finalization/);
  assert.doesNotMatch(undecided.reason, /publish the review summary/);
});

test('a multi-repository goal FEATURE is ready only when every repository carries the published summary', () => {
  const candidate = { repositories: [{ alias: 'app' }, { alias: 'lib' }] };
  const state = { candidate: { hash: CANDIDATE }, publications: [{ repository: 'app', candidate: CANDIDATE }] };
  assert.equal(everyRepositoryPublished(state, candidate), false);
  assert.equal(everyRepositoryPublished({ ...state, publications: [...state.publications, { repository: 'lib', candidate: 'sha256:old' }] }, candidate), false);
  assert.equal(everyRepositoryPublished({ ...state, publications: [...state.publications, { repository: 'lib', candidate: CANDIDATE }] }, candidate), true);
});

test('a managed goal FEATURE with an open high parks without a PR before handoff', async () => {
  const warren = { admissionId: `sha256:${'1'.repeat(64)}`, workflowId: `wf-${'2'.repeat(32)}` };
  const core = fakeCore({ runtime: { warrenCheckpoint: {}, warrenReview: {} } });
  const result = await status(core, recorded({ autonomy: 'goal', warren, acceptance: { allowed: false, missing: [HOSTED_CI] }, followUps: { undecided: ['F1'], openHigh: ['F1'] } }));
  assert.deepEqual([result.next.step, result.next.operation], ['park', 'goal.park']);
  assert.match(result.next.label, /without pr/);
  // Once parked, next waits for the human instead of commanding another park.
  for (const [mode, data] of [['managed', { warren }], ['hosted', { tracking: true }]]) {
    const parkedCore = mode === 'managed' ? core : fakeCore({ tracking: { app: HEAD } });
    const parked = await status(parkedCore, recorded({ autonomy: 'goal', ...(data.warren ? { warren } : {}), acceptance: { allowed: true, missing: [] },
      followUps: { undecided: ['F1'], openHigh: ['F1'] }, park: { pr: null, blockers: ['F1'] } }));
    assert.deepEqual([parked.next.step, parked.next.command], ['parked', null], mode);
  }
  // A park recorded before any candidate (a planning clarification) waits too.
  const early = await status(core, recorded({ autonomy: 'goal', warren, candidate: false, park: { pr: null, blockers: ['clarify'] } }));
  assert.deepEqual([early.next.step, early.next.command], ['parked', null]);
});

test('spent review budget replaces repair guidance while clean delivery remains available', async () => {
  const budget = { scope: 'feature-final', exhausted: true, handBack: 'Stop, split or redesign', recent: [], prompt: { nextRound: null } };
  const rounds = { scopes: [budget] };
  const blocked = await status(fakeCore(), recorded({ rounds, acceptance: { missing: ['review: FAIL'] } }));
  assert.equal(blocked.next.step, 'review-handback');
  assert.equal(blocked.next.operation, null);
  assert.deepEqual(blocked.next.prompt, budget.prompt);
  const clean = await status(fakeCore(), recorded({ rounds, acceptance: { missing: [HOSTED_CI] } }));
  assert.equal(clean.next.step, 'push');
});

test('a prior clear planning verdict cannot mask an exhausted changed revision after amendment', async () => {
  const budget = { scope: 'planning:spec', exhausted: true, handBack: 'Stop, split or redesign',
    recent: [{ complete: true, blocking: 0 }], attempts: { next: 2, limit: 2 }, prompt: { nextRound: null } };
  for (const candidate of [false, true]) {
    const result = await status(fakeCore(), { ...recorded({ candidate, rounds: { scopes: [budget] } }), phase: 'SPECIFYING' });
    assert.equal(result.next.step, 'review-handback');
  }
});

test('a human hold preempts another boundary launch and a planning FAIL with zero blockers still stops', async () => {
  const held = { scope: 'feature-final', handBack: 'Human decision needed', prompt: { nextRound: 7 } };
  const result = await status(fakeCore(), recorded({ rounds: { scopes: [held] }, acceptance: { missing: ['review: UNAVAILABLE'] } }));
  assert.equal(result.next.step, 'review-handback');
  assert.equal(result.next.operation, null);
  const row = { ...held, scope: 'planning:design', exhausted: true, recent: [{ complete: true, blocking: 0 }],
    planningOutcome: 'FAIL', attempts: { next: 0, limit: 2 } };
  const planning = await status(fakeCore(), recorded({ candidate: false, phase: 'DESIGNING', rounds: { scopes: [row] } }));
  assert.equal(planning.next.step, 'review-handback');
});

test('a pending early planning handback stops candidate preparation before round six', async () => {
  const row = { scope: 'planning:design', round: 5, handBack: null, prompt: { question: 'Choose how to proceed' },
    planningOutcome: 'FAIL', continuation: { outcome: 'hand-back', round: 6, kind: 'not-converging' } };
  const planning = await status(fakeCore(), recorded({ candidate: false, phase: 'DESIGNING', rounds: { scopes: [row] } }));
  assert.equal(planning.next.step, 'review-handback');
  assert.equal(planning.next.label, row.prompt.question);
  assert.equal(planning.next.operation, null);
});

test('a held planning PASS and an exhausted pre-amendment review both preempt preparation', async () => {
  const row = { scope: 'planning:spec', round: 6, handBack: 'Human decision required', prompt: { question: 'Continue?' }, planningOutcome: 'PASS' };
  const inspect = async (phase, budget, events = []) => (await status(fakeCore(), recorded({ candidate: false, phase, rounds: { scopes: [budget] } }), events)).next.step;
  assert.equal(await inspect('PLANNING', row), 'review-handback');
  const exhausted = { ...row, planningOutcome: 'UNAVAILABLE', exhausted: true, attempts: { next: 2, limit: 2 } };
  const events = [{ type: 'DECIDED', payload: { kind: 'authorize-implementation' } },
    { type: 'PLANNING_REVIEW_STARTED', payload: { slot: { scope: row.scope } } }];
  assert.equal(await inspect('IMPLEMENTING', exhausted, events), 'review-handback');
  events.push({ type: 'DECIDED', payload: { kind: 'amend', actions: ['authorize-implementation'] } });
  assert.equal(await inspect('IMPLEMENTING', exhausted, events), 'prepare');
});

test('legacy planning activity after authorization triggers the same exhausted stop', async () => {
  const row = { scope: 'planning:spec', exhausted: true, planningOutcome: 'UNAVAILABLE', handBack: 'Stop before repairs', attempts: { current: 2, next: 0, limit: 2 } };
  const events = [{ type: 'DECIDED', payload: { kind: 'authorize-implementation' } },
    { type: 'PLANNING_REVIEWED', payload: { artifact: 'spec', outcome: 'UNAVAILABLE' } }];
  const result = await status(fakeCore(), recorded({ phase: 'IMPLEMENTING', candidate: false, rounds: { scopes: [row] } }), events);
  assert.equal(result.next.step, 'review-handback');
});

test('design stays active after approval when later design work stalls during specification or planning', async () => {
  const row = { scope: 'planning:design', exhausted: true, handBack: 'Stop before repairs',
    planningOutcome: 'UNAVAILABLE', attempts: { current: 2, next: 0, limit: 2 } };
  for (const phase of ['SPECIFYING', 'PLANNING']) {
    const data = recorded({ phase, candidate: false, rounds: { scopes: [row] } });
    const events = [{ type: 'DECIDED', payload: { kind: 'approve-design' } }];
    assert.equal((await status(fakeCore(), data, events)).next.step, 'prepare');
    events.push({ type: 'PLANNING_REVIEW_STARTED', payload: { slot: { scope: row.scope } } });
    assert.equal((await status(fakeCore(), data, events)).next.step, 'review-handback');
  }
});

test('an automatic cap and a reserved final recovery stop planning before candidate preparation', async () => {
  const cap = { scope: 'planning:design', round: 10, exhausted: false, planningOutcome: 'FAIL',
    prompt: { question: 'Authorize 11 only?' } };
  const reservation = { ...cap, round: 11, planningOutcome: 'UNAVAILABLE', recovery: 'B',
    prompt: { question: 'Recover only B or stop' }, pending: { nextRound: 12 } };
  for (const row of [cap, reservation]) {
    const data = recorded({ phase: 'DESIGNING', autonomy: 'goal', candidate: false, rounds: { scopes: [row] } });
    const { next } = await status(fakeCore(), data);
    assert.equal(next.step, 'review-handback');
    assert.equal(next.label, row.prompt.question);
  }
});

test('a spent pair points to repair, not a second launch on the same review input', async () => {
  const { contentIdentity } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const core = fakeCore();
  const candidate = await core.store.json({ hash: CANDIDATE });
  Object.assign(candidate, { contract: 'test', featureId: 'topic', criteria: [], requirements: {} });
  Object.assign(candidate.repositories[0], { identity: 'app', objectFormat: 'sha1', baseFiles: [], files: [], targetFiles: [] });
  const row = { scope: 'feature-final', spentRevision: contentIdentity(candidate) };
  const data = recorded({ acceptance: { allowed: false, missing: ['review: changes requested'] } });
  data.rounds = { scopes: [row] };
  const result = await status(core, data);
  assert.equal(result.next.step, 'review-repair');
  assert.notEqual(result.next.operation, 'review.execute');
  row.spentRevision = identity('prior revision');
  assert.equal((await status(core, data)).next.operation, 'review.execute');
});

async function blockedBoundary() {
  const { contentIdentity } = await import('../../plugin-src/shared/resources/protocol/current/evidence.js');
  const core = fakeCore();
  const candidate = await core.store.json({ hash: CANDIDATE });
  Object.assign(candidate, { contract: 'test', featureId: 'topic', criteria: [], requirements: {} });
  Object.assign(candidate.repositories[0], { identity: 'app', objectFormat: 'sha1', baseFiles: [], files: [], targetFiles: [] });
  const data = recorded({ acceptance: { allowed: false, missing: ['review: changes requested'] } });
  return { core, data, revision: contentIdentity(candidate) };
}

test('a final reservation permits only its original revision in both guidance and admission', async () => {
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { assertRoundOpen } = await import('../../plugin-src/shared/resources/protocol/current/round-policy.js');
  const { core, data, revision } = await blockedBoundary();
  const scope = 'feature-final';
  const entry = { scope, round: 11, revisions: [{ round: 11, revision: 'A' }],
    decisions: [{ round: 11, nextRound: 12, choice: 'continue' }], continuations: [] };
  for (const reserved of [identity('B'), revision]) {
    const state = { ...data, reviewScopes: { [scope]: entry }, reviewReservations: { [scope]: reserved },
      reviewAttempts: { [scope]: { 12: 1 } }, jobs: {}, boundaryReviewHistory: [] };
    data.rounds = await reviewBudget(core, state, []);
    const { next } = await status(core, data);
    if (reserved === revision) {
      assert.doesNotThrow(() => assertRoundOpen(state, scope, revision));
      assert.equal(next.operation, 'review.execute');
    } else {
      assert.throws(() => assertRoundOpen(state, scope, revision), /reserved for recovery/);
      assert.equal(next.step, 'review-handback');
      assert.match(next.label, /Recover only/);
    }
  }
});

for (const counted of [5, 7, 10]) test('flat blockers pause before a repair or proposal after round ' + counted, async () => {
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { core, data, revision } = await blockedBoundary();
  data.dials.autonomy = { value: 'goal', event: 'grant' };
  const scope = 'feature-final', providers = ['codex', 'claude-code'];
  const revisions = [counted - 1, counted].map(round => ({ round, revision: round === counted ? revision : 'prior', event: 'e' + round }));
  const decisions = counted === 5 ? [] : [{ choice: 'continue', round: counted - 1, nextRound: counted, nextRevision: revision, event: 'approval', pair: { version: 2 } }];
  const jobs = {};
  for (const r of revisions) for (const provider of providers) {
    const sequence = Object.keys(jobs).length + 1;
    const slot = { scope, epoch: 0, round: r.round, revision: r.revision };
    const input = { roundPolicy: slot, configuration: { provider, reviewerSelection: 'selected' } };
    const fail = provider === 'codex';
    const report = { gate: 'review', outcome: fail ? 'FAIL' : 'PASS', findings: fail ? [{ id: 'x', blocking: true, severity: 'high' }] : [] };
    jobs[sequence] = { slot, sequence, gates: ['review'], finished: true, input, results: [report] };
  }
  const outcomes = providers.map(provider => ({ provider, status: 'completed', results: [{}] }));
  const state = { ...data, results: [], jobs, reviewRounds: [{ event: 'start', pairGrant: decisions[0]?.event }],
    boundaryReviewHistory: [{ round: 'start', outcomes }], reviewScopes: { [scope]: { scope, round: counted, revisions, decisions, continuations: [] } } };
  data.rounds = await reviewBudget({ store: { json: async ref => ref } }, state, [], { goal: true });
  assert.deepEqual(data.rounds.scopes[0].recent.map(row => row.blocking), [1, 1]);
  const row = data.rounds.scopes[0];
  assert.match(row.prompt.question, /authorize repairs/i);
  assert.doesNotMatch(row.prompt.question, /exhausted|propose a specific/i);
  assert.equal(row.prompt.nextRound, null);
  assert.deepEqual(row.prompt.choices, ['split', 'redesign']);
  const { next } = await status(core, data);
  assert.equal(next.step, 'review-handback');
  assert.match(next.label, /Stop before repairs/);
  if (counted < 10) assert.match(next.label, /stopped going down/);
});

test('a clean tenth review allows delivery but a CI failure needs a repair pause before a proposal', async () => {
  const { reviewBudget } = await import('../../plugin-src/shared/resources/protocol/current/round-status.js');
  const { core, data, revision } = await blockedBoundary();
  const scope = 'feature-final';
  const slot = { scope, epoch: 0, round: 10, revision };
  const entry = { scope, round: 10, revisions: [{ round: 10, revision, event: 'ten' }],
    decisions: [{ choice: 'continue', round: 9, nextRound: 10, nextRevision: revision, pair: { version: 2 } }], continuations: [] };
  const jobs = ['codex', 'claude-code'].map((provider, index) => ({
    slot, sequence: index + 1, gates: ['review'], finished: true, results: [{ gate: 'review', outcome: 'PASS', findings: [] }],
    input: { roundPolicy: slot, configuration: { provider, reviewerSelection: 'selected' } },
  }));
  data.dials.autonomy = { value: 'goal', event: 'grant' };
  const state = { ...data, results: [], jobs, reviewScopes: { [scope]: entry }, reviewRounds: [], boundaryReviewHistory: [] };
  const events = [{ type: 'ROUND_COUNTED', hash: 'ten', payload: { roundPolicy: slot } }];
  const budget = () => reviewBudget({ store: { json: async ref => ref } }, state, events, { goal: true });
  data.rounds = await budget();
  assert.equal(data.rounds.scopes[0].recent[0].blocking, 0);
  data.milestones[0].missing = [HOSTED_CI];
  assert.equal((await status(core, data)).next.step, 'push');
  const report = { hash: identity('report') }, runner = { hash: identity('runner') };
  const ci = fakeCore({ results: { [report.hash]: { outcome: 'FAIL', runner },
    [runner.hash]: { validation: { kind: 'ci', runs: [{ alias: 'app', head: HEAD }] } } } });
  data.milestones[0].missing = ['verification: FAIL'];
  data.milestones[0].outcomes = [{ id: 'verification', result: report }];
  const stopped = (await status(ci, data)).next;
  assert.equal(stopped.step, 'review-handback');
  assert.match(stopped.label, /park.*repair/i);
  assert.doesNotMatch(stopped.label, /propose a specific revision/);
  events.push({ type: 'PARKED', hash: 'park', payload: {} }, { type: 'RESUMED', hash: 'resume', payload: { authority: { kind: 'human-confirmed' } } });
  data.rounds = await budget();
  const resumed = (await status(ci, data)).next;
  assert.equal(resumed.step, 'review-repair');
  assert.equal(resumed.operation, null);
  assert.match(resumed.label, /proposal/);
});
