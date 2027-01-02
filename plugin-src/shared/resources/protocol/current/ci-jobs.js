import { identity, requireThat, text } from './contracts.js';
import { configuredGit, deliveryTarget } from './authorization.js';
import { gh, remoteName } from './actions.js';
import { branchPullRequest } from './publication.js';

// Stable selectors are workflow-scoped. The marker must be the first
// token of the native job name. Keep the complete display name in evidence.
const selector = /^(\.github\/workflows\/[\w.-]+\.ya?ml)#([a-zA-Z0-9_-]+)$/u;
export const stableJob = name => selector.test(name);
export function matchesJob(workflow, job, name) {
  const match = selector.exec(name);
  if (!match) return job.name === name;
  const marker = '[gr:' + match[2] + ']';
  return match[1] === workflow && (job.name === marker || job.name.startsWith(marker + ' '));
}

export function passingJob(run, name) {
  const rows = run.jobs.filter(job => matchesJob(run.workflow, job, name));
  return rows.length === 1 && rows[0].status === 'completed' && rows[0].conclusion === 'success';
}

export function classificationPlan(scope, candidate) {
  const rows = scope.ciClassifications;
  if (rows === undefined) return {};
  requireThat(Array.isArray(rows) && rows.length && rows.length <= 100, 'Declare up to 100 CI classifications');
  const seen = new Set();
  for (const row of rows) {
    requireThat(row && Object.keys(row).every(key => ['alias', 'job', 'classification', 'reason'].includes(key))
      && candidate.repositories.some(repo => repo.alias === row.alias)
      && ['advisory', 'out-of-scope'].includes(row.classification) && stableJob(row.job), 'Classify a stable CI job in a selected repository');
    text(row.reason, 'CI classification rationale');
    const required = Array.isArray(scope.ciRequiredChecks) ? scope.ciRequiredChecks : scope.ciRequiredChecks?.[row.alias];
    const key = identity([row.alias, row.job]);
    requireThat(required?.length && !required.includes(row.job) && !seen.has(key), 'Conflicting or missing required CI plan');
    seen.add(key);
  }
  return { ciClassifications: rows };
}

export async function configuredRepository(core, alias) {
  const repo = core.context.repositories.find(item => item.alias === alias);
  const url = await configuredGit(core)(repo.path, ['config', '--get', 'remote.' + (repo.remote ?? 'origin') + '.url']);
  return remoteName(url).toLowerCase();
}

const query = `query($owner:String!, $repo:String!, $number:Int!, $check:ID!) {
  repository(owner:$owner,name:$repo) {
    pullRequest(number:$number) { state headRefOid headRefName baseRefName isCrossRepository }
  }
  node(id:$check) { ... on CheckRun { id name status conclusion isRequired(pullRequestNumber:$number) } }
}`;

function checkIdentity(check, id, run, job) {
  requireThat(check.node_id && String(check.id) === id && check.head_sha === run.head && check.name === job.name
    && check.status === 'completed' && check.conclusion === job.conclusion, 'CI check identity changed');
}

export const succeededOrSkipped = job => job.status === 'completed' && ['success', 'skipped'].includes(job.conclusion);
const classificationConflict = (entries, claimed, unique) =>
  entries.length && (claimed || entries.length !== 1 || !unique(entries[0].job));
const completedFailure = (run, job) => run.bound && job.status === 'completed' && job.conclusion === 'failure';

// Ask the host for the exact check's status on the actual delivery PR.
// No inference from absence in an agent-supplied list of required checks.
export async function observeOptional(core, candidate, run, job) {
  const repo = core.context.repositories.find(item => item.alias === run.alias);
  const ownerRepo = await configuredRepository(core, run.alias);
  const [owner, name] = ownerRepo.split('/');
  const execute = core.runtime.gh ?? gh;
  const number = await branchPullRequest(core, run.alias);
  const id = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/check-runs\/(\d+)$/iu.exec(job.checkUrl);
  requireThat(id && id[1].toLowerCase() === ownerRepo && ownerRepo === run.repository.toLowerCase(), 'CI repository mismatch');
  const check = JSON.parse(await execute(repo.path, ['api', 'repos/' + ownerRepo + '/check-runs/' + id[2]]));
  checkIdentity(check, id[2], run, job);
  const reply = JSON.parse(await execute(repo.path, ['api', 'graphql', '-f', 'query=' + query, '-f', 'owner=' + owner,
    '-f', 'repo=' + name, '-F', 'number=' + number, '-f', 'check=' + check.node_id]));
  const pr = reply.data.repository.pullRequest, status = reply.data.node;
  const branch = (await configuredGit(core)(repo.path, ['branch', '--show-current'])).trim();
  requireThat(!reply.errors && pr.state === 'OPEN' && pr.isCrossRepository === false && pr.headRefOid === run.head
    && pr.headRefName === branch, 'CI target changed');
  deliveryTarget(repo, candidate.scope, branch, pr.baseRefName);
  requireThat(status.id === check.node_id && status.name === job.name && status.isRequired === false
    && status.status === 'COMPLETED' && status.conclusion === job.conclusion.toUpperCase(), 'Required or uncertain CI check');
  return { number, base: pr.baseRefName, check: check.node_id, required: false, observedAt: new Date().toISOString() };
}

