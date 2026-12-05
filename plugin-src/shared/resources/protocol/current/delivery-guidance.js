// Delivery guidance chosen by the run's recorded state (issue #220).
//
// `status` and `next` name the delivery procedure for the pinned candidate and
// the command for its next step. The mode is never inferred by the agent:
// it comes from the recorded slice delivery policy, the candidate scope and
// the recorded Warren admission. Progress comes from recorded events and the
// local Git refs only; this module makes no network call.
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { identity } from './contracts.js';
import { deliveryBranches, configuredGit } from './authorization.js';
import { adapterRequest } from './entry-point.js';

export const DELIVERY_MODES = Object.freeze(['local-slice', 'hosted', 'warren-managed', 'unsupported']);
export const PROCEDURES = Object.freeze({
  'local-slice': 'delivery-local-slice.md',
  hosted: 'delivery-hosted.md',
  'warren-managed': 'delivery-warren-managed.md',
});
export const REQUIREMENTS = 'pr-boundary.md';
// The bootstrap's own Goal grant carries this operation prefix (warren-bootstrap.js).
export const BOOTSTRAP_GRANT_PREFIX = 'warren-goal-';
// Exact package-local files; an installation may omit commands/ (Desktop).
const RESOURCE_URLS = Object.freeze({
  'pr-boundary.md': new URL('../../commands/pr-boundary.md', import.meta.url),
  'delivery-local-slice.md': new URL('../../commands/delivery-local-slice.md', import.meta.url),
  'delivery-hosted.md': new URL('../../commands/delivery-hosted.md', import.meta.url),
  'delivery-warren-managed.md': new URL('../../commands/delivery-warren-managed.md', import.meta.url),
});
// Acceptance items that belong to hosted delivery rather than the boundary
// requirements (core.js checkObserved, hosted CI requirement).
const HOSTED_CI = [/^verification: this repository has hosted CI/u, /^verification: CI ran on /u];

const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

async function resource(name) {
  const path = fileURLToPath(RESOURCE_URLS[name]);
  let absolutePath = null;
  try { await access(path); absolutePath = path; } catch { /* Not shipped here (the Desktop projection omits commands/). */ }
  return { id: name.replace(/\.md$/u, ''), path: `resources/commands/${name}`, absolutePath };
}

// The Warren admission recorded on the run: the binding written by
// `warren bootstrap` (WARREN_ADMITTED), or, for runs admitted before the
// binding existed, the bootstrap's own Goal grant.
export function recordedWarren(state, events = []) {
  if (state.warren) return { managedBy: 'binding', admissionId: state.warren.admissionId, workflowId: state.warren.workflowId };
  const grant = events.find(event => event.type === 'DIAL_SET' && event.payload?.dial === 'autonomy'
    && event.payload.value === 'goal' && String(event.operation?.id ?? '').startsWith(BOOTSTRAP_GRANT_PREFIX));
  return grant ? { managedBy: 'bootstrap-grant', admissionId: null, workflowId: null, grant: grant.hash } : null;
}
// The same derivation Warren admission uses (warren-lifecycle.js workflowAdmission).
export function workflowIdFor(issue) {
  const stable = issue?.stable;
  if (!stable?.tracker || stable.repositoryId === undefined || stable.issueId === undefined) return null;
  return `wf-${identity({ tracker: stable.tracker, repositoryId: stable.repositoryId, issueId: stable.issueId }).slice(7, 39)}`;
}

// The delivery mode for a candidate scope. Pure: recorded policy and admission only.
export function selectMode({ scope, sliceDelivery, managed, repositories = 1 }) {
  if (!scope) return { mode: null, reason: 'No candidate is pinned yet; delivery.procedures names the procedure for each scope.' };
  if (scope === 'SLICE' && sliceDelivery === 'local') return { mode: 'local-slice', reason: null };
  if (managed && scope === 'SLICE') return { mode: 'unsupported',
    reason: 'This Warren-managed run records hosted slice delivery. A managed workload cannot push or open slice PRs; prepare the whole FEATURE candidate and hand it off.' };
  if (managed && repositories !== 1) return { mode: 'unsupported',
    reason: 'Warren-managed delivery hands off the whole single-repository FEATURE; this candidate spans several repositories.' };
  return { mode: managed ? 'warren-managed' : 'hosted', reason: null };
}

