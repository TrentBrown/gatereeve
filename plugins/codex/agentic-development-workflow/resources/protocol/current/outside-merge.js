// Outside merges (issue #199). A PR merged on GitHub directly, not through
// merge.prepare/merge.execute, is recorded by integration.reconcile as an
// observed, ungoverned fact. The record never counts as acceptance, merge
// authorization or integration proof. Afterwards the run moves on (a slice)
// or closes (the final delivery), visibly marked as not governed.
import { requireThat, text } from './contracts.js';
import { configuredGit, deliveryBranches } from './authorization.js';
import { gh } from './actions.js';

export const OUTSIDE_MERGE = 'OUTSIDE_MERGE_RECORDED';
const GITHUB = /^(?:git@github\.com:|https:\/\/github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/u;
const SHA = /^[0-9a-f]{40}$/u;
const PR_FIELDS = 'number,state,mergedAt,mergeCommit,headRefName,headRefOid,headRepository,headRepositoryOwner,isCrossRepository,baseRefName,url';

// Merges of the current delivery: outside records of the current candidate
// (or, with none pinned, those made with none).
const candidateHash = state => state.candidate?.hash ?? null;
export const outsideMerges = state => (state.outsideMerges ?? []).filter(item => (item.candidate?.hash ?? null) === candidateHash(state));
export const outsideMerged = (state, alias) => outsideMerges(state).some(item => item.repository === alias);
// Hosted progression and closure share one rule (review F3): a repository's
// delivery is done when it was merged outside, or GateReeve's protected merge
// integrated it (hostedChecks). Once a delivery has an outside merge, another
// INTEGRATED without hostedChecks is an observation to reconcile, not a merge
// GateReeve governed; without one, any INTEGRATED of the candidate counts as before.
const currentIntegration = (state, alias) => state.candidate && state.integrations?.[alias]?.candidate?.hash === state.candidate.hash ? state.integrations[alias] : null;
export function countedMerge(state, alias) {
  if (outsideMerged(state, alias)) return true;
  const integration = currentIntegration(state, alias);
  return Boolean(integration) && (Boolean(integration.hostedChecks) || !outsideMerges(state).length);
}
// Every repository of the delivery is merged (the slice's review scope may close).
export const deliveryMerged = state => { const delivery = outsideMerges(state).at(-1)?.delivery; return Boolean(delivery) && delivery.repositories.every(repo => countedMerge(state, repo.alias)); };
export const observedOnly = (state, alias) => !countedMerge(state, alias) && Boolean(currentIntegration(state, alias));

// Reducer side (called by core.js for OUTSIDE_MERGE_RECORDED and after each
// INTEGRATED). The run closes when the delivery is final (no candidate, or a
// FEATURE), every repository of the delivery has a current-delivery merge into
// its own release branch (outside, or governed: INTEGRATED with hostedChecks),
// and at least one of them is outside.
export function recordOutsideMerge(state, value, event) {
  state.outsideMerges = [...(state.outsideMerges ?? []), { ...value, event: event.hash, at: event.recordedAt }];
  state.externalBlocker = null;
  // The superseded observation stays in the journal; status shows it ungoverned.
  const integration = state.integrations?.[value.repository];
  if (value.supersedes && integration) state.integrations[value.repository] = { ...integration, governed: false, supersededBy: event.hash };
}
export function closeOnOutsideMerge(state, event) {
  // The latest merge commit of each repository, governed or outside: the next slice's base (review F1).
  const merged = event.payload ?? {};
  if (merged.repository) state.lastMerges = { ...(state.lastMerges ?? {}), [merged.repository]: merged.integrationSha ?? merged.mergeCommit };
  // A closed run stays closed (review round 2 F1), whatever is observed later.
  if (state.closure) { state.phase = 'COMPLETE'; return; }
  if (state.phase === 'COMPLETE') return;
  const merges = outsideMerges(state);
  const delivery = merges.at(-1)?.delivery;
  if (!delivery || delivery.scope === 'SLICE') return;
  const governed = ({ alias, releaseBranch }) => {
    const integration = state.integrations?.[alias];
    return candidateHash(state) !== null && integration?.candidate?.hash === candidateHash(state) && Boolean(integration.hostedChecks) && integration.branch === releaseBranch;
  };
  if (!delivery.repositories.every(repo => merges.some(item => item.repository === repo.alias && item.baseBranch === repo.releaseBranch) || governed(repo))) return;
  state.phase = 'COMPLETE';
  state.closure = { kind: 'outside-merge', governed: false, event: event.hash, at: event.recordedAt,
    merges: merges.map(item => ({ repository: item.repository, number: item.number, url: item.url, event: item.event })) };
  state.sourceCleanup = { status: 'pending', errors: [{ reason: 'Closed by an outside merge; owned source reference release has not been reconciled.' }] };
}
export const closureText = closure => `Closed by an outside, ungoverned merge (${closure.merges.map(item => `${item.repository} PR #${item.number}`).join(', ')}); no governed completion is recorded.`;

async function attempt(label, work) {
  try { return await work(); }
  catch (error) { requireThat(false, `${label}: ${String(error?.stderr || error?.message || error).trim().split('\n')[0]}`); }
}
async function isAncestor(git, path, ancestor, descendant) {
  try { await git(path, ['merge-base', '--is-ancestor', ancestor, descendant]); return true; }
  catch (error) { if (error?.code === 1) return false; throw error; }
}

// The run, repository and candidate the record applies to.
async function deliveryScope(core, input) {
  requireThat(input && Object.keys(input).every(key => ['repository', 'number', 'reason'].includes(key)), 'integration.reconcile accepts only repository, number and reason');
  requireThat(Number.isSafeInteger(input.number) && input.number > 0, 'integration.reconcile needs the merged PR number');
  text(input.reason, 'Outside merge reason');
  requireThat(input.reason.length <= 4096, 'The outside merge reason is too long');
  const { state, events } = await core.state();
  requireThat(state.phase !== 'COMPLETE', 'The run is complete; an outside merge can no longer be reconciled');
  requireThat(!state.paused, 'The run is paused; continue it before reconciling an outside merge');
  const alias = input.repository, repository = core.context.repositories.find(item => item.alias === alias);
  requireThat(repository, `Repository ${alias} is not configured for this run`);
  const candidate = state.candidate ? await core.store.json(state.candidate) : null;
  const pin = candidate?.repositories.find(item => item.alias === alias) ?? null;
  requireThat(!candidate || pin, `Repository ${alias} is not one of the current candidate's repositories`);
  requireThat(!(candidate?.scope === 'SLICE' && state.sliceDelivery === 'local'), 'Local SLICE delivery uses slice.integrate, not an outside merge record');
  return { state, events, alias, repository, candidate, pin, supersedes: supersededIntegration(state, events, alias, input.number) };
}
// Governed means GateReeve's protected merge merged it: only it writes
// hostedChecks. Any other INTEGRATED of the current candidate is superseded.
function supersededIntegration(state, events, alias, number) {
  const integration = state.candidate && state.integrations?.[alias]?.candidate?.hash === state.candidate.hash ? state.integrations[alias] : null;
  requireThat(!integration?.hostedChecks, `GateReeve's protected merge already integrated ${alias} for the current candidate`);
  requireThat(!(state.outsideMerges ?? []).some(item => item.repository === alias && item.number === number), `PR #${number} of ${alias} is already reconciled`);
  if (!integration) return null;
  return events.findLast(event => event.type === 'INTEGRATED' && event.payload.repository === alias && event.payload.candidate?.hash === state.candidate.hash)?.hash ?? null;
}
// The PR as GitHub reports it, checked against the repository's own identity.
async function observedPr(core, scope, number) {
  const { repository, alias } = scope, git = configuredGit(core), remote = repository.remote ?? 'origin';
  const ownerRepo = GITHUB.exec((await attempt('Could not read the GitHub remote', () => git(repository.path, ['config', '--get', `remote.${remote}.url`]))).trim())?.[1];
  requireThat(ownerRepo, `Repository ${alias} has no GitHub remote`);
  const branch = (await attempt('Could not read the current branch', () => git(repository.path, ['symbolic-ref', '--short', 'HEAD']))).trim();
  const pr = JSON.parse(await attempt(`GitHub could not report PR #${number}`, () => (core.runtime.gh ?? gh)(repository.path, ['pr', 'view', String(number), '--repo', ownerRepo, '--json', PR_FIELDS])));
  requireThat(pr?.number === number, `GitHub reported another PR than #${number}`);
  requireThat(pr.state === 'MERGED', `PR #${number} is ${pr.state}, not merged`);
  requireThat(SHA.test(pr.mergeCommit?.oid ?? ''), `PR #${number} has no merge commit`);
  const head = pr.headRepositoryOwner?.login && pr.headRepository?.name ? `${pr.headRepositoryOwner.login}/${pr.headRepository.name}` : ownerRepo;
  requireThat(pr.isCrossRepository !== true && head.toLowerCase() === ownerRepo.toLowerCase(), `PR #${number} comes from another repository (${head}), not ${ownerRepo}`);
  requireThat(pr.headRefName === branch, `PR #${number} is from branch ${pr.headRefName}, not ${alias}'s current branch ${branch}; check out the delivery branch first`);
  return pr;
}
// The PR's base is a configured branch, and the candidate's delivery target.
function requireTarget(scope, pr) {
  const { integration, release } = deliveryBranches(scope.repository);
  requireThat([integration, release].includes(pr.baseRefName), `PR #${pr.number} merged into ${pr.baseRefName}, which is not ${scope.alias}'s configured integration (${integration}) or release (${release}) branch`);
  const target = scope.candidate ? (scope.candidate.scope === 'FEATURE' ? release : integration) : null;
  requireThat(!target || pr.baseRefName === target, `PR #${pr.number} merged into ${pr.baseRefName}, but this ${scope.candidate?.scope} candidate delivers to ${target}`);
}
// Current delivery: merged after the run started and after this repository's
// last other delivery record.
function requireCurrentDelivery(scope, pr) {
  const { events, alias, supersedes } = scope;
  const cutoff = events.findLast(event => event.type === 'STARTED' || event.hash !== supersedes && ['INTEGRATED', OUTSIDE_MERGE].includes(event.type) && event.payload.repository === alias
    || event.type === 'LOCAL_SLICE_INTEGRATED' && (event.payload.repositories ?? []).some(item => (item?.alias ?? item) === alias));
  requireThat(Number.isFinite(Date.parse(pr.mergedAt)), `PR #${pr.number} has no merge time`);
  requireThat(Date.parse(pr.mergedAt) >= Date.parse(cutoff.recordedAt), `PR #${pr.number} merged at ${pr.mergedAt}, before this delivery (${cutoff.type === 'STARTED' ? 'run start' : `last ${alias} delivery record`} at ${cutoff.recordedAt})`);
}
// The merge commit is on the fetched base; returns the candidate relation.
async function verifyOnHost(core, scope, pr) {
  const { repository, pin } = scope, git = configuredGit(core), remote = repository.remote ?? 'origin', path = repository.path;
  await attempt(`Could not fetch ${pr.baseRefName}`, () => git(path, ['fetch', remote, `refs/heads/${pr.baseRefName}:refs/remotes/${remote}/${pr.baseRefName}`]));
  await attempt(`Could not fetch PR #${pr.number}'s head`, () => git(path, ['fetch', remote, `refs/pull/${pr.number}/head`]));
  requireThat(await attempt('Could not compare history', () => isAncestor(git, path, pr.mergeCommit.oid, `refs/remotes/${remote}/${pr.baseRefName}`)),
    `PR #${pr.number}'s merge commit ${pr.mergeCommit.oid} is not on ${remote}/${pr.baseRefName}`);
  if (!pin) return null;
  if (pin.head === pr.headRefOid) return 'equal';
  return await attempt('Could not compare history', () => isAncestor(git, path, pin.head, pr.headRefOid)) ? 'contains' : 'unrelated';
}
const deliveryOf = (core, candidate) => ({ scope: candidate?.scope ?? null,
  repositories: (candidate ? candidate.repositories.map(item => item.alias) : core.context.repositories.map(item => item.alias))
    .map(alias => ({ alias, releaseBranch: deliveryBranches(core.context.repositories.find(item => item.alias === alias)).release })) });

export async function reconcileOutsideMerge(core, input, operation) {
  const scope = await deliveryScope(core, input);
  const pr = await observedPr(core, scope, input.number);
  requireTarget(scope, pr);
  requireCurrentDelivery(scope, pr);
  const candidateHead = await verifyOnHost(core, scope, pr);
  const recorded = await core.append(scope.state, OUTSIDE_MERGE, { repository: scope.alias, number: input.number, url: pr.url, headBranch: pr.headRefName, headSha: pr.headRefOid,
    baseBranch: pr.baseRefName, mergeCommit: pr.mergeCommit.oid, mergedAt: pr.mergedAt, candidate: scope.state.candidate ?? null, candidateHead, supersedes: scope.supersedes,
    delivery: deliveryOf(core, scope.candidate), governed: false, reason: input.reason, observedAt: new Date().toISOString() }, operation);
  if (recorded.state?.closure) await core.cleanupSource();
  return recorded;
}
