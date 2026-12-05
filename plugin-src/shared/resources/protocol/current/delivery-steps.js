// Delivery steps shared by every mode (issue #220): command rendering, the
// boundary requirements step, and the local-slice and Warren-managed steps.
// Every step derives from recorded state; none observes the network.
import { adapterRequest } from './entry-point.js';
import { GATES } from './contracts.js';

const GATE_IDS = new Set(GATES.map(item => item.id));

export const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

// One command for an operation, through the entry points this installation
// has. `input` is the exact operation input; a CLI form that takes a request
// file names it.
export function render(entry, { operation, cli, input, cwd }) {
  const exact = input === undefined ? {} : { input };
  if (entry.cli && cli) return { operation, entryPoint: 'cli', command: cli, ...exact };
  if (entry.adapter) return { operation, entryPoint: 'adapter', command: `node ${quote(entry.adapter)} --request-file <request.json>`,
    request: adapterRequest(operation, { cwd, input }), ...exact };
  return { operation, entryPoint: 'none', command: null, ...exact };
}
export function step(name, label, run = null, extra = {}) {
  return { step: name, label, operation: run?.operation ?? null, entryPoint: run?.entryPoint ?? null, command: run?.command ?? null,
    ...(run?.input !== undefined ? { input: run.input } : {}), ...(run?.request ? { request: run.request } : {}), ...extra };
}
export const prepareRun = ctx => render(ctx.entry, { operation: 'candidate.prepare', cwd: ctx.cwd, cli: 'gatereeve candidate --help' });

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
  if (TRIPWIRE.test(next)) return { ...at('human.decide', 'gatereeve decide stay-light --help'), actor: 'human',
    note: 'Stop for the human: raise rigor to full (run.set-dial) or record their stay-light decision for these hits.' };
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

export function localSliceNext(ctx) {
  const { state, entry, cwd } = ctx, hash = state.candidate.hash;
  if ((state.localSlices ?? []).some(item => item.candidate?.hash === hash))
    return step('next-slice', 'This slice\'s checkpoint is recorded; prepare the next candidate from it.', prepareRun(ctx));
  if (state.dials.autonomy.value === 'supervised' && !state.decisions.some(item => item.kind === 'accept' && item.subject === hash))
    return step('accept', 'Supervised local integration needs the human\'s acceptance of this exact candidate.',
      render(entry, { operation: 'human.decide', cwd, input: { kind: 'accept', subject: hash }, cli: `gatereeve decide accept --subject ${hash}` }), { actor: 'human' });
  return step('integrate', 'Record the exact accepted local checkpoint.',
    render(entry, { operation: 'slice.integrate', input: { candidate: hash }, cwd, cli: `gatereeve slice integrate --candidate ${hash}` }));
}

export function managedNext(ctx) {
  const { state, entry, cwd, warren, executable } = ctx, hash = state.candidate.hash;
  if (!executable) {
    const id = warren.workflowId;
    return step('host', 'Delivery belongs to the admitted Warren workload and its host; this context cannot hand off.',
      { operation: 'warren.status', entryPoint: id ? 'cli' : null, command: id ? `gatereeve warren status ${id}` : null },
      id ? {} : { reason: 'The retained issue snapshot needed to derive the workflow identity is unavailable.' });
  }
  if (state.goalReady?.candidate === hash) return step('ready', 'The host delivered and published this candidate; the workload is finished.');
  if (state.warrenHandoff?.candidate?.hash === hash) {
    const { event, commit } = state.warrenHandoff;
    return step('await-delivery', 'Wait for the host acknowledgement of this exact handoff, then end the agent.',
      { operation: 'warren.await-delivery', entryPoint: 'cli',
        command: `gatereeve warren await-delivery --lease-file "$GATEREEVE_WARREN_CHECKPOINT_LEASE" --event ${event} --commit ${commit}` });
  }
  return step('handoff', 'Hand the converged FEATURE to the host; it pushes, opens the PR, runs hosted CI and publishes.',
    render(entry, { operation: 'warren.handoff', cwd, cli: `gatereeve warren handoff --cwd ${quote(cwd)}` }));
}
