// Delivery steps shared by every mode (issue #220): command rendering, the
// boundary requirements step, and the local-slice and Warren-managed steps.
// Every step derives from recorded state; none observes the network.
import { GATES, decisionHas } from './contracts.js';
import { quote, render, step, humanDecision } from './delivery-render.js';
import { prepareRun } from './delivery-prepare.js';

export { quote, render, step, prepareRun };
const GATE_IDS = new Set(GATES.map(item => item.id));

// The protocol's order (review.execute refuses without a passing Verification;
// code health is a Verification check): readiness, Verification, reviewer
// selection, the paired review, then the remaining gates.
const ORDER = [/^candidate readiness declaration$/u, /^(verification|code-health):/u, /^review: .*must be selected/u, /^review:/u];
// Missing items that are not gates: tripwire hits need a human decision.
const TRIPWIRE = /^tripwire:/u;
const rank = item => { const index = ORDER.findIndex(pattern => pattern.test(item)); return index < 0 ? ORDER.length : index; };
// The operation that supplies the next missing boundary requirement. The
// checks and reviewers inside it remain the model's choice.
function requirementRun(ctx, next) {
  const gateId = /^([a-z][a-z-]*):/u.exec(next)?.[1] ?? null;
  const at = (operation, cli, input) => render(ctx.entry, { operation, cli, input, cwd: ctx.cwd });
  if (rank(next) === 0) return at('candidate.ready', 'gatereeve ready');
  if (rank(next) === 1) return at('gate.execute', 'gatereeve evaluate verification --configuration <your check configuration, including the code-health check>', { gates: ['verification'] });
  if (rank(next) === 2) return at('review.select', 'gatereeve select-reviewers <file holding your reviewer selection>');
  if (TRIPWIRE.test(next)) return { ...humanDecision(ctx, 'stay-light', ctx.state.tripwires?.subject ?? '<tripwire subject from status>'), actor: 'human',
    note: 'Stop for the human: raise rigor to full (run.set-dial) or record their stay-light decision bound to these hits.' };
  if (gateId && !GATE_IDS.has(gateId)) return at('milestone.check', 'gatereeve status --json', { name: 'acceptance' });
  if (gateId === 'review') return at('review.execute', 'gatereeve review-boundary');
  if (gateId === 'dependency-scan') return at('gate.execute', 'gatereeve evaluate dependency-scan', { gates: [gateId] });
  if (gateId) return at('gate.execute', `gatereeve evaluate ${gateId}`, { gates: [gateId] });
  return at('milestone.check', 'gatereeve status --json', { name: 'acceptance' });
}
export function requirementStep(ctx, missing) {
  const next = [...missing].sort((a, b) => rank(a) - rank(b))[0] ?? '';
  const run = requirementRun(ctx, next);
  return step('requirements', run.note ?? 'Meet the boundary requirements in pr-boundary.md; the acceptance milestone still misses the items listed.',
    run, { missing, ...(run.actor ? { actor: run.actor } : {}) });
}

export async function localSliceNext(ctx) {
  const { state, entry, cwd } = ctx, hash = state.candidate.hash;
  if ((state.localSlices ?? []).some(item => item.candidate?.hash === hash))
    return step('next-slice', 'This slice\'s checkpoint is recorded; prepare the next candidate from it (a SLICE may narrow the criteria to the rows it covers).',
      await prepareRun(ctx));
  if (state.dials.autonomy.value === 'supervised' && !state.decisions.some(item => decisionHas(item, 'accept') && item.subject === hash))
    return step('accept', 'Supervised local integration needs the human\'s acceptance of this exact candidate.', humanDecision(ctx, 'accept', hash), { actor: 'human' });
  return step('integrate', 'Record the exact accepted local checkpoint.',
    render(entry, { operation: 'slice.integrate', input: { candidate: hash }, cwd, cli: `gatereeve slice integrate --candidate ${hash}` }));
}