// A job can be excluded only when both perspectives consumed the same
// classified local proof. A late declaration on a CI run grants nothing.
export async function classifyFailures(core, candidate, runs, plans, planned) {
  const failed = [], exceptions = [];
  const distinctPlans = [...new Map(plans.map(plan => [identity(plan), plan])).values()];
  const rows = runs.flatMap(run => run.jobs.map(job => ({ run, job })));
  for (const { run, job } of rows) {
    const match = name => matchesJob(run.workflow, job, name);
    const entries = distinctPlans.filter(item => item.alias === run.alias && match(item.job));
    const claimed = run.requiredChecks.some(match) || [...planned.get(run.alias)].some(match);
    const unique = name => rows.filter(row => row.run.alias === run.alias && matchesJob(row.run.workflow, row.job, name)).length === 1;
    if (!run.requiredChecks.length && !entries.some(entry => entry.reviewedAt))
      failed.push(run.alias + ': supplemental CI job missing reviewed classification for ' + job.name);
    if (classificationConflict(entries, claimed, unique))
      failed.push(run.alias + ': conflicting CI classification for ' + job.name);
    if (succeededOrSkipped(job)) continue;
    if (entries.length === 1 && !claimed && unique(entries[0].job) && completedFailure(run, job)) {
      try {
        requireThat(Date.parse(run.startedAt) > Date.parse(entries[0].reviewedAt),
          'Optional CI attempt did not start after both assessments');
        const policy = await observeOptional(core, candidate, run, job);
        exceptions.push({ ...entries[0], run: run.run, attempt: run.attempt, id: job.id, name: job.name, conclusion: job.conclusion, policy });
        continue;
      } catch { /* Unknown protection means strict qualification. */ }
    }
    failed.push(run.alias + ': ' + job.name + ' (' + job.status + '/' + (job.conclusion ?? 'none') + ')');
  }
  return { failed, exceptions };
}

// Only the same local evidence, independently passed by both providers,
// can propose exceptions. Never union a peer's additional or conflicting
// plan into that authority, or promote a joint CI review on a later read.
async function sharedLocalEvidence(core, reviewers) {
  if (reviewers.length !== 2 || !reviewers.every(member => member.ref && !member.qualification
    && member.result?.outcome === 'PASS' && member.consumed?.length)) return false;
  const fingerprint = member => identity(member.consumed.map(item => item.hash).sort());
  if (fingerprint(reviewers[0]) !== fingerprint(reviewers[1])) return false;
  for (const ref of reviewers[0].consumed) {
    const report = await core.store.json(ref);
    if (report.gate === 'verification' && (await core.store.json(report.runner)).validation?.kind !== 'alternative') return false;
  }
  return true;
}

// Journal order establishes the sequence locally. The hosted attempt's
// own start must also postdate both reviews. A forced re-observation
// cannot move that start. Missing or indistinguishable times stay strict.
export async function priorAssessments(core, ciRef, reviewers) {
  if (!await sharedLocalEvidence(core, reviewers)) return null;
  const { events } = await core.state();
  const finished = events.filter(event => event.type === 'JOB_FINISHED');
  const completion = ref => finished.find(event => event.payload.results.some(item => item.hash === ref.hash));
  const job = completion(ciRef);
  if (!job) return null;
  const start = events.find(event => event.type === 'JOB_STARTED' && event.payload.jobId === job.payload.jobId);
  const reviews = reviewers.map(member => completion(member.ref));
  if (!start || !reviews.every(event => event && event.sequence < start.sequence)) return null;
  const at = Math.max(...reviews.map(event => Date.parse(event.recordedAt)));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}
