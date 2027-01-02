import { classificationPlan, stableJob, passingJob, matchesJob } from './ci-jobs.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { requireThat, text } from './contracts.js';
import { readGitHubJson, readGitHubPages } from './github-read.js';
const exec = promisify(execFile);

// Fetch observations ourselves. Caller-provided assertions are never CI receipts.
export async function fetchValidationRun(repository, run, attempt, transport = exec) {
  requireThat(/^[\w.-]+\/[\w.-]+$/.test(repository) && /^\d+$/.test(String(run)) && /^\d+$/.test(String(attempt)), 'CI scope needs repository, run and attempt');
  const base = `repos/${repository}/actions/runs/${run}/attempts/${attempt}`;
  const [details, jobs] = await Promise.all([readGitHubJson(['api', base], { exec: transport }), paginatedItems(transport, `${base}/jobs?per_page=100`, 'jobs')]);
  return { ...details, jobs };
}
// Every item under `key` across all pages, checked against `total_count`
// (works on Ubuntu's gh 2.46). A transient failure is marked (#255).
export async function paginatedItems(run, path, key) {
  return readGitHubPages(path, key, { exec: run });
}
// `treeOf(alias, sha)` resolves a commit's tree locally (null when unknown).
export async function validationScope(configuration, candidate, fetchRun = fetchValidationRun, treeOf = async () => null, repositoryOf = null) {
  const scope = configuration.validation;
  if (!scope) return { kind: 'unknown', limitation: 'No broad CI scope or independently assessed local alternative is recorded.' };
  if (scope.kind === 'alternative') return alternativeScope(scope, candidate);
  requireThat(scope.kind === 'ci' && Array.isArray(scope.runs) && scope.runs.length > 0, 'Validation scope needs CI runs or an explicit alternative');
  requireThat(scope.ciClassifications === undefined, 'Classifications belong to the reviewed local plan');
  const runs = [];
  for (const request of scope.runs) {
    const repo = candidate.repositories.find(repo => repo.alias === request.alias);
    requireThat(repo && !runs.some(run => run.alias===request.alias&&run.run===String(request.run)), 'CI scope needs distinct selected repository/run attempts');
    requireThat(Array.isArray(request.requiredChecks) && request.requiredChecks.every(name => typeof name === 'string' && name.trim()), 'Declare required broad CI checks');
    const observed = await fetchRun(request.repository, request.run, request.attempt);
    // A CI run for a different tree is refused naming both trees (spec AC9);
    // the same tree on another commit is still not the exact candidate head.
    const candidateTree = await treeOf(request.alias, repo.head);
    const observedTree = observed.head_commit?.tree_id ?? await treeOf(request.alias, observed.head_sha);
    if (observed.head_sha !== repo.head) {
      requireThat(!observedTree || !candidateTree || observedTree === candidateTree,
        `CI run ${request.run} for ${request.alias} ran on tree ${observedTree} (head ${observed.head_sha}), which differs from the reviewed candidate tree ${candidateTree} (head ${repo.head})`);
      requireThat(false, `CI run ${request.run} for ${request.alias} ran on head ${observed.head_sha}, not the exact candidate head ${repo.head}${observedTree ? ` (same tree ${observedTree})` : ''}; acceptance needs CI on the exact candidate head`);
    }
    requireThat(observed.status === 'completed', 'CI run must complete on the exact candidate');
    // An empty job set is the absence of CI, never a passing CI scope.
    requireThat(observed.jobs.length > 0, `CI run ${request.run} reported no CI checks for ${request.alias}; no CI checks is not passing CI. Use an explicit local alternative with agent-run receipts`);
    const workflow = observed.path;
    const stable = request.requiredChecks.some(stableJob);
    const marked = repositoryOf && observed.jobs.some(job => /^\[gr:/u.test(job.name));
    const bound = Boolean((stable || marked) && repositoryOf && workflow && observed.repository?.full_name?.toLowerCase() === request.repository.toLowerCase()
      && String(observed.id) === String(request.run) && String(observed.run_attempt) === String(request.attempt)
      && observed.jobs.every(job => Number.isSafeInteger(job.id) && String(job.run_id) === String(request.run)
        && job.head_sha === repo.head && String(job.run_attempt) === String(request.attempt))
      && await repositoryOf(repo.alias) === request.repository.toLowerCase());
    requireThat((request.requiredChecks.length && !stable && !marked) || bound, 'Stable CI checks require verified repository, run, attempt and workflow provenance');
    const jobs = observed.jobs.map(job => ({ id: job.id, name: job.name, ...(job.check_run_url ? { checkUrl: job.check_run_url } : {}), status: job.status, conclusion: job.conclusion, startedAt: job.started_at, completedAt: job.completed_at, url: job.html_url }));
    requireThat(request.requiredChecks.every(name => passingJob({ workflow, jobs }, name)), 'Required CI scope is missing, skipped or unsuccessful');
    runs.push({ ...(bound ? { workflow, bound, startedAt: observed.run_started_at ?? null } : {}), alias: request.alias, repository: request.repository, run: String(request.run), attempt: String(request.attempt), head: observed.head_sha, tree: candidateTree,
      requiredChecks: request.requiredChecks, jobs, observedAt: new Date().toISOString() });
  }
  validateSelectors(runs);
  requireThat(candidate.repositories.every(repo => runs.some(run => run.alias === repo.alias && run.requiredChecks.length)), 'CI backstop must cover selected repositories or use an assessed alternative');
  return { kind: 'ci', runs, assurance: 'Observed jobs; required scope is declared and independently assessed, not inferred from a green badge.' };
}

// A stable selector can cover a receipt even if the local plan did not
// originally require it. Check uniqueness across every submitted run.
function validateSelectors(runs) {
  for (const run of runs) {
    const same = runs.filter(other => other.alias === run.alias);
    if (run.bound) requireThat(same.every(other => other.repository.toLowerCase() === run.repository.toLowerCase()),
      'Mixed CI repository sources for a controlled alias');
    for (const name of run.requiredChecks.filter(stableJob)) {
      const matches = same.flatMap(other => other.jobs.filter(job => matchesJob(other.workflow, job, name)));
      requireThat(matches.length === 1, 'Ambiguous stable CI selector across runs');
    }
  }
}

function alternativeScope(scope, candidate) {
  text(scope.reason, 'Alternative coverage reason'); text(scope.scope, 'Alternative coverage scope');
  // The hosted CI jobs planned for after convergence (spec AC9): reviewers
  // assess this scope during the rounds; CI qualification requires it.
  // A list applies to every selected repository; an object names jobs per alias.
  const planned = scope.ciRequiredChecks;
  const names = list => Array.isArray(list) && list.every(name => typeof name === 'string' && name.trim());
  requireThat(planned === undefined || names(planned) || planned && typeof planned === 'object'
    && Object.entries(planned).every(([alias, list]) => candidate.repositories.some(repo => repo.alias === alias) && names(list)), 'ciRequiredChecks must name CI jobs, as a list or per selected repository alias');
  const normalizedPlan = planned === undefined ? undefined : Array.isArray(planned) ? [...new Set(planned)] : Object.fromEntries(Object.entries(planned).map(([alias, list]) => [alias, [...new Set(list)]]));
  return { kind: 'alternative', ...classificationPlan(scope, candidate), reason: scope.reason, scope: scope.scope, ...(normalizedPlan ? { ciRequiredChecks: normalizedPlan } : {}),
    assurance: `Proposed by implementer; actual local receipts and sufficiency require independent assessment.${normalizedPlan
      ? ' CI qualification after convergence enforces the plan: ciCoverage names each receipt a planned hosted job covers, each one whose ciCheck names an unplanned job (covered only if the final run requires and passes that job, or by a rerun) and each one the final ci Verification must rerun on the identical tree.' : ''}` };
}
