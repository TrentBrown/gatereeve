// Hosted delivery steps (issue #220): per-repository progress from recorded
// events and local Git refs only. A later recorded step supersedes earlier ones.
import { deliveryBranches, configuredGit, delegationValidity } from './authorization.js';
import { currentAuthorityDecisions, decisionHas } from './contracts.js';
import { quote, render, step, humanFollowUps } from './delivery-render.js';
import { prepareRun } from './delivery-prepare.js';
import { countedMerge, observedOnly } from './outside-merge.js';

const GITHUB = /^(?:git@github\.com:|https:\/\/github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/u;

async function localGit(core, repository, args) {
  try { return (await configuredGit(core)(repository.path, args)).trim(); } catch { return null; }
}
// What is recorded for one repository and candidate. Integration implies
// authorized and published; authorization implies published (its prepared
// action names the PR); publication or goal-ready implies pushed.
function recordsFor(ctx, alias) {
  const { state } = ctx, hash = state.candidate.hash;
  const publication = (state.publications ?? []).findLast(item => item.repository === alias && item.candidate === hash);
  return {
    publication,
    // A publication recorded and later made stale must be repeated; only a run
    // with none recorded (published before the upgrade) relies on authorization.
    everPublished: (state.publicationHistory ?? []).some(item => item.repository === alias && item.candidate === hash),
    // Only authority the core still qualifies (no revoked or expired grant), for the published PR.
    authorization: ctx.authorizations.findLast(item => item.action?.repository === alias && (!publication || item.action.number === publication.number)),
    // Merged outside (#199) or governed; the same rule as closure (countedMerge).
    integrated: countedMerge(state, alias), observedOnly: observedOnly(state, alias),
    goalReady: state.goalReady?.candidate === hash && state.goalReady.repository === alias ? state.goalReady : undefined,
  };
}
function recordedProgress(ctx, alias) {
  const { publication, everPublished, authorization, integrated, observedOnly: observed, goalReady } = recordsFor(ctx, alias);
  const authorized = Boolean(authorization) || integrated;
  return { integrated, observedOnly: observed, authorized, published: Boolean(publication || goalReady) || integrated || authorized && !everPublished,
    number: [publication?.number, authorization?.action?.number, goalReady?.number].find(Number.isSafeInteger) ?? null,
    method: authorization?.action?.method ?? 'merge' };
}
async function hostedRepository(ctx, repo) {
  const { core, candidate, ci } = ctx;
  const configured = core.context.repositories.find(item => item.alias === repo.alias) ?? {};
  const remote = configured.remote ?? 'origin';
  const branch = await localGit(core, configured, ['symbolic-ref', '--short', 'HEAD']);
  const tracking = branch ? await localGit(core, configured, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]) : null;
  const ownerRepo = GITHUB.exec(await localGit(core, configured, ['config', '--get', `remote.${remote}.url`]) ?? '')?.[1] ?? null;
  const { integration, release } = deliveryBranches(configured);
  const progress = recordedProgress(ctx, repo.alias);
  // The tracking ref is the last resort: a merge may delete and a fetch prune it.
  const pushed = progress.published || ci.covered.has(repo.alias) || (Boolean(branch) && tracking === repo.head);
  return { alias: repo.alias, path: configured.path, remote, branch, head: repo.head, ownerRepo,
    target: candidate.scope === 'FEATURE' ? release : integration, pushed, ...progress };
}

function ensurePullRequest(repo) {
  const r = quote(repo.ownerRepo), b = quote(repo.branch), t = quote(repo.target);
  return `test "$(gh pr list --repo ${r} --head ${b} --base ${t} --state open --json number --jq length)" != 0 || gh pr create --repo ${r} --base ${t} --head ${b} --fill`;
}
// The named push command records the remote-tracking ref the next transition
// reads, whatever the clone's fetch refspec maps.
function pushCommand(repo) {
  const path = quote(repo.path), remote = quote(repo.remote);
  return `git -C ${path} push ${remote} ${quote(`${repo.head}:refs/heads/${repo.branch}`)} && git -C ${path} update-ref ${quote(`refs/remotes/${repo.remote}/${repo.branch}`)} ${repo.head}`;
}
// A repository's own step: the earliest it has not finished.
function ownStep(ctx, repo) {
  if (repo.integrated) return 'done';
  if (!repo.pushed) return 'push';
  if (!ctx.acceptance.allowed) return 'ci';
  if (!repo.published) return 'publish';
  if (ctx.goal) return 'ready';
  if (!repo.authorized) return 'authorize';
  return repo.integrated ? 'done' : 'merge';
}
// Every candidate repository is listed with its own step; the rows acting at
// the overall step carry their exact commands, input and adapter request.
function perRepository(ctx, name, label, rows, extra = {}) {
  const commands = rows.flatMap(row => row.commands);
  const repositories = ctx.repos.map(repo => {
    const row = rows.find(item => item.alias === repo.alias) ?? ownRow(ctx, repo);
    if (!row) return { alias: repo.alias, step: ownStep(ctx, repo), commands: [] };
    return { alias: row.alias, step: row.step, commands: row.commands, ...(row.input ? { input: row.input } : {}), ...(row.request ? { request: row.request } : {}), ...(row.humanInput ? { humanInput: row.humanInput } : {}) };
  });
  return step(name, label, { operation: rows[0].operation, entryPoint: rows[0].entryPoint, command: commands[0] ?? null,
    ...(rows.length === 1 && rows[0].input ? { input: rows[0].input } : {}), ...(rows.length === 1 && rows[0].request ? { request: rows[0].request } : {}), ...(rows.length === 1 && rows[0].humanInput ? { humanInput: rows[0].humanInput } : {}) },
  { commands, repositories, ...extra });
}
const shellRow = (repo, name, command) => ({ alias: repo.alias, step: name, entryPoint: 'shell', operation: null, commands: [command] });
function cliRow(ctx, repo, { name, operation, cli, input, human, prefix = [] }) {
  const run = render(ctx.entry, { operation, cli, input, cwd: ctx.cwd, human });
  return { alias: repo.alias, step: name, entryPoint: run.entryPoint, operation, commands: [...prefix, run.command], input, ...(run.request ? { request: run.request } : {}), ...(human ? { humanInput: human } : {}) };
}