// One command for an operation, through the entry points this installation
// has. `input` is the exact operation input; a CLI form that takes a request
// file names it.
function render(entry, { operation, cli, input, cwd }) {
  const exact = input === undefined ? {} : { input };
  if (entry.cli && cli) return { entryPoint: 'cli', command: cli, ...exact };
  if (entry.adapter) return { entryPoint: 'adapter', command: `node ${quote(entry.adapter)} --request-file <request.json>`, request: adapterRequest(operation, { cwd, input }), ...exact };
  return { entryPoint: 'none', command: null, ...exact };
}
const shell = command => ({ entryPoint: 'shell', command });
function step(name, label, run = null, extra = {}) {
  return { step: name, label, operation: run?.operation ?? null, entryPoint: run?.entryPoint ?? null, command: run?.command ?? null,
    ...(run?.input !== undefined ? { input: run.input } : {}), ...(run?.request ? { request: run.request } : {}), ...extra };
}

// The boundary requirement that is missing first, mapped to the operation that
// supplies it. The checks and reviewers inside it remain the model's choice.
function requirementStep(entry, cwd, missing) {
  const first = missing[0] ?? '';
  const gateId = /^([a-z][a-z-]*):/u.exec(first)?.[1] ?? null;
  let run;
  if (first === 'candidate readiness declaration') run = { operation: 'candidate.ready', ...render(entry, { operation: 'candidate.ready', cli: 'gatereeve ready', cwd }) };
  else if (gateId === 'review') run = { operation: 'review.execute', ...render(entry, { operation: 'review.execute', cli: 'gatereeve review-boundary', cwd }) };
  else if (gateId) run = { operation: 'gate.execute', ...render(entry, { operation: 'gate.execute', input: { gates: [gateId] },
    cli: gateId === 'dependency-scan' ? 'gatereeve evaluate dependency-scan' : `gatereeve evaluate ${gateId} --configuration <your check configuration>`, cwd }) };
  else run = { operation: 'milestone.check', ...render(entry, { operation: 'milestone.check', input: { name: 'acceptance' }, cli: 'gatereeve status --json', cwd }) };
  return step('requirements', 'Meet the boundary requirements in pr-boundary.md; the acceptance milestone still misses the items listed.', run, { missing });
}