// Host status is an operator CLI command; the bundled adapter has no form of it.
function hostStatus(entry, id) {
  if (!id) return { run: null, reason: 'The retained issue snapshot needed to derive the workflow identity is unavailable.' };
  if (!entry.cli) return { run: null, reason: `No gatereeve CLI is on PATH here; with it, run: gatereeve warren status ${id}` };
  return { run: { operation: 'warren.status', entryPoint: 'cli', command: `gatereeve warren status ${id}` }, reason: null };
}
export function managedNext(ctx) {
  const { state, entry, cwd, warren, executable } = ctx, hash = state.candidate.hash;
  if (!executable) {
    const { run, reason } = hostStatus(entry, warren.workflowId);
    return step('host', 'Delivery belongs to the admitted Warren workload and its host; this context cannot hand off.', run, reason ? { reason } : {});
  }
  if (state.goalReady?.candidate === hash) return step('ready', 'The host delivered and published this candidate; the workload is finished.');
  if (state.warrenHandoff?.candidate?.hash === hash) {
    const { event, commit } = state.warrenHandoff;
    // Inside the workload the CLI is the bootstrap's command prefix, not PATH.
    return step('await-delivery', 'Wait for the host acknowledgement of this exact handoff (run it with the bootstrap\'s command prefix), then end the agent.',
      { operation: 'warren.await-delivery', entryPoint: 'cli',
        command: `gatereeve warren await-delivery --lease-file "$GATEREEVE_WARREN_CHECKPOINT_LEASE" --event ${event} --commit ${commit}` });
  }
  // An open high has no default, and host finalization hands it back: park first.
  if (ctx.followUps?.openHigh?.length) return step('park', `Open high follow-up(s) ${ctx.followUps.openHigh.join(', ')} have no default: record goal.park without pr so the host asks the human, then end.`,
    render(entry, { operation: 'goal.park', cwd, cli: 'gatereeve run park <file holding blockers, evidence and question; no pr>' }), { actor: 'agent' });
  return step('handoff', 'Hand the converged FEATURE to the host; it pushes, opens the PR, runs hosted CI and publishes.',
    render(entry, { operation: 'warren.handoff', cwd, cli: `gatereeve warren handoff --cwd ${quote(cwd)}` }));
}

// The candidate's latest Verification when it is a hosted ci validation: the
// repositories whose CI ran on their exact candidate head (content-equivalent
// proof from another head never counts as this head's push) and whether it failed.
export async function ciVerification(core, acceptance, candidate) {
  const none = { covered: new Set(), failed: false };
  const outcome = (acceptance.outcomes ?? []).find(item => item.id === 'verification');
  if (!outcome?.result) return none;
  try {
    const report = await core.store.json(outcome.result);
    const runner = report.runner ? await core.store.json(report.runner) : null;
    if (runner?.validation?.kind !== 'ci') return none;
    const heads = new Map((candidate?.repositories ?? []).map(repo => [repo.alias, repo.head]));
    return { covered: new Set(runner.validation.runs.filter(run => heads.get(run.alias) === run.head).map(run => run.alias)), failed: report.outcome === 'FAIL' };
  } catch { return none; }
}

function planningBlocked(row) {
  if (!row) return false;
  if (row.repairResume || row.handBack && !row.exhausted) return true;
  if (row.exhausted) return row.planningOutcome !== 'PASS' || row.attempts.next >= row.attempts.limit;
  // A final reservation offers recovery of one revision, never preparation.
  if (row.recovery && row.pending && row.prompt) return true;
  return row.prompt && !row.pending && (row.planningOutcome !== 'PASS' || row.continuation?.outcome === 'hand-back');
}
function planningActivity({ type, payload }) {
  if (type === 'PLANNING_REVIEWED' || type === 'WARREN_REVIEW_INTENT' && payload.kind === 'planning-review') return `planning:${payload.artifact}`;
  if (type === 'OBSERVATION') return 'planning:' + /^Planning review (?:repair )?attempt \((design|brief|spec)\)/u.exec(payload.reason)?.[1];
  return payload.slot?.scope ?? payload.reviewScope ?? payload.roundPolicy?.scope;
}
// A later design review can reopen planning after approval, even while the
// phase still says SPECIFYING or PLANNING. Compare each document's activity
// with the decision that discharged it.
function planningOutstanding(row, events) {
  if (!row.scope.startsWith('planning:') || !planningBlocked(row)) return false;
  const approval = events.findLastIndex(event => event.type === 'DECIDED' &&
    (decisionHas(event.payload, 'authorize-implementation') ||
      row.scope === 'planning:design' && decisionHas(event.payload, 'approve-design')));
  return approval < 0 || events.slice(approval + 1).some(event => planningActivity(event) === row.scope);
}
export function pendingPlanningStop(data, events) {
  if (!['DESIGNING', 'SPECIFYING', 'PLANNING', 'IMPLEMENTING', 'ACCEPTING'].includes(data.phase)) return null;
  const light = data.dials?.rigor?.value === 'light';
  return data.rounds?.scopes.find(row => (row.scope === 'planning:brief') === light && planningOutstanding(row, events));
}