// The commands a repository not acting at the overall step needs for its own step.
function ownRow(ctx, repo) {
  const own = ownStep(ctx, repo);
  if (own === 'push') return shellRow(repo, 'push', pushCommand(repo));
  if (own === 'ci' && repo.ownerRepo) return shellRow(repo, 'ci', ensurePullRequest(repo));
  if (own === 'publish' && repo.ownerRepo) return publishRow(ctx, repo, [ensurePullRequest(repo)]);
  if (own === 'authorize') return prepareMergeRow(ctx, repo);
  if (own === 'merge') return executeMergeRow(ctx, repo);
  return null;
}
const prepareMergeRow = (ctx, repo) => cliRow(ctx, repo, { name: 'authorize', operation: 'merge.prepare',
  cli: `gatereeve merge prepare --number ${repo.number} --source-repository ${repo.alias}`, input: { repository: repo.alias, number: repo.number } });
// The selector must name the authorized action exactly, including its method.
const executeMergeRow = (ctx, repo) => cliRow(ctx, repo, { name: 'merge', operation: 'merge.execute',
  cli: `gatereeve merge execute --number ${repo.number} --source-repository ${repo.alias} --method ${repo.method}`,
  input: { repository: repo.alias, number: repo.number, method: repo.method } });

function ciStep(ctx, repos) {
  const verification = render(ctx.entry, { operation: 'gate.execute', input: { gates: ['verification'] }, cwd: ctx.cwd,
    cli: 'gatereeve evaluate verification --configuration <ci configuration naming each repository\'s hosted CI run>' });
  const result = perRepository(ctx, 'ci', 'Ensure an open PR (draft or ready) for each repository, then record the hosted CI run of every repository as one ci Verification on the exact heads.',
    repos.map(repo => shellRow(repo, 'ci', ensurePullRequest(repo))), { verification });
  result.commands.push(verification.command);
  return result;
}
// An open high has no default: the goal run parks behind its PR for the human.
const goalPark = ctx => step('park', `Open high follow-up(s) ${ctx.followUps.openHigh.join(', ')} have no default: list them on the PR, record goal.park, then ask the human.`,
  render(ctx.entry, { operation: 'goal.park', cwd: ctx.cwd, cli: 'gatereeve run park <file holding pr, blockers, evidence and question>' }));
function goalFollowUps(ctx) {
  return step('follow-ups', 'Apply the policy defaults to every undecided follow-up before publishing the final summary.',
    render(ctx.entry, { operation: 'followup.decide', cwd: ctx.cwd,
      input: { select: { status: 'undecided' }, defaults: true, reason: 'Goal run policy defaults', authority: { kind: 'policy-default' } },
      cli: 'gatereeve follow-ups decide <file holding delivery.next.input>' }));
}
const publishRow = (ctx, repo, prefix) => cliRow(ctx, repo, { name: 'publish', operation: 'review.publish',
  cli: `gatereeve publish-review --source-repository ${repo.alias}`, input: { repository: repo.alias }, prefix });