async function localGit(core, repository, args) {
  try { return (await configuredGit(core)(repository.path, args)).trim(); } catch { return null; }
}
// The candidate's latest Verification when it is a hosted ci validation: the
// repositories it covers and whether it failed.
async function ciVerification(core, acceptance) {
  const outcome = (acceptance.outcomes ?? []).find(item => item.id === 'verification');
  if (!outcome?.result) return { covered: new Set(), failed: false };
  try {
    const report = await core.store.json(outcome.result);
    const runner = report.runner ? await core.store.json(report.runner) : null;
    if (runner?.validation?.kind !== 'ci') return { covered: new Set(), failed: false };
    return { covered: new Set(runner.validation.runs.map(run => run.alias)), failed: report.outcome === 'FAIL' };
  } catch { return { covered: new Set(), failed: false }; }
}
// Per candidate repository: the facts the hosted steps need, from local refs
// and recorded events only.
async function hostedRepository(core, state, candidate, repo, covered) {
  const configured = core.context.repositories.find(item => item.alias === repo.alias) ?? {};
  const remote = configured.remote ?? 'origin';
  const branch = await localGit(core, configured, ['symbolic-ref', '--short', 'HEAD']);
  const tracking = branch ? await localGit(core, configured, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]) : null;
  const url = await localGit(core, configured, ['config', '--get', `remote.${remote}.url`]);
  const ownerRepo = /^(?:git@github\.com:|https:\/\/github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/u.exec(url ?? '')?.[1] ?? null;
  const { integration, release } = deliveryBranches(configured);
  const target = candidate.scope === 'FEATURE' ? release : integration;
  const hash = state.candidate.hash;
  const publication = (state.publications ?? []).findLast(item => item.repository === repo.alias && item.candidate === hash) ?? null;
  const authorization = state.decisions.findLast(item => item.kind === 'authorize-merge' && item.subject === hash && item.action?.repository === repo.alias) ?? null;
  const integrated = state.integrations?.[repo.alias]?.candidate?.hash === hash;
  const goalReady = state.goalReady?.candidate === hash && state.goalReady.repository === repo.alias;
  // A later record supersedes every earlier step: integration implies
  // authorized, published and pushed; authorization implies published (its
  // prepared action names the PR); publication implies pushed. The tracking
  // ref is only the last resort, since a merge may delete and a fetch prune it.
  const authorized = Boolean(authorization) || integrated;
  const published = Boolean(publication) || goalReady || authorized;
  const pushed = published || covered.has(repo.alias) || (Boolean(branch) && tracking === repo.head);
  const number = publication?.number ?? authorization?.action?.number ?? (goalReady ? state.goalReady.number : null);
  return { alias: repo.alias, path: configured.path, remote, branch, head: repo.head, pushed, published, authorized, integrated, number, ownerRepo, target };
}
function ensurePullRequest(repo) {
  const r = quote(repo.ownerRepo), b = quote(repo.branch), t = quote(repo.target);
  return `test "$(gh pr list --repo ${r} --head ${b} --base ${t} --state open --json number --jq length)" != 0 || gh pr create --repo ${r} --base ${t} --head ${b} --fill`;
}
// The named push command records the remote-tracking ref the next transition
// reads, whatever the clone's fetch refspec maps.
function pushCommand(repo) {
  const path = quote(repo.path), remote = quote(repo.remote);
  return `git -C ${path} push ${remote} ${repo.head}:refs/heads/${repo.branch} && git -C ${path} update-ref refs/remotes/${repo.remote}/${repo.branch} ${repo.head}`;
}
function perRepository(name, label, rows, extra = {}) {
  const commands = rows.flatMap(row => row.commands);
  return step(name, label, { operation: rows[0].operation, entryPoint: rows[0].entryPoint, command: commands[0] ?? null },
    { commands, repositories: rows.map(({ alias, step: repoStep, commands: repoCommands }) => ({ alias, step: repoStep, commands: repoCommands })), ...extra });
}

async function hostedNext(core, state, candidate, entry, cwd, acceptance, followUps, ci) {
  const { covered } = ci;
  const repos = await Promise.all(candidate.repositories.map(repo => hostedRepository(core, state, candidate, repo, covered)));
  // The overall step is the earliest one a repository has not finished.
  const unpushed = repos.filter(repo => !repo.pushed);
  if (unpushed.some(repo => !repo.branch)) return step('push', 'A candidate repository is not on a named delivery branch; check out its delivery branch first.');
  if (unpushed.length) return perRepository('push', 'Push the exact candidate head once, after the paired review qualifies.',
    unpushed.map(repo => ({ alias: repo.alias, step: 'push', entryPoint: 'shell', operation: null, commands: [pushCommand(repo)] })));
  if (repos.some(repo => !repo.ownerRepo)) return step('ci', 'A candidate repository has no GitHub remote; hosted delivery needs one.');
  if (!acceptance.allowed) {
    const verification = render(entry, { operation: 'gate.execute', input: { gates: ['verification'] }, cwd,
      cli: 'gatereeve evaluate verification --configuration <ci configuration naming each repository\'s hosted CI run>' });
    const rows = repos.map(repo => ({ alias: repo.alias, step: 'ci', entryPoint: 'shell', operation: null, commands: [ensurePullRequest(repo)] }));
    const result = perRepository('ci', 'Ensure an open PR (draft or ready) for each repository, then record the hosted CI run of every repository as one ci Verification on the exact heads.', rows,
      { verification: { operation: 'gate.execute', ...verification } });
    result.commands.push(verification.command);
    return result;
  }
  const goal = state.dials.autonomy.value === 'goal' && candidate.scope === 'FEATURE';
  const unpublished = repos.filter(repo => !repo.published);
  // A goal run decides follow-ups first, so the published summary carries them.
  if (goal && followUps?.undecided?.length && unpublished.length)
    return step('follow-ups', 'Apply the policy defaults to every undecided follow-up before publishing the final summary.',
      { operation: 'followup.decide', ...render(entry, { operation: 'followup.decide', cwd,
        input: { select: { status: 'undecided' }, defaults: true, reason: 'Goal run policy defaults', authority: { kind: 'policy-default' } },
        cli: 'gatereeve follow-ups decide <file holding delivery.next.input>' }) });
  if (unpublished.length) return perRepository('publish', 'Publish the current independent review summary on each repository\'s open PR.',
    unpublished.map(repo => {
      const run = render(entry, { operation: 'review.publish', input: { repository: repo.alias }, cwd, cli: `gatereeve publish-review --source-repository ${repo.alias}` });
      return { alias: repo.alias, step: 'publish', entryPoint: run.entryPoint, operation: 'review.publish', commands: [ensurePullRequest(repo), run.command] };
    }));
  if (goal) {
    if (state.goalReady?.candidate === state.candidate.hash)
      return step('ready', 'Goal endpoint: a ready, unmerged final PR carries the published summary. Stop; the release merge needs the human\'s per-PR instruction.');
    const run = render(entry, { operation: 'review.publish', input: { repository: repos[0].alias }, cwd, cli: `gatereeve publish-review --source-repository ${repos[0].alias}` });
    return step('publish', 'Republish on the open PR (marked ready) so the goal-ready record covers the current candidate.', { operation: 'review.publish', ...run });
  }
  const unauthorized = repos.filter(repo => !repo.authorized);
  if (unauthorized.length) return perRepository('authorize', 'Prepare the merge action; the human (or an applicable standing grant or delegation) then records acceptance and authorize-merge.',
    unauthorized.map(repo => {
      const run = render(entry, { operation: 'merge.prepare', input: { repository: repo.alias, number: repo.number }, cwd,
        cli: `gatereeve merge prepare --number ${repo.number} --source-repository ${repo.alias}` });
      return { alias: repo.alias, step: 'authorize', entryPoint: run.entryPoint, operation: 'merge.prepare', commands: [run.command] };
    }), { actor: 'human' });
  const unmerged = repos.filter(repo => !repo.integrated);
  if (unmerged.length) return perRepository('merge', 'Run the authorized protected merge.',
    unmerged.map(repo => {
      const run = render(entry, { operation: 'merge.execute', input: { repository: repo.alias, number: repo.number }, cwd,
        cli: `gatereeve merge execute --number ${repo.number} --source-repository ${repo.alias}` });
      return { alias: repo.alias, step: 'merge', entryPoint: run.entryPoint, operation: 'merge.execute', commands: [run.command] };
    }));
  if (candidate.scope === 'SLICE') return step('next-slice', 'The slice is integrated; prepare the next candidate.',
    { operation: 'candidate.prepare', ...render(entry, { operation: 'candidate.prepare', cwd, cli: 'gatereeve candidate --help' }) });
  if (followUps?.undecided?.length) return step('follow-ups', 'Completion needs a decision on every follow-up.',
    { operation: 'followup.decide', ...render(entry, { operation: 'followup.decide', cwd, cli: 'gatereeve follow-ups decide --help' }) });
  return step('complete', 'Record completion of the integrated feature.',
    { operation: 'milestone.pass', ...render(entry, { operation: 'milestone.pass', input: { name: 'completion' }, cwd, cli: 'gatereeve milestone pass completion' }) });
}

function localSliceNext(state, entry, cwd) {
  const hash = state.candidate.hash;
  if ((state.localSlices ?? []).some(item => item.candidate?.hash === hash))
    return step('next-slice', 'This slice\'s checkpoint is recorded; prepare the next candidate from it.',
      { operation: 'candidate.prepare', ...render(entry, { operation: 'candidate.prepare', cwd, cli: 'gatereeve candidate --help' }) });
  if (state.dials.autonomy.value === 'supervised' && !state.decisions.some(item => item.kind === 'accept' && item.subject === hash))
    return step('accept', 'Supervised local integration needs the human\'s acceptance of this exact candidate.',
      { operation: 'human.decide', ...render(entry, { operation: 'human.decide', cwd, input: { kind: 'accept', subject: hash },
        cli: `gatereeve decide accept --subject ${hash}` }) }, { actor: 'human' });
  return step('integrate', 'Record the exact accepted local checkpoint.',
    { operation: 'slice.integrate', ...render(entry, { operation: 'slice.integrate', input: { candidate: hash }, cwd, cli: `gatereeve slice integrate --candidate ${hash}` }) });
}