// Before acceptance qualifies: push every repository, then candidate-wide ci.
function beforeAcceptance(ctx, repos) {
  const reconcile = reconcileStep(ctx, repos); if (reconcile) return reconcile;
  // Integrated everywhere: the live acceptance check no longer describes delivery.
  if (repos.every(repo => repo.integrated)) return null;
  // A repository already merged (governed, or outside GateReeve: #199) is done; the rest act.
  const pending = repos.filter(repo => !repo.integrated);
  const unpushed = pending.filter(repo => !repo.pushed);
  if (unpushed.some(repo => !repo.branch)) return step('push', 'A candidate repository is not on a named delivery branch; check out its delivery branch first.');
  if (unpushed.length) return perRepository(ctx, 'push', 'Push the exact candidate head once, after the paired review qualifies.',
    unpushed.map(repo => shellRow(repo, 'push', pushCommand(repo))));
  if (pending.some(repo => !repo.ownerRepo)) return step('ci', 'A candidate repository has no GitHub remote; hosted delivery needs one.');
  return ctx.acceptance.allowed ? null : ciStep(ctx, pending);
}
// The goal endpoint is the core's own terminal state, not a step inference.
function goalSteps(ctx, repos) {
  if (ctx.state.goal?.terminal === 'ready-pr')
    return step('ready', 'Goal endpoint: a ready, unmerged final PR carries the published summary. Stop; the release merge needs the human\'s per-PR instruction.');
  return perRepository(ctx, 'publish', `Republish on the open PR (marked ready): ${ctx.state.goal?.reason ?? 'the goal-ready record does not cover the current state'}.`, [publishRow(ctx, repos.find(repo => !repo.integrated) ?? repos[0], [])]);
}
function mergeSteps(ctx, repos) {
  const unauthorized = repos.filter(repo => !repo.authorized);
  if (unauthorized.length) return perRepository(ctx, 'authorize', 'Prepare the merge action; the human (or an applicable standing grant or delegation) then records acceptance and authorize-merge.',
    unauthorized.map(repo => prepareMergeRow(ctx, repo)), { actor: 'human' });
  const unmerged = repos.filter(repo => !repo.integrated);
  if (unmerged.length) return perRepository(ctx, 'merge', 'Run the authorized protected merge.', unmerged.map(repo => executeMergeRow(ctx, repo)));
  return null;
}
async function afterIntegration(ctx) {
  if (ctx.candidate.scope === 'SLICE') return step('next-slice', 'The slice is integrated; prepare the next candidate.', await prepareRun(ctx));
  if (ctx.followUps?.undecided?.length) return step('follow-ups', 'Completion needs the human\'s decision on every follow-up (the policy defaults, or per-item decisions).',
    humanFollowUps(ctx), { actor: 'human' });
  return step('complete', 'Record completion of the integrated feature.',
    render(ctx.entry, { operation: 'milestone.pass', input: { name: 'completion' }, cwd: ctx.cwd, cli: 'gatereeve milestone pass completion' }));
}

// The overall step is the earliest one a repository has not finished.
// Merge authority the records still qualify, without any remote observation:
// current decisions, a delegation still in force, a standing grant neither
// revoked nor expired. merge.execute re-observes targets and protection live.
function grantInForce(state, item) {
  const grant = state.decisions.find(entry => entry.event === item.standingGrant);
  return Boolean(grant) && !state.paused && !state.decisions.some(entry => entry.kind === 'revoke-standing' && entry.subject === grant.event)
    && ((grant.scope?.expiresAt ?? null) === null || Date.parse(grant.scope.expiresAt) > Date.now());
}
function recordedAuthorizations(ctx) {
  const { state, candidate } = ctx;
  return currentAuthorityDecisions(state).filter(item => decisionHas(item, 'authorize-merge') && item.subject === state.candidate.hash
    && (!item.delegation || delegationValidity(state, item, candidate).allowed) && (!item.standingGrant || grantInForce(state, item)));
}

// Next to an outside merge, an observed-only repository is reconciled too (#199).
function reconcileStep(ctx, repos) {
  const rows = repos.filter(repo => repo.observedOnly).map(repo => cliRow(ctx, repo, { name: 'reconcile', operation: 'integration.reconcile', human: [...(repo.number ? [] : ['number']), 'reason'],
    input: { repository: repo.alias, number: repo.number ?? '<merged PR number>', reason: '<why it was merged outside GateReeve>' }, cli: `gatereeve reconcile-merge --number ${repo.number ?? "'<merged PR number>'"} --source-repository ${repo.alias} --reason '<why it was merged outside GateReeve>'` }));
  return rows.length ? perRepository(ctx, 'reconcile', 'This delivery has an outside merge; record each repository that was merged outside GateReeve (it was observed, not merged by the protected merge) with reconcile-merge.', rows) : null;
}
export async function hostedNext(ctx) {
  ctx.authorizations = recordedAuthorizations(ctx);
  const repos = await Promise.all(ctx.candidate.repositories.map(repo => hostedRepository(ctx, repo)));
  Object.assign(ctx, { repos, goal: ctx.state.dials.autonomy.value === 'goal' && ctx.candidate.scope === 'FEATURE' });
  const early = beforeAcceptance(ctx, repos);
  if (early) return early;
  const unpublished = repos.filter(repo => !repo.published);
  // A goal run decides follow-ups first, so the published summary carries them.
  if (ctx.goal && ctx.followUps?.openHigh?.length) return goalPark(ctx);
  if (ctx.goal && ctx.followUps?.undecided?.length && unpublished.length) return goalFollowUps(ctx);
  if (unpublished.length) return perRepository(ctx, 'publish', 'Publish the current independent review summary on each repository\'s open PR.',
    unpublished.map(repo => publishRow(ctx, repo, [ensurePullRequest(repo)])));
  return (ctx.goal ? goalSteps(ctx, repos) : mergeSteps(ctx, repos)) ?? afterIntegration(ctx);
}