function managedNext(state, entry, cwd, warren, executable, workspace) {
  const hash = state.candidate.hash;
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
    { operation: 'warren.handoff', ...render(entry, { operation: 'warren.handoff', cwd, cli: `gatereeve warren handoff --cwd ${quote(workspace)}` }) });
}

// delivery for the snapshot; null with no current run.
export async function deliveryStatus(core, data, { events = [], entry, cwd, issue = null } = {}) {
  if (!data) return null;
  const sliceDelivery = data.sliceDelivery === 'local' ? 'local' : 'hosted';
  const warren = recordedWarren(data, events);
  if (warren && !warren.workflowId) warren.workflowId = workflowIdFor(issue);
  const executable = Boolean(core.runtime.warrenCheckpoint && core.runtime.warrenReview);
  const basis = { sliceDelivery, managed: Boolean(warren), managedBy: warren?.managedBy ?? null, executable,
    ...(warren ? { workflowId: warren.workflowId } : {}) };
  const procedures = {};
  for (const scope of ['SLICE', 'FEATURE']) {
    const { mode } = selectMode({ scope, sliceDelivery, managed: basis.managed });
    procedures[scope] = mode === 'unsupported' ? null : PROCEDURES[mode];
  }
  const requirements = await resource(REQUIREMENTS);
  let candidate = null;
  if (data.candidate) try { candidate = await core.store.json(data.candidate); } catch { candidate = null; }
  const selected = selectMode({ scope: candidate?.scope ?? null, sliceDelivery, managed: basis.managed, repositories: candidate?.repositories?.length ?? 1 });
  const procedure = selected.mode && selected.mode !== 'unsupported' ? await resource(PROCEDURES[selected.mode])
    : selected.mode === 'unsupported' && basis.managed ? await resource(PROCEDURES['warren-managed']) : null;
  const result = { mode: selected.mode, scope: candidate?.scope ?? null, basis, procedure, requirements, procedures, reason: selected.reason };
  if (!data.candidate) return { ...result, next: step('prepare', 'Prepare a pinned candidate from clean source.',
    { operation: 'candidate.prepare', ...render(entry, { operation: 'candidate.prepare', cwd, cli: 'gatereeve candidate --help' }) }) };
  if (!candidate) return { ...result, next: step('requirements', 'The pinned candidate record is unavailable; inspect status.', null) };
  if (selected.mode === 'unsupported') return { ...result, next: step('unsupported', selected.reason) };
  const acceptance = (data.milestones ?? []).find(item => item.name === 'acceptance') ?? { allowed: false, missing: [] };
  const missing = (acceptance.missing ?? []).filter(item => !HOSTED_CI.some(pattern => pattern.test(item)));
  const ci = selected.mode === 'hosted' ? await ciVerification(core, acceptance) : { covered: new Set(), failed: false };
  if (ci.failed) return { ...result, next: step('ci-failed', 'Hosted CI failed on this candidate: fix locally as a new candidate, run one paired delta round on the fix, then push and rerun CI. For a failure attributed to a flaky job, record a rerun of hosted CI as a new ci Verification on the same head.',
    { operation: 'candidate.prepare', ...render(entry, { operation: 'candidate.prepare', cwd, cli: 'gatereeve candidate --help' }) }) };
  // A recorded local checkpoint or handoff is past the requirements.
  const pastRequirements = selected.mode === 'local-slice' && (data.localSlices ?? []).some(item => item.candidate?.hash === data.candidate.hash)
    || selected.mode === 'warren-managed' && data.warrenHandoff?.candidate?.hash === data.candidate.hash;
  if (missing.length && !pastRequirements && !(selected.mode === 'warren-managed' && !executable))
    return { ...result, next: requirementStep(entry, cwd, missing) };
  const next = selected.mode === 'local-slice' ? localSliceNext(data, entry, cwd)
    : selected.mode === 'warren-managed' ? managedNext(data, entry, cwd, warren, executable, cwd)
      : await hostedNext(core, data, candidate, entry, cwd, { ...acceptance, allowed: acceptance.allowed }, data.followUps, ci);
  return { ...result, next };
}
